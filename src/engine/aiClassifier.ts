import { FitnessStatus, Player, PositionCode, PreferredFoot } from '../types/tactics';
import { ALL_POSITIONS } from './formations';

export type ClassifiedField =
  | 'name'
  | 'number'
  | 'foot'
  | 'primaryPositions'
  | 'pace'
  | 'technique'
  | 'defense'
  | 'status';

export const CLASSIFIED_FIELD_LABELS: Record<ClassifiedField, string> = {
  name: 'Name',
  number: 'Rückennummer',
  foot: 'Starker Fuß',
  primaryPositions: 'Positionen',
  pace: 'Tempo / Dynamik',
  technique: 'Technik / Spielaufbau',
  defense: 'Zweikampf / Defensive',
  status: 'Fitnessstatus',
};

export interface ClassificationTrigger {
  keyword: string;
  field: ClassifiedField;
  fieldLabel: string;
  previousValue?: string;
  newValue: string;
  reason: string;
}

export interface RawAiPlayerClassification {
  summary?: string;
  updates?: {
    name?: string | null;
    number?: number | null;
    foot?: string | null;
    primaryPositions?: string[] | null;
    pace?: number | null;
    technique?: number | null;
    defense?: number | null;
    status?: string | null;
  };
  triggers?: Array<{
    keyword?: string;
    field?: string;
    value?: string | number | string[] | null;
    reason?: string;
  }>;
}

export interface NormalizedClassificationResponse {
  transcript: string;
  summary: string;
  patch: Partial<Player>;
  triggers: ClassificationTrigger[];
}

const VALID_POSITIONS = new Set<string>(ALL_POSITIONS);
const VALID_FEET = new Set<PreferredFoot>(['rechts', 'links', 'beidfüßig']);
const VALID_STATUSES = new Set<FitnessStatus>(['fit', 'angeschlagen', 'fehlt']);
const VALID_FIELDS = new Set<ClassifiedField>([
  'name',
  'number',
  'foot',
  'primaryPositions',
  'pace',
  'technique',
  'defense',
  'status',
]);

function clampInt(val: unknown, min: number, max: number): number | undefined {
  let num: number;
  if (typeof val === 'number') {
    num = val;
  } else if (typeof val === 'string') {
    const match = val.trim().match(/-?\d+(?:[.,]\d+)?/);
    if (!match) return undefined;
    num = Number(match[0].replace(',', '.'));
  } else {
    return undefined;
  }
  if (!Number.isFinite(num)) return undefined;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizePositionCode(raw: string): PositionCode | null {
  const upper = raw.trim().toUpperCase();
  if (VALID_POSITIONS.has(upper)) return upper as PositionCode;
  const aliases: Record<string, PositionCode> = {
    GK: 'TW',
    TORWART: 'TW',
    LB: 'LV',
    LINKSVERTEIDIGER: 'LV',
    CB: 'IV',
    INNENVERTEIDIGER: 'IV',
    RB: 'RV',
    RECHTSVERTEIDIGER: 'RV',
    CDM: 'ZDM',
    DM: 'ZDM',
    SECHSER: 'ZDM',
    CM: 'ZM',
    ACHTER: 'ZM',
    CAM: 'ZOM',
    OM: 'ZOM',
    ZEHNER: 'ZOM',
    LW: 'LA',
    LM: 'LA',
    LINKSAUSSEN: 'LA',
    LINKSAUßEN: 'LA',
    RW: 'RA',
    RM: 'RA',
    RECHTSAUSSEN: 'RA',
    RECHTSAUßEN: 'RA',
    CF: 'ST',
    STÜRMER: 'ST',
    MITTELSTÜRMER: 'ST',
    NEUNER: 'ST',
  };
  return aliases[upper] ?? null;
}

function normalizePositionsList(raw: unknown): PositionCode[] | undefined {
  const parts: string[] = Array.isArray(raw)
    ? raw.filter((p): p is string => typeof p === 'string')
    : typeof raw === 'string'
      ? raw.split(/[,/;&+\s]+/).filter(Boolean)
      : [];

  if (parts.length === 0) return undefined;
  const cleaned: PositionCode[] = [];
  for (const p of parts) {
    const code = normalizePositionCode(p);
    if (code && !cleaned.includes(code)) cleaned.push(code);
    if (cleaned.length >= 2) break;
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeFoot(raw: unknown): PreferredFoot | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (VALID_FEET.has(lower as PreferredFoot)) return lower as PreferredFoot;
  if (lower.includes('beid')) return 'beidfüßig';
  if (lower.includes('link')) return 'links';
  if (lower.includes('recht')) return 'rechts';
  return undefined;
}

function normalizeStatus(raw: unknown): FitnessStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (VALID_STATUSES.has(lower as FitnessStatus)) return lower as FitnessStatus;
  if (
    lower.includes('angeschlagen') ||
    lower.includes('leicht verletzt') ||
    lower.includes('fraglich') ||
    lower.includes('müde')
  ) {
    return 'angeschlagen';
  }
  if (lower.includes('fehlt') || lower.includes('verletzt') || lower.includes('gesperrt')) {
    return 'fehlt';
  }
  if (lower.includes('fit')) return 'fit';
  return undefined;
}

function applyRawFieldValue(patch: Partial<Player>, field: ClassifiedField, value: unknown): void {
  if (value === undefined || value === null) return;
  if (field === 'name') {
    if (typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60) {
      patch.name = value.trim();
    }
    return;
  }
  if (field === 'number') {
    const num = clampInt(value, 1, 99);
    if (num !== undefined) patch.number = num;
    return;
  }
  if (field === 'foot') {
    const foot = normalizeFoot(value);
    if (foot) patch.foot = foot;
    return;
  }
  if (field === 'primaryPositions') {
    const positions = normalizePositionsList(value);
    if (positions) patch.primaryPositions = positions;
    return;
  }
  if (field === 'pace' || field === 'technique' || field === 'defense') {
    const score = clampInt(value, 1, 10);
    if (score !== undefined) patch[field] = score;
    return;
  }
  if (field === 'status') {
    const status = normalizeStatus(value);
    if (status) patch.status = status;
  }
}

function formatFieldValue(field: ClassifiedField, value: unknown): string {
  if (field === 'pace' || field === 'technique' || field === 'defense') {
    return `${value}/10`;
  }
  if (field === 'primaryPositions' && Array.isArray(value)) {
    return value.join(' / ');
  }
  if (field === 'number') {
    return `#${value}`;
  }
  if (field === 'status') {
    if (value === 'fit') return 'Fit';
    if (value === 'angeschlagen') return 'Angeschlagen';
    if (value === 'fehlt') return 'Fehlt';
  }
  if (field === 'foot') {
    if (value === 'rechts') return 'Rechts';
    if (value === 'links') return 'Links';
    if (value === 'beidfüßig') return 'Beidfüßig';
  }
  return String(value ?? '');
}

/**
 * Strips codec parameters (e.g. "audio/webm;codecs=opus" -> "audio/webm") and verifies
 * the MIME type is a supported audio format.
 */
export function sanitizeAudioMimeType(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0].trim().toLowerCase();
  const allowed = new Set([
    'audio/webm',
    'audio/mp3',
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
    'audio/flac',
  ]);
  if (!allowed.has(base)) return null;
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  return base;
}

/**
 * Validates, clamps, and normalizes raw Gemini structured classification JSON into a safe
 * Partial<Player> patch and human-readable keyword -> trigger mappings.
 */
export function normalizeClassificationResult(
  raw: RawAiPlayerClassification,
  transcript: string,
  currentPlayer?: Partial<Player> | null
): NormalizedClassificationResponse {
  const patch: Partial<Player> = {};
  const u = raw.updates ?? {};

  // 1. Apply structured updates object if present
  applyRawFieldValue(patch, 'name', u.name);
  applyRawFieldValue(patch, 'number', u.number);
  applyRawFieldValue(patch, 'foot', u.foot);
  applyRawFieldValue(patch, 'primaryPositions', u.primaryPositions);
  applyRawFieldValue(patch, 'pace', u.pace);
  applyRawFieldValue(patch, 'technique', u.technique);
  applyRawFieldValue(patch, 'defense', u.defense);
  applyRawFieldValue(patch, 'status', u.status);

  // 2. Apply trigger values directly so triggers and patch stay 100% in sync
  if (Array.isArray(raw.triggers)) {
    for (const t of raw.triggers) {
      const field = t.field as ClassifiedField;
      if (!VALID_FIELDS.has(field)) continue;
      if (t.value !== undefined && t.value !== null && String(t.value).trim() !== '') {
        applyRawFieldValue(patch, field, t.value);
      }
    }
  }

  // 3. Build normalized triggers matched strictly to fields actually present in patch
  const triggers: ClassificationTrigger[] = [];
  const seenFields = new Set<ClassifiedField>();

  if (Array.isArray(raw.triggers)) {
    for (const t of raw.triggers) {
      const field = t.field as ClassifiedField;
      if (!VALID_FIELDS.has(field)) continue;
      if (patch[field] === undefined) continue;
      if (seenFields.has(field)) continue;
      seenFields.add(field);

      const prevRaw = currentPlayer ? currentPlayer[field] : undefined;
      triggers.push({
        keyword: (t.keyword ?? '').trim() || CLASSIFIED_FIELD_LABELS[field],
        field,
        fieldLabel: CLASSIFIED_FIELD_LABELS[field],
        previousValue:
          prevRaw !== undefined ? formatFieldValue(field, prevRaw) : undefined,
        newValue: formatFieldValue(field, patch[field]),
        reason: (t.reason ?? '').trim() || `Klassifiziert auf ${formatFieldValue(field, patch[field])}`,
      });
    }
  }

  // Ensure every patched field appears in triggers; in update mode, drop untouched no-op echoes
  const patchKeys = Object.keys(patch) as ClassifiedField[];
  for (const field of patchKeys) {
    if (seenFields.has(field)) continue;
    const prevRaw = currentPlayer ? currentPlayer[field] : undefined;
    const prevFmt = prevRaw !== undefined ? formatFieldValue(field, prevRaw) : undefined;
    const nextFmt = formatFieldValue(field, patch[field]);

    if (currentPlayer && prevFmt !== undefined && prevFmt === nextFmt) {
      delete patch[field];
      continue;
    }

    triggers.push({
      keyword: CLASSIFIED_FIELD_LABELS[field],
      field,
      fieldLabel: CLASSIFIED_FIELD_LABELS[field],
      previousValue: prevFmt,
      newValue: nextFmt,
      reason: `Auf ${nextFmt} gesetzt.`,
    });
  }

  const summary =
    typeof raw.summary === 'string' && raw.summary.trim().length > 0
      ? raw.summary.trim()
      : triggers.length > 0
        ? `${triggers.length} ${triggers.length === 1 ? 'Wert' : 'Werte'} aus deiner Eingabe klassifiziert.`
        : 'Keine eindeutigen Spieler-Attribute in der Eingabe erkannt.';

  return {
    transcript: transcript.trim(),
    summary,
    patch,
    triggers,
  };
}
