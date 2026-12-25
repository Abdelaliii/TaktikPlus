import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDemoState } from '../data/demoData';
import {
  ALL_FORMATION_IDS,
  FORMATIONS,
  getDefaultFormationForFormat,
  getFormationsForFormat,
  remapLineupToFormation,
} from './formations';
import {
  computePositionSplits,
  computeRecencyWeights,
  computeSynergyPairs,
  computeTeamBaseline,
  deriveSeasonFromDate,
  filterMatchesBySeason,
  getAvailableSeasons,
  recordPlayerRatingHistory,
} from './statsEngine';
import { optimizeLineupForFormation, evaluateLineup, recommendBestFormationAndLineup } from './matchupEngine';
import { generateSubstitutionScenarios } from './strategyGenerator';
import {
  buildStintsWithSubstitutions,
  matchPlayerByNameOrNumber,
  normalizeAiMatchExtraction,
} from './matchAiParser';

test('Formations cover 11v11 (7), 9v9 (3), and 7v7 (3) with clean cross-format remapping', () => {
  assert.equal(ALL_FORMATION_IDS.length, 13);
  const f11 = getFormationsForFormat('11v11');
  const f9 = getFormationsForFormat('9v9');
  const f7 = getFormationsForFormat('7v7');

  assert.equal(f11.length, 7);
  assert.equal(f9.length, 3);
  assert.equal(f7.length, 3);

  for (const id of f11) assert.equal(FORMATIONS[id].slots.length, 11);
  for (const id of f9) assert.equal(FORMATIONS[id].slots.length, 9);
  for (const id of f7) assert.equal(FORMATIONS[id].slots.length, 7);

  const demo = createInitialDemoState();
  const remapped9 = remapLineupToFormation('4-3-3', getDefaultFormationForFormat('9v9'), demo.lineup);
  assert.equal(Object.keys(remapped9).length, 9);
  assert.equal(remapped9.tw, demo.lineup.tw);

  const remapped7 = remapLineupToFormation('3-3-2', getDefaultFormationForFormat('7v7'), remapped9);
  assert.equal(Object.keys(remapped7).length, 7);
  assert.equal(remapped7.tw, demo.lineup.tw);
});

test('Season filtering, variable match duration, and exponential recency weighting work accurately', () => {
  assert.equal(deriveSeasonFromDate('2026-09-14'), '2026/27');
  assert.equal(deriveSeasonFromDate('2026-03-20'), '2025/26');

  const demo = createInitialDemoState();
  const extraOldMatch = {
    ...demo.matches[0],
    id: 'm_old_season',
    date: '2025-10-12',
    season: '2025/26',
    goalsFor: 0,
    goalsAgainst: 5,
    goalEvents: [
      { minute: 10, type: 'against' as const },
      { minute: 20, type: 'against' as const },
      { minute: 30, type: 'against' as const },
      { minute: 40, type: 'against' as const },
      { minute: 50, type: 'against' as const },
    ],
  };

  const combined = [extraOldMatch, ...demo.matches];
  const seasons = getAvailableSeasons(combined);
  assert.deepEqual(seasons, ['2026/27', '2025/26']);

  const onlyCurrent = filterMatchesBySeason(combined, '2026/27');
  assert.equal(onlyCurrent.length, demo.matches.length);

  // Recency weighting gives newer matches higher weight than older matches
  const weights = computeRecencyWeights(combined, true);
  const newestId = [...combined].sort((a, b) => b.date.localeCompare(a.date))[0].id;
  assert.ok((weights.get(newestId) ?? 0) > (weights.get('m_old_season') ?? 0));

  const baseFlat = computeTeamBaseline(combined, { matchDuration: 90, recencyWeighting: false });
  const baseWeighted = computeTeamBaseline(combined, { matchDuration: 90, recencyWeighting: true });
  // Because the old 0:5 loss is down-weighted, weighted GA/90 is strictly lower than unweighted
  assert.ok(baseWeighted.goalsAgainstPer90 < baseFlat.goalsAgainstPer90);

  // 60-minute youth match duration scales baseline cleanly
  const youthBase = computeTeamBaseline(demo.matches, { matchDuration: 60, recencyWeighting: false });
  assert.equal(youthBase.matchDuration, 60);
  assert.ok(youthBase.goalsForPer90 < computeTeamBaseline(demo.matches, { matchDuration: 90, recencyWeighting: false }).goalsForPer90);
});

test('Archived players are excluded from optimizer & substitution scenarios, while ratingHistory tracks daily development', () => {
  const demo = createInitialDemoState();
  const target = demo.players.find((p) => p.id === 'p11')!;

  const historyAfterEdit = recordPlayerRatingHistory(target, { pace: 10 }, '2026-12-14');
  assert.ok(historyAfterEdit.length >= 2);
  assert.equal(historyAfterEdit[historyAfterEdit.length - 1].date, '2026-12-14');
  assert.equal(historyAfterEdit[historyAfterEdit.length - 1].pace, 10);

  // Same-day second edit updates in place instead of spamming duplicate entries
  const historySameDay = recordPlayerRatingHistory(
    { ...target, pace: 10, ratingHistory: historyAfterEdit },
    { technique: 9 },
    '2026-12-14'
  );
  assert.equal(historySameDay.length, historyAfterEdit.length);
  assert.equal(historySameDay[historySameDay.length - 1].technique, 9);

  // Archive player p11 and ensure optimizer & sub generator never pick them
  const playersWithArchive = demo.players.map((p) =>
    p.id === 'p11' ? { ...p, archived: true } : p
  );
  const baseline = computeTeamBaseline(demo.matches);
  const splits = computePositionSplits(demo.matches, baseline);
  const synergies = computeSynergyPairs(playersWithArchive, demo.matches, baseline);
  const opp = demo.opponents[0];

  const { lineup: optLineup, evaluation: evalOpt } = optimizeLineupForFormation(
    '4-3-3',
    playersWithArchive,
    splits,
    synergies,
    baseline,
    opp
  );
  assert.ok(!Object.values(optLineup).includes('p11'));

  const subs = generateSubstitutionScenarios('4-3-3', optLineup, evalOpt, playersWithArchive, splits, synergies, baseline, opp);
  assert.ok(subs.every((s) => s.playerInId !== 'p11'));

  // 9v9 recommendation only selects from 9v9 formations
  const rec9 = recommendBestFormationAndLineup(playersWithArchive, splits, synergies, baseline, opp, '9v9');
  assert.equal(FORMATIONS[rec9.formation].format, '9v9');
  assert.equal(Object.keys(rec9.lineup).length, 9);
});

test('AI match parser maps player names/numbers, normalizes goals & subs, and builds valid stints', () => {
  const demo = createInitialDemoState();
  const brenner = matchPlayerByNameOrNumber('Brenner', demo.players);
  assert.equal(brenner?.id, 'p11');

  const byNum = matchPlayerByNameOrNumber('#9', demo.players);
  assert.equal(byNum?.number, 9);

  const outP = demo.players[10];
  const inP = demo.players[15];

  const normalized = normalizeAiMatchExtraction(
    {
      opponentName: 'FC Teststadt',
      opponentStrength: 'stark',
      opponentStyle: 'Pressing',
      goalsFor: 2,
      goalsAgainst: 1,
      goalEvents: [
        { minute: 22, type: 'for', scorerName: 'Brenner', zone: 'left' },
        { minute: 41, type: 'against', zone: 'center' },
        { minute: 78, type: 'for', scorerName: 'Demir', zone: 'right' },
      ],
      substitutions: [
        { minute: 65, playerOutName: outP.name, playerInName: inP.name, position: 'LA' },
        { minute: 70, playerOutName: 'Unbekannt', playerInName: inP.name },
      ],
      notes: 'Starkes Umschaltspiel in Halbzeit 2.',
    },
    demo.players,
    90
  );

  assert.equal(normalized.opponentName, 'FC Teststadt');
  assert.equal(normalized.goalEvents.length, 3);
  assert.equal(normalized.goalEvents[0].scorerId, 'p11');
  assert.equal(normalized.substitutions.length, 1);
  assert.equal(normalized.substitutions[0].minute, 65);
  assert.equal(normalized.substitutions[0].playerOutId, outP.id);
  assert.equal(normalized.substitutions[0].playerInId, inP.id);
  assert.ok(normalized.summary.includes('FC Teststadt'));

  const stints = buildStintsWithSubstitutions(
    [
      { playerId: normalized.substitutions[0].playerOutId, position: 'LA' },
      { playerId: 'p1', position: 'TW' },
    ],
    normalized.substitutions,
    90
  );
  assert.equal(stints.length, 3);
  assert.equal(stints[0].minuteEnd, 65);
  assert.equal(stints[1].minuteStart, 65);
  assert.equal(stints[1].minuteEnd, 90);
});
