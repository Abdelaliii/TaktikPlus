import {
  CommonOpponentComparison,
  ConfidenceLevel,
  FixtureCompetition,
  HeadToHeadSummary,
  LeagueFixture,
  LeagueFormChar,
  LeagueStandingRow,
  MatchRecord,
  OpponentLeagueBriefing,
  OpponentProfile,
} from '../types/tactics';
import { clamp } from './statsEngine';

/**
 * Normalizes a German club/team name for reliable matching across fixtures,
 * match records, CSV imports, and opponent profiles.
 */
export function normalizeTeamKey(name: string): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[./_-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function teamsMatch(a: string, b: string): boolean {
  const ka = normalizeTeamKey(a);
  const kb = normalizeTeamKey(b);
  if (!ka || !kb) return false;
  return ka === kb;
}

export function findOpponentByTeamName(
  teamName: string,
  opponents: OpponentProfile[]
): OpponentProfile | undefined {
  const key = normalizeTeamKey(teamName);
  if (!key) return undefined;
  return opponents.find((o) => normalizeTeamKey(o.name) === key);
}

export function isOwnTeamFixture(fixture: LeagueFixture, ownClubName: string): boolean {
  return teamsMatch(fixture.homeTeam, ownClubName) || teamsMatch(fixture.awayTeam, ownClubName);
}

export function getResultChar(goalsFor: number, goalsAgainst: number): LeagueFormChar {
  if (goalsFor > goalsAgainst) return 'S';
  if (goalsFor < goalsAgainst) return 'N';
  return 'U';
}

export interface LeagueStandingsResult {
  standings: LeagueStandingRow[];
  leagueAvgGoalsPerTeam: number;
  playedFixtureCount: number;
}

/**
 * Computes full league standings, Home/Away splits, last-5 form, dynamic Elo ratings,
 * and Strength-of-Schedule (SOS) adjusted Attack/Defense indices across all played
 * league fixtures (including opponent-vs-opponent results).
 */
export function computeLeagueStandings(
  fixtures: LeagueFixture[],
  ownClubName: string,
  opponents: OpponentProfile[] = [],
  seasonFilter?: string
): LeagueStandingsResult {
  const ownKey = normalizeTeamKey(ownClubName);
  const opponentIdByKey = new Map<string, string>();
  for (const opp of opponents) {
    const k = normalizeTeamKey(opp.name);
    if (k) opponentIdByKey.set(k, opp.id);
  }

  const playedLiga = fixtures
    .filter((f) => {
      if (f.competition !== 'Liga') return false;
      if (f.status !== 'played') return false;
      if (typeof f.homeGoals !== 'number' || typeof f.awayGoals !== 'number') return false;
      if (seasonFilter && seasonFilter !== 'alle' && f.season !== seasonFilter) return false;
      return Boolean(normalizeTeamKey(f.homeTeam) && normalizeTeamKey(f.awayTeam));
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.matchday ?? 0) - (b.matchday ?? 0));

  interface Acc {
    teamKey: string;
    teamName: string;
    isOwnTeam: boolean;
    opponentId?: string;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    points: number;
    homePlayed: number;
    homePoints: number;
    homeGoalsFor: number;
    homeGoalsAgainst: number;
    awayPlayed: number;
    awayPoints: number;
    awayGoalsFor: number;
    awayGoalsAgainst: number;
    form: LeagueFormChar[];
    elo: number;
    opponentsFaced: string[];
  }

  const teams = new Map<string, Acc>();

  const ensureTeam = (name: string, explicitOppId?: string): Acc => {
    const key = normalizeTeamKey(name);
    let acc = teams.get(key);
    if (!acc) {
      const isOwn = Boolean(ownKey && key === ownKey);
      acc = {
        teamKey: key,
        teamName: isOwn ? ownClubName : name.trim(),
        isOwnTeam: isOwn,
        opponentId: isOwn ? undefined : explicitOppId ?? opponentIdByKey.get(key),
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        points: 0,
        homePlayed: 0,
        homePoints: 0,
        homeGoalsFor: 0,
        homeGoalsAgainst: 0,
        awayPlayed: 0,
        awayPoints: 0,
        awayGoalsFor: 0,
        awayGoalsAgainst: 0,
        form: [],
        elo: 1500,
        opponentsFaced: [],
      };
      teams.set(key, acc);
    } else if (!acc.opponentId && !acc.isOwnTeam) {
      acc.opponentId = explicitOppId ?? opponentIdByKey.get(key);
    }
    return acc;
  };

  let totalGoalsAllSides = 0;

  // Chronological pass for standings, splits, form, and dynamic Elo
  for (const f of playedLiga) {
    const home = ensureTeam(f.homeTeam, f.homeOpponentId);
    const away = ensureTeam(f.awayTeam, f.awayOpponentId);
    const hg = f.homeGoals as number;
    const ag = f.awayGoals as number;

    totalGoalsAllSides += hg + ag;

    home.played += 1;
    away.played += 1;
    home.homePlayed += 1;
    away.awayPlayed += 1;
    home.goalsFor += hg;
    home.goalsAgainst += ag;
    home.homeGoalsFor += hg;
    home.homeGoalsAgainst += ag;
    away.goalsFor += ag;
    away.goalsAgainst += hg;
    away.awayGoalsFor += ag;
    away.awayGoalsAgainst += hg;
    home.opponentsFaced.push(away.teamKey);
    away.opponentsFaced.push(home.teamKey);

    let homeActual = 0.5;
    if (hg > ag) {
      home.wins += 1;
      away.losses += 1;
      home.points += 3;
      home.homePoints += 3;
      home.form.push('S');
      away.form.push('N');
      homeActual = 1;
    } else if (hg < ag) {
      away.wins += 1;
      home.losses += 1;
      away.points += 3;
      away.awayPoints += 3;
      home.form.push('N');
      away.form.push('S');
      homeActual = 0;
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += 1;
      away.points += 1;
      home.homePoints += 1;
      away.awayPoints += 1;
      home.form.push('U');
      away.form.push('U');
      homeActual = 0.5;
    }

    // Elo update with modest home-field advantage (+35) & goal-margin multiplier
    const homeAdvantage = 35;
    const expectedHome = 1 / (1 + Math.pow(10, (away.elo - (home.elo + homeAdvantage)) / 400));
    const margin = Math.abs(hg - ag);
    const marginMult = margin <= 1 ? 1 : Math.min(1.65, 1 + 0.16 * (margin - 1));
    const kFactor = 28 * marginMult;
    const delta = kFactor * (homeActual - expectedHome);
    home.elo += delta;
    away.elo -= delta;
  }

  const leagueAvgGoalsPerTeam =
    playedLiga.length > 0 ? Math.max(0.5, totalGoalsAllSides / (playedLiga.length * 2)) : 1.45;

  // Iterative SOS-adjusted Attack & Defense indices (shrunk toward 1.0 via prior pseudo-matches)
  const attackMap = new Map<string, number>();
  const defenseMap = new Map<string, number>();
  for (const key of teams.keys()) {
    attackMap.set(key, 1.0);
    defenseMap.set(key, 1.0);
  }

  const PRIOR_MATCHES = 3.0;
  for (let iter = 0; iter < 10; iter += 1) {
    const nextAttack = new Map<string, number>();
    const nextDefense = new Map<string, number>();

    for (const key of teams.keys()) {
      let weightedScored = PRIOR_MATCHES * leagueAvgGoalsPerTeam;
      let expectedScoredDenom = PRIOR_MATCHES * leagueAvgGoalsPerTeam;
      let weightedConceded = PRIOR_MATCHES * leagueAvgGoalsPerTeam;
      let expectedConcededDenom = PRIOR_MATCHES * leagueAvgGoalsPerTeam;

      for (const f of playedLiga) {
        const hk = normalizeTeamKey(f.homeTeam);
        const ak = normalizeTeamKey(f.awayTeam);
        const hg = f.homeGoals as number;
        const ag = f.awayGoals as number;

        if (hk === key) {
          const oppDef = defenseMap.get(ak) ?? 1.0;
          const oppAtt = attackMap.get(ak) ?? 1.0;
          weightedScored += hg;
          expectedScoredDenom += leagueAvgGoalsPerTeam * oppDef;
          weightedConceded += ag;
          expectedConcededDenom += leagueAvgGoalsPerTeam * oppAtt;
        } else if (ak === key) {
          const oppDef = defenseMap.get(hk) ?? 1.0;
          const oppAtt = attackMap.get(hk) ?? 1.0;
          weightedScored += ag;
          expectedScoredDenom += leagueAvgGoalsPerTeam * oppDef;
          weightedConceded += hg;
          expectedConcededDenom += leagueAvgGoalsPerTeam * oppAtt;
        }
      }

      nextAttack.set(key, clamp(weightedScored / Math.max(0.1, expectedScoredDenom), 0.45, 2.2));
      nextDefense.set(key, clamp(weightedConceded / Math.max(0.1, expectedConcededDenom), 0.45, 2.2));
    }

    // Re-center around 1.0 so indices remain interpretable
    const attValues = Array.from(nextAttack.values());
    const defValues = Array.from(nextDefense.values());
    const attMean = attValues.length > 0 ? attValues.reduce((s, v) => s + v, 0) / attValues.length : 1;
    const defMean = defValues.length > 0 ? defValues.reduce((s, v) => s + v, 0) / defValues.length : 1;

    for (const [k, v] of nextAttack) attackMap.set(k, clamp(v / Math.max(0.1, attMean), 0.45, 2.2));
    for (const [k, v] of nextDefense) defenseMap.set(k, clamp(v / Math.max(0.1, defMean), 0.45, 2.2));
  }

  const rows: LeagueStandingRow[] = Array.from(teams.values()).map((acc) => {
    const sosRating =
      acc.opponentsFaced.length > 0
        ? Math.round(
            acc.opponentsFaced.reduce((sum, oppKey) => sum + (teams.get(oppKey)?.elo ?? 1500), 0) /
              acc.opponentsFaced.length
          )
        : 1500;

    return {
      teamKey: acc.teamKey,
      teamName: acc.teamName,
      isOwnTeam: acc.isOwnTeam,
      opponentId: acc.opponentId,
      rank: 0,
      played: acc.played,
      wins: acc.wins,
      draws: acc.draws,
      losses: acc.losses,
      goalsFor: acc.goalsFor,
      goalsAgainst: acc.goalsAgainst,
      goalDiff: acc.goalsFor - acc.goalsAgainst,
      points: acc.points,
      ppg: acc.played > 0 ? Math.round((acc.points / acc.played) * 100) / 100 : 0,
      homePlayed: acc.homePlayed,
      homePoints: acc.homePoints,
      homeGoalsFor: acc.homeGoalsFor,
      homeGoalsAgainst: acc.homeGoalsAgainst,
      awayPlayed: acc.awayPlayed,
      awayPoints: acc.awayPoints,
      awayGoalsFor: acc.awayGoalsFor,
      awayGoalsAgainst: acc.awayGoalsAgainst,
      form: acc.form.slice(-5),
      eloRating: Math.round(acc.elo),
      attackIndex: Math.round((attackMap.get(acc.teamKey) ?? 1) * 100) / 100,
      defenseIndex: Math.round((defenseMap.get(acc.teamKey) ?? 1) * 100) / 100,
      sosRating,
    };
  });

  rows.sort(
    (a, b) =>
      b.points - a.points ||
      b.goalDiff - a.goalDiff ||
      b.goalsFor - a.goalsFor ||
      b.eloRating - a.eloRating ||
      a.teamName.localeCompare(b.teamName, 'de')
  );

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return {
    standings: rows,
    leagueAvgGoalsPerTeam: Math.round(leagueAvgGoalsPerTeam * 100) / 100,
    playedFixtureCount: playedLiga.length,
  };
}

/**
 * Returns upcoming scheduled fixtures for our own team, sorted earliest first.
 */
export function getUpcomingOwnFixtures(
  fixtures: LeagueFixture[],
  ownClubName: string,
  seasonFilter?: string
): LeagueFixture[] {
  return fixtures
    .filter((f) => {
      if (f.status !== 'scheduled') return false;
      if (seasonFilter && seasonFilter !== 'alle' && f.season !== seasonFilter) return false;
      return isOwnTeamFixture(f, ownClubName);
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
}

/**
 * Builds a complete, statistically grounded OpponentLeagueBriefing for a given opponent:
 * standing, Elo/SOS rating, next fixture, recent opponent results, common-opponent
 * cross-comparisons, head-to-head record, and bounded xGF/xGA adjustments for matchupEngine.
 */
export function computeOpponentLeagueBriefing(
  fixtures: LeagueFixture[],
  matches: MatchRecord[],
  ownClubName: string,
  opponent: OpponentProfile,
  opponents: OpponentProfile[] = [],
  seasonFilter?: string
): OpponentLeagueBriefing {
  const { standings, leagueAvgGoalsPerTeam } = computeLeagueStandings(
    fixtures,
    ownClubName,
    opponents,
    seasonFilter
  );

  const ownKey = normalizeTeamKey(ownClubName);
  const oppKey = normalizeTeamKey(opponent.name);

  const standingMap = new Map(standings.map((r) => [r.teamKey, r]));
  const ownStanding = standingMap.get(ownKey) ?? null;
  const oppStanding =
    standingMap.get(oppKey) ?? standings.find((r) => r.opponentId === opponent.id) ?? null;

  const seasonFixtures = fixtures.filter(
    (f) => !seasonFilter || seasonFilter === 'alle' || f.season === seasonFilter
  );

  // Next scheduled fixture against this opponent
  const nextFixture =
    seasonFixtures
      .filter((f) => {
        if (f.status !== 'scheduled') return false;
        const hk = normalizeTeamKey(f.homeTeam);
        const ak = normalizeTeamKey(f.awayTeam);
        const matchesOwn = hk === ownKey || ak === ownKey;
        const matchesOpp =
          hk === oppKey ||
          ak === oppKey ||
          f.homeOpponentId === opponent.id ||
          f.awayOpponentId === opponent.id;
        return matchesOwn && matchesOpp;
      })
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

  const isNextMatchHome = nextFixture ? normalizeTeamKey(nextFixture.homeTeam) === ownKey : null;

  // Recent played fixtures of target opponent
  const recentFixtures = seasonFixtures
    .filter((f) => {
      if (f.status !== 'played') return false;
      const hk = normalizeTeamKey(f.homeTeam);
      const ak = normalizeTeamKey(f.awayTeam);
      return (
        hk === oppKey ||
        ak === oppKey ||
        f.homeOpponentId === opponent.id ||
        f.awayOpponentId === opponent.id
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  // Common opponents comparison (league games played by BOTH own team and target opponent)
  const ownVsTeam = new Map<
    string,
    {
      name: string;
      results: Array<{ date: string; isHome: boolean; goalsFor: number; goalsAgainst: number; result: LeagueFormChar }>;
    }
  >();
  const oppVsTeam = new Map<
    string,
    {
      name: string;
      results: Array<{ date: string; isHome: boolean; goalsFor: number; goalsAgainst: number; result: LeagueFormChar }>;
    }
  >();

  for (const f of seasonFixtures) {
    if (f.status !== 'played' || typeof f.homeGoals !== 'number' || typeof f.awayGoals !== 'number') {
      continue;
    }
    const hk = normalizeTeamKey(f.homeTeam);
    const ak = normalizeTeamKey(f.awayTeam);
    if (!hk || !ak) continue;

    // Exclude direct H2H matches from common opponents
    if ((hk === ownKey && ak === oppKey) || (hk === oppKey && ak === ownKey)) continue;

    if (hk === ownKey || ak === ownKey) {
      const isHome = hk === ownKey;
      const otherKey = isHome ? ak : hk;
      const otherName = isHome ? f.awayTeam : f.homeTeam;
      const gf = isHome ? f.homeGoals : f.awayGoals;
      const ga = isHome ? f.awayGoals : f.homeGoals;
      const entry = ownVsTeam.get(otherKey) ?? { name: otherName, results: [] };
      entry.results.push({ date: f.date, isHome, goalsFor: gf, goalsAgainst: ga, result: getResultChar(gf, ga) });
      ownVsTeam.set(otherKey, entry);
    }

    if (hk === oppKey || ak === oppKey) {
      const isHome = hk === oppKey;
      const otherKey = isHome ? ak : hk;
      const otherName = isHome ? f.awayTeam : f.homeTeam;
      const gf = isHome ? f.homeGoals : f.awayGoals;
      const ga = isHome ? f.awayGoals : f.homeGoals;
      const entry = oppVsTeam.get(otherKey) ?? { name: otherName, results: [] };
      entry.results.push({ date: f.date, isHome, goalsFor: gf, goalsAgainst: ga, result: getResultChar(gf, ga) });
      oppVsTeam.set(otherKey, entry);
    }
  }

  const ptsFromResults = (list: Array<{ result: LeagueFormChar }>): number => {
    if (list.length === 0) return 0;
    const sum = list.reduce((s, r) => s + (r.result === 'S' ? 3 : r.result === 'U' ? 1 : 0), 0);
    return Math.round((sum / list.length) * 100) / 100;
  };

  const commonOpponents: CommonOpponentComparison[] = [];
  for (const [commonKey, ownData] of ownVsTeam.entries()) {
    const oppData = oppVsTeam.get(commonKey);
    if (!oppData) continue;
    const row = standingMap.get(commonKey);
    const ownPpg = ptsFromResults(ownData.results);
    const targetOpponentPpg = ptsFromResults(oppData.results);
    const diff = ownPpg - targetOpponentPpg;
    const edge: CommonOpponentComparison['edge'] =
      diff >= 0.4 ? 'vorteil' : diff <= -0.4 ? 'nachteil' : 'ausgeglichen';

    commonOpponents.push({
      commonTeamName: row?.teamName ?? ownData.name,
      commonTeamRank: row?.rank ?? null,
      commonTeamElo: row?.eloRating ?? null,
      ownMatches: ownData.results,
      targetOpponentMatches: oppData.results,
      ownPpg,
      targetOpponentPpg,
      edge,
    });
  }

  commonOpponents.sort(
    (a, b) => (a.commonTeamRank ?? 99) - (b.commonTeamRank ?? 99) || a.commonTeamName.localeCompare(b.commonTeamName, 'de')
  );

  // Head-to-Head record combining MatchRecords + played LeagueFixtures (deduped by date + score)
  const h2hItems: HeadToHeadSummary['matches'] = [];
  const seenH2H = new Set<string>();

  for (const m of matches) {
    const matchesOpp =
      m.opponentId === opponent.id || normalizeTeamKey(m.opponentName) === oppKey;
    if (!matchesOpp) continue;
    const key = `${m.date}::${m.goalsFor}:${m.goalsAgainst}`;
    seenH2H.add(key);
    h2hItems.push({
      date: m.date,
      isHome: m.isHome ?? true,
      goalsFor: m.goalsFor,
      goalsAgainst: m.goalsAgainst,
      result: getResultChar(m.goalsFor, m.goalsAgainst),
      formationPlayed: m.formationPlayed,
      source: 'match_record',
    });
  }

  for (const f of seasonFixtures) {
    if (f.status !== 'played' || typeof f.homeGoals !== 'number' || typeof f.awayGoals !== 'number') {
      continue;
    }
    const hk = normalizeTeamKey(f.homeTeam);
    const ak = normalizeTeamKey(f.awayTeam);
    const isH2H =
      (hk === ownKey && (ak === oppKey || f.awayOpponentId === opponent.id)) ||
      (ak === ownKey && (hk === oppKey || f.homeOpponentId === opponent.id));
    if (!isH2H) continue;
    const isHome = hk === ownKey;
    const gf = isHome ? f.homeGoals : f.awayGoals;
    const ga = isHome ? f.awayGoals : f.homeGoals;
    const key = `${f.date}::${gf}:${ga}`;
    if (seenH2H.has(key)) continue;
    seenH2H.add(key);
    h2hItems.push({
      date: f.date,
      isHome,
      goalsFor: gf,
      goalsAgainst: ga,
      result: getResultChar(gf, ga),
      source: 'league_fixture',
    });
  }

  h2hItems.sort((a, b) => b.date.localeCompare(a.date));

  const headToHead: HeadToHeadSummary = {
    matches: h2hItems,
    wins: h2hItems.filter((x) => x.result === 'S').length,
    draws: h2hItems.filter((x) => x.result === 'U').length,
    losses: h2hItems.filter((x) => x.result === 'N').length,
    goalsFor: h2hItems.reduce((s, x) => s + x.goalsFor, 0),
    goalsAgainst: h2hItems.reduce((s, x) => s + x.goalsAgainst, 0),
  };

  // Confidence & bounded xGF / xGA adjustments for matchupEngine
  const oppPlayed = oppStanding?.played ?? 0;
  const confidence: ConfidenceLevel =
    oppPlayed >= 5 ? 'hoch' : oppPlayed >= 2 ? 'mittel' : 'niedrig';

  const eloDelta =
    ownStanding && oppStanding ? ownStanding.eloRating - oppStanding.eloRating : 0;

  let xgfAdjustment = 0;
  let xgaAdjustment = 0;

  if (oppStanding && oppPlayed > 0) {
    const sampleWeight = oppPlayed / (oppPlayed + 4);
    // Opponent defenseIndex > 1.0 means they concede MORE than avg -> positive for our xGF
    const defDelta = (oppStanding.defenseIndex - 1.0) * 0.45 * sampleWeight;
    // Opponent attackIndex > 1.0 means they score MORE than avg -> positive (worse) for our xGA
    const attDelta = (oppStanding.attackIndex - 1.0) * 0.45 * sampleWeight;

    // Form momentum of opponent over last 5 games (0..3 ppg, centered at 1.5)
    const oppFormPpg =
      oppStanding.form.length > 0
        ? oppStanding.form.reduce((s, c) => s + (c === 'S' ? 3 : c === 'U' ? 1 : 0), 0) /
          oppStanding.form.length
        : 1.5;
    const formShift = ((oppFormPpg - 1.5) / 1.5) * 0.08 * sampleWeight;

    // Home / Away venue modifier if next scheduled match is known
    const venueXgf = isNextMatchHome === true ? 0.08 : isNextMatchHome === false ? -0.06 : 0;
    const venueXga = isNextMatchHome === true ? -0.06 : isNextMatchHome === false ? 0.08 : 0;

    xgfAdjustment = Math.round(clamp(defDelta - formShift * 0.5 + venueXgf, -0.38, 0.38) * 100) / 100;
    xgaAdjustment = Math.round(clamp(attDelta + formShift + venueXga, -0.38, 0.38) * 100) / 100;
  }

  // Plain-German tactical signals for coach & strategy report
  const tacticalSignals: string[] = [];
  if (oppStanding) {
    const oppGfAvg = (oppStanding.goalsFor / Math.max(1, oppStanding.played)).toFixed(2).replace('.', ',');
    const oppGaAvg = (oppStanding.goalsAgainst / Math.max(1, oppStanding.played)).toFixed(2).replace('.', ',');
    tacticalSignals.push(
      `Liga-Stand: Platz ${oppStanding.rank} (${oppStanding.points} Pkt. aus ${oppStanding.played} Spielen · Elo ${oppStanding.eloRating}) · Ø ${oppGfAvg}:${oppGaAvg} Tore.`
    );

    if (oppStanding.attackIndex >= 1.15) {
      tacticalSignals.push(
        `Überdurchschnittliche Liga-Offensive (Offensiv-Index ${oppStanding.attackIndex.toFixed(2).replace('.', ',')}, stärkebereinigt) — Restverteidigung hoch gewichten.`
      );
    } else if (oppStanding.attackIndex <= 0.85) {
      tacticalSignals.push(
        `Eher harmlose Liga-Offensive (Offensiv-Index ${oppStanding.attackIndex.toFixed(2).replace('.', ',')}) — kontrolliertes Vorrücken möglich.`
      );
    }

    if (oppStanding.defenseIndex >= 1.15) {
      tacticalSignals.push(
        `Anfällige Defensive im Liga-Vergleich (Defensiv-Index ${oppStanding.defenseIndex.toFixed(2).replace('.', ',')}) — konsequent Tempo & Tiefe suchen.`
      );
    } else if (oppStanding.defenseIndex <= 0.85) {
      tacticalSignals.push(
        `Sehr stabile Liga-Defensive (Defensiv-Index ${oppStanding.defenseIndex.toFixed(2).replace('.', ',')}) — Geduld im Aufbau & Standards nutzen.`
      );
    }

    if (isNextMatchHome === true && oppStanding.awayPlayed >= 2) {
      const awayPpg = (oppStanding.awayPoints / oppStanding.awayPlayed).toFixed(2).replace('.', ',');
      tacticalSignals.push(
        `Heimspiel für uns: ${opponent.name} holte auswärts bisher ${awayPpg} Pkt./Spiel (${oppStanding.awayGoalsFor}:${oppStanding.awayGoalsAgainst} Tore in ${oppStanding.awayPlayed} Auswärtsspielen).`
      );
    } else if (isNextMatchHome === false && oppStanding.homePlayed >= 2) {
      const homePpg = (oppStanding.homePoints / oppStanding.homePlayed).toFixed(2).replace('.', ',');
      tacticalSignals.push(
        `Auswärtsspiel: ${opponent.name} holte daheim bisher ${homePpg} Pkt./Spiel (${oppStanding.homeGoalsFor}:${oppStanding.homeGoalsAgainst} Tore in ${oppStanding.homePlayed} Heimspielen).`
      );
    }
  }

  if (commonOpponents.length > 0) {
    const avgOwn =
      commonOpponents.reduce((s, c) => s + c.ownPpg, 0) / commonOpponents.length;
    const avgOpp =
      commonOpponents.reduce((s, c) => s + c.targetOpponentPpg, 0) / commonOpponents.length;
    const diff = avgOwn - avgOpp;
    const trend =
      diff >= 0.25 ? 'leichter Vorteil für uns' : diff <= -0.25 ? 'Vorteil beim Gegner' : 'auf Augenhöhe';
    tacticalSignals.push(
      `Quervergleich über ${commonOpponents.length} gemeinsame Gegner: ${avgOwn.toFixed(2).replace('.', ',')} vs. ${avgOpp.toFixed(2).replace('.', ',')} Pkt./Spiel (${trend}).`
    );
  }

  if (headToHead.matches.length > 0) {
    const latest = headToHead.matches[0];
    tacticalSignals.push(
      `Direkter Vergleich: ${headToHead.wins}S-${headToHead.draws}U-${headToHead.losses}N (${headToHead.goalsFor}:${headToHead.goalsAgainst} Tore)${latest.formationPlayed ? ` · letztes Duell im ${latest.formationPlayed}` : ''}.`
    );
  }

  return {
    opponentName: opponent.name,
    standing: oppStanding,
    ownStanding,
    leagueAvgGoalsPerTeam,
    nextFixture,
    isNextMatchHome,
    recentFixtures,
    commonOpponents,
    headToHead,
    eloDelta,
    xgfAdjustment,
    xgaAdjustment,
    confidence,
    tacticalSignals,
  };
}

/**
 * Deduplicates and merges incoming fixtures into an existing list.
 * Matching key: season + date + normalized homeTeam + normalized awayTeam.
 * If an incoming fixture has a final score, it upgrades a previously scheduled fixture.
 */
export function mergeLeagueFixtures(
  existing: LeagueFixture[],
  incoming: LeagueFixture[]
): { merged: LeagueFixture[]; addedCount: number; updatedCount: number } {
  const map = new Map<string, LeagueFixture>();
  const keyOf = (f: LeagueFixture) =>
    `${f.season}::${f.date}::${normalizeTeamKey(f.homeTeam)}::${normalizeTeamKey(f.awayTeam)}`;

  for (const f of existing) {
    map.set(keyOf(f), f);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const inc of incoming) {
    const k = keyOf(inc);
    const prev = map.get(k);
    if (!prev) {
      map.set(k, inc);
      addedCount += 1;
    } else {
      const upgraded: LeagueFixture = {
        ...prev,
        matchday: inc.matchday ?? prev.matchday,
        time: inc.time ?? prev.time,
        competition: inc.competition || prev.competition,
        homeOpponentId: inc.homeOpponentId ?? prev.homeOpponentId,
        awayOpponentId: inc.awayOpponentId ?? prev.awayOpponentId,
        notes: inc.notes ?? prev.notes,
        status: inc.status === 'played' ? 'played' : prev.status === 'played' ? 'played' : inc.status,
        homeGoals:
          inc.status === 'played' && typeof inc.homeGoals === 'number'
            ? inc.homeGoals
            : prev.homeGoals,
        awayGoals:
          inc.status === 'played' && typeof inc.awayGoals === 'number'
            ? inc.awayGoals
            : prev.awayGoals,
      };
      const changed =
        upgraded.status !== prev.status ||
        upgraded.homeGoals !== prev.homeGoals ||
        upgraded.awayGoals !== prev.awayGoals ||
        upgraded.matchday !== prev.matchday ||
        upgraded.time !== prev.time;
      if (changed) updatedCount += 1;
      map.set(k, upgraded);
    }
  }

  const merged = Array.from(map.values()).sort(
    (a, b) => a.date.localeCompare(b.date) || (a.matchday ?? 0) - (b.matchday ?? 0)
  );

  return { merged, addedCount, updatedCount };
}

function parseGermanOrIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  const iso = trimmed.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const de = trimmed.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (de) {
    const day = de[1].padStart(2, '0');
    const month = de[2].padStart(2, '0');
    const yearRaw = de[3];
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
    return `${year}-${month}-${day}`;
  }
  return null;
}

function parseScoreToken(raw: string): { home: number; away: number } | null {
  const m = raw.trim().match(/^(\d{1,2})\s*[:\-]\s*(\d{1,2})$/);
  if (!m) return null;
  const home = Number(m[1]);
  const away = Number(m[2]);
  if (home < 0 || home > 30 || away < 0 || away > 30) return null;
  return { home, away };
}

export interface ParsedFixturesResult {
  fixtures: LeagueFixture[];
  detectedTeams: string[];
  warnings: string[];
}

/**
 * Offline parser for DFBnet CSV exports and pasted fixture lists (e.g. from fussball.de,
 * Excel, or WhatsApp). Handles `;`, `,`, `\t` delimited tables AND free-text match lines.
 */
export function parseLeagueFixturesFromText(
  rawText: string,
  defaultSeason = '2026/27',
  defaultCompetition: FixtureCompetition = 'Liga'
): ParsedFixturesResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const fixtures: LeagueFixture[] = [];
  const warnings: string[] = [];
  const teamSet = new Map<string, string>();
  let currentMatchday: number | undefined;
  let currentDate: string = new Date().toISOString().slice(0, 10);

  const registerTeam = (name: string) => {
    const clean = name.replace(/^["']|["']$/g, '').trim();
    const key = normalizeTeamKey(clean);
    if (key && !teamSet.has(key)) teamSet.set(key, clean);
    return clean;
  };

  // Detect CSV delimiter if first lines look tabular
  const firstLine = lines[0] ?? '';
  const semicolonCols = firstLine.split(';').length;
  const tabCols = firstLine.split('\t').length;
  const commaCols = firstLine.split(',').length;
  const delimiter =
    semicolonCols >= 3 ? ';' : tabCols >= 3 ? '\t' : commaCols >= 4 ? ',' : null;

  if (delimiter) {
    const headerCells = firstLine
      .split(delimiter)
      .map((c) => c.replace(/^["']|["']$/g, '').trim().toLowerCase());
    const looksLikeHeader = headerCells.some((c) =>
      /(datum|heim|gast|home|away|spieltag|ergebnis|uhrzeit)/i.test(c)
    );

    const findCol = (re: RegExp) => headerCells.findIndex((c) => re.test(c));
    const idxMatchday = looksLikeHeader ? findCol(/spieltag|runde|md/i) : -1;
    const idxDate = looksLikeHeader ? findCol(/datum|date/i) : 0;
    const idxTime = looksLikeHeader ? findCol(/uhr|zeit|time/i) : -1;
    const idxHome = looksLikeHeader ? findCol(/heim|home/i) : 1;
    const idxAway = looksLikeHeader ? findCol(/gast|auswaerts|auswärts|away/i) : 2;
    const idxScore = looksLikeHeader ? findCol(/ergebnis|resultat|score|tore$/i) : 3;
    const idxHomeGoals = looksLikeHeader ? findCol(/tore.*heim|heim.*tor|home.*goal/i) : -1;
    const idxAwayGoals = looksLikeHeader ? findCol(/tore.*gast|gast.*tor|away.*goal/i) : -1;

    const startRow = looksLikeHeader ? 1 : 0;
    for (let r = startRow; r < lines.length; r += 1) {
      const cells = lines[r]
        .split(delimiter)
        .map((c) => c.replace(/^["']|["']$/g, '').trim());
      if (cells.length < 3) continue;

      const dateStr =
        idxDate >= 0 && cells[idxDate] ? parseGermanOrIsoDate(cells[idxDate]) : null;
      const homeRaw = idxHome >= 0 ? cells[idxHome] : '';
      const awayRaw = idxAway >= 0 ? cells[idxAway] : '';
      if (!homeRaw || !awayRaw) {
        warnings.push(`Zeile ${r + 1}: Heim- oder Gastmannschaft fehlt.`);
        continue;
      }

      const homeTeam = registerTeam(homeRaw);
      const awayTeam = registerTeam(awayRaw);
      const mdNum =
        idxMatchday >= 0 && cells[idxMatchday]
          ? Number(cells[idxMatchday].replace(/[^0-9]/g, ''))
          : undefined;
      const timeMatch =
        idxTime >= 0 && cells[idxTime]
          ? cells[idxTime].match(/(\d{1,2}:\d{2})/)
          : idxDate >= 0 && cells[idxDate]
            ? cells[idxDate].match(/(\d{1,2}:\d{2})/)
            : null;

      let score: { home: number; away: number } | null = null;
      if (idxHomeGoals >= 0 && idxAwayGoals >= 0 && cells[idxHomeGoals] !== '' && cells[idxAwayGoals] !== '') {
        const hg = Number(cells[idxHomeGoals]);
        const ag = Number(cells[idxAwayGoals]);
        if (Number.isFinite(hg) && Number.isFinite(ag)) {
          score = { home: Math.round(hg), away: Math.round(ag) };
        }
      } else if (idxScore >= 0 && cells[idxScore]) {
        score = parseScoreToken(cells[idxScore]);
      }

      fixtures.push({
        id: `fix_csv_${r}_${Date.now().toString(36)}`,
        season: defaultSeason,
        matchday: mdNum && Number.isFinite(mdNum) && mdNum > 0 ? mdNum : undefined,
        date: dateStr ?? currentDate,
        time: timeMatch ? timeMatch[1] : undefined,
        competition: defaultCompetition,
        homeTeam,
        awayTeam,
        homeGoals: score ? score.home : undefined,
        awayGoals: score ? score.away : undefined,
        status: score ? 'played' : 'scheduled',
      });
    }

    return {
      fixtures,
      detectedTeams: Array.from(teamSet.values()),
      warnings,
    };
  }

  // Free-text parser (supports "Spieltag X", date lines, and "Home - Away 3:1" / "Home vs. Away")
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    const mdHeader = line.match(/^(\d{1,2})\.?\s*spieltag\b|^spieltag\s*(\d{1,2})\b/i);
    if (mdHeader) {
      currentMatchday = Number(mdHeader[1] || mdHeader[2]);
      const maybeDate = parseGermanOrIsoDate(line);
      if (maybeDate) currentDate = maybeDate;
      continue;
    }

    // Standalone date header line like "So., 13.09.2026"
    const onlyDate = parseGermanOrIsoDate(line);
    if (onlyDate && !/\s[-–—]\s|\bvs\.?\b|\s:\s/i.test(line)) {
      currentDate = onlyDate;
      continue;
    }

    let working = line;
    let lineDate = currentDate;
    const inlineDate = parseGermanOrIsoDate(working);
    if (inlineDate) {
      lineDate = inlineDate;
      currentDate = inlineDate;
      working = working.replace(/(?:Mo|Di|Mi|Do|Fr|Sa|So)\.?,?\s*/gi, '');
      working = working.replace(/\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4}/, '').trim();
    }

    let lineTime: string | undefined;
    const timeMatch = working.match(/\b(\d{1,2}:\d{2})(?:\s*Uhr)?\b/i);
    if (timeMatch) {
      // Avoid confusing score like "3:1" with time "15:00" (minutes always 2 digits and hour <= 23)
      const [hStr, mStr] = timeMatch[1].split(':');
      if (Number(hStr) <= 23 && Number(mStr) <= 59 && Number(hStr) >= 8) {
        lineTime = timeMatch[1];
        working = working.replace(timeMatch[0], '').trim();
      }
    }

    // Extract optional trailing score like "3:1" or "2 - 2" or "-:-"
    let score: { home: number; away: number } | null = null;
    const trailingScore = working.match(/(?:\||\s)+(\d{1,2})\s*:\s*(\d{1,2})\s*$/);
    if (trailingScore) {
      score = { home: Number(trailingScore[1]), away: Number(trailingScore[2]) };
      working = working.slice(0, trailingScore.index).trim();
    } else {
      working = working.replace(/(?:\||\s)+-\s*:\s*-\s*$/, '').trim();
    }

    // Strip leading separators
    working = working.replace(/^[\|\-–—:]+\s*/, '').trim();

    // Split home & away teams by " - ", " – ", " — ", " vs. ", " vs ", " : "
    const parts = working.split(/\s+(?:[-–—]|vs\.?|gegen|:)\s+/i).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const homeTeam = registerTeam(parts[0]);
      const awayTeam = registerTeam(parts[1]);
      if (homeTeam && awayTeam) {
        fixtures.push({
          id: `fix_txt_${i}_${Date.now().toString(36)}`,
          season: defaultSeason,
          matchday: currentMatchday,
          date: lineDate,
          time: lineTime,
          competition: defaultCompetition,
          homeTeam,
          awayTeam,
          homeGoals: score ? score.home : undefined,
          awayGoals: score ? score.away : undefined,
          status: score ? 'played' : 'scheduled',
        });
      }
    }
  }

  return {
    fixtures,
    detectedTeams: Array.from(teamSet.values()),
    warnings,
  };
}
