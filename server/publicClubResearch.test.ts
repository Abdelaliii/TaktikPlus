import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPublicClubDossier,
  matchOpenLigaTeam,
  normalizeClubNameForMatch,
  scoreClubNameMatch,
} from './publicClubResearch';

describe('publicClubResearch pure matching & formatting', () => {
  it('normalizes German umlauts and club prefixes accurately', () => {
    assert.equal(normalizeClubNameForMatch('FC Bayern München'), 'bayern muenchen');
    assert.equal(normalizeClubNameForMatch('SG Sonnenhof Großaspach'), 'sonnenhof grossaspach');
    assert.equal(normalizeClubNameForMatch('1. FC Köln'), 'koeln');
  });

  it('matches abbreviations and partial names while penalizing reserve teams', () => {
    assert.ok(scoreClubNameMatch('BVB', 'Borussia Dortmund') >= 95);
    assert.ok(scoreClubNameMatch('HSV', 'Hamburger SV') >= 95);
    assert.ok(
      scoreClubNameMatch('Borussia Dortmund', 'Borussia Dortmund') >
        scoreClubNameMatch('Borussia Dortmund', 'Borussia Dortmund II')
    );
    assert.equal(scoreClubNameMatch('SV Meppen', 'FC Bayern München'), 0);
  });

  it('computes accurate per-match metrics and rank from OpenLigaDB table rows', () => {
    const entries = [
      {
        teamName: 'FC Bayern München',
        shortName: 'Bayern',
        points: 80,
        matches: 30,
        won: 25,
        draw: 5,
        lost: 0,
        goals: 96,
        opponentGoals: 24,
        goalDiff: 72,
      },
      {
        teamName: '1. FC Heidenheim',
        shortName: 'Heidenheim',
        points: 32,
        matches: 30,
        won: 8,
        draw: 8,
        lost: 14,
        goals: 30,
        opponentGoals: 48,
        goalDiff: -18,
      },
    ];

    const bayern = matchOpenLigaTeam('Bayern München', entries, {
      shortcut: 'bl1',
      season: '2025',
      label: '1. Bundesliga 2025/26',
      tier: 1,
    });
    assert.ok(bayern);
    assert.equal(bayern.stats.rank, 1);
    assert.equal(bayern.stats.goalsPerMatch, 3.2);
    assert.equal(bayern.stats.concededPerMatch, 0.8);
    assert.equal(bayern.stats.winRatePct, 83);

    const dossier = formatPublicClubDossier(bayern.stats, null, []);
    assert.ok(dossier.includes('Tabellenplatz: 1 von 2'));
    assert.ok(dossier.includes('3.2 geschossene Tore/Spiel'));
  });
});
