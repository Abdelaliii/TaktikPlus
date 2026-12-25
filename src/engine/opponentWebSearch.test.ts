import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJsonObjectFromText,
  normalizeOpponentWebSearchResult,
  sanitizeWebSources,
} from './opponentWebSearch';

describe('opponentWebSearch pure helpers', () => {
  it('extracts JSON cleanly from raw JSON, markdown code fences, and prose wrappers', () => {
    const direct = extractJsonObjectFromText('{"name":"SV Meppen","pressingHeight":7}');
    assert.equal(direct?.name, 'SV Meppen');

    const fenced = extractJsonObjectFromText(
      'Hier ist das Ergebnis:\n```json\n{"name":"FC Carl Zeiss Jena","buildupStrength":8}\n```'
    );
    assert.equal(fenced?.name, 'FC Carl Zeiss Jena');
    assert.equal(fenced?.buildupStrength, 8);

    const prose = extractJsonObjectFromText('Antwort: {"name":"Altona 93"} Ende.');
    assert.equal(prose?.name, 'Altona 93');

    assert.equal(extractJsonObjectFromText('Kein JSON vorhanden'), null);
  });

  it('sanitizes web sources strictly allowing only http/https and deduplicating URLs', () => {
    const chunks = [
      { web: { uri: 'https://www.kicker.de/sv-meppen/info', title: 'kicker: SV Meppen' } },
      { web: { uri: 'https://www.kicker.de/sv-meppen/info', title: 'Duplicate' } },
      { web: { uri: 'javascript:alert(1)', title: 'XSS attempt' } },
      { web: { uri: 'data:text/html,<h1>bad</h1>', title: 'Data URI' } },
      { web: { uri: 'http://fupa.net/team/sv-meppen', title: 'FuPa Teamprofil' } },
      { web: { uri: 'not-a-url', title: 'Broken' } },
    ];

    const sources = sanitizeWebSources(chunks);
    assert.equal(sources.length, 2);
    assert.equal(sources[0].domain, 'kicker.de');
    assert.equal(sources[0].url, 'https://www.kicker.de/sv-meppen/info');
    assert.equal(sources[1].domain, 'fupa.net');
  });

  it('normalizes web search payload strictly within Firestore bounds and caps dataQuality honestly', () => {
    const res = normalizeOpponentWebSearchResult(
      {
        found: true,
        name: 'SV Meppen 1912',
        leagueContext: 'Regionalliga Nord · Offensivstark',
        pressingHeight: 14,
        buildupStrength: 7,
        wingFocus: '8',
        strongSide: 'rechter Flügel',
        counterThreat: 0,
        setPieceThreat: 8,
        foundFacts: [
          'Regionalliga Nord, starkes Heimpublikum',
          'Hohe Torquote über rechte Außenbahn',
        ],
        summary: 'Traditionsklub aus dem Emsland mit offensiver Grundausrichtung.',
        dataQuality: 'hoch',
        notes: 'Auffällig bei Standards und schnellen Flügelangriffen.',
      },
      'SV Meppen',
      [
        { web: { uri: 'https://www.svmeppen.de/', title: 'SV Meppen Offiziell' } },
        { web: { uri: 'https://www.transfermarkt.de/sv-meppen', title: 'Transfermarkt' } },
      ],
      1700000000000
    );

    assert.equal(res.found, true);
    assert.equal(res.dataQuality, 'hoch');
    assert.equal(res.sources.length, 2);
    assert.match(res.opponent.id, /^opp_web_sv_meppen_1912_[a-z0-9]+$/);
    assert.equal(res.opponent.pressingHeight, 10);
    assert.equal(res.opponent.counterThreat, 1);
    assert.equal(res.opponent.wingFocus, 8);
    assert.equal(res.opponent.strongSide, 'rechts');
    assert.ok(res.opponent.notes.length <= 600);
    assert.ok(res.performanceProfile.playstyleLabel.length > 0);
  });

  it('downgrades dataQuality to gering and adds honest caveat when no web sources exist', () => {
    const res = normalizeOpponentWebSearchResult(
      {
        found: false,
        name: 'SV Kleindorf E2',
        dataQuality: 'hoch',
      },
      'SV Kleindorf E2',
      []
    );

    assert.equal(res.dataQuality, 'gering');
    assert.ok(res.caveat && res.caveat.includes('wenige öffentliche Taktikdaten'));
    assert.equal(res.opponent.pressingHeight, 5);
    assert.equal(res.opponent.strongSide, 'ausgeglichen');
  });
});
