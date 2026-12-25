import {
  FieldZone,
  FormationId,
  LineupEvaluation,
  LineupMap,
  MatchRecord,
  OpponentProfile,
  Player,
  PositionSplitStat,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';

export type GoalZone = 'left' | 'center' | 'right' | 'standard';
import { FORMATIONS } from './formations';
import { evaluateLineup, poissonPmf } from './matchupEngine';
import { clamp } from './statsEngine';

export interface ScorelineProbability {
  goalsFor: number;
  goalsAgainst: number;
  probabilityPct: number;
  outcome: 'win' | 'draw' | 'loss';
}

export interface PoissonMatchModel {
  xGF: number;
  xGA: number;
  expectedPoints: number;
  winProbPct: number;
  drawProbPct: number;
  lossProbPct: number;
  cleanSheetProbPct: number;
  scoringProbPct: number;
  over25ProbPct: number;
  bttsProbPct: number;
  /** 5x5 matrix indexed as matrix[goalsFor][goalsAgainst] in percentage (0..100, 1 decimal) */
  matrix: number[][];
  topScorelines: ScorelineProbability[];
}

export interface BenchImpactOption {
  playerId: string;
  playerName: string;
  playerNumber: number;
  slotId: string;
  slotLabel: string;
  replacedPlayerId: string | null;
  replacedPlayerName: string;
  deltaXPts: number;
  deltaWinProb: number;
  deltaXGF: number;
  deltaXGA: number;
  newXPts: number;
  reason: string;
}

export interface ZoneEmpiricalSummary {
  zone: GoalZone;
  label: string;
  goalsFor: number;
  goalsAgainst: number;
  net: number;
  shareForPct: number;
  shareAgainstPct: number;
}

export interface MatchPhaseBucket {
  index: number;
  label: string;
  minuteStart: number;
  minuteEnd: number;
  goalsFor: number;
  goalsAgainst: number;
  net: number;
}

export interface MatchPhaseAnalysis {
  matchCount: number;
  totalGoalsFor: number;
  totalGoalsAgainst: number;
  buckets: MatchPhaseBucket[];
  strongestPhase: MatchPhaseBucket | null;
  mostVulnerablePhase: MatchPhaseBucket | null;
  standardGoalsFor: number;
  standardGoalsAgainst: number;
  standardConcededSharePct: number;
  insights: string[];
}

export interface TeamTacticalIndex {
  id: 'pressResistance' | 'restDefense' | 'attackPace' | 'duelStability';
  label: string;
  score: number; // 0..100
  benchmarkLabel: string;
  detail: string;
  status: 'stark' | 'solide' | 'kritisch';
}

/**
 * Full bivariate-independent Poisson match model (0..8 goals summed for exact totals,
 * 0..4 x 0..4 exported as matrix for clean UI visualization).
 */
export function computePoissonMatchModel(xGF: number, xGA: number): PoissonMatchModel {
  const safeGF = clamp(Number.isFinite(xGF) ? xGF : 1.3, 0.2, 5.0);
  const safeGA = clamp(Number.isFinite(xGA) ? xGA : 1.1, 0.2, 5.0);

  let win = 0;
  let draw = 0;
  let loss = 0;
  let over25 = 0;
  const maxCalc = 9;

  const matrix: number[][] = Array.from({ length: 5 }, () => Array(5).fill(0));
  const allScorelines: ScorelineProbability[] = [];

  for (let i = 0; i <= maxCalc; i++) {
    const pHome = poissonPmf(i, safeGF);
    for (let j = 0; j <= maxCalc; j++) {
      const p = pHome * poissonPmf(j, safeGA);
      if (i > j) win += p;
      else if (i === j) draw += p;
      else loss += p;
      if (i + j >= 3) over25 += p;

      if (i <= 4 && j <= 4) {
        const pct = Math.round(p * 1000) / 10;
        matrix[i][j] = pct;
        allScorelines.push({
          goalsFor: i,
          goalsAgainst: j,
          probabilityPct: pct,
          outcome: i > j ? 'win' : i === j ? 'draw' : 'loss',
        });
      }
    }
  }

  const total = win + draw + loss || 1;
  const winRatio = win / total;
  const drawRatio = draw / total;
  const lossRatio = loss / total;

  const winProbPct = Math.round(winRatio * 100);
  const drawProbPct = Math.round(drawRatio * 100);
  const lossProbPct = Math.max(0, 100 - winProbPct - drawProbPct);

  // Expected Points: E[Pts] = 3 * P(Win) + 1 * P(Draw)
  const expectedPoints = Math.round((3 * winRatio + drawRatio) * 100) / 100;

  const pZeroFor = Math.exp(-safeGF);
  const pZeroAgainst = Math.exp(-safeGA);
  const cleanSheetProbPct = Math.round(pZeroAgainst * 100);
  const scoringProbPct = Math.round((1 - pZeroFor) * 100);
  const bttsProbPct = Math.round((1 - pZeroFor) * (1 - pZeroAgainst) * 100);
  const over25ProbPct = Math.round((over25 / total) * 100);

  const topScorelines = [...allScorelines]
    .sort((a, b) => b.probabilityPct - a.probabilityPct)
    .slice(0, 3);

  return {
    xGF: Math.round(safeGF * 100) / 100,
    xGA: Math.round(safeGA * 100) / 100,
    expectedPoints,
    winProbPct,
    drawProbPct,
    lossProbPct,
    cleanSheetProbPct,
    scoringProbPct,
    over25ProbPct,
    bttsProbPct,
    matrix,
    topScorelines,
  };
}

/**
 * Evaluates marginal Expected Points (ΔxPts) and goal impact for every fit bench player
 * across every reasonable slot in the current formation.
 */
export function computeBenchImpactOptions(
  formationId: FormationId,
  lineup: LineupMap,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  currentEvaluation?: LineupEvaluation
): BenchImpactOption[] {
  const baseEval =
    currentEvaluation ??
    evaluateLineup(formationId, lineup, players, splits, synergies, baseline, opponent);
  const baseModel = computePoissonMatchModel(
    baseEval.expectedGoalsFor,
    baseEval.expectedGoalsAgainst
  );

  const onPitchIds = new Set(Object.values(lineup).filter(Boolean));
  const bench = players.filter(
    (p) => !p.archived && p.status !== 'fehlt' && !onPitchIds.has(p.id)
  );
  if (bench.length === 0) return [];

  const playerMap = new Map(players.map((p) => [p.id, p]));
  const formation = FORMATIONS[formationId];
  const candidates: BenchImpactOption[] = [];

  for (const bPlayer of bench) {
    const isGk = bPlayer.primaryPositions.includes('TW');
    let bestForPlayer: BenchImpactOption | null = null;

    for (const slot of formation.slots) {
      if (slot.position === 'TW' && !isGk) continue;
      if (slot.position !== 'TW' && isGk) continue;

      const replacedId = lineup[slot.slotId] ?? null;
      const replacedPlayer = replacedId ? playerMap.get(replacedId) ?? null : null;

      const nextLineup: LineupMap = { ...lineup, [slot.slotId]: bPlayer.id };
      const nextEval = evaluateLineup(
        formationId,
        nextLineup,
        players,
        splits,
        synergies,
        baseline,
        opponent
      );
      const nextModel = computePoissonMatchModel(
        nextEval.expectedGoalsFor,
        nextEval.expectedGoalsAgainst
      );

      const deltaXPts = Math.round((nextModel.expectedPoints - baseModel.expectedPoints) * 100) / 100;
      const deltaWinProb = nextModel.winProbPct - baseModel.winProbPct;
      const deltaXGF = Math.round((nextEval.expectedGoalsFor - baseEval.expectedGoalsFor) * 100) / 100;
      const deltaXGA =
        Math.round((nextEval.expectedGoalsAgainst - baseEval.expectedGoalsAgainst) * 100) / 100;

      const newSlotEval = nextEval.slotEvaluations.find((se) => se.slot.slotId === slot.slotId);
      const prevSlotEval = baseEval.slotEvaluations.find((se) => se.slot.slotId === slot.slotId);
      const slotGain =
        (newSlotEval?.opponentAdjustedScore ?? 0) - (prevSlotEval?.opponentAdjustedScore ?? 0);

      let reason: string;
      if (!replacedPlayer) {
        reason = `Besetzt die offene Position ${slot.label}.`;
      } else if (prevSlotEval?.matchupWarning && !newSlotEval?.matchupWarning) {
        reason = `Behebt die Matchup-Warnung auf ${slot.label} (+${Math.round(slotGain)} Positions-Score).`;
      } else if (deltaXGA <= -0.05 && deltaXGF >= 0) {
        reason = `Stabilisiert die Defensive (${deltaXGA.toFixed(2).replace('.', ',')} xGA) ohne Offensivverlust.`;
      } else if (deltaXGF >= 0.06) {
        reason = `Erhöht die Torgefahr (+${deltaXGF.toFixed(2).replace('.', ',')} xG) auf ${slot.label}.`;
      } else if (deltaXGA <= -0.05) {
        reason = `Senkt das Gegentor-Risiko (${deltaXGA.toFixed(2).replace('.', ',')} xGA) für kontrolliertes Ergebnis.`;
      } else {
        reason = `Alternative auf ${slot.label} (${slotGain >= 0 ? '+' : ''}${Math.round(slotGain)} Positions-Score).`;
      }

      const option: BenchImpactOption = {
        playerId: bPlayer.id,
        playerName: bPlayer.name,
        playerNumber: bPlayer.number,
        slotId: slot.slotId,
        slotLabel: slot.label,
        replacedPlayerId: replacedId,
        replacedPlayerName: replacedPlayer?.name ?? 'Leer',
        deltaXPts,
        deltaWinProb,
        deltaXGF,
        deltaXGA,
        newXPts: nextModel.expectedPoints,
        reason,
      };

      if (
        !bestForPlayer ||
        option.deltaXPts > bestForPlayer.deltaXPts + 0.001 ||
        (Math.abs(option.deltaXPts - bestForPlayer.deltaXPts) <= 0.001 &&
          option.deltaXGF - option.deltaXGA > bestForPlayer.deltaXGF - bestForPlayer.deltaXGA)
      ) {
        bestForPlayer = option;
      }
    }

    if (bestForPlayer) {
      candidates.push(bestForPlayer);
    }
  }

  return candidates.sort((a, b) => {
    if (b.deltaXPts !== a.deltaXPts) return b.deltaXPts - a.deltaXPts;
    return b.deltaXGF - b.deltaXGA - (a.deltaXGF - a.deltaXGA);
  });
}

/**
 * Finds the best available bench replacement for a specific problematic slot (for 1-click mismatch fixes).
 */
export function findBestBenchFixForSlot(
  slotId: string,
  formationId: FormationId,
  lineup: LineupMap,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  currentEvaluation?: LineupEvaluation
): BenchImpactOption | null {
  const slot = FORMATIONS[formationId].slots.find((s) => s.slotId === slotId);
  if (!slot) return null;

  const baseEval =
    currentEvaluation ??
    evaluateLineup(formationId, lineup, players, splits, synergies, baseline, opponent);
  const baseModel = computePoissonMatchModel(
    baseEval.expectedGoalsFor,
    baseEval.expectedGoalsAgainst
  );
  const prevSlotEval = baseEval.slotEvaluations.find((se) => se.slot.slotId === slotId);

  const onPitchIds = new Set(Object.values(lineup).filter(Boolean));
  const bench = players.filter(
    (p) => !p.archived && p.status !== 'fehlt' && !onPitchIds.has(p.id)
  );
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const replacedId = lineup[slotId] ?? null;
  const replacedPlayer = replacedId ? playerMap.get(replacedId) ?? null : null;

  let best: BenchImpactOption | null = null;
  let bestSlotScore = prevSlotEval?.opponentAdjustedScore ?? 0;

  for (const bPlayer of bench) {
    const isGk = bPlayer.primaryPositions.includes('TW');
    if (slot.position === 'TW' && !isGk) continue;
    if (slot.position !== 'TW' && isGk) continue;

    const nextLineup: LineupMap = { ...lineup, [slotId]: bPlayer.id };
    const nextEval = evaluateLineup(
      formationId,
      nextLineup,
      players,
      splits,
      synergies,
      baseline,
      opponent
    );
    const nextSlotEval = nextEval.slotEvaluations.find((se) => se.slot.slotId === slotId);
    const nextScore = nextSlotEval?.opponentAdjustedScore ?? 0;

    if (nextScore > bestSlotScore + 1.5) {
      const nextModel = computePoissonMatchModel(
        nextEval.expectedGoalsFor,
        nextEval.expectedGoalsAgainst
      );
      bestSlotScore = nextScore;
      best = {
        playerId: bPlayer.id,
        playerName: bPlayer.name,
        playerNumber: bPlayer.number,
        slotId,
        slotLabel: slot.label,
        replacedPlayerId: replacedId,
        replacedPlayerName: replacedPlayer?.name ?? 'Leer',
        deltaXPts: Math.round((nextModel.expectedPoints - baseModel.expectedPoints) * 100) / 100,
        deltaWinProb: nextModel.winProbPct - baseModel.winProbPct,
        deltaXGF: Math.round((nextEval.expectedGoalsFor - baseEval.expectedGoalsFor) * 100) / 100,
        deltaXGA:
          Math.round((nextEval.expectedGoalsAgainst - baseEval.expectedGoalsAgainst) * 100) / 100,
        newXPts: nextModel.expectedPoints,
        reason: `+${Math.round(nextScore - (prevSlotEval?.opponentAdjustedScore ?? 0))} Positions-Score auf ${slot.label}`,
      };
    }
  }

  return best;
}

/**
 * Aggregates real empirical goals scored and conceded by pitch zone (left, center, right, standard).
 */
export function computeGoalZoneEmpiricalStats(
  matches: MatchRecord[]
): Record<GoalZone, ZoneEmpiricalSummary> {
  const labels: Record<GoalZone, string> = {
    left: 'Links',
    center: 'Zentrum',
    right: 'Rechts',
    standard: 'Standards',
  };
  const counts: Record<GoalZone, { gf: number; ga: number }> = {
    left: { gf: 0, ga: 0 },
    center: { gf: 0, ga: 0 },
    right: { gf: 0, ga: 0 },
    standard: { gf: 0, ga: 0 },
  };

  let totalFor = 0;
  let totalAgainst = 0;

  for (const m of matches) {
    for (const ev of m.goalEvents) {
      const z: GoalZone = ev.zone && ev.zone in counts ? ev.zone : 'center';
      if (ev.type === 'for') {
        counts[z].gf += 1;
        totalFor += 1;
      } else {
        counts[z].ga += 1;
        totalAgainst += 1;
      }
    }
  }

  const out = {} as Record<GoalZone, ZoneEmpiricalSummary>;
  for (const z of ['left', 'center', 'right', 'standard'] as GoalZone[]) {
    out[z] = {
      zone: z,
      label: labels[z],
      goalsFor: counts[z].gf,
      goalsAgainst: counts[z].ga,
      net: counts[z].gf - counts[z].ga,
      shareForPct: totalFor > 0 ? Math.round((counts[z].gf / totalFor) * 100) : 0,
      shareAgainstPct: totalAgainst > 0 ? Math.round((counts[z].ga / totalAgainst) * 100) : 0,
    };
  }
  return out;
}

/**
 * Divides match duration into 6 tactical minute intervals (e.g. 15-min slices for 90', 10-min for 60')
 * and computes empirical scoring, conceding, and set-piece vulnerability patterns.
 */
export function computeMatchPhaseAnalysis(
  matches: MatchRecord[],
  opponent: OpponentProfile,
  matchDuration = 90
): MatchPhaseAnalysis {
  const safeDur = Math.max(50, Math.min(90, Math.round(matchDuration / 10) * 10 || 90));
  const step = safeDur / 6;

  const buckets: MatchPhaseBucket[] = Array.from({ length: 6 }, (_, idx) => {
    const start = Math.round(idx * step) + 1;
    const end = idx === 5 ? safeDur : Math.round((idx + 1) * step);
    return {
      index: idx,
      label: `${start}–${end}'`,
      minuteStart: start,
      minuteEnd: end,
      goalsFor: 0,
      goalsAgainst: 0,
      net: 0,
    };
  });

  let totalGoalsFor = 0;
  let totalGoalsAgainst = 0;
  let standardGoalsFor = 0;
  let standardGoalsAgainst = 0;

  for (const m of matches) {
    const mDur = m.durationMinutes ?? safeDur;
    for (const ev of m.goalEvents) {
      // Scale goal minute proportionally if a match had a different duration
      const normalizedMin = clamp((ev.minute / Math.max(1, mDur)) * safeDur, 1, safeDur);
      const bucketIdx = clamp(Math.floor((normalizedMin - 0.001) / step), 0, 5);
      if (ev.type === 'for') {
        buckets[bucketIdx].goalsFor += 1;
        totalGoalsFor += 1;
        if (ev.zone === 'standard') standardGoalsFor += 1;
      } else {
        buckets[bucketIdx].goalsAgainst += 1;
        totalGoalsAgainst += 1;
        if (ev.zone === 'standard') standardGoalsAgainst += 1;
      }
    }
  }

  for (const b of buckets) {
    b.net = b.goalsFor - b.goalsAgainst;
  }

  const strongestPhase =
    totalGoalsFor > 0
      ? [...buckets].sort((a, b) => b.net - a.net || b.goalsFor - a.goalsFor)[0]
      : null;

  const mostVulnerablePhase =
    totalGoalsAgainst > 0
      ? [...buckets].sort((a, b) => b.goalsAgainst - a.goalsAgainst || a.net - b.net)[0]
      : null;

  const standardConcededSharePct =
    totalGoalsAgainst > 0 ? Math.round((standardGoalsAgainst / totalGoalsAgainst) * 100) : 0;

  const insights: string[] = [];
  if (matches.length === 0) {
    insights.push(
      'Noch keine Spiele protokolliert – sobald Spielberichte erfasst sind, erscheinen hier eure realen Tor- und Gegentor-Zeitfenster.'
    );
  } else {
    if (mostVulnerablePhase && mostVulnerablePhase.goalsAgainst >= 2) {
      const share = Math.round((mostVulnerablePhase.goalsAgainst / Math.max(1, totalGoalsAgainst)) * 100);
      insights.push(
        `Anfälligste Phase: ${mostVulnerablePhase.label} (${mostVulnerablePhase.goalsAgainst} Gegentore, ${share} % aller Gegentore). Hier Fokus auf Kompaktheit & rechtzeitige Wechsel.`
      );
    }
    if (strongestPhase && strongestPhase.net >= 2) {
      insights.push(
        `Stärkste Phase: ${strongestPhase.label} (${strongestPhase.goalsFor}:${strongestPhase.goalsAgainst} Tore, +${strongestPhase.net} Bilanz).`
      );
    }
    if (opponent.setPieceThreat >= 7 && standardConcededSharePct >= 25) {
      insights.push(
        `Standard-Alarm: ${standardConcededSharePct} % eurer Gegentore fallen nach Standards – und ${opponent.name} hat Standards-Stärke ${opponent.setPieceThreat}/10.`
      );
    } else if (standardGoalsFor >= 2) {
      insights.push(
        `Standard-Waffe: Bereits ${standardGoalsFor} eigene Treffer nach Ecken/Freistößen erzielt.`
      );
    }
  }

  return {
    matchCount: matches.length,
    totalGoalsFor,
    totalGoalsAgainst,
    buckets,
    strongestPhase,
    mostVulnerablePhase,
    standardGoalsFor,
    standardGoalsAgainst,
    standardConcededSharePct,
    insights,
  };
}

/**
 * Computes 4 transparent pro-football structural team indices (0..100) for the active starting lineup.
 */
export function computeTeamTacticalIndices(
  evaluation: LineupEvaluation,
  opponent: OpponentProfile
): TeamTacticalIndex[] {
  const filled = evaluation.slotEvaluations.filter((se) => se.player !== null);
  const avg = (vals: number[], fallback = 5) =>
    vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : fallback;

  // 1. Pressingresistenz (Technique of buildup spine: IV, ZDM, ZM, TW)
  const buildupSpine = filled.filter((se) =>
    ['IV', 'ZDM', 'ZM', 'TW'].includes(se.slot.position)
  );
  const pressResRaw = avg(buildupSpine.map((se) => se.player!.technique), 5.5);
  const pressResScore = clamp(Math.round(pressResRaw * 10), 10, 100);
  const pressReq = opponent.pressingHeight * 10;

  // 2. Restverteidigung (Pace + Defense of backline + holding midfielder)
  const restDefGroup = filled.filter((se) =>
    ['IV', 'LV', 'RV', 'ZDM'].includes(se.slot.position)
  );
  const restDefRaw = avg(
    restDefGroup.map((se) => se.player!.pace * 0.45 + se.player!.defense * 0.55),
    5.5
  );
  const restDefScore = clamp(Math.round(restDefRaw * 10), 10, 100);
  const counterReq = opponent.counterThreat * 10;

  // 3. Tiefen- & Flügeltempo (Pace + Technique of attacking front)
  const attGroup = filled.filter((se) =>
    ['LA', 'RA', 'ST', 'ZOM'].includes(se.slot.position)
  );
  const attPaceRaw = avg(
    attGroup.map((se) => se.player!.pace * 0.6 + se.player!.technique * 0.4),
    5.5
  );
  const attPaceScore = clamp(Math.round(attPaceRaw * 10), 10, 100);

  // 4. Zweikampf-Stabilität (Overall defensive solidity of outfield XI)
  const outfield = filled.filter((se) => se.slot.position !== 'TW');
  const duelRaw = avg(outfield.map((se) => se.player!.defense), 5.5);
  const duelScore = clamp(Math.round(duelRaw * 10), 10, 100);

  const classify = (score: number, threshold: number): 'stark' | 'solide' | 'kritisch' => {
    if (score >= Math.max(72, threshold + 5)) return 'stark';
    if (score >= Math.max(58, threshold - 8)) return 'solide';
    return 'kritisch';
  };

  return [
    {
      id: 'pressResistance',
      label: 'Pressingresistenz (Aufbau)',
      score: pressResScore,
      benchmarkLabel: `Gegner-Pressing ${opponent.pressingHeight}/10`,
      detail:
        pressResScore >= pressReq
          ? 'Aufbauachse (IV/ZDM/ZM) technisch sicher genug für flaches Herausspielen.'
          : 'Unter hohem Anlaufen lieber direkter verlagern oder spielstarken 6er/8er bringen.',
      status: classify(pressResScore, pressReq),
    },
    {
      id: 'restDefense',
      label: 'Restverteidigung (Konterschutz)',
      score: restDefScore,
      benchmarkLabel: `Gegner-Konter ${opponent.counterThreat}/10`,
      detail:
        restDefScore >= counterReq
          ? 'Abwehr & 6er haben genug Tempo und Zweikampf gegen schnelle Umschaltmomente.'
          : 'Außenverteidiger asymmetrisch absichern – ein AV bleibt bei Ballbesitz tiefer.',
      status: classify(restDefScore, counterReq),
    },
    {
      id: 'attackPace',
      label: 'Tiefen- & Umschalt-Tempo',
      score: attPaceScore,
      benchmarkLabel: `Gegner-Linie ${opponent.pressingHeight >= 7 ? 'hoch' : 'mittel/tief'}`,
      detail:
        opponent.pressingHeight >= 7 && attPaceScore >= 72
          ? 'Starkes Tempo vorne: Steckpässe hinter die hoch stehende Gegnerkette suchen.'
          : attPaceScore >= 70
            ? 'Hohe Dynamik für 1-gegen-1 auf den Flügeln und Konter.'
            : 'Vorne eher über Kombinationen und kluges Festmachen statt reine Tiefenläufe spielen.',
      status: classify(attPaceScore, 68),
    },
    {
      id: 'duelStability',
      label: 'Zweikampf- & Block-Stabilität',
      score: duelScore,
      benchmarkLabel: `Gegner-Aufbau ${opponent.buildupStrength}/10`,
      detail:
        duelScore >= opponent.buildupStrength * 9
          ? 'Kompakte Zweikampfhärte über alle Mannschaftsteile hinweg.'
          : 'Im Mittelfeld kompakt verschieben, um isolierte 1v1-Situationen zu vermeiden.',
      status: classify(duelScore, opponent.buildupStrength * 9),
    },
  ];
}

/**
 * Computes net tactical balance per corridor (Left / Center / Right) comparing our zone strength vs opponent threat.
 */
export function getCorridorVerdict(
  zone: FieldZone,
  evaluation: LineupEvaluation,
  opponent: OpponentProfile
): {
  netDefenseDelta: number;
  status: 'vorteil' | 'ausgeglichen' | 'risiko';
  headline: string;
} {
  const zm = evaluation.zoneMetrics[zone];
  const netDefenseDelta = zm.defenseRating - zm.opponentThreat;
  if (netDefenseDelta <= -8) {
    return {
      netDefenseDelta,
      status: 'risiko',
      headline: `${opponent.name} macht hier Druck (${zm.opponentThreat} vs. ${zm.defenseRating} Def) – doppeln oder defensiver besetzen.`,
    };
  }
  if (zm.offenseRating >= 78 && netDefenseDelta >= 4) {
    return {
      netDefenseDelta,
      status: 'vorteil',
      headline: `Unser klarer Angriffs-Hebel (${zm.offenseRating} Off · +${netDefenseDelta} Def-Reserve).`,
    };
  }
  return {
    netDefenseDelta,
    status: 'ausgeglichen',
    headline: `Ausgeglichener Korridor (${zm.offenseRating} Off · ${zm.defenseRating} Def vs. ${zm.opponentThreat} Druck).`,
  };
}
