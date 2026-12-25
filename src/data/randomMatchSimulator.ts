import {
  FieldZone,
  FormationId,
  GoalEvent,
  MatchDuration,
  MatchRecord,
  MatchStint,
  OpponentProfile,
  OpponentStrength,
  OpponentStyle,
  Player,
  PositionCode,
} from '../types/tactics';
import { FORMATIONS } from '../engine/formations';
import { deriveSeasonFromDate } from '../engine/statsEngine';
import { RESEARCHED_OPPONENTS } from './researchedOpponents';

export interface SimulateRandomMatchesOptions {
  count?: number;
  players: Player[];
  opponents: OpponentProfile[];
  formation: FormationId;
  matchDuration: MatchDuration;
  existingMatches?: MatchRecord[];
  /** Optional deterministic RNG in [0, 1) for testing */
  rng?: () => number;
  /** Optional anchor date YYYY-MM-DD (defaults to today) */
  anchorDate?: string;
}

const MATCH_NOTES_WIN = [
  'Konzentrierter Auftritt mit hohem Tempo über die Flügel und sauberer Restverteidigung.',
  'Frühes Pressing zahlte sich aus; nach der Pause über gezielte Wechsel souverän nachgelegt.',
  'Reife Mannschaftsleistung im eigenen Block, entscheidende Zweikämpfe im Zentrum gewonnen.',
  'Starkes Umschaltspiel in die Tiefe und hohe Effizienz im letzten Drittel.',
];

const MATCH_NOTES_DRAW = [
  'Intensives Duell auf Augenhöhe mit Phasen beider Teams; gerechte Punkteteilung am Ende.',
  'Gute defensive Ordnung, im letzten Drittel fehlte jedoch mehrfach die letzte Präzision.',
  'Nach Rückstand Moral bewiesen und über frische Einwechselspieler verdient ausgeglichen.',
];

const MATCH_NOTES_LOSS = [
  'Gegner nutzte Unordnung nach Ballverlusten eiskalt; defensiv auf den Außen zu passiv.',
  'Hohe Laufleistung, aber nach ruhenden Bällen und schnellen Kontern zu anfällig.',
  'Rotierte Startelf fand spät ins Spiel; Schlussphase machte Mut für die nächste Woche.',
];

export function deriveOpponentMetaFromProfile(opp: OpponentProfile): {
  strength: OpponentStrength;
  style: OpponentStyle;
} {
  const avgPower =
    (opp.pressingHeight +
      opp.buildupStrength +
      opp.wingFocus +
      opp.counterThreat +
      opp.setPieceThreat) /
    5;

  const strength: OpponentStrength =
    avgPower >= 7.1 ? 'stark' : avgPower >= 5.7 ? 'mittel' : 'schwach';

  let style: OpponentStyle = 'Kompakt';
  if (opp.pressingHeight >= 8 && opp.pressingHeight >= opp.buildupStrength) {
    style = 'Pressing';
  } else if (opp.buildupStrength >= 8) {
    style = 'Ballbesitz';
  } else if (opp.counterThreat >= 8) {
    style = 'Konter';
  } else if (opp.pressingHeight <= 5) {
    style = 'Kompakt';
  } else if (opp.counterThreat >= opp.buildupStrength) {
    style = 'Konter';
  } else {
    style = 'Ballbesitz';
  }

  return { strength, style };
}

function formatDateIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function pickRandom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function scorePlayerForPosition(player: Player, position: PositionCode, rng: () => number): number {
  const isPrimary0 = player.primaryPositions[0] === position;
  const isPrimary1 = player.primaryPositions[1] === position;

  let base = 0;
  if (position === 'TW') {
    base = isPrimary0 ? 90 : isPrimary1 ? 72 : 10;
  } else if (isPrimary0) {
    base = 76;
  } else if (isPrimary1) {
    base = 64;
  } else if (player.primaryPositions.includes('TW')) {
    base = 12;
  } else {
    base = 38;
  }

  const attrScore =
    position === 'IV' || position === 'LV' || position === 'RV' || position === 'ZDM'
      ? player.defense * 2.2 + player.pace * 0.9 + player.technique * 0.8
      : position === 'ST' || position === 'LA' || position === 'RA'
        ? player.pace * 2.0 + player.technique * 1.4 + player.defense * 0.4
        : player.technique * 1.8 + player.defense * 1.1 + player.pace * 1.0;

  // Mild random rotation noise (±14) so empirical On/Off splits get genuine player variation!
  const rotationJitter = (rng() - 0.5) * 28;
  const statusPenalty = player.status === 'angeschlagen' ? -12 : 0;

  return base + attrScore + rotationJitter + statusPenalty;
}

/**
 * Generates `count` realistic historical MatchRecord entries using the workspace's actual players
 * and opponents, obeying all tactical & Cloud Firestore schema constraints.
 */
export function simulateRandomMatches(options: SimulateRandomMatchesOptions): MatchRecord[] {
  const count = clamp(Math.round(options.count ?? 10), 1, 25);
  const rng = options.rng ?? Math.random;
  const formationDef = FORMATIONS[options.formation] ?? FORMATIONS['4-3-3'];
  const slots = formationDef.slots;
  const duration = options.matchDuration || 90;

  // Prefer active non-missing players; fall back to all non-archived players if squad is tight
  const activeHealthy = options.players.filter((p) => !p.archived && p.status !== 'fehlt');
  const pool =
    activeHealthy.length >= Math.min(slots.length, 7)
      ? activeHealthy
      : options.players.filter((p) => !p.archived);

  if (pool.length < Math.min(slots.length, 5)) {
    return [];
  }

  // Choose realistic opponent pool (skip generic placeholder if better profiles exist)
  const realOpponents = options.opponents.filter(
    (o) => o.name.trim().length > 0 && o.name.trim().toLowerCase() !== 'nächster gegner'
  );
  const oppPool = realOpponents.length > 0 ? realOpponents : RESEARCHED_OPPONENTS;

  // Build unique chronological dates going backward from anchorDate (1 match per ~7 days)
  const existingKeys = new Set(
    (options.existingMatches ?? []).map((m) => `${m.date}::${m.opponentName.toLowerCase()}`)
  );
  const existingDates = new Set((options.existingMatches ?? []).map((m) => m.date));

  const anchor = options.anchorDate ? new Date(`${options.anchorDate}T12:00:00Z`) : new Date();
  const matchDates: string[] = [];
  let cursorDaysBack = 4;
  while (matchDates.length < count) {
    const dt = new Date(anchor.getTime() - cursorDaysBack * 86400000);
    const iso = formatDateIso(dt);
    if (!existingDates.has(iso)) {
      matchDates.push(iso);
      existingDates.add(iso);
    }
    cursorDaysBack += 6 + Math.floor(rng() * 3); // 6–8 days apart
  }
  // Oldest first so chronological match history looks natural
  matchDates.reverse();

  // Shuffle opponent order for variety
  const shuffledOpps = [...oppPool].sort(() => rng() - 0.5);
  const batchSuffix = Date.now().toString(36).slice(-5);
  const results: MatchRecord[] = [];

  for (let i = 0; i < count; i++) {
    const date = matchDates[i];
    const season = deriveSeasonFromDate(date);

    // Pick opponent avoiding exact date+opponent duplicate
    let opp = shuffledOpps[i % shuffledOpps.length];
    if (existingKeys.has(`${date}::${opp.name.toLowerCase()}`)) {
      opp = shuffledOpps[(i + 1) % shuffledOpps.length];
    }
    const { strength: opponentStrength, style: opponentStyle } = deriveOpponentMetaFromProfile(opp);

    // Build starting lineup tailored to formation with realistic rotation
    const available = [...pool];
    const starters: Array<{ player: Player; position: PositionCode; zone: FieldZone }> = [];

    // Fill TW slot first so goalkeeper doesn't get pulled into outfield
    const orderedSlots = [...slots].sort((a, b) =>
      a.position === 'TW' ? -1 : b.position === 'TW' ? 1 : 0
    );

    for (const slot of orderedSlots) {
      if (available.length === 0) break;
      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let j = 0; j < available.length; j++) {
        const s = scorePlayerForPosition(available[j], slot.position, rng);
        if (s > bestScore) {
          bestScore = s;
          bestIdx = j;
        }
      }
      const picked = available.splice(bestIdx, 1)[0];
      starters.push({ player: picked, position: slot.position, zone: slot.zone });
    }

    // Bench players for 2–4 substitutions
    const bench = available.filter((p) => !p.primaryPositions.includes('TW'));
    const maxSubs = Math.min(bench.length, 4);
    const subCount = maxSubs >= 2 ? 2 + Math.floor(rng() * (maxSubs - 1)) : maxSubs;

    const outfieldStarters = starters.filter((s) => s.position !== 'TW');
    const subOutPool = [...outfieldStarters].sort(() => rng() - 0.5);
    const subInPool = [...bench].sort(() => rng() - 0.5);

    const subMap = new Map<string, { minute: number; inPlayer: Player; position: PositionCode }>();
    for (let s = 0; s < subCount; s++) {
      const outStarter = subOutPool[s];
      const inPlayer = subInPool[s];
      if (!outStarter || !inPlayer) break;
      const minLow = Math.max(10, Math.round(duration * 0.55));
      const minHigh = Math.max(minLow + 2, Math.round(duration * 0.88));
      const minute = clamp(
        minLow + Math.floor(rng() * (minHigh - minLow + 1)),
        1,
        duration - 2
      );
      subMap.set(outStarter.player.id, {
        minute,
        inPlayer,
        position: outStarter.position,
      });
    }

    const stints: MatchStint[] = [];
    for (const st of starters) {
      const sub = subMap.get(st.player.id);
      if (sub) {
        stints.push({
          playerId: st.player.id,
          position: st.position,
          minuteStart: 0,
          minuteEnd: sub.minute,
        });
        stints.push({
          playerId: sub.inPlayer.id,
          position: sub.position,
          minuteStart: sub.minute,
          minuteEnd: duration,
        });
      } else {
        stints.push({
          playerId: st.player.id,
          position: st.position,
          minuteStart: 0,
          minuteEnd: duration,
        });
      }
    }

    // Compute realistic score influenced lightly by squad quality vs opponent strength
    const avgTeamRating =
      starters.reduce((sum, s) => sum + (s.player.pace + s.player.technique + s.player.defense) / 3, 0) /
      Math.max(1, starters.length);

    const oppFactor = opponentStrength === 'stark' ? 1.0 : opponentStrength === 'mittel' ? 0.25 : -0.5;
    const attackEdge = (avgTeamRating - 6.2) * 0.35 - oppFactor * 0.45;
    const defenseRisk = oppFactor * 0.55 - (avgTeamRating - 6.2) * 0.28;

    const rawGoalsFor = Math.round(1.65 + attackEdge + (rng() - 0.45) * 2.8);
    const rawGoalsAgainst = Math.round(1.15 + defenseRisk + (rng() - 0.48) * 2.5);
    const goalsFor = clamp(rawGoalsFor, 0, 5);
    const goalsAgainst = clamp(rawGoalsAgainst, 0, 4);

    // Build chronologically ordered goalEvents with valid on-pitch scorers
    const goalEvents: GoalEvent[] = [];
    const zones: Array<FieldZone | 'standard'> = ['left', 'center', 'right', 'standard'];

    const pickScorerAtMinute = (minute: number): string | undefined => {
      const activeOutfield = stints.filter(
        (st) => st.position !== 'TW' && minute >= st.minuteStart && minute <= st.minuteEnd
      );
      if (activeOutfield.length === 0) return undefined;
      // Weight attackers/midfielders higher as goal scorers
      const weighted: string[] = [];
      for (const st of activeOutfield) {
        const w =
          st.position === 'ST'
            ? 5
            : st.position === 'LA' || st.position === 'RA' || st.position === 'ZOM'
              ? 4
              : st.position === 'ZM'
                ? 2
                : 1;
        for (let k = 0; k < w; k++) weighted.push(st.playerId);
      }
      return pickRandom(weighted, rng);
    };

    for (let g = 0; g < goalsFor; g++) {
      const minute = clamp(1 + Math.floor(rng() * (duration - 1)), 1, duration);
      const scorerId = pickScorerAtMinute(minute);
      const zone = pickRandom(zones, rng);
      goalEvents.push({ minute, type: 'for', scorerId, zone });
    }

    for (let g = 0; g < goalsAgainst; g++) {
      const minute = clamp(1 + Math.floor(rng() * (duration - 1)), 1, duration);
      const oppZone: FieldZone | 'standard' =
        opp.strongSide === 'links' && rng() < 0.45
          ? 'right' // opponent's left flank hits our right flank
          : opp.strongSide === 'rechts' && rng() < 0.45
            ? 'left'
            : opp.setPieceThreat >= 8 && rng() < 0.35
              ? 'standard'
              : pickRandom(zones, rng);
      goalEvents.push({ minute, type: 'against', zone: oppZone });
    }

    goalEvents.sort((a, b) => a.minute - b.minute);

    const notePool =
      goalsFor > goalsAgainst
        ? MATCH_NOTES_WIN
        : goalsFor === goalsAgainst
          ? MATCH_NOTES_DRAW
          : MATCH_NOTES_LOSS;

    results.push({
      id: `m_sim_${batchSuffix}_${i + 1}`,
      date,
      season,
      durationMinutes: duration,
      opponentName: opp.name.slice(0, 80),
      opponentStrength,
      opponentStyle,
      goalsFor,
      goalsAgainst,
      stints: stints.slice(0, 35),
      goalEvents: goalEvents.slice(0, 40),
      notes: pickRandom(notePool, rng),
    });
  }

  return results;
}
