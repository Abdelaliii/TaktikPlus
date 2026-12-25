import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { TokenVerificationError, verifyFirebaseIdToken } from './firebaseTokenVerifier';
import { SlidingWindowRateLimiter } from './rateLimiter';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signTestJwt(
  payload: Record<string, unknown>,
  header: Record<string, unknown> = { alg: 'RS256', typ: 'JWT', kid: 'test-kid-1' }
): string {
  const h = base64Url(JSON.stringify(header));
  const p = base64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = base64Url(signer.sign(privateKey));
  return `${h}.${p}.${sig}`;
}

test('verifyFirebaseIdToken accepts a valid signed Firebase ID token', async () => {
  const nowSec = 1_800_000_000;
  const projectId = 'taktikpuls-prod';
  const token = signTestJwt({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: 'coach-uid-42',
    email: 'trainer@club.de',
    email_verified: true,
    iat: nowSec - 60,
    exp: nowSec + 3600,
  });

  const verified = await verifyFirebaseIdToken(token, {
    projectId,
    nowSec,
    getPublicKeyByKid: async (kid) => (kid === 'test-kid-1' ? publicKey : undefined),
  });

  assert.equal(verified.uid, 'coach-uid-42');
  assert.equal(verified.email, 'trainer@club.de');
  assert.equal(verified.emailVerified, true);
});

test('verifyFirebaseIdToken rejects expired, spoofed, unverified, or tampered tokens', async () => {
  const nowSec = 1_800_000_000;
  const projectId = 'taktikpuls-prod';
  const keyLookup = async (kid: string) => (kid === 'test-kid-1' ? publicKey : undefined);

  const expired = signTestJwt({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: 'coach-uid-42',
    email_verified: true,
    iat: nowSec - 7200,
    exp: nowSec - 1000,
  });
  await assert.rejects(
    verifyFirebaseIdToken(expired, { projectId, nowSec, getPublicKeyByKid: keyLookup }),
    (err: unknown) => err instanceof TokenVerificationError && err.code === 'token_expired'
  );

  const wrongAud = signTestJwt({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: 'other-project',
    sub: 'coach-uid-42',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  await assert.rejects(
    verifyFirebaseIdToken(wrongAud, { projectId, nowSec, getPublicKeyByKid: keyLookup }),
    (err: unknown) => err instanceof TokenVerificationError && err.code === 'invalid_aud'
  );

  const unverified = signTestJwt({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: 'coach-uid-42',
    email_verified: false,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  await assert.rejects(
    verifyFirebaseIdToken(unverified, { projectId, nowSec, getPublicKeyByKid: keyLookup }),
    (err: unknown) => err instanceof TokenVerificationError && err.code === 'email_unverified'
  );

  const valid = signTestJwt({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: 'coach-uid-42',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  const tampered = valid.slice(0, -4) + 'AAAA';
  await assert.rejects(
    verifyFirebaseIdToken(tampered, { projectId, nowSec, getPublicKeyByKid: keyLookup }),
    (err: unknown) => err instanceof TokenVerificationError && err.code === 'invalid_signature'
  );
});

test('SlidingWindowRateLimiter enforces minute burst and daily caps accurately', () => {
  const limiter = new SlidingWindowRateLimiter({ maxPerMinute: 2, maxPerDay: 3 });
  const t0 = 1_000_000;

  assert.equal(limiter.consume('uid-1', t0).allowed, true);
  assert.equal(limiter.consume('uid-1', t0 + 1000).allowed, true);

  const burstBlocked = limiter.consume('uid-1', t0 + 2000);
  assert.equal(burstBlocked.allowed, false);
  assert.equal(burstBlocked.reason, 'minute_burst');
  assert.ok(burstBlocked.retryAfterSec >= 50);

  // After 61 seconds, 3rd daily request is allowed
  const afterMin = limiter.consume('uid-1', t0 + 61_000);
  assert.equal(afterMin.allowed, true);
  assert.equal(afterMin.remainingInWindow, 0);

  // 4th daily request after another minute is blocked by daily_quota
  const dailyBlocked = limiter.consume('uid-1', t0 + 125_000);
  assert.equal(dailyBlocked.allowed, false);
  assert.equal(dailyBlocked.reason, 'daily_quota');

  // Separate user has independent bucket
  assert.equal(limiter.consume('uid-2', t0 + 125_000).allowed, true);
});
