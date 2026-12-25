import {
  CombinedPositionEvaluation,
  ConfidenceLevel,
  MatchRecord,
  Player,
  PositionCode,
  PositionSplitStat,
  RatingHistoryEntry,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import { ALL_POSITIONS, POSITION_LABELS, POSITION_LINE, POSITION_ZONE } from './formations';

export interface StatsOptions {
  matchDuration?: number;
  recencyWeighting?: boolean;
}

/**
 * Bayesian shrinkage prior strength in minutes (equivalent to 3 full matches = 270 min at 90m).
 * Scales cleanly with shorter youth match durations (e.g. 3 * 60 = 180 min).
 */
export const BAYESIAN_PRIOR_MINUTES = 270;

/**
 * Half-weight point for blending empirical posterior score with base attribute prior.
 * At 225 minutes (2.5 matches at 90m), empirical impact carries 50% weight.
 */
export const EMPIRICAL_HALF_WEIGHT_MINUTES = 225;

/**
 * Role-specific attribute weights for base-fit prior calculation.
 * Each tuple sums to 1.0: [pace, technique, defense]
 */
export const POSITION_ATTRIBUTE_WEIGHTS: Record<PositionCode, [number, number, number]> = {
  TW: [0.1, 0.25, 0.65],
  LV: [0.4, 0.25, 0.35],
  IV: [0.15, 0.25, 0.6],
  RV: [0.4, 0.25, 0.35],
  ZDM: [0.15, 0.4, 0.45],
  ZM: [0.25, 0.55, 0.2],
  ZOM: [0.25, 0.6, 0.15],
  LA: [0.5, 0.35, 0.15],
  RA: [0.5, 0.35, 0.15],
  ST: [0.4, 0.4, 0.2],
};

/**
 * Offense vs Defense emphasis by position when turning empirical GF/GA impacts
 * into a 0–100 empirical position score. [offenseWeight, defenseWeight]
 */
export const POSITION_IMPACT_BALANCE: Record<PositionCode, [number, number]> = {
  TW: [0.05, 0.95],
  IV: [0.15, 0.85],
  LV: [0.4, 0.6],
  RV: [0.4, 0.6],
  ZDM: [0.3, 0.7],
  ZM: [0.55, 0.45],
  ZOM: [0.75, 0.25],
  LA: [0.8, 0.2],
  RA: [0.8, 0.2],
  ST: [0.85, 0.15],
};

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function deriveSeasonFromDate(dateIso: string): string {
  const m = dateIso.match(/^(\d{4})-(\d{2})/);
  if (!m) return '2026/27';
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month >= 7) {
    return `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
  }
  return `${year - 1}/${String(year % 100).padStart(2, '0')}`;
}

export function getAvailableSeasons(matches: MatchRecord[]): string[] {
  const set = new Set<string>();
  for (const m of matches) {
    set.add(m.season?.trim() || deriveSeasonFromDate(m.date));
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function filterMatchesBySeason(matches: MatchRecord[], activeSeason?: string): MatchRecord[] {
  if (!activeSeason || activeSeason === 'alle') return matches;
  return matches.filter((m) => (m.season?.trim() || deriveSeasonFromDate(m.date)) === activeSeason);
}

/**
 * Computes normalized recency weights (mean ~ 1.0) so newer matches carry stronger weight
 * when `enabled === true` (exponential decay factor 0.84 per match older).
 */
export function computeRecencyWeights(
  matches: MatchRecord[],
  enabled = false
): Map<string, number> {
  const weights = new Map<string, number>();
  if (matches.length === 0) return weights;
  if (!enabled || matches.length === 1) {
    for (const m of matches) weights.set(m.id, 1);
    return weights;
  }

  const sorted = [...matches].sort((a, b) => a.date.localeCompare(b.date));
  const decay = 0.84;
  const raw: Array<{ id: string; w: number }> = sorted.map((m, idx) => ({
    id: m.id,
    w: Math.pow(decay, sorted.length - 1 - idx),
  }));
  const mean = raw.reduce((s, r) => s + r.w, 0) / raw.length;
  for (const r of raw) {
    weights.set(r.id, r.w / mean);
  }
  return weights;
}

export function getConfidenceLevel(minutes: number, matchDuration = 90): ConfidenceLevel {
  const scale = matchDuration / 90;
  if (minutes >= 315 * scale) return 'hoch';
  if (minutes >= 135 * scale) return 'mittel';
  return 'niedrig';
}

export function getEmpiricalWeight(minutes: number, matchDuration = 90): number {
  if (minutes <= 0) return 0;
  const halfPoint = EMPIRICAL_HALF_WEIGHT_MINUTES * (matchDuration / 90);
  return minutes / (minutes + halfPoint);
}

/**
 * Records a compact daily snapshot whenever a coach updates pace, technique, or defense.
 */
export function recordPlayerRatingHistory(
  player: Player,
  nextPatch: Partial<Pick<Player, 'pace' | 'technique' | 'defense'>>,
  todayIso = new Date().toISOString().slice(0, 10)
): RatingHistoryEntry[] {
  const pace = nextPatch.pace ?? player.pace;
  const technique = nextPatch.technique ?? player.technique;
  const defense = nextPatch.defense ?? player.defense;

  const existing = Array.isArray(player.ratingHistory) ? [...player.ratingHistory] : [];
  if (existing.length === 0) {
    // Capture baseline prior to first edit so trend delta is immediately visible
    const prevDate = new Date(Date.now() - 86400_000 * 7).toISOString().slice(0, 10);
    existing.push({
      date: prevDate === todayIso ? 'Start' : prevDate,
      pace: player.pace,
      technique: player.technique,
      defense: player.defense,
    });
  }

  const last = existing[existing.length - 1];
  if (last && last.date === todayIso) {
    existing[existing.length - 1] = { date: todayIso, pace, technique, defense };
  } else {
    existing.push({ date: todayIso, pace, technique, defense });
  }

  return existing.slice(-24);
}

/**
 * Computes overall team baseline (GF/match, GA/match) and per-position baselines across logged matches.
 */
export function computeTeamBaseline(
  matches: MatchRecord[],
  options: StatsOptions = {}
): TeamBaseline {
  const matchDuration = options.matchDuration ?? 90;
  const weights = computeRecencyWeights(matches, Boolean(options.recencyWeighting));
  const totalMatches = matches.length;
  let totalMinutes = 0;
  let weightedMinutes = 0;
  let weightedGF = 0;
  let weightedGA = 0;

  const posAccum: Record<PositionCode, { minutes: number; wMinutes: number; gf: number; ga: number }> = {} as Record<
    PositionCode,
    { minutes: number; wMinutes: number; gf: number; ga: number }
  >;
  for (const pos of ALL_POSITIONS) {
    posAccum[pos] = { minutes: 0, wMinutes: 0, gf: 0, ga: 0 };
  }

  for (const match of matches) {
    const dur = match.durationMinutes ?? matchDuration;
    const w = weights.get(match.id) ?? 1;
    totalMinutes += dur;
    weightedMinutes += dur * w;
    weightedGF += match.goalsFor * w;
    weightedGA += match.goalsAgainst * w;

    for (const stint of match.stints) {
      const mins = Math.max(0, stint.minuteEnd - stint.minuteStart);
      if (mins === 0) continue;

      let gf = 0;
      let ga = 0;
      for (const ev of match.goalEvents) {
        if (ev.minute > stint.minuteStart && ev.minute <= stint.minuteEnd) {
          if (ev.type === 'for') gf += 1;
          else ga += 1;
        }
      }

      const acc = posAccum[stint.position];
      acc.minutes += mins;
      acc.wMinutes += mins * w;
      acc.gf += gf * w;
      acc.ga += ga * w;
    }
  }

  const teamGFPerMatch = weightedMinutes > 0 ? (weightedGF / weightedMinutes) * matchDuration : 1.45;
  const teamGAPerMatch = weightedMinutes > 0 ? (weightedGA / weightedMinutes) * matchDuration : 1.25;

  const positionBaselines = {} as TeamBaseline['positionBaselines'];
  for (const pos of ALL_POSITIONS) {
    const acc = posAccum[pos];
    positionBaselines[pos] = {
      minutes: acc.minutes,
      gfPer90: acc.wMinutes > 0 ? (acc.gf / acc.wMinutes) * matchDuration : teamGFPerMatch,
      gaPer90: acc.wMinutes > 0 ? (acc.ga / acc.wMinutes) * matchDuration : teamGAPerMatch,
    };
  }

  return {
    totalMatches,
    totalMinutes,
    matchDuration,
    goalsForPer90: teamGFPerMatch,
    goalsAgainstPer90: teamGAPerMatch,
    positionBaselines,
  };
}

/**
 * Computes empirical On/Off position splits with Bayesian shrinkage for all (player, position) pairs
 * that have recorded minutes in historical matches.
 */
export function computePositionSplits(
  matches: MatchRecord[],
  baseline: TeamBaseline,
  options: StatsOptions = {}
): Map<string, PositionSplitStat> {
  const matchDuration = options.matchDuration ?? baseline.matchDuration ?? 90;
  const priorMinutes = BAYESIAN_PRIOR_MINUTES * (matchDuration / 90);
  const weights = computeRecencyWeights(matches, Boolean(options.recencyWeighting));

  // Key: `${playerId}::${position}`
  const agg = new Map<
    string,
    {
      playerId: string;
      position: PositionCode;
      minutes: number;
      wMinutes: number;
      matchIds: Set<string>;
      gfOn: number;
      gaOn: number;
      wGfOn: number;
      wGaOn: number;
    }
  >();

  // Track totals per position across all players so we can compute exact OFF stats
  const posTotal = new Map<PositionCode, { minutes: number; wMinutes: number; wGf: number; wGa: number }>();
  for (const pos of ALL_POSITIONS) {
    posTotal.set(pos, { minutes: 0, wMinutes: 0, wGf: 0, wGa: 0 });
  }

  for (const match of matches) {
    const w = weights.get(match.id) ?? 1;
    for (const stint of match.stints) {
      const mins = Math.max(0, stint.minuteEnd - stint.minuteStart);
      if (mins === 0) continue;

      let gf = 0;
      let ga = 0;
      for (const ev of match.goalEvents) {
        if (ev.minute > stint.minuteStart && ev.minute <= stint.minuteEnd) {
          if (ev.type === 'for') gf += 1;
          else ga += 1;
        }
      }

      const key = `${stint.playerId}::${stint.position}`;
      let entry = agg.get(key);
      if (!entry) {
        entry = {
          playerId: stint.playerId,
          position: stint.position,
          minutes: 0,
          wMinutes: 0,
          matchIds: new Set<string>(),
          gfOn: 0,
          gaOn: 0,
          wGfOn: 0,
          wGaOn: 0,
        };
        agg.set(key, entry);
      }
      entry.minutes += mins;
      entry.wMinutes += mins * w;
      entry.matchIds.add(match.id);
      entry.gfOn += gf;
      entry.gaOn += ga;
      entry.wGfOn += gf * w;
      entry.wGaOn += ga * w;

      const pt = posTotal.get(stint.position)!;
      pt.minutes += mins;
      pt.wMinutes += mins * w;
      pt.wGf += gf * w;
      pt.wGa += ga * w;
    }
  }

  const results = new Map<string, PositionSplitStat>();

  for (const [key, entry] of agg.entries()) {
    const denom = entry.wMinutes > 0 ? entry.wMinutes : entry.minutes;
    const rawGF90 = (entry.wGfOn / denom) * matchDuration;
    const rawGA90 = (entry.wGaOn / denom) * matchDuration;

    const pt = posTotal.get(entry.position)!;
    const offMinutes = Math.max(0, pt.minutes - entry.minutes);
    const offWMinutes = Math.max(0, pt.wMinutes - entry.wMinutes);
    const offGF = Math.max(0, pt.wGf - entry.wGfOn);
    const offGA = Math.max(0, pt.wGa - entry.wGaOn);

    const minOffThreshold = matchDuration * 0.5;
    const offGF90 = offMinutes >= minOffThreshold && offWMinutes > 0 ? (offGF / offWMinutes) * matchDuration : baseline.goalsForPer90;
    const offGA90 = offMinutes >= minOffThreshold && offWMinutes > 0 ? (offGA / offWMinutes) * matchDuration : baseline.goalsAgainstPer90;

    const baseGF = baseline.goalsForPer90;
    const baseGA = baseline.goalsAgainstPer90;

    // Empirical Bayes shrinkage toward team baseline
    const shrunkGF90 = (entry.minutes * rawGF90 + priorMinutes * baseGF) / (entry.minutes + priorMinutes);
    const shrunkGA90 = (entry.minutes * rawGA90 + priorMinutes * baseGA) / (entry.minutes + priorMinutes);

    const offImpact = shrunkGF90 - baseGF;
    const defImpact = baseGA - shrunkGA90; // positive = fewer goals conceded
    const rawOffDelta = rawGF90 - offGF90;
    const rawDefPctDelta = baseGA > 0.01 ? ((rawGA90 - baseGA) / baseGA) * 100 : 0;

    results.set(key, {
      playerId: entry.playerId,
      position: entry.position,
      minutes: entry.minutes,
      matches: entry.matchIds.size,
      goalsForOn: entry.gfOn,
      goalsAgainstOn: entry.gaOn,
      rawGF90,
      rawGA90,
      offMinutes,
      offGF90,
      offGA90,
      shrunkGF90,
      shrunkGA90,
      offImpact,
      defImpact,
      rawOffDelta,
      rawDefPctDelta,
      empiricalWeight: getEmpiricalWeight(entry.minutes, matchDuration),
      confidence: getConfidenceLevel(entry.minutes, matchDuration),
    });
  }

  return results;
}

/**
 * Computes base-fit score (0..100) strictly from the player's lean profile (3 sliders + natural position + foot + fitness).
 */
export function computeBaseFitScore(player: Player, position: PositionCode): number {
  const [wPace, wTech, wDef] = POSITION_ATTRIBUTE_WEIGHTS[position];
  const rawAttr = player.pace * wPace + player.technique * wTech + player.defense * wDef; // 1..10
  let score = 38 + rawAttr * 5.2; // 43.2..90

  const isPrimary = player.primaryPositions.includes(position);
  const isGoalkeeper = player.primaryPositions.includes('TW');

  if (position === 'TW' && !isGoalkeeper) {
    score -= 36;
  } else if (position !== 'TW' && isGoalkeeper) {
    score -= 38;
  } else if (isPrimary) {
    score += 7.5;
  } else {
    // Check adjacent line compatibility
    const targetLine = POSITION_LINE[position];
    const playsSameLine = player.primaryPositions.some((p) => POSITION_LINE[p] === targetLine);
    score += playsSameLine ? -2.5 : -9.5;
  }

  // Subtle footedness bonus for flank positions
  if (position === 'LV' && (player.foot === 'links' || player.foot === 'beidfüßig')) {
    score += 2.2;
  } else if (position === 'RV' && (player.foot === 'rechts' || player.foot === 'beidfüßig')) {
    score += 2.2;
  } else if ((position === 'LA' || position === 'RA') && player.foot === 'beidfüßig') {
    score += 2.0;
  }

  // Status modifier
  if (player.status === 'angeschlagen') {
    score -= 8;
  } else if (player.status === 'fehlt') {
    score -= 35;
  }

  return clamp(Math.round(score * 10) / 10, 12, 99);
}

/**
 * Evaluates a player for a specific position by combining the lean base-fit prior
 * with the Bayesian-shrunk historical empirical posterior.
 */
export function evaluatePlayerForPosition(
  player: Player,
  position: PositionCode,
  splits: Map<string, PositionSplitStat>,
  baseline: TeamBaseline
): CombinedPositionEvaluation {
  const baseFitScore = computeBaseFitScore(player, position);
  const split = splits.get(`${player.id}::${position}`) ?? null;

  if (!split) {
    return {
      playerId: player.id,
      position,
      baseFitScore,
      empiricalScore: baseFitScore,
      combinedScore: baseFitScore,
      empiricalWeight: 0,
      split: null,
      confidence: 'niedrig',
      explanation: `Noch keine historischen Einsatzminuten auf ${position}. Bewertung basiert vollständig auf Basisprofil (${POSITION_LABELS[position]}).`,
    };
  }

  const [offW, defW] = POSITION_IMPACT_BALANCE[position];
  // Scale Bayesian-shrunk impact onto 0..100 centered at 68
  const weightedImpact = split.offImpact * offW + split.defImpact * defW;
  const empiricalScore = clamp(Math.round((68 + weightedImpact * 34) * 10) / 10, 20, 99);

  const w = split.empiricalWeight;
  let combined = baseFitScore * (1 - w) + empiricalScore * w;
  if (player.status === 'angeschlagen') {
    combined -= 5;
  } else if (player.status === 'fehlt') {
    combined -= 30;
  }
  const combinedScore = clamp(Math.round(combined * 10) / 10, 12, 99);

  // Build crisp, factual German explanation
  const offSign = split.rawGF90 - baseline.goalsForPer90 >= 0 ? '+' : '';
  const defPct = Math.round(split.rawDefPctDelta);
  let explanation: string;
  if (offW >= defW) {
    explanation = `In ${split.matches} ${split.matches === 1 ? 'Spiel' : 'Spielen'} (${split.minutes} Min.) auf ${position}: ${split.rawGF90.toFixed(2).replace('.', ',')} Tore/90 (${offSign}${(split.rawGF90 - baseline.goalsForPer90).toFixed(2).replace('.', ',')} ggü. Team-Schnitt ${baseline.goalsForPer90.toFixed(2).replace('.', ',')}).`;
  } else {
    const defPhrase =
      defPct <= -8
        ? `${Math.abs(defPct)} % weniger Gegentore`
        : defPct >= 8
          ? `+${defPct} % mehr Gegentore`
          : 'nahe am Team-Schnitt';
    explanation = `In ${split.matches} ${split.matches === 1 ? 'Spiel' : 'Spielen'} (${split.minutes} Min.) auf ${position}: ${split.rawGA90.toFixed(2).replace('.', ',')} Gegentore/90 (${defPhrase} ggü. Schnitt ${baseline.goalsAgainstPer90.toFixed(2).replace('.', ',')}).`;
  }

  return {
    playerId: player.id,
    position,
    baseFitScore,
    empiricalScore,
    combinedScore,
    empiricalWeight: w,
    split,
    confidence: split.confidence,
    explanation,
  };
}

/**
 * Classifies a player pair into a football-native tandem label based on their primary positions.
 */
function classifyPairLabel(playerA: Player, playerB: Player): string {
  const posA = playerA.primaryPositions[0] ?? 'ZM';
  const posB = playerB.primaryPositions[0] ?? 'ZM';
  const zoneA = POSITION_ZONE[posA];
  const zoneB = POSITION_ZONE[posB];

  if (posA === 'IV' && posB === 'IV') return 'Innenverteidiger-Duo';
  if ((posA === 'LV' && posB === 'LA') || (posA === 'LA' && posB === 'LV')) return 'Flügel-Tandem links';
  if ((posA === 'RV' && posB === 'RA') || (posA === 'RA' && posB === 'RV')) return 'Flügel-Tandem rechts';
  if (
    (posA === 'ZDM' || posA === 'ZM' || posA === 'ZOM') &&
    (posB === 'ZDM' || posB === 'ZM' || posB === 'ZOM')
  ) {
    return 'Zentrale Achse';
  }
  if ((posA === 'ST' || posA === 'LA' || posA === 'RA') && (posB === 'ST' || posB === 'ZOM' || posB === 'LA' || posB === 'RA')) {
    return 'Offensiv-Verbund';
  }
  if (zoneA === zoneB && zoneA !== 'center') {
    return zoneA === 'left' ? 'Linke Seite' : 'Rechte Seite';
  }
  return 'Kombination';
}

/**
 * Detects statistically notable two-player synergies from overlapping historical minutes.
 */
export function computeSynergyPairs(
  players: Player[],
  matches: MatchRecord[],
  baseline: TeamBaseline,
  minSharedMinutes?: number,
  options: StatsOptions = {}
): SynergyPair[] {
  const matchDuration = options.matchDuration ?? baseline.matchDuration ?? 90;
  const effectiveMinMinutes = minSharedMinutes ?? Math.round(matchDuration * 2);
  const priorMinutes = BAYESIAN_PRIOR_MINUTES * (matchDuration / 90);
  const weights = computeRecencyWeights(matches, Boolean(options.recencyWeighting));

  const playerMap = new Map(players.map((p) => [p.id, p]));
  const pairStats = new Map<
    string,
    { a: string; b: string; mins: number; wMins: number; matches: Set<string>; gf: number; ga: number }
  >();

  for (const match of matches) {
    const w = weights.get(match.id) ?? 1;
    const stints = match.stints;
    for (let i = 0; i < stints.length; i++) {
      for (let j = i + 1; j < stints.length; j++) {
        const s1 = stints[i];
        const s2 = stints[j];
        if (s1.playerId === s2.playerId) continue;

        const overlapStart = Math.max(s1.minuteStart, s2.minuteStart);
        const overlapEnd = Math.min(s1.minuteEnd, s2.minuteEnd);
        const overlap = overlapEnd - overlapStart;
        if (overlap <= 0) continue;

        const [a, b] = s1.playerId < s2.playerId ? [s1.playerId, s2.playerId] : [s2.playerId, s1.playerId];
        const key = `${a}::${b}`;
        let acc = pairStats.get(key);
        if (!acc) {
          acc = { a, b, mins: 0, wMins: 0, matches: new Set<string>(), gf: 0, ga: 0 };
          pairStats.set(key, acc);
        }

        let gf = 0;
        let ga = 0;
        for (const ev of match.goalEvents) {
          if (ev.minute > overlapStart && ev.minute <= overlapEnd) {
            if (ev.type === 'for') gf += 1;
            else ga += 1;
          }
        }

        acc.mins += overlap;
        acc.wMins += overlap * w;
        acc.matches.add(match.id);
        acc.gf += gf * w;
        acc.ga += ga * w;
      }
    }
  }

  const teamNet = baseline.goalsForPer90 - baseline.goalsAgainstPer90;
  const pairs: SynergyPair[] = [];

  for (const acc of pairStats.values()) {
    if (acc.mins < effectiveMinMinutes) continue;
    const pA = playerMap.get(acc.a);
    const pB = playerMap.get(acc.b);
    if (!pA || !pB) continue;

    // Exclude goalkeeper pairs unless truly notable — outfield tactical links are most actionable
    if (pA.primaryPositions[0] === 'TW' || pB.primaryPositions[0] === 'TW') continue;

    const denom = acc.wMins > 0 ? acc.wMins : acc.mins;
    const gfPer90 = (acc.gf / denom) * matchDuration;
    const gaPer90 = (acc.ga / denom) * matchDuration;
    const rawNet = gfPer90 - gaPer90;
    const netDeltaPer90 = rawNet - teamNet;
    const shrunkNetDelta = (acc.mins * netDeltaPer90) / (acc.mins + priorMinutes);

    pairs.push({
      playerAId: pA.id,
      playerBId: pB.id,
      playerAName: pA.name,
      playerBName: pB.name,
      sharedMinutes: acc.mins,
      sharedMatches: acc.matches.size,
      gfPer90,
      gaPer90,
      netDeltaPer90,
      shrunkNetDelta,
      confidence: getConfidenceLevel(acc.mins, matchDuration),
      label: classifyPairLabel(pA, pB),
    });
  }

  return pairs.sort((x, y) => {
    const xTactical = x.label !== 'Kombination' ? 0.14 : 0;
    const yTactical = y.label !== 'Kombination' ? 0.14 : 0;
    return y.shrunkNetDelta + yTactical - (x.shrunkNetDelta + xTactical);
  });
}

/**
 * Returns all historical position splits for a specific player, sorted by minutes descending.
 */
export function getPlayerSplits(
  playerId: string,
  splits: Map<string, PositionSplitStat>
): PositionSplitStat[] {
  const list: PositionSplitStat[] = [];
  for (const stat of splits.values()) {
    if (stat.playerId === playerId) {
      list.push(stat);
    }
  }
  return list.sort((a, b) => b.minutes - a.minutes);
}
