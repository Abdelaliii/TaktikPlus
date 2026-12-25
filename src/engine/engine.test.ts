import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDemoState } from '../data/demoData';
import { parseBulkPlayerList, validateImportedState } from '../data/storage';
import { findNearestSlot, FORMATIONS, remapLineupToFormation } from './formations';
import {
  computeOutcomeProbabilities,
  evaluateLineup,
  optimizeLineupForFormation,
  recommendBestFormationAndLineup,
} from './matchupEngine';
import {
  computePositionSplits,
  computeSynergyPairs,
  computeTeamBaseline,
  evaluatePlayerForPosition,
  getConfidenceLevel,
} from './statsEngine';
import { formatStrategyAsMarkdown, generateMatchStrategyReport } from './strategyGenerator';

test('team baseline and empirical On/Off splits reflect historical demo matches accurately', () => {
  const demo = createInitialDemoState();
  const baseline = computeTeamBaseline(demo.matches);

  assert.equal(baseline.totalMatches, 7);
  assert.equal(baseline.totalMinutes, 630);
  assert.ok(baseline.goalsForPer90 > 1.5 && baseline.goalsForPer90 < 2.5);
  assert.ok(baseline.goalsAgainstPer90 > 0.8 && baseline.goalsAgainstPer90 < 1.8);

  const splits = computePositionSplits(demo.matches, baseline);

  // Lukas Brenner (p11) on LA should have high confidence and strong positive offensive impact
  const brennerLA = splits.get('p11::LA');
  assert.ok(brennerLA, 'Expected split for Lukas Brenner on LA');
  assert.equal(brennerLA.confidence, 'hoch');
  assert.ok(brennerLA.offImpact > 0.25, `Expected positive offImpact on LA, got ${brennerLA.offImpact}`);
  assert.ok(brennerLA.rawGF90 > baseline.goalsForPer90, 'Expected Brenner LA rawGF90 above team average');

  // Lukas Brenner on ST should have noticeably lower scoring rate than on LA
  const brennerST = splits.get('p11::ST');
  assert.ok(brennerST, 'Expected split for Lukas Brenner on ST');
  assert.ok(brennerLA.shrunkGF90 > brennerST.shrunkGF90, 'Brenner should perform better on LA than ST');

  // Jonas Weber (p2) on RV should drastically reduce goals conceded
  const weberRV = splits.get('p2::RV');
  assert.ok(weberRV, 'Expected split for Jonas Weber on RV');
  assert.equal(weberRV.confidence, 'hoch');
  assert.ok(weberRV.defImpact > 0.25, `Expected positive defImpact for Weber RV, got ${weberRV.defImpact}`);
  assert.ok(weberRV.rawDefPctDelta < -30, `Expected >30% GA reduction, got ${weberRV.rawDefPctDelta}%`);

  // Noah Lindner (p17) has small sample size -> Bayesian shrinkage keeps confidence low
  const lindnerRA = splits.get('p17::RA');
  assert.ok(lindnerRA, 'Expected split for Noah Lindner on RA');
  assert.equal(lindnerRA.confidence, 'niedrig');
  assert.ok(
    Math.abs(lindnerRA.shrunkGF90 - baseline.goalsForPer90) <
      Math.abs(lindnerRA.rawGF90 - baseline.goalsForPer90),
    'Bayesian shrinkage should pull small-sample rawGF90 toward team baseline'
  );
});

test('confidence thresholds categorize sample sizes cleanly', () => {
  assert.equal(getConfidenceLevel(0), 'niedrig');
  assert.equal(getConfidenceLevel(90), 'niedrig');
  assert.equal(getConfidenceLevel(180), 'mittel');
  assert.equal(getConfidenceLevel(360), 'hoch');
});

test('synergy detection surfaces high-impact tandems with sufficient shared minutes', () => {
  const demo = createInitialDemoState();
  const baseline = computeTeamBaseline(demo.matches);
  const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);

  assert.ok(synergies.length > 0, 'Expected detected synergy pairs');
  const scholzBrenner = synergies.find(
    (s) =>
      (s.playerAId === 'p3' && s.playerBId === 'p11') ||
      (s.playerAId === 'p11' && s.playerBId === 'p3')
  );
  assert.ok(scholzBrenner, 'Expected Scholz + Brenner wing tandem synergy');
  assert.equal(scholzBrenner.label, 'Flügel-Tandem links');
  assert.ok(scholzBrenner.netDeltaPer90 > 0.3, 'Expected positive net goal diff for left wing tandem');
});

test('Poisson outcome probabilities sum to 100 and react monotonically to xGF/xGA', () => {
  const fav = computeOutcomeProbabilities(2.3, 0.8);
  assert.equal(fav.winProb + fav.drawProb + fav.lossProb, 100);
  assert.ok(fav.winProb > fav.lossProb);

  const underdog = computeOutcomeProbabilities(0.8, 2.2);
  assert.equal(underdog.winProb + underdog.drawProb + underdog.lossProb, 100);
  assert.ok(underdog.lossProb > underdog.winProb);
});

test('matchup engine reacts live when swapping key empirical players and evaluates opponent strong side', () => {
  const demo = createInitialDemoState();
  const baseline = computeTeamBaseline(demo.matches);
  const splits = computePositionSplits(demo.matches, baseline);
  const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);
  const oppLeftStrong = demo.opponents[0]; // FC Viktoria Bergheim: strongSide = 'links'

  const evalWithWeber = evaluateLineup(
    '4-3-3',
    demo.lineup,
    demo.players,
    splits,
    synergies,
    baseline,
    oppLeftStrong
  );

  // Swap Jonas Weber (p2) on RV with Dennis Hoffmann (p13)
  const lineupWithHoffmann = { ...demo.lineup, rv: 'p13' };
  const evalWithHoffmann = evaluateLineup(
    '4-3-3',
    lineupWithHoffmann,
    demo.players,
    splits,
    synergies,
    baseline,
    oppLeftStrong
  );

  assert.ok(
    evalWithHoffmann.expectedGoalsAgainst > evalWithWeber.expectedGoalsAgainst,
    'Replacing Jonas Weber with Dennis Hoffmann on RV must increase expected goals against'
  );
  const rvSlotHoffmann = evalWithHoffmann.slotEvaluations.find((s) => s.slot.slotId === 'rv');
  assert.ok(rvSlotHoffmann?.matchupWarning, 'Expected RV matchup warning against left-strong opponent');
});

test('lineup optimizer fills all 11 slots with unique players and respects availability', () => {
  const demo = createInitialDemoState();
  const baseline = computeTeamBaseline(demo.matches);
  const splits = computePositionSplits(demo.matches, baseline);
  const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);
  const opponent = demo.opponents[0];

  const opt = optimizeLineupForFormation('4-2-3-1', demo.players, splits, synergies, baseline, opponent);
  const assignedIds = Object.values(opt.lineup);
  assert.equal(assignedIds.length, 11);
  assert.equal(new Set(assignedIds).size, 11);

  const bestOverall = recommendBestFormationAndLineup(demo.players, splits, synergies, baseline, opponent);
  assert.ok(FORMATIONS[bestOverall.formation]);
  assert.equal(Object.keys(bestOverall.lineup).length, 11);
});

test('formation slot detection and remapping preserve all 11 players', () => {
  const demo = createInitialDemoState();
  const nearest = findNearestSlot('4-3-3', 15, 22);
  assert.equal(nearest.slotId, 'la');

  const remapped = remapLineupToFormation('4-3-3', '4-2-3-1', demo.lineup);
  assert.equal(Object.keys(remapped).length, 11);
  assert.equal(new Set(Object.values(remapped)).size, 11);
});

test('strategy report and Markdown export include all required sections', () => {
  const demo = createInitialDemoState();
  const baseline = computeTeamBaseline(demo.matches);
  const splits = computePositionSplits(demo.matches, baseline);
  const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);
  const opponent = demo.opponents[0];
  const evaluation = evaluateLineup('4-3-3', demo.lineup, demo.players, splits, synergies, baseline, opponent);

  const report = generateMatchStrategyReport(
    demo.clubName,
    '4-3-3',
    demo.lineup,
    evaluation,
    demo.players,
    splits,
    synergies,
    baseline,
    opponent
  );

  assert.ok(report.topLevers.length >= 2);
  assert.ok(report.substitutions.length >= 1);
  assert.ok(report.offensiveFocus.bullets.length >= 2);
  assert.ok(report.defensiveFocus.bullets.length >= 2);

  const md = formatStrategyAsMarkdown(report);
  assert.ok(md.includes('# Matchplan: SV Eintracht Nordstadt vs. FC Viktoria Bergheim'));
  assert.ok(md.includes('## 6. Wechsel-Szenarien'));
});

test('bulk player parser and JSON state validator work reliably', () => {
  const parsed = parseBulkPlayerList('12 Tim Bauer (IV)\n#21 Marco Klein - LA\nSandro Wolf', new Set([1, 2]));
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], { name: 'Tim Bauer', number: 12, primaryPosition: 'IV' });
  assert.deepEqual(parsed[1], { name: 'Marco Klein', number: 21, primaryPosition: 'LA' });
  assert.equal(parsed[2].name, 'Sandro Wolf');
  assert.equal(parsed[2].primaryPosition, 'ZM');

  const demo = createInitialDemoState();
  const validRes = validateImportedState(JSON.stringify(demo));
  assert.equal(validRes.ok, true);

  const invalidRes = validateImportedState('{"players": []}');
  assert.equal(invalidRes.ok, false);

  // Verify evaluatePlayerForPosition returns graceful prior when no split exists
  const baseline = computeTeamBaseline(demo.matches);
  const evalNoHistory = evaluatePlayerForPosition(demo.players[0], 'ST', new Map(), baseline);
  assert.equal(evalNoHistory.empiricalWeight, 0);
  assert.equal(evalNoHistory.confidence, 'niedrig');
});
