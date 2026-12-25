import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLeagueStandings,
  computeOpponentLeagueBriefing,
  getUpcomingOwnFixtures,
  mergeLeagueFixtures,
  normalizeTeamKey,
  parseLeagueFixturesFromText,
} from './leagueAnalytics';
import { createInitialDemoState } from '../data/demoData';
import { LeagueFixture } from '../types/tactics';

test('normalizeTeamKey normalizes German umlauts, punctuation, and case reliably', () => {
  assert.equal(
    normalizeTeamKey('SV Al. Königstädten 1'),
    normalizeTeamKey('sv al koenigstaedten 1')
  );
  assert.equal(normalizeTeamKey('SC Blau-Weiß Hafen'), normalizeTeamKey('SC Blau Weiss Hafen'));
});

test('computeLeagueStandings produces accurate table, Elo, and SOS indices from demo league', () => {
  const demo = createInitialDemoState();
  const { standings, playedFixtureCount } = computeLeagueStandings(
    demo.leagueFixtures ?? [],
    demo.clubName,
    demo.opponents,
    '2026/27'
  );

  assert.ok(playedFixtureCount >= 20, `Expected >=20 played demo fixtures, got ${playedFixtureCount}`);
  assert.ok(standings.length >= 8, 'Expected at least 8 teams in league table');

  const ownRow = standings.find((r) => r.isOwnTeam);
  assert.ok(ownRow, 'Own team should be present in league table');
  assert.equal(ownRow.played, 7);
  assert.equal(ownRow.wins, 5);
  assert.equal(ownRow.losses, 2);
  assert.equal(ownRow.points, 15);
  assert.equal(ownRow.goalsFor, 14);
  assert.equal(ownRow.goalsAgainst, 8);
  assert.ok(ownRow.eloRating > 1500, 'Winning team should have Elo above 1500');

  // Standings must be sorted by points descending
  for (let i = 1; i < standings.length; i += 1) {
    assert.ok(
      standings[i - 1].points >= standings[i].points,
      'Table must be sorted by points descending'
    );
  }
});

test('computeOpponentLeagueBriefing surfaces common opponents, next fixture, and bounded adjustments', () => {
  const demo = createInitialDemoState();
  const opp1 = demo.opponents.find((o) => o.id === 'opp1')!;
  const briefing = computeOpponentLeagueBriefing(
    demo.leagueFixtures ?? [],
    demo.matches,
    demo.clubName,
    opp1,
    demo.opponents,
    '2026/27'
  );

  assert.ok(briefing.standing, 'Target opponent should have a league standing');
  assert.ok(briefing.nextFixture, 'Expected upcoming fixture against FC Viktoria Bergheim');
  assert.equal(briefing.isNextMatchHome, true);
  assert.ok(
    briefing.commonOpponents.length >= 4,
    `Expected >=4 common opponents, got ${briefing.commonOpponents.length}`
  );
  assert.equal(briefing.confidence, 'hoch');
  assert.ok(briefing.xgfAdjustment >= -0.38 && briefing.xgfAdjustment <= 0.38);
  assert.ok(briefing.xgaAdjustment >= -0.38 && briefing.xgaAdjustment <= 0.38);
  assert.ok(briefing.tacticalSignals.length >= 2);
});

test('getUpcomingOwnFixtures returns scheduled own fixtures ordered chronologically', () => {
  const demo = createInitialDemoState();
  const upcoming = getUpcomingOwnFixtures(demo.leagueFixtures ?? [], demo.clubName, '2026/27');
  assert.equal(upcoming.length, 3);
  assert.equal(upcoming[0].awayTeam, 'FC Viktoria Bergheim');
  assert.ok(upcoming[0].date <= upcoming[1].date && upcoming[1].date <= upcoming[2].date);
});

test('parseLeagueFixturesFromText parses both DFBnet CSV and German free-text fixture lists', () => {
  const csv = [
    'Spieltag;Datum;Uhrzeit;Heimmannschaft;Gastmannschaft;Ergebnis',
    '1;13.09.2026;11:00;SV Al. Königstädten 1;SKV Mörfelden;3:1',
    '2;20.09.2026;13:00;SC Opel Rüsselsheim;SV Al. Königstädten 1;-:-',
  ].join('\n');

  const csvRes = parseLeagueFixturesFromText(csv, '2026/27');
  assert.equal(csvRes.fixtures.length, 2);
  assert.equal(csvRes.fixtures[0].status, 'played');
  assert.equal(csvRes.fixtures[0].homeGoals, 3);
  assert.equal(csvRes.fixtures[0].awayGoals, 1);
  assert.equal(csvRes.fixtures[0].date, '2026-09-13');
  assert.equal(csvRes.fixtures[1].status, 'scheduled');
  assert.equal(csvRes.fixtures[1].homeGoals, undefined);

  const freeText = [
    'Spieltag 8',
    'So., 27.12.2026',
    '11:00 SV Al. Königstädten 1 - FC Viktoria Bergheim 2:0',
    '13:00 TSV Trebur - VfB Ginsheim -:-',
  ].join('\n');

  const txtRes = parseLeagueFixturesFromText(freeText, '2026/27');
  assert.equal(txtRes.fixtures.length, 2);
  assert.equal(txtRes.fixtures[0].matchday, 8);
  assert.equal(txtRes.fixtures[0].homeTeam, 'SV Al. Königstädten 1');
  assert.equal(txtRes.fixtures[0].awayTeam, 'FC Viktoria Bergheim');
  assert.equal(txtRes.fixtures[0].homeGoals, 2);
  assert.equal(txtRes.fixtures[0].awayGoals, 0);
  assert.equal(txtRes.fixtures[1].status, 'scheduled');
});

test('mergeLeagueFixtures deduplicates and upgrades scheduled fixtures when scores arrive', () => {
  const existing: LeagueFixture[] = [
    {
      id: 'f1',
      season: '2026/27',
      matchday: 8,
      date: '2026-12-27',
      competition: 'Liga',
      homeTeam: 'SV Al. Königstädten 1',
      awayTeam: 'TSV Trebur',
      status: 'scheduled',
    },
  ];
  const incoming: LeagueFixture[] = [
    {
      id: 'f_imp_1',
      season: '2026/27',
      matchday: 8,
      date: '2026-12-27',
      competition: 'Liga',
      homeTeam: 'SV Al. Koenigstaedten 1',
      awayTeam: 'TSV Trebur',
      homeGoals: 4,
      awayGoals: 1,
      status: 'played',
    },
    {
      id: 'f_imp_2',
      season: '2026/27',
      matchday: 8,
      date: '2026-12-27',
      competition: 'Liga',
      homeTeam: 'VfB Ginsheim',
      awayTeam: 'SKV Mörfelden',
      homeGoals: 1,
      awayGoals: 2,
      status: 'played',
    },
  ];

  const res = mergeLeagueFixtures(existing, incoming);
  assert.equal(res.merged.length, 2);
  assert.equal(res.addedCount, 1);
  assert.equal(res.updatedCount, 1);
  const upgraded = res.merged.find((f) => f.id === 'f1')!;
  assert.equal(upgraded.status, 'played');
  assert.equal(upgraded.homeGoals, 4);
  assert.equal(upgraded.awayGoals, 1);
});
