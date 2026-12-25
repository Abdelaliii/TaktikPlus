import { searchGermanWikipediaClub, WikipediaClubExtract } from './wikipediaClubLookup';

export interface OpenLigaTableEntry {
  teamInfoId?: number;
  teamName: string;
  shortName?: string;
  points: number;
  opponentGoals: number;
  goals: number;
  matches: number;
  won: number;
  lost: number;
  draw: number;
  goalDiff: number;
}

export interface OpenLigaClubStats {
  leagueShortcut: string;
  leagueLabel: string;
  season: string;
  teamName: string;
  rank: number;
  totalTeams: number;
  matches: number;
  won: number;
  draw: number;
  lost: number;
  goals: number;
  opponentGoals: number;
  goalDiff: number;
  points: number;
  goalsPerMatch: number;
  concededPerMatch: number;
  winRatePct: number;
  sourceUrl: string;
}

export interface SportsDbMatchSummary {
  date: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  league: string;
}

export interface SportsDbClubData {
  teamId: string;
  name: string;
  alternateNames: string;
  league: string;
  stadium: string;
  formedYear: string;
  description: string;
  recentMatches: SportsDbMatchSummary[];
  sourceUrl: string;
}

export interface PublicClubResearchResult {
  openLiga: OpenLigaClubStats | null;
  sportsDb: SportsDbClubData | null;
  wikipedia: WikipediaClubExtract[];
  sources: Array<{ web: { uri: string; title: string } }>;
  dossierText: string;
  hasQuantitativeStats: boolean;
  hasAnySource: boolean;
}

interface LeagueDefinition {
  shortcut: string;
  season: string;
  label: string;
  tier: number;
}

const OPENLIGA_LEAGUES: LeagueDefinition[] = [
  { shortcut: 'bl1', season: '2025', label: '1. Bundesliga 2025/26', tier: 1 },
  { shortcut: 'bl2', season: '2025', label: '2. Bundesliga 2025/26', tier: 2 },
  { shortcut: 'bl3', season: '2025', label: '3. Liga 2025/26', tier: 3 },
  { shortcut: 'rlno', season: '2025', label: 'Regionalliga Nordost 2025/26', tier: 4 },
  { shortcut: 'RLW', season: '2024', label: 'Regionalliga West 2024/25', tier: 4 },
  { shortcut: 'regio-bayern', season: '2026', label: 'Regionalliga Bayern 2026/27', tier: 4 },
  { shortcut: 'OLW', season: '2024', label: 'Oberliga Westfalen 2024/25', tier: 5 },
  { shortcut: 'ffb1', season: '2026', label: '1. Frauen-Bundesliga 2026/27', tier: 1 },
];

const CLUB_ALIAS_MAP: Record<string, string[]> = {
  bvb: ['borussia dortmund'],
  hsv: ['hamburger sv'],
  fck: ['1 fc kaiserslautern', 'kaiserslautern'],
  sge: ['eintracht frankfurt'],
  fcb: ['fc bayern muenchen', 'bayern muenchen'],
  bmg: ['borussia moenchengladbach'],
  rbl: ['rb leipzig'],
  vfb: ['vfb stuttgart'],
  fcu: ['1 fc union berlin', 'union berlin'],
  fcs: ['1 fc saarbruecken', 'saarbruecken'],
  rwe: ['rot weiss essen'],
  msv: ['msv duisburg'],
  fcc: ['fc carl zeiss jena', 'carl zeiss jena'],
  svm: ['sv meppen'],
  ksc: ['karlsruher sc'],
  f95: ['fortuna duesseldorf'],
  s04: ['fc schalke 04', 'schalke 04'],
  svw: ['sv werder bremen', 'werder bremen'],
  tsg: ['tsg 1899 hoffenheim', 'tsg hoffenheim'],
};

const OPENLIGA_TABLE_CACHE = new Map<
  string,
  { expiresAt: number; entries: OpenLigaTableEntry[] }
>();

const PUBLIC_API_USER_AGENT =
  'TaktikPuls/1.1 (https://taktikpuls.app; coaching@taktikpuls.app)';

export function normalizeClubNameForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(e\s*v|ev|ev\.|fc|sv|sc|sg|tsg|tsv|vfl|vfb|spvgg|tus|bsc|ksv|fsv|ssv|fk|bv|1|04|05|07|09|1848|1860|1899|1900|1904|1910|1912)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRawAscii(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Scores how closely a candidate team name matches a user query (0 = no match, higher = better).
 */
export function scoreClubNameMatch(query: string, candidateName: string, shortName = ''): number {
  const rawQuery = normalizeRawAscii(query);
  const rawCand = normalizeRawAscii(candidateName);
  const rawShort = normalizeRawAscii(shortName);

  if (!rawQuery || !rawCand) return 0;

  // Check well-known German club abbreviations (BVB, HSV, SGE, etc.)
  const aliases = CLUB_ALIAS_MAP[rawQuery] ?? [];
  for (const alias of aliases) {
    if (rawCand === alias || rawCand.includes(alias)) return 100;
  }

  if (rawQuery === rawCand || (rawShort && rawQuery === rawShort)) return 100;

  const coreQuery = normalizeClubNameForMatch(query);
  const coreCand = normalizeClubNameForMatch(candidateName);
  const coreShort = normalizeClubNameForMatch(shortName);

  if (!coreQuery || !coreCand) return 0;
  if (coreQuery === coreCand || (coreShort && coreQuery === coreShort)) return 95;

  // Avoid matching a 2nd/reserve team ("II" / "U23") unless explicitly queried
  const queryWantsReserve = /\b(ii|2|u23|u21|u19|u17|frauen|damen)\b/i.test(query);
  const candIsReserve = /\b(ii|u23|u21|u19|u17|frauen|damen)\b/i.test(candidateName);
  const reservePenalty = !queryWantsReserve && candIsReserve ? -35 : 0;

  if (coreCand.includes(coreQuery) && coreQuery.length >= 4) {
    return Math.max(0, 82 + reservePenalty);
  }
  if (coreQuery.includes(coreCand) && coreCand.length >= 4) {
    return Math.max(0, 76 + reservePenalty);
  }

  const queryTokens = coreQuery.split(' ').filter((t) => t.length >= 3);
  const candTokens = new Set(coreCand.split(' ').filter((t) => t.length >= 3));
  if (queryTokens.length === 0 || candTokens.size === 0) return 0;

  let overlap = 0;
  for (const t of queryTokens) {
    if (candTokens.has(t)) overlap++;
  }
  const ratio = overlap / Math.max(queryTokens.length, candTokens.size);
  if (overlap >= 1 && ratio >= 0.5) {
    return Math.max(0, Math.round(65 * ratio) + 15 + reservePenalty);
  }

  return 0;
}

export function matchOpenLigaTeam(
  query: string,
  entries: OpenLigaTableEntry[],
  league: LeagueDefinition
): { score: number; stats: OpenLigaClubStats } | null {
  let bestScore = 0;
  let bestIdx = -1;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || typeof entry.teamName !== 'string') continue;
    const score = scoreClubNameMatch(query, entry.teamName, entry.shortName ?? '');
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx < 0 || bestScore < 60) return null;
  const entry = entries[bestIdx];
  const matches = Math.max(0, Number(entry.matches) || 0);
  if (matches === 0) return null;

  const goals = Math.max(0, Number(entry.goals) || 0);
  const opponentGoals = Math.max(0, Number(entry.opponentGoals) || 0);
  const won = Math.max(0, Number(entry.won) || 0);
  const draw = Math.max(0, Number(entry.draw) || 0);
  const lost = Math.max(0, Number(entry.lost) || 0);
  const points = Number(entry.points) || 0;
  const goalDiff = Number(entry.goalDiff) || goals - opponentGoals;

  return {
    score: bestScore,
    stats: {
      leagueShortcut: league.shortcut,
      leagueLabel: league.label,
      season: league.season,
      teamName: entry.teamName,
      rank: bestIdx + 1,
      totalTeams: entries.length,
      matches,
      won,
      draw,
      lost,
      goals,
      opponentGoals,
      goalDiff,
      points,
      goalsPerMatch: Number((goals / matches).toFixed(2)),
      concededPerMatch: Number((opponentGoals / matches).toFixed(2)),
      winRatePct: Math.round((won / matches) * 100),
      sourceUrl: `https://api.openligadb.de/getbltable/${encodeURIComponent(league.shortcut)}/${encodeURIComponent(league.season)}`,
    },
  };
}

async function fetchOpenLigaTable(
  league: LeagueDefinition,
  fetchImpl: typeof fetch
): Promise<OpenLigaTableEntry[]> {
  const cacheKey = `${league.shortcut}:${league.season}`;
  const cached = OPENLIGA_TABLE_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.entries;
  }

  try {
    const resp = await fetchImpl(
      `https://api.openligadb.de/getbltable/${encodeURIComponent(league.shortcut)}/${encodeURIComponent(league.season)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': PUBLIC_API_USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as unknown;
    if (!Array.isArray(json)) return [];

    const entries = json.filter(
      (item): item is OpenLigaTableEntry =>
        Boolean(item && typeof item === 'object' && typeof (item as OpenLigaTableEntry).teamName === 'string')
    );

    OPENLIGA_TABLE_CACHE.set(cacheKey, {
      expiresAt: Date.now() + 30 * 60 * 1000,
      entries,
    });
    return entries;
  } catch {
    return [];
  }
}

async function searchOpenLigaClub(
  clubQuery: string,
  leagueHint: string,
  fetchImpl: typeof fetch
): Promise<OpenLigaClubStats | null> {
  const hintLower = leagueHint.toLowerCase();
  const wantsWomen = /frauen|damen/i.test(`${clubQuery} ${leagueHint}`);

  const leaguesToCheck = OPENLIGA_LEAGUES.filter((l) =>
    wantsWomen ? true : l.shortcut !== 'ffb1'
  ).sort((a, b) => {
    const aHint = hintLower && a.label.toLowerCase().includes(hintLower) ? 1 : 0;
    const bHint = hintLower && b.label.toLowerCase().includes(hintLower) ? 1 : 0;
    return bHint - aHint || a.tier - b.tier;
  });

  const tables = await Promise.all(
    leaguesToCheck.map(async (league) => ({
      league,
      entries: await fetchOpenLigaTable(league, fetchImpl),
    }))
  );

  let best: { score: number; stats: OpenLigaClubStats } | null = null;
  for (const { league, entries } of tables) {
    const match = matchOpenLigaTeam(clubQuery, entries, league);
    if (match && (!best || match.score > best.score)) {
      best = match;
    }
  }

  return best?.stats ?? null;
}

async function searchTheSportsDbClub(
  clubQuery: string,
  fetchImpl: typeof fetch
): Promise<SportsDbClubData | null> {
  try {
    const url = `https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(clubQuery)}`;
    const resp = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent': PUBLIC_API_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return null;

    const json = (await resp.json()) as {
      teams?: Array<{
        idTeam?: string;
        strSport?: string;
        strTeam?: string;
        strTeamAlternate?: string;
        strLeague?: string;
        strStadium?: string;
        intFormedYear?: string;
        strDescriptionDE?: string;
        strDescriptionEN?: string;
      }> | null;
    };

    const soccerTeams = (json.teams ?? []).filter(
      (t) =>
        t &&
        typeof t.idTeam === 'string' &&
        typeof t.strTeam === 'string' &&
        (!t.strSport || t.strSport.toLowerCase() === 'soccer')
    );

    if (soccerTeams.length === 0) return null;

    let bestTeam = soccerTeams[0];
    let bestScore = -1;
    for (const t of soccerTeams) {
      const s1 = scoreClubNameMatch(clubQuery, t.strTeam ?? '');
      const s2 = t.strTeamAlternate
        ? Math.max(
            ...t.strTeamAlternate.split(',').map((alt) => scoreClubNameMatch(clubQuery, alt.trim()))
          )
        : 0;
      const score = Math.max(s1, s2);
      if (score > bestScore) {
        bestScore = score;
        bestTeam = t;
      }
    }

    if (bestScore < 55 || !bestTeam.idTeam || !bestTeam.strTeam) {
      return null;
    }

    let recentMatches: SportsDbMatchSummary[] = [];
    try {
      const eventsResp = await fetchImpl(
        `https://www.thesportsdb.com/api/v1/json/123/eventslast.php?id=${encodeURIComponent(bestTeam.idTeam)}`,
        {
          method: 'GET',
          headers: {
            'User-Agent': PUBLIC_API_USER_AGENT,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(3500),
        }
      );
      if (eventsResp.ok) {
        const eventsJson = (await eventsResp.json()) as {
          results?: Array<{
            dateEvent?: string;
            strHomeTeam?: string;
            strAwayTeam?: string;
            intHomeScore?: string | number | null;
            intAwayScore?: string | number | null;
            strLeague?: string;
          }> | null;
        };
        recentMatches = (eventsJson.results ?? [])
          .filter((e) => e.strHomeTeam && e.strAwayTeam)
          .slice(0, 5)
          .map((e) => ({
            date: String(e.dateEvent ?? ''),
            homeTeam: String(e.strHomeTeam ?? ''),
            awayTeam: String(e.strAwayTeam ?? ''),
            homeScore: e.intHomeScore != null && e.intHomeScore !== '' ? Number(e.intHomeScore) : null,
            awayScore: e.intAwayScore != null && e.intAwayScore !== '' ? Number(e.intAwayScore) : null,
            league: String(e.strLeague ?? bestTeam.strLeague ?? ''),
          }));
      }
    } catch {
      // Optional enrichment; keep club profile even if last matches fail
    }

    const description = (bestTeam.strDescriptionDE || bestTeam.strDescriptionEN || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 900);

    return {
      teamId: bestTeam.idTeam,
      name: bestTeam.strTeam,
      alternateNames: bestTeam.strTeamAlternate ?? '',
      league: bestTeam.strLeague ?? '',
      stadium: bestTeam.strStadium ?? '',
      formedYear: bestTeam.intFormedYear ?? '',
      description,
      recentMatches,
      sourceUrl: `https://www.thesportsdb.com/team/${encodeURIComponent(bestTeam.idTeam)}`,
    };
  } catch {
    return null;
  }
}

export function formatPublicClubDossier(
  openLiga: OpenLigaClubStats | null,
  sportsDb: SportsDbClubData | null,
  wikipedia: WikipediaClubExtract[]
): string {
  const sections: string[] = [];

  if (openLiga) {
    sections.push(
      [
        `=== AKTUELLE LIGATABELLE (OpenLigaDB – ${openLiga.leagueLabel}) ===`,
        `Team: ${openLiga.teamName}`,
        `Tabellenplatz: ${openLiga.rank} von ${openLiga.totalTeams}`,
        `Bilanz: ${openLiga.matches} Spiele | ${openLiga.won} Siege, ${openLiga.draw} Unentschieden, ${openLiga.lost} Niederlagen (${openLiga.points} Punkte, Siegquote ${openLiga.winRatePct}%)`,
        `Torverhältnis: ${openLiga.goals}:${openLiga.opponentGoals} (Differenz ${openLiga.goalDiff >= 0 ? `+${openLiga.goalDiff}` : openLiga.goalDiff})`,
        `Schnitt pro Spiel: ${openLiga.goalsPerMatch} geschossene Tore/Spiel | ${openLiga.concededPerMatch} Gegentore/Spiel`,
      ].join('\n')
    );
  }

  if (sportsDb) {
    const lines = [
      `=== VEREINSDATEN & LETZTE SPIELE (TheSportsDB) ===`,
      `Verein: ${sportsDb.name}${sportsDb.alternateNames ? ` (${sportsDb.alternateNames})` : ''}`,
      sportsDb.league ? `Wettbewerb: ${sportsDb.league}` : '',
      sportsDb.stadium ? `Stadion: ${sportsDb.stadium}` : '',
      sportsDb.formedYear ? `Gründung: ${sportsDb.formedYear}` : '',
      sportsDb.description ? `Profil: ${sportsDb.description}` : '',
    ].filter(Boolean);

    if (sportsDb.recentMatches.length > 0) {
      lines.push(
        'Letzte Spiele: ' +
          sportsDb.recentMatches
            .map(
              (m) =>
                `${m.date}: ${m.homeTeam} ${m.homeScore ?? '?'}:${m.awayScore ?? '?'} ${m.awayTeam}`
            )
            .join(' | ')
      );
    }

    sections.push(lines.join('\n'));
  }

  if (wikipedia.length > 0) {
    sections.push(
      wikipedia
        .map((w, idx) => `=== WIKIPEDIA QUELLE ${idx + 1} (${w.title}) ===\n${w.extract}`)
        .join('\n\n')
    );
  }

  return sections.join('\n\n');
}

/**
 * Aggregates real public football data in parallel from OpenLigaDB (live German league tables),
 * TheSportsDB (club metadata + recent scores), and German Wikipedia REST API.
 */
export async function researchPublicClubData(
  clubQuery: string,
  leagueHint = '',
  fetchImpl: typeof fetch = fetch
): Promise<PublicClubResearchResult> {
  const [openLigaRes, sportsDbRes, wikiRes] = await Promise.allSettled([
    searchOpenLigaClub(clubQuery, leagueHint, fetchImpl),
    searchTheSportsDbClub(clubQuery, fetchImpl),
    searchGermanWikipediaClub(clubQuery, leagueHint, fetchImpl),
  ]);

  const openLiga = openLigaRes.status === 'fulfilled' ? openLigaRes.value : null;
  const sportsDb = sportsDbRes.status === 'fulfilled' ? sportsDbRes.value : null;
  const wikipedia = wikiRes.status === 'fulfilled' ? wikiRes.value : [];

  const sources: Array<{ web: { uri: string; title: string } }> = [];
  if (openLiga) {
    sources.push({
      web: {
        uri: openLiga.sourceUrl,
        title: `OpenLigaDB: ${openLiga.leagueLabel}`,
      },
    });
  }
  if (sportsDb) {
    sources.push({
      web: {
        uri: sportsDb.sourceUrl,
        title: `TheSportsDB: ${sportsDb.name}`,
      },
    });
  }
  for (const w of wikipedia) {
    sources.push({
      web: {
        uri: w.url,
        title: w.title,
      },
    });
  }

  const dossierText = formatPublicClubDossier(openLiga, sportsDb, wikipedia);
  const hasQuantitativeStats = Boolean(openLiga || (sportsDb && sportsDb.recentMatches.length > 0));
  const hasAnySource = sources.length > 0;

  return {
    openLiga,
    sportsDb,
    wikipedia,
    sources,
    dossierText,
    hasQuantitativeStats,
    hasAnySource,
  };
}
