import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeClassificationResult, sanitizeAudioMimeType } from './aiClassifier';

test('normalizeClassificationResult preserves untouched fields in update mode and builds clear before/after triggers', () => {
  const current = {
    name: 'Dennis Hoffmann',
    number: 14,
    pace: 6,
    technique: 6,
    defense: 6,
    status: 'fit' as const,
  };

  const result = normalizeClassificationResult(
    {
      summary: 'Tempo aufgrund von "extrem schnell" auf 9/10 erhöht.',
      updates: {
        pace: 9,
      },
      triggers: [
        {
          keyword: 'extrem schnell',
          field: 'pace',
          reason: 'Hohe Sprintdynamik triggert Tempo/Dynamik auf 9/10.',
        },
      ],
    },
    'extrem schnell',
    current
  );

  assert.deepEqual(result.patch, { pace: 9 });
  assert.equal(result.triggers.length, 1);
  assert.equal(result.triggers[0].field, 'pace');
  assert.equal(result.triggers[0].previousValue, '6/10');
  assert.equal(result.triggers[0].newValue, '9/10');
  assert.equal(result.triggers[0].keyword, 'extrem schnell');
});

test('normalizeClassificationResult clamps out-of-range scores and normalizes German aliases', () => {
  const result = normalizeClassificationResult(
    {
      updates: {
        name: '  Moritz Keller  ',
        number: 105,
        foot: 'Linksfuß',
        primaryPositions: ['Linksaußen', 'Stürmer', 'IV'],
        pace: 14,
        technique: -2,
        defense: 7.4,
        status: 'leicht verletzt / angeschlagen',
      },
      triggers: [],
    },
    'Moritz Keller #105 Linksaußen'
  );

  assert.equal(result.patch.name, 'Moritz Keller');
  assert.equal(result.patch.number, 99);
  assert.equal(result.patch.foot, 'links');
  assert.deepEqual(result.patch.primaryPositions, ['LA', 'ST']); // capped at 2
  assert.equal(result.patch.pace, 10);
  assert.equal(result.patch.technique, 1);
  assert.equal(result.patch.defense, 7);
  assert.equal(result.patch.status, 'angeschlagen');
  assert.equal(result.triggers.length, 8);
});

test('sanitizeAudioMimeType strips codec suffixes and rejects non-audio types', () => {
  assert.equal(sanitizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(sanitizeAudioMimeType('audio/mp4; codecs="mp4a.40.2"'), 'audio/mp4');
  assert.equal(sanitizeAudioMimeType('audio/m4a'), 'audio/mp4');
  assert.equal(sanitizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(sanitizeAudioMimeType('text/plain'), null);
  assert.equal(sanitizeAudioMimeType('application/javascript'), null);
});

test('normalizeClassificationResult drops untriggered no-op echoes in update mode', () => {
  const current = {
    name: 'Lukas Brenner',
    pace: 9,
    technique: 8,
    defense: 5,
    status: 'fit' as const,
  };

  const result = normalizeClassificationResult(
    {
      updates: {
        pace: 10,
        technique: 8, // untouched echo
        defense: 8,
        status: 'angeschlagen',
      },
      triggers: [
        { keyword: 'extrem schnell', field: 'pace', reason: 'Maximalwert.' },
        { keyword: 'zweikampfstark', field: 'defense', reason: 'Defensivstärke erhöht.' },
        { keyword: 'leicht angeschlagen', field: 'status', reason: 'Fitnessstatus angepasst.' },
      ],
    },
    'extrem schnell, zweikampfstark, leicht angeschlagen',
    current
  );

  assert.deepEqual(result.patch, { pace: 10, defense: 8, status: 'angeschlagen' });
  assert.equal(result.triggers.length, 3);
  assert.ok(!result.triggers.some((t) => t.field === 'technique'));
});

test('normalizeClassificationResult derives full patch directly from trigger values without updates object', () => {
  const result = normalizeClassificationResult(
    {
      summary: 'Moritz Keller als schneller Linksaußen mit starkem linken Fuß angelegt.',
      triggers: [
        { keyword: 'Moritz Keller', field: 'name', value: 'Moritz Keller', reason: 'Name genannt.' },
        { keyword: 'Nr 20', field: 'number', value: '20', reason: 'Rückennummer erkannt.' },
        { keyword: 'sehr schneller', field: 'pace', value: '9', reason: 'Hohes Tempo.' },
        { keyword: 'Linksaußen', field: 'primaryPositions', value: 'LA, ST', reason: 'Position erkannt.' },
        { keyword: 'starker linker Fuß', field: 'foot', value: 'links', reason: 'Linksfuß.' },
        { keyword: 'gute Technik', field: 'technique', value: '8', reason: 'Stark am Ball.' },
      ],
    },
    'Moritz Keller, Nr 20, sehr schneller Linksaußen, starker linker Fuß, gute Technik'
  );

  assert.deepEqual(result.patch, {
    name: 'Moritz Keller',
    number: 20,
    pace: 9,
    primaryPositions: ['LA', 'ST'],
    foot: 'links',
    technique: 8,
  });
  assert.equal(result.triggers.length, 6);
});
