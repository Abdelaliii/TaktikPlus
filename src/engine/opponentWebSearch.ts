import { OpponentProfile } from '../types/tactics';
import {
  deriveFallbackPerformanceProfile,
  normalizeStrongSide,
  OpponentAiPerformanceProfile,
} from './opponentAiClassifier';

export type OpponentWebSearchDataQuality = 'hoch' | 'mittel' | 'gering';

export interface OpponentWebSource {
  title: string;
  url: string;
  domain: string;
}

export interface RawOpponentWebSearchPayload {
  found?: boolean;
  name?: string;
  leagueContext?: string;
  pressingHeight?: number | string;
  buildupStrength?: number | string;
  wingFocus?: number | string;
  strongSide?: string;
  counterThreat?: number | string;
  setPieceThreat?: number | string;
  notes?: string;
  foundFacts?: unknown;
  summary?: string;
  dataQuality?: string;
  caveat?: string;
}

export interface NormalizedOpponentWebSearchResult {
  found: boolean;
  query: string;
  opponent: OpponentProfile;
  dataQuality: OpponentWebSearchDataQuality;
  summary: string;
  foundFacts: string[];
  caveat: string | null;
  sources: OpponentWebSource[];
  performanceProfile: OpponentAiPerformanceProfile;
}

function clampInt(val: unknown, fallback: number, min = 1, max = 10): number {
  const num =
    typeof val === 'number'
      ? val
      : typeof val === 'string'
        ? Number.parseInt(val.match(/-?\d+/)?.[0] ?? '', 10)
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function slugifyIdPart(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return ascii || 'club';
}

/**
 * Extracts a JSON object from raw model output (handles pure JSON, markdown fences, or prose-wrapped JSON).
 */
export function extractJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  // 1. Direct parse
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  // 2. Markdown ```json ... ``` block
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  // 3. First balanced { ... } span
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Validates and deduplicates web grounding chunks from Gemini Search Grounding.
 * Strictly permits only http: and https: URLs to prevent unsafe URI schemes.
 */
export function sanitizeWebSources(groundingChunks: unknown): OpponentWebSource[] {
  if (!Array.isArray(groundingChunks)) return [];

  const seenUrls = new Set<string>();
  const out: OpponentWebSource[] = [];

  for (const chunk of groundingChunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
    if (!web || typeof web.uri !== 'string') continue;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(web.uri.trim());
    } catch {
      continue;
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      continue;
    }

    const normalizedUrl = parsedUrl.toString();
    if (seenUrls.has(normalizedUrl)) continue;
    seenUrls.add(normalizedUrl);

    const domain = parsedUrl.hostname.replace(/^www\./i, '').slice(0, 60);
    const title = cleanStr(web.title, 110, domain);

    out.push({
      title,
      url: normalizedUrl,
      domain,
    });

    if (out.length >= 6) break;
  }

  return out;
}

function normalizeDataQuality(
  raw: unknown,
  sourceCount: number,
  factsCount: number
): OpponentWebSearchDataQuality {
  const lower = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (sourceCount === 0) return 'gering';
  if (lower === 'hoch' && sourceCount >= 2 && factsCount >= 2) return 'hoch';
  if (lower === 'mittel' || (lower === 'hoch' && sourceCount >= 1)) return 'mittel';
  if (lower === 'gering') return 'gering';
  if (sourceCount >= 2 && factsCount >= 2) return 'hoch';
  return 'mittel';
}

export function normalizeOpponentWebSearchResult(
  raw: RawOpponentWebSearchPayload,
  query: string,
  groundingChunks?: unknown,
  nowTimestamp = Date.now()
): NormalizedOpponentWebSearchResult {
  const cleanQuery = cleanStr(query, 140, 'Unbekannter Gegner');
  const sources = sanitizeWebSources(groundingChunks);

  const name = cleanStr(raw.name, 80, cleanQuery.slice(0, 80));
  const leagueContext = cleanStr(raw.leagueContext, 80, 'Web-Recherche · Amateur-/Ligaverein');
  const strongSide = normalizeStrongSide(String(raw.strongSide ?? '')) ?? 'ausgeglichen';

  const pressingHeight = clampInt(raw.pressingHeight, 5);
  const buildupStrength = clampInt(raw.buildupStrength, 5);
  const wingFocus = clampInt(raw.wingFocus, 5);
  const counterThreat = clampInt(raw.counterThreat, 5);
  const setPieceThreat = clampInt(raw.setPieceThreat, 5);

  const foundFacts = Array.isArray(raw.foundFacts)
    ? raw.foundFacts
        .map((f) => cleanStr(f, 150))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const dataQuality = normalizeDataQuality(raw.dataQuality, sources.length, foundFacts.length);
  const found = raw.found !== false && (sources.length > 0 || foundFacts.length > 0);

  const rawNotes = cleanStr(raw.notes, 560, '');
  const fallbackNotes =
    foundFacts.length > 0
      ? `Web-Recherche: ${foundFacts.join(' · ')}`.slice(0, 560)
      : `Web-Recherche zu ${name}: Wenig öffentliche Taktikdaten gefunden – Werte bitte nach eigener Beobachtung anpassen.`;

  const notes = rawNotes
    ? (rawNotes.startsWith('Web-Recherche') ? rawNotes : `Web-Recherche: ${rawNotes}`).slice(0, 600)
    : fallbackNotes.slice(0, 600);

  const suffix = Math.abs(Math.floor(nowTimestamp)).toString(36).slice(-5);
  const opponent: OpponentProfile = {
    id: `opp_web_${slugifyIdPart(name)}_${suffix}`,
    name,
    leagueContext,
    pressingHeight,
    buildupStrength,
    wingFocus,
    strongSide,
    counterThreat,
    setPieceThreat,
    notes,
  };

  const summary = cleanStr(
    raw.summary,
    220,
    found
      ? `Öffentliche Infos zu ${name} (${leagueContext}) gefunden und als Scouting-Profil aufbereitet.`
      : `Zu „${name}“ waren online kaum taktische Details auffindbar – ein neutrales Startprofil wurde vorbereitet.`
  );

  let caveat: string | null = cleanStr(raw.caveat, 220, '') || null;
  if (!caveat && dataQuality === 'gering') {
    caveat =
      'Für diesen Verein bzw. diese Liga lagen online nur wenige öffentliche Taktikdaten vor. Nutze die Sprachnotiz oder Regler zum Feinjustieren.';
  }

  return {
    found,
    query: cleanQuery,
    opponent,
    dataQuality,
    summary,
    foundFacts,
    caveat,
    sources,
    performanceProfile: deriveFallbackPerformanceProfile(opponent),
  };
}
