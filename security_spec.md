# TaktikPuls Firestore Security Specification (Phase 0 TDD)

## 1. Relationship Mapping & Master Source of Truth
- **Master Parent Document**: `/users/{userId}` (`CoachWorkspace`). Each coach owns strictly their own workspace where `userId == request.auth.uid`.
- **PII Isolation (Split Collection)**: Coach `email` is isolated in `/users/{userId}/private/info` (`CoachPrivateInfo`), never exposed to other signed-in users.
- **Subcollections under Master Gate**:
  - `/users/{userId}/players/{playerId}` (`Player`)
  - `/users/{userId}/matches/{matchId}` (`MatchRecord`)
  - `/users/{userId}/opponents/{opponentId}` (`OpponentProfile`)
  Every subcollection operation verifies that the parent `/users/{userId}` document exists and belongs to `request.auth.uid` (Master Gate), and that `ownerId == userId == request.auth.uid`.

## 2. Data Invariants
1. Unauthenticated or unverified-email users (`email_verified != true`) cannot read or write any document.
2. No user can read, list, create, update, or delete another user's workspace, PII, players, matches, or opponents.
3. All document IDs (`userId`, `playerId`, `matchId`, `opponentId`, `docId`) must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) on single-doc operations.
4. No shadow/ghost fields may be written on create (`hasOnly`) or update (`affectedKeys().hasOnly(...)`).
5. Identity fields (`uid`, `ownerId`) and creation timestamps (`createdAt`) are immutable after creation.
6. Timestamps (`createdAt` on create, `updatedAt` on create/update) must strictly equal `request.time`.
7. Every string and list has explicit upper bounds (`maxLength`, `size() <= MAX`) and type/enum checks.
8. `allow list` on subcollections always evaluates `resource.data.ownerId == request.auth.uid` alongside `userId == request.auth.uid`.

## 3. The "Dirty Dozen" Adversarial Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated Workspace Read**: `GET /users/coachA` with `auth == null`.
2. **Cross-Tenant PII Read**: `GET /users/coachA/private/info` authenticated as `coachB` (`email_verified: true`).
3. **Unverified Email Write**: `CREATE /users/coachA/players/p1` with `auth.uid == "coachA"`, `email_verified: false`.
4. **Identity Spoofing on Create**: `CREATE /users/coachA/players/p1` with `{ ownerId: "coachB", ... }`.
5. **Shadow / Ghost Field Injection**: `CREATE /users/coachA` including extra field `isAdmin: true`.
6. **Immutable Owner Tampering on Update**: `UPDATE /users/coachA/players/p1` changing `ownerId` from `"coachA"` to `"coachB"`.
7. **Client Timestamp Forgery**: `CREATE /users/coachA/players/p1` with `createdAt: "2020-01-01T00:00:00Z"` (`!= request.time`).
8. **Value Poisoning on Allowed Update Key**: `UPDATE /users/coachA/players/p1` with `pace: 999` or `name: <200-char string>`.
9. **ID Poisoning Attack**: `CREATE /users/coachA/players/bad$id..injection` with invalid characters or length > 128.
10. **Array Exhaustion Attack**: `CREATE /users/coachA/players/p2` with `primaryPositions: ["LA","ST","RA"]` (size > 2) or `matches/m1` with `stints.size() > 35`.
11. **Orphaned Subcollection Write**: `CREATE /users/coachNew/players/p1` before parent `/users/coachNew` document exists (Master Gate violation).
12. **Cross-Tenant List Query Scraping**: `LIST /users/coachA/players` authenticated as `coachB`.
