import {
  FieldZone,
  GoalEvent,
  MatchStint,
  OpponentStrength,
  OpponentStyle,
  Player,
  PositionCode,
} from '../types/tactics';
import { ALL_POSITIONS } from './formations';

export interface RawAiMatchPayload {
  opponentName?: string;
  opponentStrength?: string;
  opponentStyle?: string;
  goalsFor?: number;
  goalsAgainst?: number;
  date?: string;
  notes?: string;
  goalEvents?: Array<{
    minute?: number;
    type?: string;
    scorerName?: string;
    zone?: string;
  }>;
  substitutions?: Array<{
    minute?: number;
    playerOutName?: string;
    playerInName?: string;
    position?: string;
  }>;
}

export interface NormalizedAiMatchDraft {
  opponentName: string;
  opponentStrength: OpponentStrength;
  opponentStyle: OpponentStyle;
  goalsFor: number;
  goalsAgainst: number;
  date: string;
  notes: string;
  goalEvents: GoalEvent[];
  substitutions: Array<{
    minute: number;
    playerOutId: string;
    playerInId: string;
    position: PositionCode;
  }>;
  summary: string;
}

const VALID_STRENGTHS = new Set<OpponentStrength>(['schwach', 'mittel', 'stark']);
const VALID_STYLES = new Set<OpponentStyle>(['Ballbesitz', 'Pressing', 'Konter', 'Kompakt']);
const VALID_ZONES = new Set<FieldZone | 'standard'>(['left', 'center', 'right', 'standard']);
const VALID_POSITIONS = new Set<PositionCode>(ALL_POSITIONS);

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9#]/g, ' ')
    .trim();
}

/**
 * Matches a spoken or typed player reference (last name, first name, full name, or #number)
 * against the coach's squad.
 */
export function matchPlayerByNameOrNumber(query: string | undefined, players: Player[]): Player | null {
  if (!query || !query.trim()) return null;
  const raw = query.trim();

  // Check explicit jersey number like "#11" or "11"
  const numMatch = raw.match(/#?(\d{1,2})\b/);
  if (numMatch) {
    const num = Number(numMatch[1]);
    const byNum = players.find((p) => p.number === num);
    if (byNum) return byNum;
  }

  const normQuery = normalizeToken(raw);
  if (!normQuery) return null;

  // Exact full-name match
  const exact = players.find((p) => normalizeToken(p.name) === normQuery);
  if (exact) return exact;

  // Surname or first-name token match
  const queryParts = normQuery.split(/\s+/).filter((t) => t.length >= 2);
  let best: Player | null = null;
  let bestScore = 0;

  for (const player of players) {
    const pNorm = normalizeToken(player.name);
    const pParts = pNorm.split(/\s+/);
    let score = 0;
    for (const qp of queryParts) {
      if (pParts.includes(qp)) score += 3;
      else if (pParts.some((pp) => pp.startsWith(qp) || qp.startsWith(pp))) score += 2;
      else if (pNorm.includes(qp)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = player;
    }
  }

  return bestScore >= 2 ? best : null;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Pure, deterministic normalizer for Gemini match-protocol extraction output.
 * Produces safe, clamped goal events & substitutions matched to real squad IDs.
 */
export function normalizeAiMatchExtraction(
  raw: RawAiMatchPayload,
  players: Player[],
  durationMinutes = 90,
  defaultDate = new Date().toISOString().slice(0, 10)
): NormalizedAiMatchDraft {
  const opponentName =
    typeof raw.opponentName === 'string' && raw.opponentName.trim().length > 0
      ? raw.opponentName.trim().slice(0, 80)
      : 'Gegner (Entwurf)';

  const rawStrength = (raw.opponentStrength ?? '').trim().toLowerCase() as OpponentStrength;
  const opponentStrength: OpponentStrength = VALID_STRENGTHS.has(rawStrength) ? rawStrength : 'mittel';

  const styleMap: Record<string, OpponentStyle> = {
    ballbesitz: 'Ballbesitz',
    pressing: 'Pressing',
    konter: 'Konter',
    kompakt: 'Kompakt',
  };
  const mappedStyle = styleMap[(raw.opponentStyle ?? '').trim().toLowerCase()];
  const opponentStyle: OpponentStyle =
    mappedStyle && VALID_STYLES.has(mappedStyle) ? mappedStyle : 'Pressing';

  const dateStr =
    typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim())
      ? raw.date.trim()
      : defaultDate;

  const parsedGoals: GoalEvent[] = [];
  if (Array.isArray(raw.goalEvents)) {
    for (const ev of raw.goalEvents.slice(0, 20)) {
      const type = ev.type === 'against' ? 'against' : 'for';
      const minute = clampInt(ev.minute, 1, durationMinutes, Math.round(durationMinutes / 2));
      const zoneCandidate = (ev.zone ?? '').trim().toLowerCase() as FieldZone | 'standard';
      const zone: FieldZone | 'standard' = VALID_ZONES.has(zoneCandidate) ? zoneCandidate : 'center';
      const scorer = type === 'for' ? matchPlayerByNameOrNumber(ev.scorerName, players) : null;
      parsedGoals.push({
        minute,
        type,
        zone,
        ...(scorer ? { scorerId: scorer.id } : {}),
      });
    }
  }
  parsedGoals.sort((a, b) => a.minute - b.minute);

  const countFor = parsedGoals.filter((g) => g.type === 'for').length;
  const countAgainst = parsedGoals.filter((g) => g.type === 'against').length;
  const goalsFor = clampInt(raw.goalsFor, 0, 25, countFor);
  const goalsAgainst = clampInt(raw.goalsAgainst, 0, 25, countAgainst);

  const substitutions: NormalizedAiMatchDraft['substitutions'] = [];
  if (Array.isArray(raw.substitutions)) {
    for (const sub of raw.substitutions.slice(0, 10)) {
      const pOut = matchPlayerByNameOrNumber(sub.playerOutName, players);
      const pIn = matchPlayerByNameOrNumber(sub.playerInName, players);
      if (!pOut || !pIn || pOut.id === pIn.id) continue;
      const posUpper = (sub.position ?? '').trim().toUpperCase() as PositionCode;
      const position: PositionCode = VALID_POSITIONS.has(posUpper)
        ? posUpper
        : pOut.primaryPositions[0] ?? pIn.primaryPositions[0] ?? 'ZM';
      substitutions.push({
        minute: clampInt(sub.minute, 1, durationMinutes - 1, Math.round(durationMinutes * 0.65)),
        playerOutId: pOut.id,
        playerInId: pIn.id,
        position,
      });
    }
  }

  const notes =
    typeof raw.notes === 'string' && raw.notes.trim().length > 0
      ? raw.notes.trim().slice(0, 500)
      : '';

  const summaryParts = [`${opponentName} (${goalsFor}:${goalsAgainst})`];
  if (parsedGoals.length > 0) summaryParts.push(`${parsedGoals.length} Tor-Zeitpunkte`);
  if (substitutions.length > 0) summaryParts.push(`${substitutions.length} Wechsel erkannt`);

  return {
    opponentName,
    opponentStrength,
    opponentStyle,
    goalsFor,
    goalsAgainst,
    date: dateStr,
    notes,
    goalEvents: parsedGoals,
    substitutions,
    summary: summaryParts.join(' · '),
  };
}

/**
 * Applies extracted substitutions onto a starting XI stint map cleanly.
 */
export function buildStintsWithSubstitutions(
  starters: Array<{ playerId: string; position: PositionCode }>,
  substitutions: NormalizedAiMatchDraft['substitutions'],
  durationMinutes = 90
): MatchStint[] {
  const stints: MatchStint[] = [];
  for (const st of starters) {
    const sub = substitutions.find((s) => s.playerOutId === st.playerId);
    if (sub && sub.minute > 0 && sub.minute < durationMinutes) {
      stints.push({
        playerId: st.playerId,
        position: st.position,
        minuteStart: 0,
        minuteEnd: sub.minute,
      });
      stints.push({
        playerId: sub.playerInId,
        position: sub.position || st.position,
        minuteStart: sub.minute,
        minuteEnd: durationMinutes,
      });
    } else {
      stints.push({
        playerId: st.playerId,
        position: st.position,
        minuteStart: 0,
        minuteEnd: durationMinutes,
      });
    }
  }
  return stints;
}
