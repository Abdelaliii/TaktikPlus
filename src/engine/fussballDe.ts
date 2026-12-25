import { AgeGroup, GameFormat, MatchDuration } from '../types/tactics';
import { normalizeTeamKey } from './leagueAnalytics';

export interface FussballDeParsedUrl {
  teamId: string;
  canonicalUrl: string;
  season?: string;
  region?: string;
  rawSlug?: string;
  suggestedName: string;
}

export interface FussballDeTeamEntry {
  teamId: string;
  name: string;
  club: string;
  ageGroup: AgeGroup;
  gameFormat: GameFormat;
  matchDuration: MatchDuration;
  season: string;
  region: string;
  leagueName: string;
  url: string;
}

const KNOWN_REGIONS = new Set([
  'hessen',
  'bayern',
  'baden',
  'wuerttemberg',
  'suedbaden',
  'niedersachsen',
  'nordrhein',
  'westfalen',
  'mittelrhein',
  'niederrhein',
  'rheinland',
  'suedwest',
  'saarland',
  'berlin',
  'brandenburg',
  'hamburg',
  'bremen',
  'schleswig-holstein',
  'mecklenburg-vorpommern',
  'sachsen',
  'sachsen-anhalt',
  'thueringen',
]);

const REGION_DISPLAY: Record<string, string> = {
  hessen: 'Hessen',
  bayern: 'Bayern',
  baden: 'Baden',
  wuerttemberg: 'Württemberg',
  suedbaden: 'Südbaden',
  niedersachsen: 'Niedersachsen',
  nordrhein: 'Nordrhein',
  westfalen: 'Westfalen',
  mittelrhein: 'Mittelrhein',
  niederrhein: 'Niederrhein',
  rheinland: 'Rheinland',
  suedwest: 'Südwest',
  saarland: 'Saarland',
  berlin: 'Berlin',
  brandenburg: 'Brandenburg',
  hamburg: 'Hamburg',
  bremen: 'Bremen',
  'schleswig-holstein': 'Schleswig-Holstein',
  'mecklenburg-vorpommern': 'Mecklenburg-Vorpommern',
  sachsen: 'Sachsen',
  'sachsen-anhalt': 'Sachsen-Anhalt',
  thueringen: 'Thüringen',
};

const UPPER_PREFIXES = new Set([
  'sv',
  'svw',
  'sg',
  'fc',
  'sc',
  'tsv',
  'tv',
  'tus',
  'fsv',
  'skv',
  'jsg',
  'bsc',
  'ssv',
  'asv',
  'tsg',
  'ksv',
  'hsv',
  'vfl',
  'vfb',
  'spvgg',
  'fck',
  'sgf',
  'rw',
  'bw',
  'sw',
  'djk',
  'fv',
  'vv',
]);

const MIXED_ABBR: Record<string, string> = {
  vfb: 'VfB',
  vfl: 'VfL',
  spvgg: 'SpVgg',
  al: 'Al.',
  alem: 'Alem.',
  eintr: 'Eintr.',
  germ: 'Germ.',
  vikt: 'Vikt.',
  fort: 'Fort.',
  bor: 'Bor.',
  arm: 'Arm.',
  olymp: 'Olymp.',
  st: 'St.',
};

const UMLAUT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/koenigstaedten/gi, 'Königstädten'],
  [/muenchen/gi, 'München'],
  [/koeln/gi, 'Köln'],
  [/duesseldorf/gi, 'Düsseldorf'],
  [/nuernberg/gi, 'Nürnberg'],
  [/wuerzburg/gi, 'Würzburg'],
  [/moerfelden/gi, 'Mörfelden'],
  [/ruesselsheim/gi, 'Rüsselsheim'],
  [/goettingen/gi, 'Göttingen'],
  [/luebeck/gi, 'Lübeck'],
  [/muenster/gi, 'Münster'],
  [/saarbruecken/gi, 'Saarbrücken'],
  [/wuerttemberg/gi, 'Württemberg'],
  [/suedwest/gi, 'Südwest'],
  [/sued/gi, 'Süd'],
  [/weiss/gi, 'Weiß'],
  [/stael/gi, 'Stäl'],
  [/staedt/gi, 'städt'],
  [/oe/gi, 'ö'],
  [/ue/gi, 'ü'],
  [/ae/gi, 'ä'],
];

function applyGermanUmlauts(word: string): string {
  // Only convert known full-word patterns safely to avoid breaking words like "feuer" or "neuer"
  const lower = word.toLowerCase();
  if (lower === 'koenigstaedten') return 'Königstädten';
  if (lower === 'ruesselsheim') return 'Rüsselsheim';
  if (lower === 'moerfelden') return 'Mörfelden';
  if (lower === 'muenchen') return 'München';
  if (lower === 'koeln') return 'Köln';
  if (lower === 'duesseldorf') return 'Düsseldorf';
  if (lower === 'nuernberg') return 'Nürnberg';
  if (lower === 'wuerzburg') return 'Würzburg';
  if (lower === 'goettingen') return 'Göttingen';
  if (lower === 'luebeck') return 'Lübeck';
  if (lower === 'muenster') return 'Münster';
  if (lower === 'saarbruecken') return 'Saarbrücken';
  if (lower === 'wuerttemberg') return 'Württemberg';
  if (lower === 'sued') return 'Süd';
  if (lower === 'suedwest') return 'Südwest';
  if (lower === 'weiss') return 'Weiss';
  void UMLAUT_REPLACEMENTS;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function formatTeamSlug(rawSlug: string): { suggestedName: string; region?: string } {
  const parts = rawSlug
    .toLowerCase()
    .split('-')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return { suggestedName: 'Neues Team' };

  let region: string | undefined;
  const last = parts[parts.length - 1];
  if (KNOWN_REGIONS.has(last)) {
    region = REGION_DISPLAY[last] ?? last.charAt(0).toUpperCase() + last.slice(1);
    parts.pop();
  }

  // fussball.de slugs often repeat the club name after the team number:
  // e.g. "sv-al-koenigstaedten-1-alem-koenigstaedten" -> keep up to and including the team number ("1", "2", "ii", etc.)
  const teamNumIdx = parts.findIndex((p, idx) => idx >= 1 && /^([1-9]|1[0-9]|i{1,3}|iv)$/.test(p));
  const coreParts = teamNumIdx >= 1 ? parts.slice(0, teamNumIdx + 1) : parts;

  const formatted = coreParts.map((token) => {
    if (MIXED_ABBR[token]) return MIXED_ABBR[token];
    if (/^(i{1,3}|iv)$/i.test(token)) return token.toUpperCase();
    if (/^\d+$/.test(token)) return token;
    if (UPPER_PREFIXES.has(token)) return token.toUpperCase();
    return applyGermanUmlauts(token);
  });

  return {
    suggestedName: formatted.join(' '),
    region,
  };
}

function formatSeasonCode(code: string | undefined): string | undefined {
  if (!code || !/^\d{4}$/.test(code)) return undefined;
  const start = code.slice(0, 2);
  const end = code.slice(2, 4);
  return `20${start}/${end}`;
}

/**
 * Parses a fussball.de team URL like:
 * https://www.fussball.de/mannschaft/sv-al-koenigstaedten-1-alem-koenigstaedten-hessen/-/saison/2627/team-id/02TLJUL9FS000000VS5489BSVUCOJR2F#!/
 */
export function parseFussballDeTeamUrl(rawUrl: string): FussballDeParsedUrl | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  if (!/fussball\.de/i.test(trimmed)) return null;

  const teamIdMatch = trimmed.match(/\/team-id\/([A-Za-z0-9]+)/i);
  if (!teamIdMatch) return null;
  const teamId = teamIdMatch[1].toUpperCase();

  const seasonMatch = trimmed.match(/\/saison\/(\d{4})/i);
  const season = formatSeasonCode(seasonMatch?.[1]);

  const slugMatch = trimmed.match(/\/mannschaft\/([^/]+)/i);
  const rawSlug = slugMatch?.[1];

  // Check curated directory first for exact official name & metadata
  const known = KNOWN_FUSSBALLDE_TEAMS.find((t) => t.teamId.toUpperCase() === teamId);
  if (known) {
    return {
      teamId: known.teamId,
      canonicalUrl: known.url,
      season: season ?? known.season,
      region: known.region,
      rawSlug,
      suggestedName: known.name,
    };
  }

  const { suggestedName, region } = rawSlug
    ? formatTeamSlug(rawSlug)
    : { suggestedName: 'fussball.de Team', region: undefined };

  const cleanUrl = trimmed.replace(/#!.*$/, '').replace(/\/+$/, '');
  const canonicalUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;

  return {
    teamId,
    canonicalUrl,
    season,
    region,
    rawSlug,
    suggestedName,
  };
}

/**
 * Curated directory ("Topf") of verified fussball.de teams for instant one-click assignment.
 * Includes SV Al. Königstädten 1 (C-Jugend, Hessen) and its regional opponents so coaches
 * can immediately assign an existing team instead of typing a placeholder.
 */
export const KNOWN_FUSSBALLDE_TEAMS: FussballDeTeamEntry[] = [
  {
    teamId: '02TLJUL9FS000000VS5489BSVUCOJR2F',
    name: 'SV Al. Königstädten 1',
    club: 'SV Alemannia 07 Königstädten',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreisliga / Kreisfreundschaftsspiele',
    url: 'https://www.fussball.de/mannschaft/sv-al-koenigstaedten-1-alem-koenigstaedten-hessen/-/saison/2627/team-id/02TLJUL9FS000000VS5489BSVUCOJR2F',
  },
  {
    teamId: 'REG-SVW-MAINZ-II',
    name: 'SVW Mainz II',
    club: 'SV Weisenau / SVW Mainz',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Südwest',
    leagueName: 'C-Junioren Kreisfreundschaftsspiele',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/SVW%20Mainz%20II',
  },
  {
    teamId: 'REG-SV07-BISCHOFSHEIM-1',
    name: 'SV 07 Bischofsheim 1',
    club: 'SV 07 Bischofsheim',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreis Groß-Gerau',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/SV%2007%20Bischofsheim',
  },
  {
    teamId: 'REG-RW-WALLDORF-3',
    name: 'SV Rot-Weiss Walldorf 3',
    club: 'SV Rot-Weiss Walldorf',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreis Groß-Gerau',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/SV%20Rot-Weiss%20Walldorf',
  },
  {
    teamId: 'REG-VFB-GINSHEIM-II',
    name: 'VfB Ginsheim II',
    club: 'VfB Ginsheim',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreis Groß-Gerau',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/VfB%20Ginsheim',
  },
  {
    teamId: 'REG-SC-OPEL-RUESSELSHEIM',
    name: 'SC Opel Rüsselsheim',
    club: 'SC Opel Rüsselsheim',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreis Groß-Gerau',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/SC%20Opel%20R%C3%BCsselsheim',
  },
  {
    teamId: 'REG-SKV-MOERFELDEN',
    name: 'SKV Mörfelden',
    club: 'SKV Mörfelden',
    ageGroup: 'C-Jugend',
    gameFormat: '11v11',
    matchDuration: 70,
    season: '2026/27',
    region: 'Hessen',
    leagueName: 'C-Junioren Kreis Groß-Gerau',
    url: 'https://www.fussball.de/suche.ergebnis/-/suchbegriff/SKV%20M%C3%B6rfelden',
  },
];

export function searchKnownFussballDeTeams(query: string): FussballDeTeamEntry[] {
  const q = normalizeTeamKey(query);
  if (!q) return KNOWN_FUSSBALLDE_TEAMS;
  return KNOWN_FUSSBALLDE_TEAMS.filter((entry) => {
    const haystack = normalizeTeamKey(
      `${entry.name} ${entry.club} ${entry.ageGroup} ${entry.region} ${entry.leagueName} ${entry.teamId}`
    );
    return haystack.includes(q);
  });
}
