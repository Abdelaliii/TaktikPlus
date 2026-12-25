import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PLAYERS } from './demoData';
import { getMissingResearchedOpponents, RESEARCHED_OPPONENTS } from './researchedOpponents';
import { deriveOpponentMetaFromProfile, simulateRandomMatches } from './randomMatchSimulator';
import {
  computePositionSplits,
  computeSynergyPairs,
  computeTeamBaseline,
} from '../engine/statsEngine';

function makeDeterministicRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('RESEARCHED_OPPONENTS catalog & deduplication', () => {
  it('provides 10 authentic researched German clubs adhering strictly to Firestore schema limits', () => {
    assert.equal(RESEARCHED_OPPONENTS.length, 10);
    const idRe = /^[a-zA-Z0-9_-]+$/;
    const validSides = new Set(['links', 'ausgeglichen', 'rechts']);
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const opp of RESEARCHED_OPPONENTS) {
      assert.ok(idRe.test(opp.id), `invalid id ${opp.id}`);
      assert.ok(!seenIds.has(opp.id), `duplicate id ${opp.id}`);
      seenIds.add(opp.id);

      assert.ok(opp.name.length >= 1 && opp.name.length <= 80, `name out of bounds: ${opp.name}`);
      const normName = opp.name.trim().toLowerCase();
      assert.ok(!seenNames.has(normName), `duplicate name ${opp.name}`);
      seenNames.add(normName);

      assert.ok(opp.leagueContext.length <= 80, `leagueContext too long: ${opp.leagueContext}`);
      assert.ok(opp.notes.length <= 600, `notes too long: ${opp.notes.length}`);
      assert.ok(validSides.has(opp.strongSide), `invalid strongSide: ${opp.strongSide}`);

      for (const rating of [
        opp.pressingHeight,
        opp.buildupStrength,
        opp.wingFocus,
        opp.counterThreat,
        opp.setPieceThreat,
      ]) {
        assert.ok(Number.isInteger(rating) && rating >= 1 && rating <= 10);
      }

      const derived = deriveOpponentMetaFromProfile(opp);
      assert.ok(['schwach', 'mittel', 'stark'].includes(derived.strength));
      assert.ok(['Ballbesitz', 'Pressing', 'Konter', 'Kompakt'].includes(derived.style));
    }
  });

  it('deduplicates already existing opponents case-insensitively', () => {
    const partial = [
      { ...RESEARCHED_OPPONENTS[0], id: 'custom-1', name: '  sv stuttgarter kickers  ' },
      { ...RESEARCHED_OPPONENTS[3] },
    ];
    const missing = getMissingResearchedOpponents(partial);
    assert.equal(missing.length, 8);
    assert.ok(!missing.some((o) => o.name === 'SV Stuttgarter Kickers'));
    assert.ok(!missing.some((o) => o.name === 'BSG Chemie Leipzig'));

    assert.equal(getMissingResearchedOpponents(RESEARCHED_OPPONENTS).length, 0);
  });
});

describe('simulateRandomMatches', () => {
  it('generates 10 schema-valid 11v11 matches with exact on-pitch scorers and stints', () => {
    const matches = simulateRandomMatches({
      count: 10,
      players: DEMO_PLAYERS,
      opponents: RESEARCHED_OPPONENTS,
      formation: '4-3-3',
      matchDuration: 90,
      anchorDate: '2026-11-15',
      rng: makeDeterministicRng(1337),
    });

    assert.equal(matches.length, 10);
    const dateRe = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
    const idRe = /^[a-zA-Z0-9_-]+$/;

    for (const m of matches) {
      assert.ok(idRe.test(m.id));
      assert.ok(dateRe.test(m.date), `invalid date ${m.date}`);
      assert.equal(m.durationMinutes, 90);
      assert.ok(m.opponentName.length >= 1 && m.opponentName.length <= 80);
      assert.ok(m.stints.length >= 11 && m.stints.length <= 35);
      assert.ok(m.goalEvents.length <= 40);
      assert.ok((m.notes ?? '').length <= 500);

      const forEvents = m.goalEvents.filter((e) => e.type === 'for');
      const againstEvents = m.goalEvents.filter((e) => e.type === 'against');
      assert.equal(forEvents.length, m.goalsFor);
      assert.equal(againstEvents.length, m.goalsAgainst);

      for (const st of m.stints) {
        assert.ok(st.minuteStart >= 0 && st.minuteStart < st.minuteEnd && st.minuteEnd <= 90);
      }

      for (const ev of forEvents) {
        assert.ok(ev.minute >= 1 && ev.minute <= 90);
        if (ev.scorerId) {
          const onPitch = m.stints.some(
            (st) =>
              st.playerId === ev.scorerId &&
              st.position !== 'TW' &&
              ev.minute >= st.minuteStart &&
              ev.minute <= st.minuteEnd
          );
          assert.ok(onPitch, `scorer ${ev.scorerId} must be on pitch at min ${ev.minute}`);
        }
      }
    }

    // Feeds cleanly into empirical stats engine
    const baseline = computeTeamBaseline(matches, { matchDuration: 90, recencyWeighting: true });
    assert.equal(baseline.totalMatches, 10);
    assert.equal(baseline.totalMinutes, 900);

    const splits = computePositionSplits(matches, baseline, {
      matchDuration: 90,
      recencyWeighting: true,
    });
    assert.ok(splits.size >= 11, 'should compute empirical splits across starting positions');

    const synergies = computeSynergyPairs(DEMO_PLAYERS, matches, baseline, undefined, {
      matchDuration: 90,
      recencyWeighting: true,
    });
    assert.ok(synergies.length > 0, 'should detect synergy tandems across 10 simulated matches');
  });

  it('adapts cleanly to youth formats 9v9 (60 Min.) and 7v7 (50 Min.)', () => {
    const matches9 = simulateRandomMatches({
      count: 6,
      players: DEMO_PLAYERS,
      opponents: RESEARCHED_OPPONENTS,
      formation: '3-3-2',
      matchDuration: 60,
      anchorDate: '2026-11-15',
      rng: makeDeterministicRng(99),
    });
    assert.equal(matches9.length, 6);
    for (const m of matches9) {
      assert.equal(m.durationMinutes, 60);
      for (const st of m.stints) {
        assert.ok(st.minuteEnd <= 60);
      }
    }

    const matches7 = simulateRandomMatches({
      count: 5,
      players: DEMO_PLAYERS,
      opponents: RESEARCHED_OPPONENTS,
      formation: '2-3-1',
      matchDuration: 50,
      anchorDate: '2026-11-15',
      rng: makeDeterministicRng(77),
    });
    assert.equal(matches7.length, 5);
    for (const m of matches7) {
      assert.equal(m.durationMinutes, 50);
      for (const st of m.stints) {
        assert.ok(st.minuteEnd <= 50);
      }
    }
  });

  it('returns empty array gracefully if squad has too few active players', () => {
    const tooFew = DEMO_PLAYERS.slice(0, 3);
    const res = simulateRandomMatches({
      count: 10,
      players: tooFew,
      opponents: RESEARCHED_OPPONENTS,
      formation: '4-3-3',
      matchDuration: 90,
    });
    assert.equal(res.length, 0);
  });
});
