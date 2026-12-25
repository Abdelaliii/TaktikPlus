import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFussballDeTeamUrl, searchKnownFussballDeTeams } from './fussballDe';

test('parseFussballDeTeamUrl extracts SV Al. Königstädten 1 teamId, season, region, and clean name', () => {
  const url =
    'https://www.fussball.de/mannschaft/sv-al-koenigstaedten-1-alem-koenigstaedten-hessen/-/saison/2627/team-id/02TLJUL9FS000000VS5489BSVUCOJR2F#!/';
  const parsed = parseFussballDeTeamUrl(url);
  assert.ok(parsed, 'Expected valid parsed result');
  assert.equal(parsed.teamId, '02TLJUL9FS000000VS5489BSVUCOJR2F');
  assert.equal(parsed.season, '2026/27');
  assert.equal(parsed.region, 'Hessen');
  assert.equal(parsed.suggestedName, 'SV Al. Königstädten 1');
});

test('parseFussballDeTeamUrl parses arbitrary unknown fussball.de URLs cleanly', () => {
  const url =
    'https://www.fussball.de/mannschaft/tsv-musterstadt-2-tsv-musterstadt-bayern/-/saison/2526/team-id/01ABCDEF1234567890#!/';
  const parsed = parseFussballDeTeamUrl(url);
  assert.ok(parsed);
  assert.equal(parsed.teamId, '01ABCDEF1234567890');
  assert.equal(parsed.season, '2025/26');
  assert.equal(parsed.region, 'Bayern');
  assert.equal(parsed.suggestedName, 'TSV Musterstadt 2');
});

test('searchKnownFussballDeTeams finds Königstädten case- and umlaut-insensitively', () => {
  const byUmlaut = searchKnownFussballDeTeams('Königstädten');
  const byAscii = searchKnownFussballDeTeams('koenigstaedten');
  assert.equal(byUmlaut.length, 1);
  assert.equal(byAscii.length, 1);
  assert.equal(byUmlaut[0].name, 'SV Al. Königstädten 1');
  assert.equal(byUmlaut[0].ageGroup, 'C-Jugend');
});
