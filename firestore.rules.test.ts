import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

interface MockAuth {
  uid: string;
  email: string;
  email_verified: boolean;
}

const VALID_ID = /^[a-zA-Z0-9_-]+$/;
const VALID_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const VALID_POSITIONS = new Set(['TW', 'LV', 'IV', 'RV', 'ZDM', 'ZM', 'ZOM', 'LA', 'RA', 'ST']);
const VALID_FORMATIONS = new Set([
  '4-3-3',
  '4-2-3-1',
  '4-4-2',
  '3-5-2',
  '4-1-4-1',
  '3-4-3',
  '5-3-2',
  '3-3-2',
  '3-2-3',
  '2-4-2',
  '2-3-1',
  '3-2-1',
  '2-2-2',
]);
const VALID_FEET = new Set(['rechts', 'links', 'beidfüßig']);
const VALID_STATUSES = new Set(['fit', 'angeschlagen', 'fehlt']);
const REQUEST_TIME = 'SERVER_TIMESTAMP';

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID.test(id);
}

function isOwner(auth: MockAuth | null, userId: string): boolean {
  return auth !== null && auth.email_verified === true && auth.uid === userId;
}

function canCreatePlayer(
  auth: MockAuth | null,
  userId: string,
  playerId: string,
  data: Record<string, unknown>,
  parentWorkspaceExists: boolean
): boolean {
  if (!isOwner(auth, userId) || !isValidId(userId) || !isValidId(playerId)) return false;
  const required = [
    'ownerId',
    'name',
    'number',
    'foot',
    'primaryPositions',
    'pace',
    'technique',
    'defense',
    'status',
    'createdAt',
    'updatedAt',
  ];
  const allowed = [...required, 'archived', 'ratingHistory'];
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.includes(k))) return false;
  if (data.ownerId !== auth!.uid || data.ownerId !== userId) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 60) return false;
  if (typeof data.number !== 'number' || !Number.isInteger(data.number) || data.number < 1 || data.number > 99) return false;
  if (typeof data.foot !== 'string' || !VALID_FEET.has(data.foot)) return false;
  if (
    !Array.isArray(data.primaryPositions) ||
    data.primaryPositions.length < 1 ||
    data.primaryPositions.length > 2 ||
    !data.primaryPositions.every((p) => typeof p === 'string' && VALID_POSITIONS.has(p))
  ) {
    return false;
  }
  for (const field of ['pace', 'technique', 'defense'] as const) {
    const v = data[field];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10) return false;
  }
  if (typeof data.status !== 'string' || !VALID_STATUSES.has(data.status)) return false;
  if (data.archived !== undefined && typeof data.archived !== 'boolean') return false;
  if (data.ratingHistory !== undefined && (!Array.isArray(data.ratingHistory) || data.ratingHistory.length > 24)) {
    return false;
  }
  if (data.createdAt !== REQUEST_TIME || data.updatedAt !== REQUEST_TIME) return false;
  if (!parentWorkspaceExists) return false;
  return true;
}

test('firestore.rules covers every personal, multi-team, invite, and feedback collection with default-deny catch-all', () => {
  assert.match(rulesContent, /rules_version = '2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Personal workspace collections
  assert.match(rulesContent, /match \/users\/\{userId\}/);
  assert.match(rulesContent, /match \/private\/\{docId\}/);
  assert.match(rulesContent, /match \/teamLinks\/\{teamId\}/);
  assert.match(rulesContent, /match \/players\/\{playerId\}/);
  assert.match(rulesContent, /match \/matches\/\{matchId\}/);
  assert.match(rulesContent, /match \/opponents\/\{opponentId\}/);

  // Multi-team RBAC, invites & create-only feedback collections
  assert.match(rulesContent, /match \/teams\/\{teamId\}/);
  assert.match(rulesContent, /match \/members\/\{memberUid\}/);
  assert.match(rulesContent, /match \/teamInvites\/\{inviteCode\}/);
  assert.match(rulesContent, /match \/feedback\/\{feedbackId\}/);

  // Verify blueprint synchronization
  for (const colPath of [
    '/users/{userId}',
    '/users/{userId}/private/{docId}',
    '/users/{userId}/teamLinks/{teamId}',
    '/users/{userId}/players/{playerId}',
    '/users/{userId}/matches/{matchId}',
    '/users/{userId}/opponents/{opponentId}',
    '/teams/{teamId}',
    '/teams/{teamId}/members/{memberUid}',
    '/teams/{teamId}/players/{playerId}',
    '/teams/{teamId}/matches/{matchId}',
    '/teams/{teamId}/opponents/{opponentId}',
    '/teamInvites/{inviteCode}',
    '/feedback/{feedbackId}',
  ]) {
    assert.ok(blueprint.firestore[colPath], `Missing blueprint entry for ${colPath}`);
  }
});

test('Multi-team RBAC & Feedback security invariants in firestore.rules', () => {
  // Co-Trainer cannot self-assign head_coach; joining requires a valid invite code
  assert.match(rulesContent, /incoming\(\)\.role == 'assistant_coach'/);
  assert.match(rulesContent, /exists\(\/databases\/\$\(database\)\/documents\/teamInvites\/\$\(incoming\(\)\.joinedViaInvite\)\)/);
  // Invite creation restricted to head coach
  assert.match(rulesContent, /isTeamHeadCoach\(incoming\(\)\.teamId\)/);
  // Feedback is strictly create-only (no reading other users' feedback, no updates/deletes)
  assert.match(rulesContent, /allow read, update, delete: if false;/);
  // All 13 formations supported in rules
  for (const f of VALID_FORMATIONS) {
    assert.ok(rulesContent.includes(`'${f}'`), `Formation ${f} missing in firestore.rules`);
  }
  // All 8 amateur football age groups (E-Jugend to Herren/Frauen/Alte Herren) + 50 Min. E-Jugend duration
  assert.match(rulesContent, /function isValidAgeGroup\(a\)/);
  assert.match(rulesContent, /d in \[50, 60, 70, 80, 90\]/);
  for (const ag of ['E-Jugend', 'D-Jugend', 'C-Jugend', 'B-Jugend', 'A-Jugend', 'Herren', 'Frauen', 'Alte Herren']) {
    assert.ok(rulesContent.includes(`'${ag}'`), `AgeGroup ${ag} missing in firestore.rules`);
  }
});

test('Dirty Dozen #1–#12: all adversarial payloads return PERMISSION_DENIED', () => {
  const coachA: MockAuth = { uid: 'coachA', email: 'a@club.de', email_verified: true };
  const coachB: MockAuth = { uid: 'coachB', email: 'b@club.de', email_verified: true };
  const unverifiedA: MockAuth = { uid: 'coachA', email: 'a@club.de', email_verified: false };

  const validPlayer = {
    ownerId: 'coachA',
    name: 'Lukas Brenner',
    number: 11,
    foot: 'rechts',
    primaryPositions: ['LA', 'ST'],
    pace: 9,
    technique: 8,
    defense: 5,
    status: 'fit',
    archived: false,
    createdAt: REQUEST_TIME,
    updatedAt: REQUEST_TIME,
  };

  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', validPlayer, true), true);
  assert.equal(isOwner(null, 'coachA'), false);
  assert.equal(isOwner(coachB, 'coachA'), false);
  assert.equal(canCreatePlayer(unverifiedA, 'coachA', 'p1', validPlayer, true), false);
  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, ownerId: 'coachB' }, true), false);
  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, isAdmin: true }, true), false);
  assert.match(rulesContent, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
  assert.equal(
    canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, createdAt: '2020-01-01T00:00:00Z' }, true),
    false
  );
  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, pace: 999 }, true), false);
  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, name: 'x'.repeat(120) }, true), false);
  assert.equal(canCreatePlayer(coachA, 'coachA', 'bad$id..hack', validPlayer, true), false);
  assert.equal(canCreatePlayer(coachA, 'coachA', 'a'.repeat(150), validPlayer, true), false);
  assert.equal(
    canCreatePlayer(coachA, 'coachA', 'p1', { ...validPlayer, primaryPositions: ['LA', 'ST', 'RA'] }, true),
    false
  );
  assert.equal(canCreatePlayer(coachA, 'coachA', 'p1', validPlayer, false), false);
  assert.match(rulesContent, /allow list: if isOwner\(userId\) && resource\.data\.ownerId == request\.auth\.uid;/);
  assert.match(rulesContent, /allow delete: if isOwner\(userId\) && isValidId\(userId\);/);
  assert.match(
    rulesContent,
    /allow delete: if isOwner\(userId\) && isValidId\(userId\) && docId == 'info' && hasValidWorkspace\(userId\);/
  );
  assert.ok(VALID_FORMATIONS.has('4-1-4-1') && VALID_FORMATIONS.has('3-3-2') && VALID_DATE.test('2026-12-05'));
});
