import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGE_GROUPS,
  AGE_GROUP_IDS,
  DEFAULT_AGE_GROUP,
  getAgeGroupConfig,
  inferAgeGroupFromFormat,
  isValidAgeGroup,
} from './ageGroups';
import { FORMATIONS } from './formations';

describe('Amateurfußball Altersklassen (E-Jugend bis 1. Mannschaft)', () => {
  it('deckt alle 8 Amateur-Altersklassen von E-Jugend bis Herren/Frauen/Alte Herren ab', () => {
    assert.deepEqual(AGE_GROUP_IDS, [
      'E-Jugend',
      'D-Jugend',
      'C-Jugend',
      'B-Jugend',
      'A-Jugend',
      'Herren',
      'Frauen',
      'Alte Herren',
    ]);
    for (const id of AGE_GROUP_IDS) {
      const cfg = AGE_GROUPS[id];
      assert.equal(cfg.id, id);
      assert.equal(cfg.halfDuration * 2, cfg.defaultDuration);
      assert.equal(
        FORMATIONS[cfg.defaultFormation].format,
        cfg.defaultFormat,
        `Standard-Formation ${cfg.defaultFormation} muss zum Format ${cfg.defaultFormat} von ${id} passen`
      );
    }
  });

  it('liefert authentische DFB-Vorgaben für Jugendstufen', () => {
    assert.equal(AGE_GROUPS['E-Jugend'].defaultFormat, '7v7');
    assert.equal(AGE_GROUPS['E-Jugend'].defaultDuration, 50);

    assert.equal(AGE_GROUPS['D-Jugend'].defaultFormat, '9v9');
    assert.equal(AGE_GROUPS['D-Jugend'].defaultDuration, 60);

    assert.equal(AGE_GROUPS['C-Jugend'].defaultFormat, '11v11');
    assert.equal(AGE_GROUPS['C-Jugend'].defaultDuration, 70);

    assert.equal(AGE_GROUPS['B-Jugend'].defaultFormat, '11v11');
    assert.equal(AGE_GROUPS['B-Jugend'].defaultDuration, 80);

    assert.equal(AGE_GROUPS['A-Jugend'].defaultFormat, '11v11');
    assert.equal(AGE_GROUPS['A-Jugend'].defaultDuration, 90);

    assert.equal(AGE_GROUPS['Herren'].defaultFormat, '11v11');
    assert.equal(AGE_GROUPS['Herren'].defaultDuration, 90);
  });

  it('validiert gültige und ungültige Werte sauber', () => {
    assert.equal(isValidAgeGroup('E-Jugend'), true);
    assert.equal(isValidAgeGroup('Herren'), true);
    assert.equal(isValidAgeGroup('F-Jugend'), false);
    assert.equal(isValidAgeGroup(null), false);
    assert.equal(getAgeGroupConfig(undefined).id, DEFAULT_AGE_GROUP);
  });

  it('leitet Altersklasse bei Bestandsdaten sinnvoll aus Format und Spielzeit ab', () => {
    assert.equal(inferAgeGroupFromFormat('7v7', 50), 'E-Jugend');
    assert.equal(inferAgeGroupFromFormat('9v9', 60), 'D-Jugend');
    assert.equal(inferAgeGroupFromFormat('11v11', 70), 'C-Jugend');
    assert.equal(inferAgeGroupFromFormat('11v11', 80), 'B-Jugend');
    assert.equal(inferAgeGroupFromFormat('11v11', 90), 'Herren');
  });
});
