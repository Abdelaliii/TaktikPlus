import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBenchImpactOptions,
  computeGoalZoneEmpiricalStats,
  computeMatchPhaseAnalysis,
  computePoissonMatchModel,
  computeTeamTacticalIndices,
  findBestBenchFixForSlot,
} from './proAnalytics';
import { createInitialDemoState } from '../data/demoData';
import { computePositionSplits, computeSynergyPairs, computeTeamBaseline } from './statsEngine';
import { evaluateLineup } from './matchupEngine';

describe('proAnalytics mathematical models', () => {
  it('computes accurate Poisson 5x5 matrix, Expected Points (xPts), Clean Sheet % and Top-3 scorelines', () => {
    const strong = computePoissonMatchModel(2.4, 0.7);
    const weak = computePoissonMatchModel(0.7, 2.2);

    assert.equal(strong.winProbPct + strong.drawProbPct + strong.lossProbPct, 100);
    assert.ok(strong.expectedPoints > 2.1 && strong.expectedPoints <= 3.0);
    assert.ok(weak.expectedPoints < 0.9 && weak.expectedPoints >= 0);
    assert.ok(strong.cleanSheetProbPct > 45 && strong.cleanSheetProbPct < 55); // exp(-0.7) ≈ 49.7%
    assert.equal(strong.matrix.length, 5);
    assert.equal(strong.matrix[0].length, 5);
    assert.equal(strong.topScorelines.length, 3);
    assert.ok(strong.topScorelines[0].probabilityPct >= strong.topScorelines[1].probabilityPct);
  });

  it('ranks bench impact options by marginal ΔxPts and finds slot-specific bench fixes', () => {
    const demo = createInitialDemoState();
    const baseline = computeTeamBaseline(demo.matches);
    const splits = computePositionSplits(demo.matches, baseline);
    const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);
    const opp = demo.opponents[0];

    // Intentionally put a weaker/injured or out-of-position player on RV to test bench impact detection
    const evalRes = evaluateLineup(
      demo.activeFormation,
      demo.lineup,
      demo.players,
      splits,
      synergies,
      baseline,
      opp
    );

    const options = computeBenchImpactOptions(
      demo.activeFormation,
      demo.lineup,
      demo.players,
      splits,
      synergies,
      baseline,
      opp,
      evalRes
    );

    assert.ok(options.length > 0);
    // Sorted descending by deltaXPts
    for (let i = 1; i < options.length; i++) {
      assert.ok(options[i - 1].deltaXPts >= options[i].deltaXPts);
    }

    // Put an out-of-position defender on ST (moving the real ST to bench) and verify findBestBenchFixForSlot recommends a stronger attacker
    const weakenedLineup = { ...demo.lineup };
    const stSlot = Object.keys(weakenedLineup).find((k) => k.toLowerCase().startsWith('st'));
    assert.ok(stSlot, 'Expected a striker slot in demo lineup');
    const benchDef =
      demo.players.find(
        (p) =>
          !Object.values(weakenedLineup).includes(p.id) &&
          (p.primaryPositions.includes('IV') || p.primaryPositions.includes('LV') || p.primaryPositions.includes('RV'))
      ) ??
      demo.players.find(
        (p) => !Object.values(weakenedLineup).includes(p.id) && !p.primaryPositions.includes('TW')
      )!;
    weakenedLineup[stSlot] = benchDef.id;
    const fix = findBestBenchFixForSlot(
      stSlot,
      demo.activeFormation,
      weakenedLineup,
      demo.players,
      splits,
      synergies,
      baseline,
      opp
    );
    assert.ok(fix !== null);
    assert.equal(fix.slotId, stSlot);
    assert.ok(fix.deltaXPts >= 0);
  });

  it('aggregates empirical goal zones and 6-phase minute intervals cleanly for 90 and 60 min matches', () => {
    const demo = createInitialDemoState();
    const zones = computeGoalZoneEmpiricalStats(demo.matches);
    const totalForEvents = demo.matches.reduce(
      (sum, m) => sum + m.goalEvents.filter((e) => e.type === 'for').length,
      0
    );
    const zoneSumFor =
      zones.left.goalsFor + zones.center.goalsFor + zones.right.goalsFor + zones.standard.goalsFor;
    assert.equal(zoneSumFor, totalForEvents);

    const phases90 = computeMatchPhaseAnalysis(demo.matches, demo.opponents[0], 90);
    assert.equal(phases90.buckets.length, 6);
    assert.equal(phases90.buckets[0].label, "1–15'");
    assert.equal(phases90.buckets[5].label, "76–90'");

    const phases60 = computeMatchPhaseAnalysis(demo.matches, demo.opponents[0], 60);
    assert.equal(phases60.buckets[0].label, "1–10'");
    assert.equal(phases60.buckets[5].label, "51–60'");
  });

  it('produces 4 bounded structural team tactical indices (0..100)', () => {
    const demo = createInitialDemoState();
    const baseline = computeTeamBaseline(demo.matches);
    const splits = computePositionSplits(demo.matches, baseline);
    const synergies = computeSynergyPairs(demo.players, demo.matches, baseline);
    const evalRes = evaluateLineup(
      demo.activeFormation,
      demo.lineup,
      demo.players,
      splits,
      synergies,
      baseline,
      demo.opponents[0]
    );

    const indices = computeTeamTacticalIndices(evalRes, demo.opponents[0]);
    assert.equal(indices.length, 4);
    for (const idx of indices) {
      assert.ok(idx.score >= 10 && idx.score <= 100);
      assert.ok(['stark', 'solide', 'kritisch'].includes(idx.status));
    }
  });
});
