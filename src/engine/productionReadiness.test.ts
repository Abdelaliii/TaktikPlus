import test from 'node:test';
import assert from 'node:assert/strict';
import { detectInAppBrowser, getDataMaturityStatus } from './productionReadiness';

test('detectInAppBrowser flags WhatsApp, Instagram, Facebook, and ignores normal browsers', () => {
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) WhatsApp/2.24.10'),
    { isInApp: true, appName: 'WhatsApp' }
  );
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (Linux; Android 14) Instagram 312.0.0.0'),
    { isInApp: true, appName: 'Instagram' }
  );
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 [FBAN/FBIOS;FBAV/440.0.0.0]'),
    { isInApp: true, appName: 'Facebook' }
  );
  assert.deepEqual(
    detectInAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36'),
    { isInApp: false, appName: null }
  );
});

test('getDataMaturityStatus classifies cold start (0), early (1-2), and empirical (>=3) states', () => {
  const cold = getDataMaturityStatus(0);
  assert.equal(cold.tier, 'cold');
  assert.match(cold.badgeLabel, /0 Spiele/);

  const early1 = getDataMaturityStatus(1);
  assert.equal(early1.tier, 'early');
  assert.match(early1.headline, /1 Spiel\b/);

  const early2 = getDataMaturityStatus(2);
  assert.equal(early2.tier, 'early');
  assert.match(early2.headline, /2 Spielen/);

  const empirical = getDataMaturityStatus(3);
  assert.equal(empirical.tier, 'empirical');
  assert.equal(empirical.guidance, '');
});
