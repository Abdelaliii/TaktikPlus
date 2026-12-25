import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ALL_FORMATION_IDS, ALL_POSITIONS, getDefaultFormationForFormat } from '../engine/formations';
import { inferAgeGroupFromFormat, isValidAgeGroup } from '../engine/ageGroups';
import {
  AgeGroup,
  AppDataState,
  FitnessStatus,
  FormationId,
  GameFormat,
  LineupMap,
  MatchDuration,
  MatchRecord,
  OpponentProfile,
  OpponentStrength,
  OpponentStyle,
  Player,
  PositionCode,
  PreferredFoot,
  RatingHistoryEntry,
  TeamMember,
  TeamSummary,
} from '../types/tactics';

export interface WorkspaceScope {
  kind: 'personal' | 'team';
  id: string; // uid for personal, teamId for shared team
}

const VALID_POSITIONS = new Set<string>(ALL_POSITIONS);
const VALID_FORMATIONS = new Set<FormationId>(ALL_FORMATION_IDS);
const VALID_FORMATS = new Set<GameFormat>(['11v11', '9v9', '7v7']);
const VALID_DURATIONS = new Set<MatchDuration>([50, 60, 70, 80, 90]);
const VALID_FEET = new Set<PreferredFoot>(['rechts', 'links', 'beidfüßig']);
const VALID_FITNESS = new Set<FitnessStatus>(['fit', 'angeschlagen', 'fehlt']);
const VALID_STRENGTH = new Set<OpponentStrength>(['schwach', 'mittel', 'stark']);
const VALID_STYLE = new Set<OpponentStyle>(['Ballbesitz', 'Pressing', 'Konter', 'Kompakt']);
const VALID_SIDE = new Set<'links' | 'ausgeglichen' | 'rechts'>(['links', 'ausgeglichen', 'rechts']);
const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampStr(s: string | undefined | null, maxLen: number, fallback = ''): string {
  const trimmed = (s ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export function sanitizeDocId(rawId: string, prefix: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  if (cleaned.length >= 1 && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeLineup(lineup: LineupMap): LineupMap {
  const out: LineupMap = {};
  const entries = Object.entries(lineup).slice(0, 11);
  for (const [slotId, playerId] of entries) {
    if (slotId && playerId && typeof slotId === 'string' && typeof playerId === 'string') {
      out[slotId.slice(0, 32)] = playerId.slice(0, 128);
    }
  }
  return out;
}

function sanitizeFormation(f: FormationId | undefined, format: GameFormat = '11v11'): FormationId {
  return f && VALID_FORMATIONS.has(f) ? f : getDefaultFormationForFormat(format);
}

function sanitizeFormat(f: unknown): GameFormat {
  return typeof f === 'string' && VALID_FORMATS.has(f as GameFormat) ? (f as GameFormat) : '11v11';
}

function sanitizeDuration(d: unknown): MatchDuration {
  return typeof d === 'number' && VALID_DURATIONS.has(d as MatchDuration)
    ? (d as MatchDuration)
    : 90;
}

function sanitizeAgeGroup(
  a: unknown,
  format: GameFormat = '11v11',
  duration: MatchDuration = 90
): AgeGroup {
  return isValidAgeGroup(a) ? a : inferAgeGroupFromFormat(format, duration);
}

function scopeBasePath(scope: WorkspaceScope): string {
  return scope.kind === 'team' ? `teams/${scope.id}` : `users/${scope.id}`;
}

function scopeOwnerKey(scope: WorkspaceScope): 'ownerId' | 'teamId' {
  return scope.kind === 'team' ? 'teamId' : 'ownerId';
}

function sanitizePlayerFields(scope: WorkspaceScope, player: Player) {
  const positions = player.primaryPositions
    .filter((p): p is PositionCode => VALID_POSITIONS.has(p))
    .slice(0, 2);

  const payload: Record<string, unknown> = {
    [scopeOwnerKey(scope)]: scope.id,
    name: clampStr(player.name, 60, 'Spieler'),
    number: clampInt(player.number, 1, 99),
    foot: VALID_FEET.has(player.foot) ? player.foot : ('rechts' as PreferredFoot),
    primaryPositions: positions.length > 0 ? positions : (['ZM'] as PositionCode[]),
    pace: clampInt(player.pace, 1, 10),
    technique: clampInt(player.technique, 1, 10),
    defense: clampInt(player.defense, 1, 10),
    status: VALID_FITNESS.has(player.status) ? player.status : ('fit' as FitnessStatus),
    archived: Boolean(player.archived),
  };

  if (Array.isArray(player.ratingHistory) && player.ratingHistory.length > 0) {
    payload.ratingHistory = player.ratingHistory.slice(-24).map((h) => ({
      date: clampStr(h.date, 16, 'Start'),
      pace: clampInt(h.pace, 1, 10),
      technique: clampInt(h.technique, 1, 10),
      defense: clampInt(h.defense, 1, 10),
    }));
  }

  return payload;
}

function sanitizeMatchFields(scope: WorkspaceScope, match: MatchRecord) {
  const dateStr = VALID_DATE_RE.test(match.date)
    ? match.date
    : new Date().toISOString().slice(0, 10);

  const payload: Record<string, unknown> = {
    [scopeOwnerKey(scope)]: scope.id,
    date: dateStr,
    opponentName: clampStr(match.opponentName, 80, 'Gegner'),
    opponentStrength: VALID_STRENGTH.has(match.opponentStrength) ? match.opponentStrength : 'mittel',
    opponentStyle: VALID_STYLE.has(match.opponentStyle) ? match.opponentStyle : 'Kompakt',
    goalsFor: clampInt(match.goalsFor, 0, 30),
    goalsAgainst: clampInt(match.goalsAgainst, 0, 30),
    stints: Array.isArray(match.stints) ? match.stints.slice(0, 35) : [],
    goalEvents: Array.isArray(match.goalEvents) ? match.goalEvents.slice(0, 40) : [],
  };

  if (match.season && match.season.trim().length > 0) {
    payload.season = clampStr(match.season, 16);
  }
  if (typeof match.durationMinutes === 'number' && Number.isFinite(match.durationMinutes)) {
    payload.durationMinutes = clampInt(match.durationMinutes, 40, 120);
  }
  if (match.notes && match.notes.trim().length > 0) {
    payload.notes = clampStr(match.notes, 500);
  }
  return payload;
}

function sanitizeOpponentFields(scope: WorkspaceScope, opp: OpponentProfile) {
  return {
    [scopeOwnerKey(scope)]: scope.id,
    name: clampStr(opp.name, 80, 'Gegner'),
    leagueContext: clampStr(opp.leagueContext, 80, ''),
    pressingHeight: clampInt(opp.pressingHeight, 1, 10),
    buildupStrength: clampInt(opp.buildupStrength, 1, 10),
    wingFocus: clampInt(opp.wingFocus, 1, 10),
    strongSide: VALID_SIDE.has(opp.strongSide) ? opp.strongSide : 'ausgeglichen',
    counterThreat: clampInt(opp.counterThreat, 1, 10),
    setPieceThreat: clampInt(opp.setPieceThreat, 1, 10),
    notes: clampStr(opp.notes, 600, ''),
  };
}

function mapPlayerDoc(id: string, x: Record<string, unknown>): Player {
  return {
    id,
    name: String(x.name ?? ''),
    number: Number(x.number ?? 1),
    foot: (x.foot as PreferredFoot) ?? 'rechts',
    primaryPositions: Array.isArray(x.primaryPositions)
      ? (x.primaryPositions as PositionCode[])
      : ['ZM'],
    pace: Number(x.pace ?? 6),
    technique: Number(x.technique ?? 6),
    defense: Number(x.defense ?? 6),
    status: (x.status as FitnessStatus) ?? 'fit',
    archived: Boolean(x.archived),
    ratingHistory: Array.isArray(x.ratingHistory)
      ? (x.ratingHistory as RatingHistoryEntry[])
      : undefined,
  };
}

function mapMatchDoc(id: string, x: Record<string, unknown>): MatchRecord {
  return {
    id,
    date: String(x.date ?? ''),
    season: typeof x.season === 'string' ? x.season : undefined,
    durationMinutes: typeof x.durationMinutes === 'number' ? x.durationMinutes : undefined,
    opponentName: String(x.opponentName ?? ''),
    opponentStrength: (x.opponentStrength as OpponentStrength) ?? 'mittel',
    opponentStyle: (x.opponentStyle as OpponentStyle) ?? 'Kompakt',
    goalsFor: Number(x.goalsFor ?? 0),
    goalsAgainst: Number(x.goalsAgainst ?? 0),
    stints: Array.isArray(x.stints) ? x.stints : [],
    goalEvents: Array.isArray(x.goalEvents) ? x.goalEvents : [],
    notes: typeof x.notes === 'string' ? x.notes : undefined,
  };
}

function mapOpponentDoc(id: string, x: Record<string, unknown>): OpponentProfile {
  return {
    id,
    name: String(x.name ?? ''),
    leagueContext: String(x.leagueContext ?? ''),
    pressingHeight: Number(x.pressingHeight ?? 6),
    buildupStrength: Number(x.buildupStrength ?? 6),
    wingFocus: Number(x.wingFocus ?? 5),
    strongSide: (x.strongSide as 'links' | 'ausgeglichen' | 'rechts') ?? 'ausgeglichen',
    counterThreat: Number(x.counterThreat ?? 6),
    setPieceThreat: Number(x.setPieceThreat ?? 5),
    notes: String(x.notes ?? ''),
  };
}

export interface LoadedCloudWorkspace {
  state: AppDataState;
  demoSeeded: boolean;
  isEmpty: boolean;
  teams: TeamSummary[];
}

export function createEmptyOpponentProfile(): OpponentProfile {
  return {
    id: 'opp-default',
    name: 'Nächster Gegner',
    leagueContext: 'Liga-Spiel',
    pressingHeight: 6,
    buildupStrength: 6,
    wingFocus: 5,
    strongSide: 'ausgeglichen',
    counterThreat: 6,
    setPieceThreat: 5,
    notes: '',
  };
}

export async function listUserTeamSummaries(
  uid: string,
  personalName: string,
  personalAgeGroup: AgeGroup,
  personalFormat: GameFormat,
  personalDuration: MatchDuration,
  personalSeason: string
): Promise<TeamSummary[]> {
  const personal: TeamSummary = {
    id: 'personal',
    name: personalName,
    role: 'head_coach',
    ageGroup: personalAgeGroup,
    gameFormat: personalFormat,
    matchDuration: personalDuration,
    season: personalSeason,
    isPersonalWorkspace: true,
  };

  try {
    const snap = await getDocs(
      query(collection(db, `users/${uid}/teamLinks`), where('ownerId', '==', uid), limit(30))
    );
    const shared: TeamSummary[] = snap.docs.map((d) => {
      const x = d.data();
      const fmt = sanitizeFormat(x.gameFormat);
      const dur = sanitizeDuration(x.matchDuration);
      return {
        id: String(x.teamId ?? d.id),
        name: String(x.teamName ?? 'Team'),
        role: x.role === 'assistant_coach' ? 'assistant_coach' : 'head_coach',
        ageGroup: sanitizeAgeGroup(x.ageGroup, fmt, dur),
        gameFormat: fmt,
        matchDuration: dur,
        season: String(x.season ?? '2026/27'),
      };
    });
    return [personal, ...shared];
  } catch {
    return [personal];
  }
}

export async function loadScopedWorkspaceData(scope: WorkspaceScope): Promise<{
  state: AppDataState;
  isEmpty: boolean;
}> {
  const base = scopeBasePath(scope);
  const ownerField = scopeOwnerKey(scope);

  const rootSnap = await getDoc(doc(db, base));
  if (!rootSnap.exists()) {
    throw new Error('Team-Arbeitsbereich wurde nicht gefunden oder Zugriff verweigert.');
  }
  const data = rootSnap.data();
  const gameFormat = sanitizeFormat(data.gameFormat);
  const matchDuration = sanitizeDuration(data.matchDuration);
  const ageGroup = sanitizeAgeGroup(data.ageGroup, gameFormat, matchDuration);
  const clubName =
    typeof data.name === 'string' && data.name
      ? data.name
      : typeof data.clubName === 'string' && data.clubName
        ? data.clubName
        : 'Mein Verein';
  let activeOpponentId =
    typeof data.activeOpponentId === 'string' ? data.activeOpponentId : 'opp-default';
  const activeFormation = sanitizeFormation(data.activeFormation as FormationId, gameFormat);
  const lineup = data.lineup && typeof data.lineup === 'object' ? (data.lineup as LineupMap) : {};
  const activeSeason = typeof data.activeSeason === 'string' ? data.activeSeason : 'alle';
  const recencyWeighting =
    typeof data.recencyWeighting === 'boolean' ? data.recencyWeighting : true;

  const [pSnap, mSnap, oSnap] = await Promise.all([
    getDocs(query(collection(db, `${base}/players`), where(ownerField, '==', scope.id), limit(100))),
    getDocs(query(collection(db, `${base}/matches`), where(ownerField, '==', scope.id), limit(100))),
    getDocs(query(collection(db, `${base}/opponents`), where(ownerField, '==', scope.id), limit(50))),
  ]);

  const players = pSnap.docs
    .map((d) => mapPlayerDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.number - b.number);
  const matches = mSnap.docs
    .map((d) => mapMatchDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.date.localeCompare(b.date));
  let opponents = oSnap.docs.map((d) =>
    mapOpponentDoc(d.id, d.data() as Record<string, unknown>)
  );

  if (opponents.length === 0) {
    const defaultOpp = createEmptyOpponentProfile();
    await createOpponentDoc(scope, defaultOpp);
    opponents = [defaultOpp];
    activeOpponentId = defaultOpp.id;
  } else if (!opponents.some((o) => o.id === activeOpponentId)) {
    activeOpponentId = opponents[0].id;
  }

  return {
    state: {
      clubName,
      ageGroup,
      players,
      matches,
      opponents,
      activeOpponentId,
      activeFormation,
      lineup,
      gameFormat,
      matchDuration,
      activeSeason,
      recencyWeighting,
    },
    isEmpty: players.length === 0 && matches.length === 0,
  };
}

/**
 * Ensures the coach's root personal workspace (/users/{uid}) and isolated PII doc exist,
 * then loads workspace + team directory.
 */
export async function loadOrCreateCloudWorkspace(user: User): Promise<LoadedCloudWorkspace> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0], 80, 'Trainer');
  const email = clampStr(user.email, 254, '');

  const userRef = doc(db, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let demoSeeded = false;
  if (!userSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        displayName,
        clubName: 'Mein Verein',
        ageGroup: 'Herren',
        activeOpponentId: 'opp-default',
        activeFormation: '4-3-3',
        gameFormat: '11v11',
        matchDuration: 90,
        activeSeason: 'alle',
        recencyWeighting: true,
        lineup: {},
        demoSeeded: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }

    if (email) {
      try {
        await setDoc(doc(db, 'users', uid, 'private', 'info'), {
          uid,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, privatePath);
      }
    }
  } else {
    demoSeeded = Boolean(userSnap.data().demoSeeded);
  }

  const personalScope: WorkspaceScope = { kind: 'personal', id: uid };
  const loaded = await loadScopedWorkspaceData(personalScope);
  const teams = await listUserTeamSummaries(
    uid,
    loaded.state.clubName,
    loaded.state.ageGroup ?? 'Herren',
    loaded.state.gameFormat ?? '11v11',
    loaded.state.matchDuration ?? 90,
    loaded.state.activeSeason ?? '2026/27'
  );

  return {
    state: loaded.state,
    demoSeeded,
    isEmpty: loaded.isEmpty,
    teams,
  };
}

/**
 * Live real-time Firestore subscription across multiple open devices (head coach + co-trainer
 * or phone + laptop). Strictly scoped with `where` + `limit` and NEVER writes inside callbacks.
 */
export function subscribeToCloudWorkspace(
  scope: WorkspaceScope,
  callbacks: {
    onRootChange: (patch: {
      clubName?: string;
      ageGroup?: AgeGroup;
      activeOpponentId?: string;
      activeFormation?: FormationId;
      lineup?: LineupMap;
      gameFormat?: GameFormat;
      matchDuration?: MatchDuration;
      activeSeason?: string;
      recencyWeighting?: boolean;
    }) => void;
    onPlayersChange: (players: Player[]) => void;
    onMatchesChange: (matches: MatchRecord[]) => void;
    onOpponentsChange: (opponents: OpponentProfile[]) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const base = scopeBasePath(scope);
  const ownerField = scopeOwnerKey(scope);
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, base),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        const gameFormat = sanitizeFormat(d.gameFormat);
        const matchDuration = sanitizeDuration(d.matchDuration);
        callbacks.onRootChange({
          clubName:
            typeof d.name === 'string' && d.name
              ? d.name
              : typeof d.clubName === 'string' && d.clubName
                ? d.clubName
                : undefined,
          ageGroup: sanitizeAgeGroup(d.ageGroup, gameFormat, matchDuration),
          activeOpponentId: typeof d.activeOpponentId === 'string' ? d.activeOpponentId : undefined,
          activeFormation: sanitizeFormation(d.activeFormation as FormationId, gameFormat),
          lineup: d.lineup && typeof d.lineup === 'object' ? (d.lineup as LineupMap) : undefined,
          gameFormat,
          matchDuration,
          activeSeason: typeof d.activeSeason === 'string' ? d.activeSeason : 'alle',
          recencyWeighting:
            typeof d.recencyWeighting === 'boolean' ? d.recencyWeighting : true,
        });
      },
      (err) => callbacks.onError?.(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `${base}/players`), where(ownerField, '==', scope.id), limit(100)),
      (snap) => {
        const players = snap.docs
          .map((d) => mapPlayerDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.number - b.number);
        callbacks.onPlayersChange(players);
      },
      (err) => callbacks.onError?.(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `${base}/matches`), where(ownerField, '==', scope.id), limit(100)),
      (snap) => {
        const matches = snap.docs
          .map((d) => mapMatchDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.date.localeCompare(b.date));
        callbacks.onMatchesChange(matches);
      },
      (err) => callbacks.onError?.(err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, `${base}/opponents`), where(ownerField, '==', scope.id), limit(50)),
      (snap) => {
        const opponents = snap.docs.map((d) =>
          mapOpponentDoc(d.id, d.data() as Record<string, unknown>)
        );
        if (opponents.length > 0) {
          callbacks.onOpponentsChange(opponents);
        }
      },
      (err) => callbacks.onError?.(err)
    )
  );

  return () => {
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // Ignore cleanup errors
      }
    });
  };
}

export async function updateWorkspaceTeamName(
  scope: WorkspaceScope,
  name: string
): Promise<void> {
  const path = scopeBasePath(scope);
  const safeName = clampStr(name, 80, 'Mein Verein');
  try {
    if (scope.kind === 'team') {
      await updateDoc(doc(db, path), {
        name: safeName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, path), {
        clubName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceTactics(
  scope: WorkspaceScope,
  payload: {
    activeOpponentId: string;
    activeFormation: FormationId;
    lineup: LineupMap;
    ageGroup?: AgeGroup;
    gameFormat?: GameFormat;
    matchDuration?: MatchDuration;
    activeSeason?: string;
    recencyWeighting?: boolean;
  }
): Promise<void> {
  const path = scopeBasePath(scope);
  const gameFormat = sanitizeFormat(payload.gameFormat);
  const matchDuration = sanitizeDuration(payload.matchDuration);
  const ageGroup = sanitizeAgeGroup(payload.ageGroup, gameFormat, matchDuration);
  try {
    await updateDoc(doc(db, path), {
      activeOpponentId: clampStr(payload.activeOpponentId, 128, '').replace(/[^a-zA-Z0-9_-]/g, ''),
      activeFormation: sanitizeFormation(payload.activeFormation, gameFormat),
      lineup: sanitizeLineup(payload.lineup),
      ageGroup,
      gameFormat,
      matchDuration,
      activeSeason: clampStr(payload.activeSeason, 16, 'alle'),
      recencyWeighting: Boolean(payload.recencyWeighting ?? true),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPlayerDoc(scope: WorkspaceScope, player: Player): Promise<void> {
  const id = sanitizeDocId(player.id, 'p');
  const path = `${scopeBasePath(scope)}/players/${id}`;
  try {
    await setDoc(doc(db, path), {
      ...sanitizePlayerFields(scope, player),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createPlayersBatch(scope: WorkspaceScope, players: Player[]): Promise<void> {
  if (players.length === 0) return;
  const basePath = `${scopeBasePath(scope)}/players`;
  try {
    const batch = writeBatch(db);
    for (const player of players.slice(0, 60)) {
      const id = sanitizeDocId(player.id, 'p');
      batch.set(doc(db, basePath, id), {
        ...sanitizePlayerFields(scope, player),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function updatePlayerDoc(scope: WorkspaceScope, player: Player): Promise<void> {
  const id = sanitizeDocId(player.id, 'p');
  const path = `${scopeBasePath(scope)}/players/${id}`;
  const fields = sanitizePlayerFields(scope, player);
  const { ownerId: _o, teamId: _t, ...updatable } = fields as Record<string, unknown>;
  try {
    await updateDoc(doc(db, path), {
      ...updatable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlayerDoc(scope: WorkspaceScope, playerId: string): Promise<void> {
  const id = sanitizeDocId(playerId, 'p');
  const path = `${scopeBasePath(scope)}/players/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createMatchDoc(scope: WorkspaceScope, match: MatchRecord): Promise<void> {
  const id = sanitizeDocId(match.id, 'm');
  const path = `${scopeBasePath(scope)}/matches/${id}`;
  try {
    await setDoc(doc(db, path), {
      ...sanitizeMatchFields(scope, match),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createMatchesBatch(
  scope: WorkspaceScope,
  matches: MatchRecord[]
): Promise<void> {
  if (matches.length === 0) return;
  const basePath = `${scopeBasePath(scope)}/matches`;
  try {
    const batch = writeBatch(db);
    for (const match of matches.slice(0, 40)) {
      const id = sanitizeDocId(match.id, 'm');
      batch.set(doc(db, basePath, id), {
        ...sanitizeMatchFields(scope, match),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function deleteMatchDoc(scope: WorkspaceScope, matchId: string): Promise<void> {
  const id = sanitizeDocId(matchId, 'm');
  const path = `${scopeBasePath(scope)}/matches/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createOpponentDoc(
  scope: WorkspaceScope,
  opp: OpponentProfile
): Promise<void> {
  const id = sanitizeDocId(opp.id, 'opp');
  const path = `${scopeBasePath(scope)}/opponents/${id}`;
  const ref = doc(db, path);
  const fields = sanitizeOpponentFields(scope, opp);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { ownerId: _o, teamId: _t, ...updatable } = fields as Record<string, unknown>;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createOpponentsBatch(
  scope: WorkspaceScope,
  opponents: OpponentProfile[]
): Promise<void> {
  if (opponents.length === 0) return;
  const basePath = `${scopeBasePath(scope)}/opponents`;
  try {
    const batch = writeBatch(db);
    for (const opp of opponents.slice(0, 30)) {
      const id = sanitizeDocId(opp.id, 'opp');
      batch.set(doc(db, basePath, id), {
        ...sanitizeOpponentFields(scope, opp),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function updateOpponentDoc(
  scope: WorkspaceScope,
  opp: OpponentProfile
): Promise<void> {
  const id = sanitizeDocId(opp.id, 'opp');
  const path = `${scopeBasePath(scope)}/opponents/${id}`;
  const fields = sanitizeOpponentFields(scope, opp);
  const { ownerId: _o, teamId: _t, ...updatable } = fields as Record<string, unknown>;
  try {
    await updateDoc(doc(db, path), {
      ...updatable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOpponentDoc(scope: WorkspaceScope, opponentId: string): Promise<void> {
  const id = sanitizeDocId(opponentId, 'opp');
  const path = `${scopeBasePath(scope)}/opponents/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Creates a new shared team (/teams/{teamId}) where the creator becomes `head_coach`
 * and can invite Co-Trainers via shareable invite codes.
 */
export async function createSharedTeam(
  user: User,
  input: {
    name: string;
    ageGroup?: AgeGroup;
    gameFormat: GameFormat;
    matchDuration: MatchDuration;
    season: string;
  }
): Promise<TeamSummary> {
  const uid = user.uid;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0], 80, 'Trainer');
  const teamId = sanitizeDocId(
    `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    'team'
  );
  const name = clampStr(input.name, 80, 'Neues Team');
  const gameFormat = sanitizeFormat(input.gameFormat);
  const matchDuration = sanitizeDuration(input.matchDuration);
  const ageGroup = sanitizeAgeGroup(input.ageGroup, gameFormat, matchDuration);
  const season = clampStr(input.season, 16, '2026/27');
  const defaultFormation = getDefaultFormationForFormat(gameFormat);

  // 1. Create team root doc (headCoachUid == uid)
  await setDoc(doc(db, 'teams', teamId), {
    id: teamId,
    name,
    headCoachUid: uid,
    ageGroup,
    gameFormat,
    matchDuration,
    activeSeason: 'alle',
    recencyWeighting: true,
    activeOpponentId: 'opp-default',
    activeFormation: defaultFormation,
    lineup: {},
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Bootstrap creator's RBAC head_coach membership (sequential so rules see parent team!)
  await setDoc(doc(db, 'teams', teamId, 'members', uid), {
    uid,
    teamId,
    displayName,
    role: 'head_coach',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 3. Add default opponent + team link in coach's directory
  const teamScope: WorkspaceScope = { kind: 'team', id: teamId };
  await createOpponentDoc(teamScope, createEmptyOpponentProfile());

  await setDoc(doc(db, 'users', uid, 'teamLinks', teamId), {
    ownerId: uid,
    teamId,
    teamName: name,
    role: 'head_coach',
    ageGroup,
    gameFormat,
    matchDuration,
    season,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    id: teamId,
    name,
    role: 'head_coach',
    ageGroup,
    gameFormat,
    matchDuration,
    season,
  };
}

/**
 * Generates a short, unguessable invite code so a Co-Trainer can join the shared team.
 */
export async function createTeamInviteCode(
  user: User,
  teamId: string,
  teamName: string
): Promise<string> {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32])
          .join('')
      : Math.random().toString(36).slice(2, 10).toUpperCase();
  const code = `TP-${randomPart}`;

  await setDoc(doc(db, 'teamInvites', code), {
    code,
    teamId,
    teamName: clampStr(teamName, 80, 'Team'),
    createdByUid: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return code;
}

/**
 * Redeems an invite code so an authenticated Co-Trainer joins a shared team as `assistant_coach`.
 */
export async function joinTeamWithInviteCode(
  user: User,
  rawCode: string
): Promise<TeamSummary> {
  const code = rawCode.trim().toUpperCase();
  if (!code || code.length < 6 || !VALID_ID_RE.test(code)) {
    throw new Error('Bitte gib einen gültigen Einladungs-Code ein (z. B. TP-XXXXXX).');
  }

  const inviteSnap = await getDoc(doc(db, 'teamInvites', code));
  if (!inviteSnap.exists()) {
    throw new Error('Einladungs-Code nicht gefunden oder bereits ungültig.');
  }
  const invite = inviteSnap.data();
  const teamId = String(invite.teamId);
  const teamName = String(invite.teamName || 'Team');
  const displayName = clampStr(user.displayName || user.email?.split('@')[0], 80, 'Co-Trainer');

  await setDoc(doc(db, 'teams', teamId, 'members', user.uid), {
    uid: user.uid,
    teamId,
    displayName,
    role: 'assistant_coach',
    joinedViaInvite: code,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Read team metadata now that membership exists
  const teamSnap = await getDoc(doc(db, 'teams', teamId));
  const tData = teamSnap.exists() ? teamSnap.data() : {};
  const gameFormat = sanitizeFormat(tData.gameFormat);
  const matchDuration = sanitizeDuration(tData.matchDuration);
  const ageGroup = sanitizeAgeGroup(tData.ageGroup, gameFormat, matchDuration);
  const season = typeof tData.activeSeason === 'string' && tData.activeSeason !== 'alle' ? tData.activeSeason : '2026/27';

  await setDoc(doc(db, 'users', user.uid, 'teamLinks', teamId), {
    ownerId: user.uid,
    teamId,
    teamName,
    role: 'assistant_coach',
    ageGroup,
    gameFormat,
    matchDuration,
    season,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    id: teamId,
    name: teamName,
    role: 'assistant_coach',
    ageGroup,
    gameFormat,
    matchDuration,
    season,
  };
}

export async function listTeamMembers(teamId: string): Promise<TeamMember[]> {
  const snap = await getDocs(
    query(collection(db, `teams/${teamId}/members`), where('teamId', '==', teamId), limit(30))
  );
  return snap.docs.map((d) => {
    const x = d.data();
    return {
      uid: String(x.uid ?? d.id),
      displayName: String(x.displayName ?? 'Trainer'),
      role: x.role === 'head_coach' ? 'head_coach' : 'assistant_coach',
    };
  });
}

export async function removeTeamMember(teamId: string, memberUid: string): Promise<void> {
  await deleteDoc(doc(db, 'teams', teamId, 'members', memberUid));
}

/**
 * Writes a user feedback / bug report into the append-only /feedback collection.
 */
export async function submitUserFeedback(
  uid: string,
  payload: { category: 'bug' | 'idee' | 'lob' | 'sonstiges'; message: string; page: string }
): Promise<void> {
  const id = sanitizeDocId(`fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'fb');
  await setDoc(doc(db, 'feedback', id), {
    ownerId: uid,
    category: payload.category,
    message: clampStr(payload.message, 1500, ''),
    page: clampStr(payload.page, 40, 'pitch'),
    createdAt: serverTimestamp(),
  });
}

/**
 * Replaces the active cloud workspace (personal or shared team) with an explicit dataset
 * (Demo squad, JSON import, or migrating local browser data).
 */
export async function replaceCloudWorkspaceState(
  scope: WorkspaceScope,
  displayName: string,
  nextState: AppDataState,
  markDemoSeeded: boolean
): Promise<AppDataState> {
  const base = scopeBasePath(scope);
  const ownerField = scopeOwnerKey(scope);
  const playersPath = `${base}/players`;
  const matchesPath = `${base}/matches`;
  const opponentsPath = `${base}/opponents`;

  const gameFormat = sanitizeFormat(nextState.gameFormat);
  const matchDuration = sanitizeDuration(nextState.matchDuration);
  const ageGroup = sanitizeAgeGroup(nextState.ageGroup, gameFormat, matchDuration);

  const playerIdMap = new Map<string, string>();
  const sanitizedPlayers: Player[] = nextState.players.slice(0, 60).map((p) => {
    const safeId = sanitizeDocId(p.id, 'p');
    playerIdMap.set(p.id, safeId);
    return { ...p, id: safeId };
  });

  const sanitizedLineup: LineupMap = {};
  for (const [slotId, pid] of Object.entries(nextState.lineup).slice(0, 11)) {
    const mapped = playerIdMap.get(pid) ?? sanitizeDocId(pid, 'p');
    sanitizedLineup[slotId] = mapped;
  }

  const sanitizedMatches: MatchRecord[] = nextState.matches.slice(0, 60).map((m) => ({
    ...m,
    id: sanitizeDocId(m.id, 'm'),
    stints: m.stints.slice(0, 35).map((s) => ({
      ...s,
      playerId: playerIdMap.get(s.playerId) ?? s.playerId,
    })),
  }));

  const oppIdMap = new Map<string, string>();
  const sourceOpponents =
    nextState.opponents.length > 0 ? nextState.opponents : [createEmptyOpponentProfile()];
  const sanitizedOpponents: OpponentProfile[] = sourceOpponents.slice(0, 30).map((o) => {
    const safeId = sanitizeDocId(o.id, 'opp');
    oppIdMap.set(o.id, safeId);
    return { ...o, id: safeId };
  });

  const activeOpponentId =
    oppIdMap.get(nextState.activeOpponentId) ?? sanitizedOpponents[0].id;
  const activeFormation = sanitizeFormation(nextState.activeFormation, gameFormat);

  try {
    const [oldP, oldM, oldO] = await Promise.all([
      getDocs(query(collection(db, playersPath), where(ownerField, '==', scope.id), limit(100))),
      getDocs(query(collection(db, matchesPath), where(ownerField, '==', scope.id), limit(100))),
      getDocs(query(collection(db, opponentsPath), where(ownerField, '==', scope.id), limit(50))),
    ]);

    const delBatch = writeBatch(db);
    oldP.docs.forEach((d) => delBatch.delete(d.ref));
    oldM.docs.forEach((d) => delBatch.delete(d.ref));
    oldO.docs.forEach((d) => delBatch.delete(d.ref));
    if (oldP.size + oldM.size + oldO.size > 0) {
      await delBatch.commit();
    }

    if (scope.kind === 'personal') {
      await updateDoc(doc(db, 'users', scope.id), {
        clubName: clampStr(nextState.clubName, 80, 'Mein Verein'),
        displayName: clampStr(displayName, 80, 'Trainer'),
        ageGroup,
        activeOpponentId,
        activeFormation,
        gameFormat,
        matchDuration,
        activeSeason: clampStr(nextState.activeSeason, 16, 'alle'),
        recencyWeighting: Boolean(nextState.recencyWeighting ?? true),
        lineup: sanitizeLineup(sanitizedLineup),
        demoSeeded: markDemoSeeded,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'teams', scope.id), {
        ageGroup,
        activeOpponentId,
        activeFormation,
        gameFormat,
        matchDuration,
        activeSeason: clampStr(nextState.activeSeason, 16, 'alle'),
        recencyWeighting: Boolean(nextState.recencyWeighting ?? true),
        lineup: sanitizeLineup(sanitizedLineup),
        updatedAt: serverTimestamp(),
      });
    }

    const addBatch = writeBatch(db);
    for (const p of sanitizedPlayers) {
      addBatch.set(doc(db, playersPath, p.id), {
        ...sanitizePlayerFields(scope, p),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const m of sanitizedMatches) {
      addBatch.set(doc(db, matchesPath, m.id), {
        ...sanitizeMatchFields(scope, m),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const o of sanitizedOpponents) {
      addBatch.set(doc(db, opponentsPath, o.id), {
        ...sanitizeOpponentFields(scope, o),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await addBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, base);
  }

  return {
    clubName: clampStr(nextState.clubName, 80, 'Mein Verein'),
    ageGroup,
    players: sanitizedPlayers,
    matches: sanitizedMatches,
    opponents: sanitizedOpponents,
    activeOpponentId,
    activeFormation,
    lineup: sanitizeLineup(sanitizedLineup),
    gameFormat,
    matchDuration,
    activeSeason: nextState.activeSeason ?? 'alle',
    recencyWeighting: nextState.recencyWeighting ?? true,
  };
}

/**
 * Permanently deletes all personal cloud data belonging to the signed-in coach (DSGVO Art. 17).
 */
export async function deleteCloudWorkspace(uid: string): Promise<void> {
  const playersPath = `users/${uid}/players`;
  const matchesPath = `users/${uid}/matches`;
  const opponentsPath = `users/${uid}/opponents`;
  const teamLinksPath = `users/${uid}/teamLinks`;

  try {
    const [pSnap, mSnap, oSnap, lSnap] = await Promise.all([
      getDocs(query(collection(db, playersPath), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, matchesPath), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, opponentsPath), where('ownerId', '==', uid), limit(100))),
      getDocs(query(collection(db, teamLinksPath), where('ownerId', '==', uid), limit(50))),
    ]);

    const subDocs = [...pSnap.docs, ...mSnap.docs, ...oSnap.docs, ...lSnap.docs];
    for (let i = 0; i < subDocs.length; i += 400) {
      const batch = writeBatch(db);
      subDocs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }

    try {
      await deleteDoc(doc(db, 'users', uid, 'private', 'info'));
    } catch {
      // Ignore if private info doc was never created
    }

    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}
