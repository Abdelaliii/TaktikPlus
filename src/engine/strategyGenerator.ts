import {
  AgeGroup,
  FieldZone,
  FormationId,
  LineupEvaluation,
  LineupMap,
  MatchStrategyReport,
  OpponentLeagueBriefing,
  OpponentProfile,
  Player,
  PositionSplitStat,
  StrategyLever,
  SubstitutionScenario,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import { FORMATIONS, POSITION_LABELS } from './formations';
import { getAgeGroupConfig } from './ageGroups';
import { evaluateLineup } from './matchupEngine';

const ZONE_NAME_NOM: Record<FieldZone, string> = {
  left: 'Linker Flügel',
  center: 'Zentrum',
  right: 'Rechter Flügel',
};

const ZONE_ATTACK_PHRASE: Record<FieldZone, string> = {
  left: 'über den linken Flügel',
  center: 'durch das Zentrum',
  right: 'über den rechten Flügel',
};

const OPPONENT_SIDE_TO_OUR_DEFENSE: Record<OpponentProfile['strongSide'], FieldZone> = {
  links: 'right',
  rechts: 'left',
  ausgeglichen: 'center',
};

/**
 * Simulates bench-player substitutions to surface concrete, mathematically backed
 * in-game triggers ("Bei Rückstand", "Bei Führung", "Belastung").
 */
export function generateSubstitutionScenarios(
  formationId: FormationId,
  lineup: LineupMap,
  currentEval: LineupEvaluation,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile
): SubstitutionScenario[] {
  const onPitchIds = new Set(Object.values(lineup));
  const fitBench = players.filter(
    (p) => !p.archived && !onPitchIds.has(p.id) && p.status === 'fit' && !p.primaryPositions.includes('TW')
  );
  const slots = FORMATIONS[formationId].slots.filter((s) => s.position !== 'TW');
  const playerMap = new Map(players.map((p) => [p.id, p]));

  const scenarios: SubstitutionScenario[] = [];

  if (fitBench.length === 0) return scenarios;

  // 1. Chasing a goal ("Bei Rückstand ab 60. Min.") -> maximize xGF delta
  let bestOffSub: SubstitutionScenario | null = null;
  let bestOffGain = -Infinity;

  // 2. Protecting a lead ("Bei Führung ab 70. Min.") -> minimize xGA delta (most negative deltaXGA)
  let bestDefSub: SubstitutionScenario | null = null;
  let bestDefGain = -Infinity;

  for (const benchPlayer of fitBench) {
    // Only test realistic target slots (primary position or matching tactical line)
    for (const slot of slots) {
      const currentPid = lineup[slot.slotId];
      if (!currentPid) continue;
      const outPlayer = playerMap.get(currentPid);
      if (!outPlayer) continue;

      const isNatural = benchPlayer.primaryPositions.includes(slot.position);
      if (!isNatural && benchPlayer.pace < 7 && benchPlayer.defense < 7) continue;

      const testLineup: LineupMap = { ...lineup, [slot.slotId]: benchPlayer.id };
      const testEval = evaluateLineup(
        formationId,
        testLineup,
        players,
        splits,
        synergies,
        baseline,
        opponent
      );

      const dXG = Math.round((testEval.expectedGoalsFor - currentEval.expectedGoalsFor) * 100) / 100;
      const dXGA =
        Math.round((testEval.expectedGoalsAgainst - currentEval.expectedGoalsAgainst) * 100) / 100;

      const dur = baseline.matchDuration ?? 90;
      const offMin = Math.round(dur * 0.66);
      const defMin = Math.round(dur * 0.78);

      const benchSplit = splits.get(`${benchPlayer.id}::${slot.position}`);
      const offScore = dXG * 1.4 + (benchPlayer.pace >= 8 ? 0.12 : 0) + (isNatural ? 0.08 : 0);

      if (offScore > bestOffGain && (slot.line === 'att' || slot.line === 'mid')) {
        bestOffGain = offScore;
        const histNote = benchSplit
          ? `Historisch ${benchSplit.rawGF90.toFixed(2).replace('.', ',')} Tore/${dur} auf ${slot.position} (${benchSplit.minutes} Min., Konfidenz: ${benchSplit.confidence}).`
          : `Frisches Tempo (${benchPlayer.pace}/10) und Spielaufbau (${benchPlayer.technique}/10) gegen müde Gegenspieler.`;
        bestOffSub = {
          trigger: `Bei Rückstand oder Remis ab ${offMin}. Min.`,
          situation: 'Rückstand',
          playerOutId: outPlayer.id,
          playerOutName: outPlayer.name,
          playerInId: benchPlayer.id,
          playerInName: benchPlayer.name,
          targetPosition: slot.position,
          deltaXG: dXG,
          deltaXGA: dXGA,
          rationale: `${benchPlayer.name} für ${outPlayer.name} auf ${slot.label}: ${histNote}`,
        };
      }

      const defScore = -dXGA * 1.5 + (benchPlayer.defense >= 7 ? 0.12 : 0) + (isNatural ? 0.08 : 0);
      if (
        defScore > bestDefGain &&
        (slot.line === 'def' || slot.position === 'ZDM' || slot.position === 'ZM')
      ) {
        bestDefGain = defScore;
        const histNote = benchSplit
          ? `Historisch ${benchSplit.rawGA90.toFixed(2).replace('.', ',')} Gegentore/${dur} auf ${slot.position} (${benchSplit.minutes} Min.).`
          : `Zweikampfstärke (${benchPlayer.defense}/10) stabilisiert die Restverteidigung in der Schlussphase.`;
        bestDefSub = {
          trigger: `Bei Führung ab ${defMin}. Min. absichern`,
          situation: 'Führung',
          playerOutId: outPlayer.id,
          playerOutName: outPlayer.name,
          playerInId: benchPlayer.id,
          playerInName: benchPlayer.name,
          targetPosition: slot.position,
          deltaXG: dXG,
          deltaXGA: dXGA,
          rationale: `${benchPlayer.name} für ${outPlayer.name} auf ${slot.label}: ${histNote}`,
        };
      }
    }
  }

  if (bestOffSub) scenarios.push(bestOffSub);
  if (bestDefSub && bestDefSub.playerInId !== bestOffSub?.playerInId) {
    scenarios.push(bestDefSub);
  }

  // 3. Check if any starter is 'angeschlagen' -> dedicated workload management sub
  const injuredStarterSlot = currentEval.slotEvaluations.find(
    (se) => se.player?.status === 'angeschlagen'
  );
  if (injuredStarterSlot && injuredStarterSlot.player) {
    const pos = injuredStarterSlot.slot.position;
    const replacement =
      fitBench.find((b) => b.primaryPositions.includes(pos)) ?? fitBench[0];
    if (replacement) {
      const testLineup: LineupMap = {
        ...lineup,
        [injuredStarterSlot.slot.slotId]: replacement.id,
      };
      const testEval = evaluateLineup(
        formationId,
        testLineup,
        players,
        splits,
        synergies,
        baseline,
        opponent
      );
      scenarios.push({
        trigger: `Belastungssteuerung ab 55.–65. Min. (${injuredStarterSlot.player.name} angeschlagen)`,
        situation: 'Belastung',
        playerOutId: injuredStarterSlot.player.id,
        playerOutName: injuredStarterSlot.player.name,
        playerInId: replacement.id,
        playerInName: replacement.name,
        targetPosition: pos,
        deltaXG:
          Math.round((testEval.expectedGoalsFor - currentEval.expectedGoalsFor) * 100) / 100,
        deltaXGA:
          Math.round((testEval.expectedGoalsAgainst - currentEval.expectedGoalsAgainst) * 100) /
          100,
        rationale: `Geplanter Frische-Wechsel auf ${POSITION_LABELS[pos]}, um Verletzungsrisiko zu vermeiden.`,
      });
    }
  }

  return scenarios;
}

/**
 * Generates the complete, structured Matchplan / Strategy Report.
 */
export function generateMatchStrategyReport(
  clubName: string,
  formationId: FormationId,
  lineup: LineupMap,
  evaluation: LineupEvaluation,
  players: Player[],
  splits: Map<string, PositionSplitStat>,
  synergies: SynergyPair[],
  baseline: TeamBaseline,
  opponent: OpponentProfile,
  ageGroup?: AgeGroup,
  leagueBriefing?: OpponentLeagueBriefing | null
): MatchStrategyReport {
  const formationDef = FORMATIONS[formationId];

  // Determine strongest offensive corridor
  const zones: FieldZone[] = ['left', 'center', 'right'];
  const primaryCorridor = [...zones].sort(
    (a, b) => evaluation.zoneMetrics[b].offenseRating - evaluation.zoneMetrics[a].offenseRating
  )[0];

  const criticalCorridor = OPPONENT_SIDE_TO_OUR_DEFENSE[opponent.strongSide];

  // Top 3 statistical levers (offense, defense, synergy)
  const levers: StrategyLever[] = [];

  const bestOffSlot = [...evaluation.slotEvaluations]
    .filter(
      (se) =>
        (se.slot.line === 'att' || se.slot.line === 'mid') &&
        se.evaluation?.split &&
        se.evaluation.split.offImpact > 0.08
    )
    .sort((a, b) => b.evaluation!.split!.offImpact - a.evaluation!.split!.offImpact)[0];

  if (bestOffSlot && bestOffSlot.player && bestOffSlot.evaluation?.split) {
    const sp = bestOffSlot.evaluation.split;
    levers.push({
      title: `Offensiv-Hebel: ${bestOffSlot.player.name} auf ${bestOffSlot.slot.position}`,
      metric: `+${sp.offImpact.toFixed(2).replace('.', ',')} Tore/90 (geglättet)`,
      detail: `In ${sp.matches} Spielen (${sp.minutes} Min.) auf ${bestOffSlot.slot.position} erzielte das Team ${sp.rawGF90.toFixed(2).replace('.', ',')} Tore/90 statt ${baseline.goalsForPer90.toFixed(2).replace('.', ',')} im Team-Schnitt.`,
      confidence: sp.confidence,
      category: 'offense',
    });
  }

  const bestDefSlot = [...evaluation.slotEvaluations]
    .filter(
      (se) =>
        se.player?.id !== bestOffSlot?.player?.id &&
        (se.slot.line === 'def' || se.slot.position === 'ZDM' || se.slot.line === 'gk') &&
        se.evaluation?.split &&
        se.evaluation.split.defImpact > 0.08
    )
    .sort((a, b) => b.evaluation!.split!.defImpact - a.evaluation!.split!.defImpact)[0];

  if (bestDefSlot && bestDefSlot.player && bestDefSlot.evaluation?.split) {
    const sp = bestDefSlot.evaluation.split;
    const pct = Math.abs(Math.round(sp.rawDefPctDelta));
    levers.push({
      title: `Defensiv-Anker: ${bestDefSlot.player.name} als ${bestDefSlot.slot.position}`,
      metric: pct >= 5 ? `-${pct} % Gegentore` : `-${sp.defImpact.toFixed(2).replace('.', ',')} GA/90`,
      detail: `Mit ${bestDefSlot.player.name} auf ${bestDefSlot.slot.position} (${sp.minutes} Min.) kassiert die Mannschaft nur ${sp.rawGA90.toFixed(2).replace('.', ',')} Gegentore/90 ggü. ${baseline.goalsAgainstPer90.toFixed(2).replace('.', ',')} im Schnitt.`,
      confidence: sp.confidence,
      category: 'defense',
    });
  }

  const topSyn = evaluation.activeSynergies[0];
  if (topSyn) {
    levers.push({
      title: `Synergie (${topSyn.label}): ${topSyn.playerAName} & ${topSyn.playerBName}`,
      metric: `+${topSyn.netDeltaPer90.toFixed(2).replace('.', ',')} Tordifferenz/90`,
      detail: `In ${topSyn.sharedMinutes} gemeinsamen Minuten (${topSyn.sharedMatches} Spiele) lag das Team bei ${topSyn.gfPer90.toFixed(2).replace('.', ',')} zu ${topSyn.gaPer90.toFixed(2).replace('.', ',')} Toren pro 90 Min.`,
      confidence: topSyn.confidence,
      category: 'synergy',
    });
  }

  // Fill up to 3 levers with top matchup advantage if fewer than 3 empirical levers exist
  if (levers.length < 3) {
    const extraSlot = [...evaluation.slotEvaluations]
      .filter((se) => se.player && se.slot.position !== 'TW')
      .sort((a, b) => b.opponentAdjustedScore - a.opponentAdjustedScore)
      .find(
        (se) =>
          !levers.some((l) => l.title.includes(se.player!.name))
      );
    if (extraSlot && extraSlot.player) {
      levers.push({
        title: `Matchup-Vorteil: ${extraSlot.player.name} (${extraSlot.slot.label})`,
        metric: `${extraSlot.opponentAdjustedScore.toFixed(0)}/100 Matchup-Wert`,
        detail: extraSlot.matchupAdvantage ?? extraSlot.evaluation?.explanation ?? 'Starke Passung zum Gegnerprofil.',
        confidence: extraSlot.evaluation?.confidence ?? 'niedrig',
        category: 'offense',
      });
    }
  }

  // Build offensive focus bullets
  const offBullets: string[] = [
    `Primärer Angriffskorridor: ${ZONE_NAME_NOM[primaryCorridor]} (Offensiv-Rating ${evaluation.zoneMetrics[primaryCorridor].offenseRating}/100).`,
  ];
  if (opponent.pressingHeight >= 7) {
    offBullets.push(
      `Gegen ${opponent.name}s hohes Pressing (${opponent.pressingHeight}/10) erste Linie mit flachem Diagonalball überspielen und Tiefe hinter der Abwehr mit schnellen Spitzen attackieren.`
    );
  } else if (opponent.pressingHeight <= 4) {
    offBullets.push(
      `Gegen den tiefen Block (${opponent.pressingHeight}/10) geduldig verlagern, Halbräume überdrehen und Durchbrüche ${ZONE_ATTACK_PHRASE[primaryCorridor]} erzwingen.`
    );
  }
  if (bestOffSlot?.player) {
    offBullets.push(
      `Schlüsselspieler gezielt isolieren: ${bestOffSlot.player.name} (${bestOffSlot.slot.label}) bringt den höchsten empirischen Tor-Impact ins Spiel.`
    );
  }
  if (opponent.strongSide !== 'ausgeglichen') {
    const weakAttackFlank = opponent.strongSide === 'links' ? 'rechten' : 'linken';
    offBullets.push(
      `Umschaltchance: Wenn ${opponent.name} ihre starke ${opponent.strongSide === 'links' ? 'linke' : 'rechte'} Seite überlädt, sofort auf unseren ${weakAttackFlank} Flügel verlagern.`
    );
  }

  // Build defensive focus bullets
  const defBullets: string[] = [];
  if (opponent.strongSide === 'links') {
    const rvPlayer = evaluation.slotEvaluations.find((s) => s.slot.position === 'RV')?.player;
    defBullets.push(
      `Hauptgefahr: ${opponent.name} greift bevorzugt über links an (Flügelfokus ${opponent.wingFocus}/10) – unsere rechte Seite (${rvPlayer ? rvPlayer.name : 'RV'} + rechter IV/ZM) konsequent doppeln.`
    );
  } else if (opponent.strongSide === 'rechts') {
    const lvPlayer = evaluation.slotEvaluations.find((s) => s.slot.position === 'LV')?.player;
    defBullets.push(
      `Hauptgefahr: ${opponent.name} fokussiert die rechte Angriffsseite – unsere linke Defensivseite (${lvPlayer ? lvPlayer.name : 'LV'} + linker IV/ZM) kompakt absichern.`
    );
  } else {
    defBullets.push(
      `Ausgeglichene Angriffsverteilung bei ${opponent.name} – Zentrum kompakt halten und Gegner nach außen lenken.`
    );
  }

  if (opponent.counterThreat >= 7) {
    defBullets.push(
      `Kontersicherung (Gefahr ${opponent.counterThreat}/10): Bei eigenem Ballbesitz mindestens drei Spieler (2 IV + ZDM) klar in der Restverteidigung staffeln.`
    );
  }
  if (opponent.setPieceThreat >= 7) {
    defBullets.push(
      `Standards (Gefahr ${opponent.setPieceThreat}/10): Unnötige Fouls in Halbfeld-Zonen vermeiden; kopfballstarke Verteidiger im Fünfmeterraum zuteilen.`
    );
  }
  if (evaluation.warnings.length > 0) {
    defBullets.push(`Achtung laut Aufstellungs-Check: ${evaluation.warnings[0]}`);
  }

  const leagueSuffix =
    leagueBriefing?.standing
      ? ` Liga-Kontext: Platz ${leagueBriefing.standing.rank} (Elo ${leagueBriefing.standing.eloRating}, Offensiv-Index ${leagueBriefing.standing.attackIndex.toFixed(2).replace('.', ',')}, Defensiv-Index ${leagueBriefing.standing.defenseIndex.toFixed(2).replace('.', ',')}).`
      : '';
  const formationRationale = `Das ${formationDef.name} (${formationDef.summary}) erreicht gegen ${opponent.name} einen Matchup-Wert von ${evaluation.matchupFitScore}/100 bei erwarteten ${evaluation.expectedGoalsFor.toFixed(2).replace('.', ',')} : ${evaluation.expectedGoalsAgainst.toFixed(2).replace('.', ',')} Toren (Siegchance ${evaluation.winProb} %, Risiko-Profil: ${evaluation.riskRewardProfile}).${leagueSuffix}`;

  const substitutions = generateSubstitutionScenarios(
    formationId,
    lineup,
    evaluation,
    players,
    splits,
    synergies,
    baseline,
    opponent
  );

  return {
    generatedAt: new Date().toISOString(),
    clubName,
    ageGroup,
    opponent,
    formation: formationId,
    evaluation,
    formationRationale,
    offensiveFocus: {
      primaryCorridor,
      headline: `Angriffsschwerpunkt ${ZONE_ATTACK_PHRASE[primaryCorridor]}`,
      bullets: offBullets,
    },
    defensiveFocus: {
      criticalCorridor,
      headline:
        opponent.strongSide === 'ausgeglichen'
          ? 'Zentrum verdichten und Umschaltwege schließen'
          : `Absicherung auf unserer ${criticalCorridor === 'right' ? 'rechten' : 'linken'} Defensivseite`,
      bullets: defBullets,
    },
    topLevers: levers,
    substitutions,
    leagueBriefing: leagueBriefing ?? null,
  };
}

/**
 * Exports a MatchStrategyReport to clean Markdown for clipboard/file sharing.
 */
export function formatStrategyAsMarkdown(report: MatchStrategyReport): string {
  const { opponent, evaluation } = report;
  const ageCfg = getAgeGroupConfig(report.ageGroup);
  const leagueSection =
    report.leagueBriefing && report.leagueBriefing.tacticalSignals.length > 0
      ? [
          ``,
          `## 7. Liga- & Quervergleichs-Kontext`,
          ...report.leagueBriefing.tacticalSignals.map((s) => `- ${s}`),
        ]
      : [];
  const lines: string[] = [
    `# Matchplan: ${report.clubName} vs. ${opponent.name}`,
    ``,
    `- **Altersklasse:** ${ageCfg.label} · ${ageCfg.defaultFormat} · ${ageCfg.coachingFocus}`,
    `- **Formation:** ${report.formation}`,
    `- **Prognose (statistisch):** ${evaluation.expectedGoalsFor.toFixed(2).replace('.', ',')} xG : ${evaluation.expectedGoalsAgainst.toFixed(2).replace('.', ',')} xGA`,
    `- **Wahrscheinlichkeiten:** Sieg ${evaluation.winProb} % · Remis ${evaluation.drawProb} % · Niederlage ${evaluation.lossProb} %`,
    `- **Matchup-Passung:** ${evaluation.matchupFitScore}/100 (${evaluation.riskRewardProfile})`,
    ``,
    `## 1. Formations-Begründung`,
    report.formationRationale,
    ``,
    `## 2. Startelf & Empirische Begründung`,
    `| Position | Spieler | Score | Konfidenz | Begründung |`,
    `| :--- | :--- | :---: | :---: | :--- |`,
    ...evaluation.slotEvaluations.map((se) => {
      const name = se.player ? `#${se.player.number} ${se.player.name}` : 'Unbesetzt';
      const score = `${se.opponentAdjustedScore.toFixed(0)}/100`;
      const conf = se.evaluation?.confidence ?? 'niedrig';
      const note = se.evaluation?.explanation ?? '-';
      return `| ${se.slot.label} | ${name} | ${score} | ${conf} | ${note} |`;
    }),
    ``,
    `## 3. Offensiv-Fokus — ${report.offensiveFocus.headline}`,
    ...report.offensiveFocus.bullets.map((b) => `- ${b}`),
    ``,
    `## 4. Defensiv-Fokus & Absicherung — ${report.defensiveFocus.headline}`,
    ...report.defensiveFocus.bullets.map((b) => `- ${b}`),
    ``,
    `## 5. Top-Statistik-Hebel`,
    ...report.topLevers.map(
      (l, i) => `${i + 1}. **${l.title}** (${l.metric}, Konfidenz: ${l.confidence}) — ${l.detail}`
    ),
    ``,
    `## 6. Wechsel-Szenarien`,
    ...report.substitutions.map(
      (s) =>
        `- **${s.trigger}:** ${s.playerInName} für ${s.playerOutName} (${s.targetPosition}) | Effekt: ${s.deltaXG >= 0 ? '+' : ''}${s.deltaXG.toFixed(2).replace('.', ',')} xG, ${s.deltaXGA >= 0 ? '+' : ''}${s.deltaXGA.toFixed(2).replace('.', ',')} xGA — ${s.rationale}`
    ),
    ...leagueSection,
  ];

  return lines.join('\n');
}
