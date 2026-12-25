import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OpponentProfile } from '../types/tactics';
import {
  normalizeOpponentClassificationResult,
  normalizeStrongSide,
} from './opponentAiClassifier';

const BASE_OPPONENT: OpponentProfile = {
  id: 'opp-test',
  name: 'SV Testdorf',
  leagueContext: 'Kreisliga A',
  pressingHeight: 5,
  buildupStrength: 5,
  wingFocus: 5,
  strongSide: 'ausgeglichen',
  counterThreat: 5,
  setPieceThreat: 5,
  notes: 'Starker Torwart.',
};

describe('KI-Gegnerbewertung (opponentAiClassifier)', () => {
  it('klemmt Reglerwerte auf 1..10 und normalisiert Angriffsseiten', () => {
    assert.equal(normalizeStrongSide('linke Seite'), 'links');
    assert.equal(normalizeStrongSide('über rechts stark'), 'rechts');
    assert.equal(normalizeStrongSide('beidseitig'), 'ausgeglichen');

    const result = normalizeOpponentClassificationResult(
      {
        triggers: [
          { keyword: 'extrem hohes Pressing', field: 'pressingHeight', value: '14', reason: 'Sehr früh drauf' },
          { keyword: 'stark über links', field: 'strongSide', value: 'linke Außenbahn', reason: 'Linksaußen dominiert' },
          { keyword: 'kaum Konter', field: 'counterThreat', value: '-1', reason: 'Langsames Umschalten' },
          { keyword: 'unverändert', field: 'buildupStrength', value: '5', reason: 'Gleich wie bisher' },
        ],
        summary: 'Pressing hoch, starke linke Seite, geringe Kontergefahr.',
        performanceProfile: {
          playstyleLabel: 'Aggressives Flügel-Pressing',
          overallThreatLevel: 'hoch',
          expectedBehavior: 'Laufen früh an und überladen links.',
          strengths: ['Hohes Pressing', 'Flügeldruck über links'],
          weaknesses: ['Räume hinter der Kette'],
          matchTip: 'Erste Linie diagonal überspielen und rechts doppeln.',
        },
      },
      'Die pressen extrem hoch, sind stark über links, aber kaum Konter.',
      BASE_OPPONENT
    );

    assert.equal(result.patch.pressingHeight, 10);
    assert.equal(result.patch.strongSide, 'links');
    assert.equal(result.patch.counterThreat, 1);
    assert.equal(result.patch.buildupStrength, undefined);
    assert.equal(result.triggers.length, 3);
    assert.equal(result.performanceProfile.overallThreatLevel, 'hoch');
    assert.equal(result.performanceProfile.playstyleLabel, 'Aggressives Flügel-Pressing');
  });

  it('ergänzt Notizen sauber bis maximal 600 Zeichen und erzeugt Fallback-Leistungsprofil', () => {
    const longNote = 'A'.repeat(580);
    const result = normalizeOpponentClassificationResult(
      {
        triggers: [
          { keyword: 'tief stehend', field: 'pressingHeight', value: '3' },
          { keyword: 'schnelle Konter', field: 'counterThreat', value: '9' },
          { keyword: 'Hinweis', field: 'notes', value: longNote },
        ],
      },
      'Stehen tief und kontern blitzschnell.',
      BASE_OPPONENT
    );

    assert.ok((result.patch.notes?.length ?? 0) <= 600);
    assert.equal(result.performanceProfile.playstyleLabel, 'Tief stehendes Konterteam');
    assert.ok(result.performanceProfile.strengths.length >= 1);
    assert.ok(result.performanceProfile.weaknesses.length >= 1);
    assert.ok(result.performanceProfile.matchTip.length > 10);
  });
});
