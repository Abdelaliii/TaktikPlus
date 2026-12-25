import {
  AgeGroup,
  AppDataState,
  FixtureCompetition,
  FixtureStatus,
  FormationId,
  GameFormat,
  ImprintInfo,
  LeagueFixture,
  MatchDuration,
} from '../types/tactics';
import { FORMATIONS } from '../engine/formations';
import { inferAgeGroupFromFormat, isValidAgeGroup } from '../engine/ageGroups';
import { createInitialDemoState } from './demoData';

const STORAGE_KEY = 'taktikpuls_state_v1';
const IMPRINT_KEY = 'taktikpuls_imprint_v1';
const LOCAL_TEAMS_KEY = 'taktikpuls_local_teams_v1';
const LEAGUE_SCOPE_PREFIX = 'taktikpuls_league_overlay_v1_';

export interface ScopedLeagueOverlay {
  leagueName?: string;
  externalTeamUrl?: string;
  leagueFixtures: LeagueFixture[];
}

export function sanitizeExternalUrl(url: string | undefined | null): string | undefined {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 400);
  return undefined;
}

export function normalizeLeagueFixtures(raw: unknown): LeagueFixture[] {
  if (!Array.isArray(raw)) return [];
  const validStatus = new Set<FixtureStatus>(['scheduled', 'played', 'postponed']);
  const validComp = new Set<FixtureCompetition>(['Liga', 'Pokal', 'Testspiel']);
  const out: LeagueFixture[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Partial<LeagueFixture> | null;
    if (!item || typeof item !== 'object') continue;
    const homeTeam = typeof item.homeTeam === 'string' ? item.homeTeam.trim().slice(0, 80) : '';
    const awayTeam = typeof item.awayTeam === 'string' ? item.awayTeam.trim().slice(0, 80) : '';
    if (!homeTeam || !awayTeam) continue;
    const date =
      typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date.trim())
        ? item.date.trim()
        : new Date().toISOString().slice(0, 10);
    const hasScores =
      typeof item.homeGoals === 'number' &&
      Number.isFinite(item.homeGoals) &&
      typeof item.awayGoals === 'number' &&
      Number.isFinite(item.awayGoals);
    const status: FixtureStatus =
      item.status && validStatus.has(item.status)
        ? item.status
        : hasScores
          ? 'played'
          : 'scheduled';
    const competition: FixtureCompetition =
      item.competition && validComp.has(item.competition) ? item.competition : 'Liga';

    out.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 100)
          : `fix_${i}_${Date.now()}`,
      season:
        typeof item.season === 'string' && item.season.trim()
          ? item.season.trim().slice(0, 16)
          : '2026/27',
      matchday:
        typeof item.matchday === 'number' && Number.isFinite(item.matchday) && item.matchday > 0
          ? Math.min(60, Math.round(item.matchday))
          : undefined,
      date,
      time:
        typeof item.time === 'string' && /^\d{1,2}:\d{2}$/.test(item.time.trim())
          ? item.time.trim()
          : undefined,
      competition,
      homeTeam,
      awayTeam,
      homeGoals:
        status === 'played' && hasScores
          ? Math.max(0, Math.min(30, Math.round(item.homeGoals as number)))
          : undefined,
      awayGoals:
        status === 'played' && hasScores
          ? Math.max(0, Math.min(30, Math.round(item.awayGoals as number)))
          : undefined,
      status,
      homeOpponentId:
        typeof item.homeOpponentId === 'string' && item.homeOpponentId.trim()
          ? item.homeOpponentId.trim()
          : undefined,
      awayOpponentId:
        typeof item.awayOpponentId === 'string' && item.awayOpponentId.trim()
          ? item.awayOpponentId.trim()
          : undefined,
      linkedMatchId:
        typeof item.linkedMatchId === 'string' && item.linkedMatchId.trim()
          ? item.linkedMatchId.trim()
          : undefined,
      notes:
        typeof item.notes === 'string' && item.notes.trim()
          ? item.notes.trim().slice(0, 300)
          : undefined,
    });
  }
  return out;
}

export function loadScopedLeagueOverlay(scopeKey: string): ScopedLeagueOverlay | null {
  try {
    const raw = window.localStorage.getItem(`${LEAGUE_SCOPE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScopedLeagueOverlay>;
    return {
      leagueName:
        typeof parsed.leagueName === 'string' && parsed.leagueName.trim()
          ? parsed.leagueName.trim().slice(0, 80)
          : undefined,
      externalTeamUrl: sanitizeExternalUrl(parsed.externalTeamUrl),
      leagueFixtures: normalizeLeagueFixtures(parsed.leagueFixtures),
    };
  } catch {
    return null;
  }
}

export function saveScopedLeagueOverlay(scopeKey: string, overlay: ScopedLeagueOverlay): void {
  try {
    window.localStorage.setItem(
      `${LEAGUE_SCOPE_PREFIX}${scopeKey}`,
      JSON.stringify({
        leagueName: overlay.leagueName?.trim().slice(0, 80) || undefined,
        externalTeamUrl: sanitizeExternalUrl(overlay.externalTeamUrl),
        leagueFixtures: normalizeLeagueFixtures(overlay.leagueFixtures),
      })
    );
  } catch {
    // Ignore storage quota errors silently
  }
}

export interface LocalTeamBundle {
  id: string;
  name: string;
  state: AppDataState;
}

function normalizeLoadedState(parsed: Partial<AppDataState>): AppDataState {
  const gameFormat: GameFormat =
    parsed.gameFormat === '9v9' || parsed.gameFormat === '7v7' ? parsed.gameFormat : '11v11';
  const matchDuration: MatchDuration =
    parsed.matchDuration === 50 ||
    parsed.matchDuration === 60 ||
    parsed.matchDuration === 70 ||
    parsed.matchDuration === 80 ||
    parsed.matchDuration === 90
      ? parsed.matchDuration
      : gameFormat === '7v7'
        ? 50
        : gameFormat === '9v9'
          ? 60
          : 90;
  const ageGroup: AgeGroup = isValidAgeGroup(parsed.ageGroup)
    ? parsed.ageGroup
    : inferAgeGroupFromFormat(gameFormat, matchDuration);
  const activeFormation: FormationId =
    parsed.activeFormation && FORMATIONS[parsed.activeFormation]
      ? parsed.activeFormation
      : gameFormat === '9v9'
        ? '3-3-2'
        : gameFormat === '7v7'
          ? '2-3-1'
          : '4-3-3';

  return {
    clubName:
      typeof parsed.clubName === 'string' && parsed.clubName.trim()
        ? parsed.clubName
        : 'SV Eintracht Nordstadt',
    leagueName:
      typeof parsed.leagueName === 'string' && parsed.leagueName.trim()
        ? parsed.leagueName.trim().slice(0, 80)
        : undefined,
    externalTeamUrl: sanitizeExternalUrl(parsed.externalTeamUrl),
    ageGroup,
    players: parsed.players ?? [],
    matches: parsed.matches ?? [],
    opponents: parsed.opponents ?? [],
    leagueFixtures: normalizeLeagueFixtures(parsed.leagueFixtures),
    activeOpponentId: parsed.activeOpponentId ?? parsed.opponents?.[0]?.id ?? '',
    activeFormation,
    lineup: parsed.lineup ?? {},
    gameFormat,
    matchDuration,
    activeSeason: typeof parsed.activeSeason === 'string' ? parsed.activeSeason : 'alle',
    recencyWeighting:
      typeof parsed.recencyWeighting === 'boolean' ? parsed.recencyWeighting : true,
  };
}

export function loadAppState(): AppDataState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialDemoState();
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    if (
      !parsed ||
      !Array.isArray(parsed.players) ||
      !Array.isArray(parsed.matches) ||
      !Array.isArray(parsed.opponents) ||
      parsed.players.length === 0 ||
      parsed.opponents.length === 0
    ) {
      return createInitialDemoState();
    }
    return normalizeLoadedState(parsed);
  } catch {
    return createInitialDemoState();
  }
}

export function saveAppState(state: AppDataState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors silently in restricted storage contexts
  }
}

export function loadLocalTeams(fallbackState: AppDataState): LocalTeamBundle[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_TEAMS_KEY);
    if (!raw) {
      return [{ id: 'local-default', name: fallbackState.clubName, state: fallbackState }];
    }
    const parsed = JSON.parse(raw) as LocalTeamBundle[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [{ id: 'local-default', name: fallbackState.clubName, state: fallbackState }];
    }
    return parsed.map((t) => ({
      id: t.id,
      name: t.name || t.state.clubName,
      state: normalizeLoadedState(t.state),
    }));
  } catch {
    return [{ id: 'local-default', name: fallbackState.clubName, state: fallbackState }];
  }
}

export function saveLocalTeams(teams: LocalTeamBundle[]): void {
  try {
    window.localStorage.setItem(LOCAL_TEAMS_KEY, JSON.stringify(teams));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadImprintInfo(): ImprintInfo {
  try {
    const raw = window.localStorage.getItem(IMPRINT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ImprintInfo>;
      return {
        operatorName: parsed.operatorName ?? '',
        streetAddress: parsed.streetAddress ?? '',
        cityPostal: parsed.cityPostal ?? '',
        contactEmail: parsed.contactEmail ?? '',
        clubOrOrg: parsed.clubOrOrg ?? '',
      };
    }
  } catch {
    // Ignore
  }
  return {
    operatorName: '',
    streetAddress: '',
    cityPostal: '',
    contactEmail: '',
    clubOrOrg: '',
  };
}

export function saveImprintInfo(info: ImprintInfo): void {
  try {
    window.localStorage.setItem(IMPRINT_KEY, JSON.stringify(info));
  } catch {
    // Ignore
  }
}

export function validateImportedState(
  jsonText: string
): { ok: true; data: AppDataState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as Partial<AppDataState>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Ungültiges JSON-Format.' };
    }
    if (!Array.isArray(parsed.players) || parsed.players.length === 0) {
      return { ok: false, error: 'Die Datei enthält keine gültige Spielerliste ("players").' };
    }
    if (!Array.isArray(parsed.matches)) {
      return { ok: false, error: 'Die Datei enthält kein gültiges Spiele-Array ("matches").' };
    }
    if (!Array.isArray(parsed.opponents) || parsed.opponents.length === 0) {
      return { ok: false, error: 'Die Datei enthält keine Gegnerprofile ("opponents").' };
    }
    return { ok: true, data: normalizeLoadedState(parsed) };
  } catch {
    return { ok: false, error: 'Datei konnte nicht als JSON gelesen werden.' };
  }
}

/**
 * Parses a pasted multiline list of player names (e.g. "12 Tim Bauer (IV)" or "Max Mustermann")
 * into lightweight Player objects with sensible defaults.
 */
export function parseBulkPlayerList(
  rawText: string,
  existingNumbers: Set<number>
): Array<{ name: string; number: number; primaryPosition: 'TW' | 'LV' | 'IV' | 'RV' | 'ZDM' | 'ZM' | 'ZOM' | 'LA' | 'RA' | 'ST' }> {
  const validPos = new Set(['TW', 'LV', 'IV', 'RV', 'ZDM', 'ZM', 'ZOM', 'LA', 'RA', 'ST']);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const usedNums = new Set(existingNumbers);
  const nextAvailableNum = () => {
    let n = 1;
    while (usedNums.has(n)) n += 1;
    usedNums.add(n);
    return n;
  };

  const results: Array<{
    name: string;
    number: number;
    primaryPosition: 'TW' | 'LV' | 'IV' | 'RV' | 'ZDM' | 'ZM' | 'ZOM' | 'LA' | 'RA' | 'ST';
  }> = [];

  for (const line of lines) {
    let text = line;
    let parsedNum: number | null = null;
    let parsedPos: 'TW' | 'LV' | 'IV' | 'RV' | 'ZDM' | 'ZM' | 'ZOM' | 'LA' | 'RA' | 'ST' = 'ZM';

    // Optional leading jersey number like "14 " or "#14 "
    const numMatch = text.match(/^#?(\d{1,2})\s+(.+)$/);
    if (numMatch) {
      parsedNum = Number(numMatch[1]);
      text = numMatch[2].trim();
    }

    // Optional position in parentheses or trailing token like "(IV)" or "- LA"
    const posMatch = text.match(/[\s(-]+(TW|LV|IV|RV|ZDM|ZM|ZOM|LA|RA|ST)\)?$/i);
    if (posMatch) {
      const upper = posMatch[1].toUpperCase();
      if (validPos.has(upper)) {
        parsedPos = upper as typeof parsedPos;
        text = text.slice(0, posMatch.index).trim();
      }
    }

    if (!text) continue;
    const finalNum =
      parsedNum !== null && parsedNum >= 1 && parsedNum <= 99 && !usedNums.has(parsedNum)
        ? (usedNums.add(parsedNum), parsedNum)
        : nextAvailableNum();

    results.push({
      name: text,
      number: finalNum,
      primaryPosition: parsedPos,
    });
  }

  return results;
}
