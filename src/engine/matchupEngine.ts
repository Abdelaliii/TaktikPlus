import {
  FieldZone,
  FormationId,
  FormationSlot,
  GameFormat,
  LineupDiffSummary,
  LineupEvaluation,
  LineupMap,
  OpponentLeagueBriefing,
  OpponentProfile,
  Player,
  PositionSplitStat,
  SlotEvaluation,
  SynergyPair,
  TeamBaseline,
  ZoneMetrics,
} from '../types/tactics';
import { FORMATIONS, getFormationsForFormat, POSITION_LABELS } from './formations';
import { clamp, evaluatePlayerForPosition, POSITION_IMPACT_BALANCE } from './statsEngine';

/**
 * Poisson probability mass function P(X = k | lambda)
 */
export function poissonPmf(k: number, lambda: number): number {
  const safeLambda = Math.max(0.05, lambda);
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.pow(safeLambda, k) * Math.exp(-safeLambda)) / fact;
}

/**
 * Computes Win / Draw / Loss probabilities (%) from expected goals for and against
 * using an independent Poisson goal model summed up to 8 goals per side.
 */
export function computeOutcomeProbabilities(
  xGF: number,
  xGA: number
): { winProb: number; drawProb: number; lossProb: number } {
  let win = 0;
  let draw = 0;
  let loss = 0;
  const maxGoals = 8;

  for (let i = 0; i <= maxGoals; i++) {
    const pHome = poissonPmf(i, xGF);
    for (let j = 0; j <= maxGoals; j++) {
      const p = pHome * poissonPmf(j, xGA);
      if (i > j) win += p;
      else if (i === j) draw += p;
      else loss += p;
    }
  }

  const total = win + draw + loss || 1;
  const winProb = Math.round((win / total) * 100);
  const drawProb = Math.round((draw / total) * 100);
  const lossProb = Math.max(0, 100 - winProb - drawProb);

  return { winProb, drawProb, lossProb };
}

/**
 * Evaluates a single slot against the active opponent profile.
 * If opponent attacks heavily on their LEFT (`strongSide === 'links'`), our RIGHT defensive slots
 * (`RV`, right-side `IV`) carry heightened defensive weight & warning checks.
 */
export function evaluateSlotMatchup(
  slot: FormationSlot,
  player: Player | null,
  splits: Map<string, PositionSplitStat>,
  baseline: TeamBaseline,
  opponent: OpponentProfile
): SlotEvaluation {
  if (!player) {
    return {
      slot,
      player: null,
      evaluation: null,
      opponentAdjustedScore: 0,
      matchupWarning: `Position ${slot.label} ist aktuell unbesetzt.`,
      matchupAdvantage: null,
    };
  }

  const evalRes = evaluatePlayerForPosition(player, slot.position, splits, baseline);
  let adjusted = evalRes.combinedScore;
  let matchupWarning: string | null = null;
  let matchupAdvantage: string | null = null;

  // Opponent strong attacking side hits our MIRROR defensive flank:
  // Opponent attacks via their LEFT -> targets our RIGHT defensive flank (RV / right IV / RA tracking back)
  const opponentTargetsOurRight = opponent.strongSide === 'links';
  const opponentTargetsOurLeft = opponent.strongSide === 'rechts';

  if (opponentTargetsOurRight && (slot.position === 'RV' || (slot.position === 'IV' && slot.zone === 'right'))) {
    const defStrength = player.defense + (evalRes.split ? evalRes.split.defImpact * 3.5 : 0);
    const threatLevel = (opponent.wingFocus + opponent.pressingHeight) / 2;
    if (defStrength >= 7.8) {
      adjusted += 4.5;
      matchupAdvantage = `Starker Defensiv-Anker gegen ${opponent.name}s gefährliche linke Angriffsseite.`;
    } else if (defStrength < 6.4 && threatLevel >= 6.5) {
      adjusted -= 6.5;
      matchupWarning = `Hohe Belastung: ${opponent.name} greift stark über links an – Defensivwert auf ${slot.label} kritisch.`;
    }
  }

  if (opponentTargetsOurLeft && (slot.position === 'LV' || (slot.position === 'IV' && slot.zone === 'left'))) {
    const defStrength = player.defense + (evalRes.split ? evalRes.split.defImpact * 3.5 : 0);
    const threatLevel = (opponent.wingFocus + opponent.pressingHeight) / 2;
    if (defStrength >= 7.8) {
      adjusted += 4.5;
      matchupAdvantage = `Hohe Zweikampf-Sicherheit gegen ${opponent.name}s rechte Angriffsseite.`;
    } else if (defStrength < 6.4 && threatLevel >= 6.5) {
      adjusted -= 6.5;
      matchupWarning = `Risikozone: ${opponent.name} fokussiert rechts – Defensiv-Absicherung auf ${slot.label} stärken.`;
    }
  }

  // High opponent pressing rewards press-resistant technique in buildup slots (ZDM, IV, ZM)
  if (opponent.pressingHeight >= 7 && (slot.position === 'ZDM' || slot.position === 'IV' || slot.position === 'ZM')) {
    if (player.technique >= 8) {
      adjusted += 3.2;
      if (!matchupAdvantage) {
        matchupAdvantage = `Pressingresistent im Spielaufbau (Technik ${player.technique}/10) gegen hohes Anlaufen.`;
      }
    } else if (player.technique <= 5) {
      adjusted -= 4.5;
      if (!matchupWarning) {
        matchupWarning = `Ballverlust-Risiko unter hohem Gegner-Pressing (${opponent.pressingHeight}/10).`;
      }
    }
  }

  // High opponent pressing creates space behind their high line for fast wingers / strikers
  if (opponent.pressingHeight >= 7 && (slot.position === 'LA' || slot.position === 'RA' || slot.position === 'ST')) {
    if (player.pace >= 8) {
      adjusted += 3.5;
      if (!matchupAdvantage) {
        matchupAdvantage = `Tiefenläufe (Tempo ${player.pace}/10) knacken die hoch stehende Gegner-Kette.`;
      }
    }
  }

  // High counter threat demands pace & defense from fullbacks and holding midfielder
  if (opponent.counterThreat >= 7 && (slot.position === 'LV' || slot.position === 'RV' || slot.position === 'ZDM')) {
    const restDef = player.pace * 0.45 + player.defense * 0.55;
    if (restDef < 6.4 && !matchupWarning) {
      adjusted -= 4.0;
      matchupWarning = `Konteranfällig bei hohem Aufrücken (${opponent.name}: Konter ${opponent.counterThreat}/10).`;
    }
  }

  // Strong opponent buildup requires defensive bite in midfield
  if (opponent.buildupStrength >= 7 && (slot.position === 'ZDM' || slot.position === 'ZM')) {
    if (player.defense >= 7.5) {
      adjusted += 2.8;
    } else if (player.defense <= 5 && !matchupWarning) {
      adjusted -= 3.5;
      matchupWarning = `Wenig Zugriff im Zentrum gegen spielstarken Gegner (Aufbau ${opponent.buildupStrength}/10).`;
    }
  }

  // Status warnings always surface clearly
  if (player.status === 'fehlt') {
    matchupWarning = `${player.name} ist als abwesend/verletzt markiert.`;
  } else if (player.status === 'angeschlagen' && !matchupWarning) {
    matchupWarning = `${player.name} ist angeschlagen – Belastung steuern und Wechsel einplanen.`;
  }

  // Highlight standout empirical impact if no other advantage text set
  if (!matchupAdvantage && evalRes.split && evalRes.confidence !== 'niedrig') {
    if (evalRes.split.offImpact >= 0.25) {
      matchupAdvantage = `Empirischer Offensiv-Boost auf ${slot.position}: +${evalRes.split.offImpact.toFixed(2).replace('.', ',')} Tore/90 (${evalRes.split.matches} Spiele).`;
    } else if (evalRes.split.defImpact >= 0.22) {
      matchupAdvantage = `Empirischer Defensiv-Boost auf ${slot.position}: -${evalRes.split.defImpact.toFixed(2).replace('.', ',')} Gegentore/90 (${evalRes.split.matches} Spiele).`;
    }
  }

  return {
    slot,
    player,
    evaluation: evalRes,
    opponentAdjustedScore: clamp(Math.round(adjusted * 10) / 10, 10, 99),
    matchupWarning,
    matchupAdvantage,
  };
}

/**
 * Evaluates a full 11-player lineup + formation against the selected opponent profile.
 */
export function evaluateLineup(
  formationId: FormationId,
  lineup: LineupMap,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  leagueBriefing?: OpponentLeagueBriefing | null
): LineupEvaluation {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const formation = FORMATIONS[formationId];

  const slotEvaluations = formation.slots.map((slot) => {
    const pid = lineup[slot.slotId];
    const player = pid ? playerMap.get(pid) ?? null : null;
    return evaluateSlotMatchup(slot, player, splits, baseline, opponent);
  });

  // Collect active synergies (both players on pitch and positive net delta)
  const activePlayerIds = new Set(Object.values(lineup).filter(Boolean));
  const activeSynergies = synergies
    .filter((s) => activePlayerIds.has(s.playerAId) && activePlayerIds.has(s.playerBId))
    .filter((s) => s.shrunkNetDelta >= 0.12)
    .slice(0, 5);

  // Compute expected goals for (xGF) and against (xGA) starting from team baseline
  let empiricalOffSum = 0;
  let empiricalDefSum = 0;
  let baseOffSum = 0;
  let baseDefSum = 0;
  let filledCount = 0;

  for (const se of slotEvaluations) {
    if (!se.player || !se.evaluation) {
      // Missing player penalty
      empiricalOffSum -= 0.18;
      empiricalDefSum -= 0.22;
      continue;
    }
    filledCount += 1;
    const [offW, defW] = POSITION_IMPACT_BALANCE[se.slot.position];
    const baseDelta = (se.evaluation.baseFitScore - 70) / 100; // -0.58 .. +0.29

    baseOffSum += baseDelta * offW * 0.24;
    baseDefSum += baseDelta * defW * 0.22;

    if (se.evaluation.split) {
      empiricalOffSum += se.evaluation.split.offImpact * offW * 0.24;
      empiricalDefSum += se.evaluation.split.defImpact * defW * 0.22;
    }
  }

  // Synergy contribution (capped so it's realistic)
  const synergyNetBoost = clamp(
    activeSynergies.reduce((sum, s) => sum + s.shrunkNetDelta * 0.09, 0),
    0,
    0.22
  );

  // Formation vs Opponent tactical adjustment
  let formationOffAdj = 0;
  let formationDefAdj = 0;
  if (formationId === '4-3-3' || formationId === '3-2-3') {
    formationOffAdj += 0.12;
    if (opponent.wingFocus >= 7) formationDefAdj -= 0.04;
    if (opponent.pressingHeight >= 7) formationOffAdj += 0.06;
  } else if (formationId === '4-2-3-1' || formationId === '2-3-1') {
    formationDefAdj += 0.1;
    if (opponent.buildupStrength >= 7 || opponent.counterThreat >= 7) formationDefAdj += 0.08;
  } else if (formationId === '4-4-2' || formationId === '3-3-2' || formationId === '2-2-2') {
    formationOffAdj += 0.06;
    if (opponent.counterThreat >= 7) formationDefAdj += 0.04;
    if (opponent.buildupStrength >= 8) formationDefAdj -= 0.08;
  } else if (formationId === '3-5-2' || formationId === '2-4-2') {
    if (opponent.wingFocus <= 4) formationDefAdj += 0.12;
    if (opponent.wingFocus >= 8) formationDefAdj -= 0.12;
    formationOffAdj += 0.08;
  } else if (formationId === '4-1-4-1') {
    formationDefAdj += 0.12;
    if (opponent.buildupStrength >= 7) formationDefAdj += 0.08;
    if (opponent.pressingHeight <= 4) formationOffAdj += 0.05;
  } else if (formationId === '3-4-3') {
    formationOffAdj += 0.16;
    if (opponent.counterThreat >= 7) formationDefAdj -= 0.1;
    if (opponent.pressingHeight >= 7) formationOffAdj += 0.06;
  } else if (formationId === '5-3-2' || formationId === '3-2-1') {
    formationDefAdj += 0.18;
    if (opponent.wingFocus >= 7 || opponent.counterThreat >= 7) formationDefAdj += 0.08;
    formationOffAdj -= 0.04;
  }

  // Opponent difficulty baseline adjustment
  const oppOffFactor =
    (opponent.buildupStrength - 5.5) * 0.045 +
    (opponent.counterThreat - 5.5) * 0.035 +
    (opponent.setPieceThreat - 5.5) * 0.03;
  const oppDefFactor =
    (opponent.pressingHeight - 5.5) * 0.025 + (opponent.buildupStrength - 5.5) * 0.02;

  const leagueXgfAdj = leagueBriefing?.xgfAdjustment ?? 0;
  const leagueXgaAdj = leagueBriefing?.xgaAdjustment ?? 0;

  // Compute expected goals
  const rawXGF =
    baseline.goalsForPer90 +
    empiricalOffSum +
    baseOffSum +
    synergyNetBoost * 0.6 +
    formationOffAdj -
    oppDefFactor +
    leagueXgfAdj;

  const rawXGA =
    baseline.goalsAgainstPer90 -
    empiricalDefSum -
    baseDefSum -
    synergyNetBoost * 0.4 -
    formationDefAdj +
    oppOffFactor +
    leagueXgaAdj;

  const expectedGoalsFor = Math.round(clamp(rawXGF, 0.35, 4.2) * 100) / 100;
  const expectedGoalsAgainst = Math.round(clamp(rawXGA, 0.3, 3.8) * 100) / 100;

  const { winProb, drawProb, lossProb } = computeOutcomeProbabilities(
    expectedGoalsFor,
    expectedGoalsAgainst
  );

  // Overall matchup fit score (0..100)
  const avgSlotAdj =
    filledCount > 0
      ? slotEvaluations.reduce((acc, se) => acc + se.opponentAdjustedScore, 0) / formation.slots.length
      : 0;
  const matchupFitScore = clamp(Math.round(avgSlotAdj + synergyNetBoost * 14), 10, 99);

  // Dominance index (-100..+100)
  const dominanceIndex = clamp(
    Math.round(((expectedGoalsFor - expectedGoalsAgainst) / 2.2) * 100),
    -100,
    100
  );

  let riskRewardProfile: LineupEvaluation['riskRewardProfile'] = 'Ausgewogen';
  if (expectedGoalsFor >= 1.95 && expectedGoalsAgainst >= 1.45) {
    riskRewardProfile = 'Offensiv-Risiko';
  } else if (expectedGoalsFor >= 1.75 && expectedGoalsAgainst <= 1.15) {
    riskRewardProfile = 'Kontrolliert';
  } else if (expectedGoalsAgainst <= 1.05) {
    riskRewardProfile = 'Defensiv-Stabil';
  }

  // Zone metrics (Left, Center, Right)
  const zoneLabels: Record<FieldZone, string> = {
    left: 'Linker Korridor',
    center: 'Zentrum',
    right: 'Rechter Korridor',
  };

  const zoneMetrics = {} as Record<FieldZone, ZoneMetrics>;
  const zones: FieldZone[] = ['left', 'center', 'right'];

  for (const z of zones) {
    const zSlots = slotEvaluations.filter((se) => se.slot.zone === z && se.slot.position !== 'TW');
    const offSlots = zSlots.filter((se) => se.slot.line === 'att' || se.slot.line === 'mid');
    const defSlots = zSlots.filter((se) => se.slot.line === 'def' || se.slot.position === 'ZDM');

    const offRating =
      offSlots.length > 0
        ? Math.round(offSlots.reduce((s, e) => s + e.opponentAdjustedScore, 0) / offSlots.length)
        : 65;
    const defRating =
      defSlots.length > 0
        ? Math.round(defSlots.reduce((s, e) => s + e.opponentAdjustedScore, 0) / defSlots.length)
        : 65;

    // Opponent threat against our zone z:
    // Opponent strongSide 'links' attacks OUR 'right'; 'rechts' attacks OUR 'left'
    let oppThreat = 52;
    if (z === 'right') {
      oppThreat = Math.round(
        35 + opponent.wingFocus * 3.8 + (opponent.strongSide === 'links' ? 22 : opponent.strongSide === 'ausgeglichen' ? 8 : -6)
      );
    } else if (z === 'left') {
      oppThreat = Math.round(
        35 + opponent.wingFocus * 3.8 + (opponent.strongSide === 'rechts' ? 22 : opponent.strongSide === 'ausgeglichen' ? 8 : -6)
      );
    } else {
      oppThreat = Math.round(
        35 + (10 - opponent.wingFocus) * 3.5 + opponent.buildupStrength * 2.5
      );
    }
    oppThreat = clamp(oppThreat, 20, 95);

    const zWarning =
      zSlots.find((s) => s.matchupWarning)?.matchupWarning ??
      (oppThreat - defRating >= 12
        ? `${opponent.name} erzeugt hier Übergewicht (${oppThreat} Druck vs. ${defRating} Absicherung).`
        : null);

    zoneMetrics[z] = {
      zone: z,
      label: zoneLabels[z],
      offenseRating: clamp(offRating, 20, 99),
      defenseRating: clamp(defRating, 20, 99),
      overallRating: clamp(Math.round((offRating + defRating) / 2), 20, 99),
      opponentThreat: oppThreat,
      warning: zWarning,
    };
  }

  const warnings = slotEvaluations
    .map((s) => s.matchupWarning)
    .filter((w): w is string => Boolean(w));

  const advantages = slotEvaluations
    .map((s) => s.matchupAdvantage)
    .filter((a): a is string => Boolean(a));

  return {
    formation: formationId,
    expectedGoalsFor,
    expectedGoalsAgainst,
    winProb,
    drawProb,
    lossProb,
    matchupFitScore,
    dominanceIndex,
    riskRewardProfile,
    slotEvaluations,
    activeSynergies,
    zoneMetrics,
    warnings,
    advantages,
  };
}

/**
 * Generates an explainable plain-German summary of the live delta when a coach drags/swaps a player.
 */
export function buildLineupDiffSummary(
  prevEval: LineupEvaluation,
  nextEval: LineupEvaluation,
  movedPlayer: Player,
  targetSlot: FormationSlot
): LineupDiffSummary {
  const deltaXG = Math.round((nextEval.expectedGoalsFor - prevEval.expectedGoalsFor) * 100) / 100;
  const deltaXGA =
    Math.round((nextEval.expectedGoalsAgainst - prevEval.expectedGoalsAgainst) * 100) / 100;
  const deltaMatchupFit = Math.round(nextEval.matchupFitScore - prevEval.matchupFitScore);

  const slotEval = nextEval.slotEvaluations.find((se) => se.slot.slotId === targetSlot.slotId);
  const split = slotEval?.evaluation?.split;

  const xgStr = `${deltaXG >= 0 ? '+' : ''}${deltaXG.toFixed(2).replace('.', ',')} xG`;
  const xgaStr = `${deltaXGA >= 0 ? '+' : ''}${deltaXGA.toFixed(2).replace('.', ',')} xGA`;

  const headline = `${movedPlayer.name} auf ${targetSlot.label}: ${xgStr} · ${xgaStr}`;

  let detail: string;
  if (split && split.minutes >= 90) {
    detail = `${slotEval?.evaluation?.explanation} ${slotEval?.matchupWarning ?? slotEval?.matchupAdvantage ?? ''}`.trim();
  } else {
    detail = `Noch keine belastbare Spielhistorie für ${movedPlayer.name} auf ${POSITION_LABELS[targetSlot.position]} – Bewertung über Basisprofil (${slotEval?.evaluation?.baseFitScore ?? 0}/100). ${slotEval?.matchupWarning ?? ''}`.trim();
  }

  return {
    headline,
    detail,
    deltaXG,
    deltaXGA,
    deltaMatchupFit,
  };
}

/**
 * Finds the best player assignment for a given formation against the active opponent
 * using greedy initialization followed by pairwise swap local search until convergence.
 */
export function optimizeLineupForFormation(
  formationId: FormationId,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  leagueBriefing?: OpponentLeagueBriefing | null
): { lineup: LineupMap; evaluation: LineupEvaluation } {
  const slots = FORMATIONS[formationId].slots;
  const activeRoster = players.filter((p) => !p.archived);
  const available = activeRoster.filter((p) => p.status !== 'fehlt');
  const pool = available.length >= slots.length ? available : activeRoster.length > 0 ? activeRoster : players;

  // Score matrix: score(slotIdx, playerId)
  const scoreMap = new Map<string, number>();
  for (const slot of slots) {
    for (const p of pool) {
      const se = evaluateSlotMatchup(slot, p, splits, baseline, opponent);
      scoreMap.set(`${slot.slotId}::${p.id}`, se.opponentAdjustedScore);
    }
  }

  // Greedy initial assignment (GK first, then hardest-to-fill slots)
  const used = new Set<string>();
  const lineup: LineupMap = {};
  const orderedSlots = [...slots].sort((a, b) => (a.position === 'TW' ? -1 : b.position === 'TW' ? 1 : 0));

  for (const slot of orderedSlots) {
    let bestPlayer: Player | null = null;
    let bestScore = -Infinity;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const sc = scoreMap.get(`${slot.slotId}::${p.id}`) ?? 0;
      if (sc > bestScore) {
        bestScore = sc;
        bestPlayer = p;
      }
    }
    if (bestPlayer) {
      lineup[slot.slotId] = bestPlayer.id;
      used.add(bestPlayer.id);
    }
  }

  // Local search: swap any two slots OR swap a slot with a bench player if total score improves
  let improved = true;
  let guard = 0;
  while (improved && guard < 25) {
    improved = false;
    guard += 1;

    // 1. Pairwise slot swaps
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const sA = slots[i].slotId;
        const sB = slots[j].slotId;
        const pA = lineup[sA];
        const pB = lineup[sB];
        if (!pA || !pB) continue;

        const curr = (scoreMap.get(`${sA}::${pA}`) ?? 0) + (scoreMap.get(`${sB}::${pB}`) ?? 0);
        const swapped = (scoreMap.get(`${sA}::${pB}`) ?? 0) + (scoreMap.get(`${sB}::${pA}`) ?? 0);
        if (swapped > curr + 0.05) {
          lineup[sA] = pB;
          lineup[sB] = pA;
          improved = true;
        }
      }
    }

    // 2. Bench replacement
    const onPitch = new Set(Object.values(lineup));
    const bench = pool.filter((p) => !onPitch.has(p.id));
    for (const slot of slots) {
      const currP = lineup[slot.slotId];
      const currScore = currP ? scoreMap.get(`${slot.slotId}::${currP}`) ?? 0 : -Infinity;
      for (const b of bench) {
        const bScore = scoreMap.get(`${slot.slotId}::${b.id}`) ?? 0;
        if (bScore > currScore + 0.05) {
          lineup[slot.slotId] = b.id;
          improved = true;
          break;
        }
      }
    }
  }

  const evaluation = evaluateLineup(
    formationId,
    lineup,
    players,
    splits,
    synergies,
    baseline,
    opponent,
    leagueBriefing
  );

  return { lineup, evaluation };
}

/**
 * Evaluates all formations and picks the optimal formation + starting XI for the upcoming opponent.
 */
export function recommendBestFormationAndLineup(
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  gameFormat: GameFormat = '11v11',
  leagueBriefing?: OpponentLeagueBriefing | null
): { formation: FormationId; lineup: LineupMap; evaluation: LineupEvaluation } {
  let best: { formation: FormationId; lineup: LineupMap; evaluation: LineupEvaluation } | null =
    null;
  let bestObjective = -Infinity;

  const candidateFormations = getFormationsForFormat(gameFormat);

  for (const formation of candidateFormations) {
    const res = optimizeLineupForFormation(
      formation,
      players,
      splits,
      synergies,
      baseline,
      opponent,
      leagueBriefing
    );
    // Objective balances expected goal difference and matchup fit score
    const objective =
      (res.evaluation.expectedGoalsFor - res.evaluation.expectedGoalsAgainst) * 28 +
      res.evaluation.matchupFitScore * 0.65;
    if (objective > bestObjective) {
      bestObjective = objective;
      best = { formation, lineup: res.lineup, evaluation: res.evaluation };
    }
  }

  return best!;
}
