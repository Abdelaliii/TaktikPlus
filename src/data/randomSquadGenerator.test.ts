import assert from 'node:assert/strict';
import test from 'node:test';
import { fillVacantLineupSlots, generateRandomPlayers } from './randomSquadGenerator';
import { Player } from '../types/tactics';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('generateRandomPlayers produces 15 valid, balanced, collision-free players', () => {
  const existing: Player[] = [
    {
      id: 'existing-1',
      name: 'Lukas Müller',
      number: 1,
      foot: 'rechts',
      primaryPositions: ['TW'],
      pace: 5,
      technique: 7,
      defense: 8,
      status: 'fit',
    },
    {
      id: 'existing-2',
      name: 'Jonas Weber',
      number: 9,
      foot: 'rechts',
      primaryPositions: ['ST'],
      pace: 8,
      technique: 7,
      defense: 5,
      status: 'fit',
    },
  ];

  const generated = generateRandomPlayers(15, existing, makeSeededRng(42));
  assert.equal(generated.length, 15);

  const numbers = new Set(generated.map((p) => p.number));
  assert.equal(numbers.size, 15);
  assert.equal(numbers.has(1), false);
  assert.equal(numbers.has(9), false);

  const names = new Set(generated.map((p) => p.name.toLowerCase()));
  assert.equal(names.size, 15);
  assert.equal(names.has('lukas müller'), false);
  assert.equal(names.has('jonas weber'), false);

  for (const p of generated) {
    assert.ok(p.number >= 1 && p.number <= 99);
    assert.ok(p.pace >= 1 && p.pace <= 10);
    assert.ok(p.technique >= 1 && p.technique <= 10);
    assert.ok(p.defense >= 1 && p.defense <= 10);
    assert.ok(p.primaryPositions.length >= 1 && p.primaryPositions.length <= 2);
    assert.ok(Array.isArray(p.ratingHistory) && p.ratingHistory.length === 3);
  }

  const gkCount = generated.filter((p) => p.primaryPositions[0] === 'TW').length;
  const defCount = generated.filter((p) => ['LV', 'IV', 'RV'].includes(p.primaryPositions[0])).length;
  const midCount = generated.filter((p) => ['ZDM', 'ZM', 'ZOM'].includes(p.primaryPositions[0])).length;
  const attCount = generated.filter((p) => ['LA', 'ST', 'RA'].includes(p.primaryPositions[0])).length;

  assert.equal(gkCount, 2);
  assert.equal(defCount, 5);
  assert.equal(midCount, 4);
  assert.equal(attCount, 4);
});

test('fillVacantLineupSlots fills all 11 slots with unique players and preserves existing slots', () => {
  const players = generateRandomPlayers(15, [], makeSeededRng(99));
  const keeper = players.find((p) => p.primaryPositions[0] === 'TW')!;
  const lineup = fillVacantLineupSlots('4-3-3', { tw: keeper.id }, players);

  assert.equal(Object.keys(lineup).length, 11);
  assert.equal(lineup.tw, keeper.id);
  assert.equal(new Set(Object.values(lineup)).size, 11);
});
