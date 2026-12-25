import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteUser, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  ClipboardList,
  Cloud,
  Database,
  Dices,
  FileText,
  Info,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  MessageSquarePlus,
  Radio,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  UploadCloud,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AgeGroup,
  AppDataState,
  FormationId,
  GameFormat,
  LeagueFixture,
  LineupDiffSummary,
  LineupMap,
  MatchDuration,
  MatchRecord,
  OpponentProfile,
  Player,
  TeamSummary,
} from './types/tactics';
import { auth, googleProvider } from './firebase';
import { createInitialDemoState } from './data/demoData';
import {
  loadAppState,
  loadLocalTeams,
  loadScopedLeagueOverlay,
  LocalTeamBundle,
  saveAppState,
  saveLocalTeams,
  saveScopedLeagueOverlay,
} from './data/storage';
import {
  createEmptyOpponentProfile,
  createMatchDoc,
  createMatchesBatch,
  createOpponentDoc,
  createOpponentsBatch,
  createPlayerDoc,
  createPlayersBatch,
  deleteCloudWorkspace,
  deleteMatchDoc,
  deleteOpponentDoc,
  deletePlayerDoc,
  loadOrCreateCloudWorkspace,
  loadScopedWorkspaceData,
  replaceCloudWorkspaceState,
  subscribeToCloudWorkspace,
  updateOpponentDoc,
  updatePlayerDoc,
  updateWorkspaceTactics,
  updateWorkspaceTeamName,
  WorkspaceScope,
} from './data/firestoreWorkspace';
import { fillVacantLineupSlots, generateRandomPlayers } from './data/randomSquadGenerator';
import { getMissingResearchedOpponents } from './data/researchedOpponents';
import { simulateRandomMatches } from './data/randomMatchSimulator';
import {
  FORMATIONS,
  GAME_FORMAT_INFO,
  getDefaultFormationForFormat,
  getFormationsForFormat,
  remapLineupToFormation,
} from './engine/formations';
import {
  AGE_GROUPS,
  AGE_GROUP_IDS,
  DEFAULT_AGE_GROUP,
  getAgeGroupConfig,
} from './engine/ageGroups';
import {
  computePositionSplits,
  computeSynergyPairs,
  computeTeamBaseline,
  filterMatchesBySeason,
  getAvailableSeasons,
  recordPlayerRatingHistory,
} from './engine/statsEngine';
import {
  buildLineupDiffSummary,
  evaluateLineup,
  recommendBestFormationAndLineup,
} from './engine/matchupEngine';
import { generateMatchStrategyReport } from './engine/strategyGenerator';
import {
  computeOpponentLeagueBriefing,
  findOpponentByTeamName,
  getUpcomingOwnFixtures,
  mergeLeagueFixtures,
  normalizeTeamKey,
  teamsMatch,
} from './engine/leagueAnalytics';
import { getDataMaturityStatus } from './engine/productionReadiness';
import { exportNeutralLineupPng } from './utils/lineupImageExport';
import { TacticalPitch } from './components/TacticalPitch';
import { ProAnalyticsPanel } from './components/ProAnalyticsPanel';
import { PitchInspector } from './components/PitchInspector';
import { MatchdayView } from './components/MatchdayView';
import { SquadView } from './components/SquadView';
import { MatchesView } from './components/MatchesView';
import { OpponentsView } from './components/OpponentsView';
import { LeagueView } from './components/LeagueView';
import { StrategyReportView } from './components/StrategyReportView';
import { DataBackupModal } from './components/DataBackupModal';
import { LegalPrivacyModal } from './components/LegalPrivacyModal';
import { FeedbackModal } from './components/FeedbackModal';
import { LinkedTeamInput, TeamManagementModal } from './components/TeamManagementModal';
import { AuthGate } from './components/AuthGate';
import { PWAInstallButton } from './components/PWAInstallButton';

type NavSection = 'pitch' | 'matchday' | 'league' | 'strategy' | 'squad' | 'matches' | 'opponents';

interface UndoSnapshot {
  formation: FormationId;
  lineup: LineupMap;
}

const LOCAL_GUEST_KEY = 'taktikpuls_guest_mode';

function serializeTacticsPayload(s: {
  activeOpponentId: string;
  activeFormation: FormationId;
  lineup: LineupMap;
  ageGroup?: AgeGroup;
  gameFormat?: GameFormat;
  matchDuration?: MatchDuration;
  activeSeason?: string;
  recencyWeighting?: boolean;
}): string {
  return JSON.stringify({
    activeOpponentId: s.activeOpponentId,
    activeFormation: s.activeFormation,
    lineup: s.lineup,
    ageGroup: s.ageGroup ?? DEFAULT_AGE_GROUP,
    gameFormat: s.gameFormat ?? '11v11',
    matchDuration: s.matchDuration ?? 90,
    activeSeason: s.activeSeason ?? 'alle',
    recencyWeighting: s.recencyWeighting ?? true,
  });
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [verificationTick, setVerificationTick] = useState(0);
  const [guestMode, setGuestMode] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(LOCAL_GUEST_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudEmptyWorkspace, setCloudEmptyWorkspace] = useState(false);

  // Local multi-team state for guest/offline mode
  const [localTeams, setLocalTeams] = useState<LocalTeamBundle[]>(() =>
    loadLocalTeams(loadAppState())
  );
  const [activeTeamId, setActiveTeamId] = useState<string>('personal');
  const [cloudTeams, setCloudTeams] = useState<TeamSummary[]>([]);

  const [state, setState] = useState<AppDataState>(() => loadAppState());
  const [activeNav, setActiveNav] = useState<NavSection>('pitch');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(() => {
    const initial = loadAppState();
    return initial.lineup['la'] ?? initial.players[0]?.id ?? null;
  });
  const [lastDiff, setLastDiff] = useState<LineupDiffSummary | null>(null);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [backupOpen, setBackupOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [teamsModalOpen, setTeamsModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showFormatSetup, setShowFormatSetup] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );

  // Track real browser connectivity for sportplatz offline notice
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Active cloud workspace scope (personal vs shared team)
  const verifiedUser = user && user.emailVerified ? user : null;
  const activeScope: WorkspaceScope | null = useMemo(() => {
    if (!verifiedUser) return null;
    if (activeTeamId === 'personal') {
      return { kind: 'personal', id: verifiedUser.uid };
    }
    return { kind: 'team', id: activeTeamId };
  }, [verifiedUser, activeTeamId]);

  const activeScopeKey = activeScope ? `${activeScope.kind}:${activeScope.id}` : null;

  // Debounce timer refs for Firestore writes (quota-efficient >= 1s debounce)
  const stateRef = useRef<AppDataState>(state);
  stateRef.current = state;
  const tacticsSaveTimerRef = useRef<number | null>(null);
  const playerSaveTimersRef = useRef<Map<string, number>>(new Map());
  const opponentSaveTimersRef = useRef<Map<string, number>>(new Map());
  const lastSavedTacticsRef = useRef<string>('');
  const cloudHydratedScopeRef = useRef<string | null>(null);

  // Listen for Firebase Auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setGuestMode(false);
        try {
          window.sessionStorage.removeItem(LOCAL_GUEST_KEY);
        } catch {
          // ignore
        }
      }
    });
    return unsubscribe;
  }, []);

  // Load authenticated & verified coach's personal workspace + team directory
  useEffect(() => {
    let cancelled = false;
    if (!authReady) return;

    if (!verifiedUser) {
      cloudHydratedScopeRef.current = null;
      setCloudEmptyWorkspace(false);
      setCloudError(null);
      setCloudTeams([]);
      return;
    }

    setCloudLoading(true);
    setCloudError(null);

    loadOrCreateCloudWorkspace(verifiedUser)
      .then((loaded) => {
        if (cancelled) return;
        const scopeKey = `personal:${verifiedUser.uid}`;
        cloudHydratedScopeRef.current = scopeKey;
        setActiveTeamId('personal');
        setCloudTeams(loaded.teams);
        lastSavedTacticsRef.current = serializeTacticsPayload(loaded.state);
        const leagueOverlay = loadScopedLeagueOverlay(scopeKey);
        setState(
          leagueOverlay
            ? {
                ...loaded.state,
                leagueName: leagueOverlay.leagueName ?? loaded.state.leagueName,
                externalTeamUrl: leagueOverlay.externalTeamUrl ?? loaded.state.externalTeamUrl,
                leagueFixtures: leagueOverlay.leagueFixtures,
              }
            : loaded.state
        );
        setCloudEmptyWorkspace(loaded.isEmpty);
        setSelectedPlayerId(loaded.state.lineup['la'] ?? loaded.state.players[0]?.id ?? null);
        setLastDiff(null);
        setUndoStack([]);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load cloud workspace:', err);
        setCloudError(
          'Cloud-Daten konnten nicht geladen werden. Bitte prüfe deine Verbindung oder lade neu.'
        );
      })
      .finally(() => {
        if (!cancelled) setCloudLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, verifiedUser?.uid, verificationTick]);

  // Real-time multi-device Firestore sync (strictly read-only inside callbacks — zero write loops!)
  useEffect(() => {
    if (!activeScope || !activeScopeKey) return;
    if (cloudHydratedScopeRef.current !== activeScopeKey) return;

    const unsubscribe = subscribeToCloudWorkspace(activeScope, {
      onRootChange: (patch) => {
        setState((prev) => {
          const next: AppDataState = {
            ...prev,
            clubName: patch.clubName ?? prev.clubName,
            ageGroup: patch.ageGroup ?? prev.ageGroup,
            activeOpponentId: patch.activeOpponentId ?? prev.activeOpponentId,
            activeFormation: patch.activeFormation ?? prev.activeFormation,
            lineup: patch.lineup ?? prev.lineup,
            gameFormat: patch.gameFormat ?? prev.gameFormat,
            matchDuration: patch.matchDuration ?? prev.matchDuration,
            activeSeason: patch.activeSeason ?? prev.activeSeason,
            recencyWeighting: patch.recencyWeighting ?? prev.recencyWeighting,
          };
          lastSavedTacticsRef.current = serializeTacticsPayload(next);
          return next;
        });
      },
      onPlayersChange: (players) => {
        setState((prev) => ({ ...prev, players }));
        if (players.length > 0) setCloudEmptyWorkspace(false);
      },
      onMatchesChange: (matches) => {
        setState((prev) => ({ ...prev, matches }));
        if (matches.length > 0) setCloudEmptyWorkspace(false);
      },
      onOpponentsChange: (opponents) => {
        setState((prev) => ({
          ...prev,
          opponents,
          activeOpponentId: opponents.some((o) => o.id === prev.activeOpponentId)
            ? prev.activeOpponentId
            : opponents[0].id,
        }));
      },
      onError: (err) => {
        console.error('Realtime sync warning:', err);
      },
    });

    return unsubscribe;
  }, [activeScopeKey, cloudLoading]);

  // Cleanup pending debounce timers on unmount
  useEffect(() => {
    return () => {
      if (tacticsSaveTimerRef.current) window.clearTimeout(tacticsSaveTimerRef.current);
      playerSaveTimersRef.current.forEach((t) => window.clearTimeout(t));
      opponentSaveTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Persist to localStorage in guest mode (including active local team bundle)
  useEffect(() => {
    if (!user && guestMode) {
      saveAppState(state);
      setLocalTeams((prev) => {
        const currentId = prev.some((t) => t.id === activeTeamId)
          ? activeTeamId
          : prev[0]?.id ?? 'local-default';
        const updated = prev.map((t) =>
          t.id === currentId ? { ...t, name: state.clubName, state } : t
        );
        saveLocalTeams(updated);
        return updated;
      });
    }
  }, [state, user, guestMode, activeTeamId]);

  // Debounced Firestore sync for workspace tactics & settings
  useEffect(() => {
    if (!activeScope || !activeScopeKey || cloudHydratedScopeRef.current !== activeScopeKey) return;
    const payload = {
      activeOpponentId: state.activeOpponentId,
      activeFormation: state.activeFormation,
      lineup: state.lineup,
      ageGroup: state.ageGroup ?? DEFAULT_AGE_GROUP,
      gameFormat: state.gameFormat ?? '11v11',
      matchDuration: state.matchDuration ?? 90,
      activeSeason: state.activeSeason ?? 'alle',
      recencyWeighting: state.recencyWeighting ?? true,
    };
    const serialized = serializeTacticsPayload(payload);
    if (serialized === lastSavedTacticsRef.current) return;

    if (tacticsSaveTimerRef.current) window.clearTimeout(tacticsSaveTimerRef.current);
    tacticsSaveTimerRef.current = window.setTimeout(() => {
      lastSavedTacticsRef.current = serialized;
      updateWorkspaceTactics(activeScope, payload).catch((err) => {
        console.error('Cloud tactics sync failed:', err);
        setCloudError('Aufstellung konnte nicht in der Cloud gespeichert werden.');
      });
    }, 1000);
  }, [
    activeScope,
    activeScopeKey,
    state.activeOpponentId,
    state.activeFormation,
    state.lineup,
    state.ageGroup,
    state.gameFormat,
    state.matchDuration,
    state.activeSeason,
    state.recencyWeighting,
  ]);

  const ageGroup: AgeGroup = state.ageGroup ?? DEFAULT_AGE_GROUP;
  const ageGroupCfg = getAgeGroupConfig(ageGroup);
  const gameFormat: GameFormat = state.gameFormat ?? '11v11';
  const matchDuration: MatchDuration = state.matchDuration ?? 90;
  const activeSeason: string = state.activeSeason ?? 'alle';
  const recencyWeighting: boolean = state.recencyWeighting ?? true;

  const availableFormations = useMemo(() => getFormationsForFormat(gameFormat), [gameFormat]);

  const activeOpponent: OpponentProfile = useMemo(() => {
    return (
      state.opponents.find((o) => o.id === state.activeOpponentId) ??
      state.opponents[0] ??
      createEmptyOpponentProfile()
    );
  }, [state.opponents, state.activeOpponentId]);

  const availableSeasons = useMemo(() => getAvailableSeasons(state.matches), [state.matches]);
  const filteredMatches = useMemo(
    () => filterMatchesBySeason(state.matches, activeSeason),
    [state.matches, activeSeason]
  );

  // Core empirical calculations (season-filtered, recency-weighted, duration-scaled)
  const statsOptions = useMemo(
    () => ({ matchDuration, recencyWeighting }),
    [matchDuration, recencyWeighting]
  );

  const baseline = useMemo(
    () => computeTeamBaseline(filteredMatches, statsOptions),
    [filteredMatches, statsOptions]
  );
  const splits = useMemo(
    () => computePositionSplits(filteredMatches, baseline, statsOptions),
    [filteredMatches, baseline, statsOptions]
  );
  const synergies = useMemo(
    () => computeSynergyPairs(state.players, filteredMatches, baseline, undefined, statsOptions),
    [state.players, filteredMatches, baseline, statsOptions]
  );

  const activeLeagueBriefing = useMemo(
    () =>
      computeOpponentLeagueBriefing(
        state.leagueFixtures ?? [],
        state.matches,
        state.clubName,
        activeOpponent,
        state.opponents,
        activeSeason
      ),
    [state.leagueFixtures, state.matches, state.clubName, activeOpponent, state.opponents, activeSeason]
  );

  const upcomingOwnFixturesCount = useMemo(
    () => getUpcomingOwnFixtures(state.leagueFixtures ?? [], state.clubName, activeSeason).length,
    [state.leagueFixtures, state.clubName, activeSeason]
  );

  const evaluation = useMemo(
    () =>
      evaluateLineup(
        state.activeFormation,
        state.lineup,
        state.players,
        splits,
        synergies,
        baseline,
        activeOpponent,
        activeLeagueBriefing
      ),
    [
      state.activeFormation,
      state.lineup,
      state.players,
      splits,
      synergies,
      baseline,
      activeOpponent,
      activeLeagueBriefing,
    ]
  );

  const strategyReport = useMemo(
    () =>
      generateMatchStrategyReport(
        state.clubName,
        state.activeFormation,
        state.lineup,
        evaluation,
        state.players,
        splits,
        synergies,
        baseline,
        activeOpponent,
        ageGroup,
        activeLeagueBriefing
      ),
    [
      state.clubName,
      state.activeFormation,
      state.lineup,
      evaluation,
      state.players,
      splits,
      synergies,
      baseline,
      activeOpponent,
      ageGroup,
      activeLeagueBriefing,
    ]
  );

  const selectedPlayer = useMemo(
    () => state.players.find((p) => p.id === selectedPlayerId) ?? null,
    [state.players, selectedPlayerId]
  );

  const displayedTeams: TeamSummary[] = useMemo(() => {
    if (verifiedUser) {
      return cloudTeams;
    }
    return localTeams.map((t) => ({
      id: t.id,
      name: t.name,
      role: 'head_coach' as const,
      ageGroup: t.state.ageGroup ?? DEFAULT_AGE_GROUP,
      gameFormat: t.state.gameFormat ?? '11v11',
      matchDuration: t.state.matchDuration ?? 90,
      season: t.state.activeSeason === 'alle' ? '2026/27' : (t.state.activeSeason ?? '2026/27'),
      isPersonalWorkspace: t.id === 'local-default',
    }));
  }, [verifiedUser, cloudTeams, localTeams]);

  const effectiveActiveTeamId = verifiedUser
    ? activeTeamId
    : localTeams.some((t) => t.id === activeTeamId)
      ? activeTeamId
      : (localTeams[0]?.id ?? 'local-default');

  const isCloudSyncedActive = Boolean(
    activeScope && activeScopeKey && cloudHydratedScopeRef.current === activeScopeKey
  );

  // Switch between teams (Cloud or Local)
  const handleSelectTeam = async (nextTeamId: string) => {
    if (nextTeamId === effectiveActiveTeamId) return;

    if (verifiedUser) {
      const nextScope: WorkspaceScope =
        nextTeamId === 'personal'
          ? { kind: 'personal', id: verifiedUser.uid }
          : { kind: 'team', id: nextTeamId };
      const nextKey = `${nextScope.kind}:${nextScope.id}`;

      setCloudLoading(true);
      setCloudError(null);
      try {
        const loaded = await loadScopedWorkspaceData(nextScope);
        cloudHydratedScopeRef.current = nextKey;
        setActiveTeamId(nextTeamId);
        lastSavedTacticsRef.current = serializeTacticsPayload(loaded.state);
        const leagueOverlay = loadScopedLeagueOverlay(nextKey);
        setState(
          leagueOverlay
            ? {
                ...loaded.state,
                leagueName: leagueOverlay.leagueName ?? loaded.state.leagueName,
                externalTeamUrl: leagueOverlay.externalTeamUrl ?? loaded.state.externalTeamUrl,
                leagueFixtures: leagueOverlay.leagueFixtures,
              }
            : loaded.state
        );
        setCloudEmptyWorkspace(loaded.isEmpty);
        setSelectedPlayerId(loaded.state.players[0]?.id ?? null);
        setLastDiff(null);
        setUndoStack([]);
      } catch (err) {
        console.error('Failed to switch team:', err);
        setCloudError('Team konnte nicht geladen werden.');
      } finally {
        setCloudLoading(false);
      }
    } else {
      const target = localTeams.find((t) => t.id === nextTeamId);
      if (!target) return;
      setActiveTeamId(target.id);
      setState(target.state);
      setSelectedPlayerId(target.state.players[0]?.id ?? null);
      setLastDiff(null);
      setUndoStack([]);
    }
  };

  const handleCreateLocalTeam = (input: {
    name: string;
    ageGroup: AgeGroup;
    gameFormat: GameFormat;
    matchDuration: MatchDuration;
    season: string;
    leagueName?: string;
    externalTeamUrl?: string;
  }) => {
    const newId = `local-${Date.now().toString(36)}`;
    const defaultOpp = createEmptyOpponentProfile();
    const newState: AppDataState = {
      clubName: input.name,
      leagueName: input.leagueName,
      externalTeamUrl: input.externalTeamUrl,
      ageGroup: input.ageGroup,
      players: [],
      matches: [],
      opponents: [defaultOpp],
      leagueFixtures: [],
      activeOpponentId: defaultOpp.id,
      activeFormation: getDefaultFormationForFormat(input.gameFormat),
      lineup: {},
      gameFormat: input.gameFormat,
      matchDuration: input.matchDuration,
      activeSeason: input.season || 'alle',
      recencyWeighting: true,
    };
    const nextBundles: LocalTeamBundle[] = [
      ...localTeams,
      { id: newId, name: input.name, state: newState },
    ];
    setLocalTeams(nextBundles);
    saveLocalTeams(nextBundles);
    setActiveTeamId(newId);
    setState(newState);
    setSelectedPlayerId(null);
    setLastDiff(null);
    setUndoStack([]);
  };

  const handleLinkActiveTeam = (input: LinkedTeamInput) => {
    const safeName = input.name.trim().slice(0, 80);
    if (!safeName) return;

    setState((prev) => {
      const nextFormat = input.gameFormat ?? prev.gameFormat ?? '11v11';
      const nextDuration = input.matchDuration ?? prev.matchDuration ?? 90;
      const nextAgeGroup = input.ageGroup ?? prev.ageGroup ?? DEFAULT_AGE_GROUP;
      const nextLeague = input.leagueName ?? prev.leagueName;
      const nextUrl = input.externalTeamUrl ?? prev.externalTeamUrl;
      const nextFormation =
        input.gameFormat && input.gameFormat !== (prev.gameFormat ?? '11v11')
          ? getDefaultFormationForFormat(nextFormat)
          : prev.activeFormation;
      const nextLineup =
        nextFormation !== prev.activeFormation
          ? remapLineupToFormation(prev.activeFormation, nextFormation, prev.lineup)
          : prev.lineup;

      if (activeScopeKey) {
        saveScopedLeagueOverlay(activeScopeKey, {
          leagueName: nextLeague,
          externalTeamUrl: nextUrl,
          leagueFixtures: prev.leagueFixtures ?? [],
        });
      }

      return {
        ...prev,
        clubName: safeName,
        leagueName: nextLeague,
        externalTeamUrl: nextUrl,
        ageGroup: nextAgeGroup,
        gameFormat: nextFormat,
        matchDuration: nextDuration,
        activeFormation: nextFormation,
        lineup: nextLineup,
        activeSeason: input.season ?? prev.activeSeason,
      };
    });

    // Update team name in Cloud Teams switcher immediately
    if (verifiedUser) {
      setCloudTeams((prev) =>
        prev.map((t) =>
          t.id === activeTeamId
            ? {
                ...t,
                name: safeName,
                ageGroup: input.ageGroup ?? t.ageGroup,
                gameFormat: input.gameFormat ?? t.gameFormat,
                matchDuration: input.matchDuration ?? t.matchDuration,
                season: input.season ?? t.season,
              }
            : t
        )
      );
    }

    if (isCloudSyncedActive && activeScope) {
      updateWorkspaceTeamName(activeScope, safeName).catch((err) => {
        console.error('Failed to persist linked team name:', err);
        setCloudError('Teamname konnte nicht in der Cloud gespeichert werden.');
      });
    }
  };

  const handleCloudTeamCreatedOrJoined = (team: TeamSummary) => {
    setCloudTeams((prev) =>
      prev.some((t) => t.id === team.id) ? prev : [...prev, team]
    );
    void handleSelectTeam(team.id);
  };

  // Export clean neutral lineup graphic (WhatsApp / Locker room)
  const handleExportNeutralPng = () => {
    exportNeutralLineupPng({
      clubName: state.clubName,
      opponentName: activeOpponent.name,
      formation: state.activeFormation,
      lineup: state.lineup,
      players: state.players,
    });
  };

  // Lineup mutation: drag & drop or quick swap
  const handleAssignPlayerToSlot = (playerId: string, targetSlotId: string) => {
    const movedPlayer = state.players.find((p) => p.id === playerId);
    const targetSlot = FORMATIONS[state.activeFormation].slots.find(
      (s) => s.slotId === targetSlotId
    );
    if (!movedPlayer || !targetSlot) return;

    const currentLineup = state.lineup;
    const originSlotId =
      Object.entries(currentLineup).find(([, pid]) => pid === playerId)?.[0] ?? null;
    if (originSlotId === targetSlotId) return;

    const nextLineup: LineupMap = { ...currentLineup };
    const occupantId = currentLineup[targetSlotId];

    if (originSlotId) {
      if (occupantId) {
        nextLineup[originSlotId] = occupantId;
      } else {
        delete nextLineup[originSlotId];
      }
    }
    nextLineup[targetSlotId] = playerId;

    const nextEval = evaluateLineup(
      state.activeFormation,
      nextLineup,
      state.players,
      splits,
      synergies,
      baseline,
      activeOpponent
    );

    const diff = buildLineupDiffSummary(evaluation, nextEval, movedPlayer, targetSlot);
    setUndoStack((prev) => [
      ...prev.slice(-14),
      { formation: state.activeFormation, lineup: state.lineup },
    ]);
    setLastDiff(diff);
    setState((prev) => ({ ...prev, lineup: nextLineup }));
  };

  const handleChangeFormation = (nextFormation: FormationId) => {
    if (nextFormation === state.activeFormation) return;
    const remapped = remapLineupToFormation(
      state.activeFormation,
      nextFormation,
      state.lineup
    );
    setUndoStack((prev) => [
      ...prev.slice(-14),
      { formation: state.activeFormation, lineup: state.lineup },
    ]);
    setLastDiff(null);
    setState((prev) => ({
      ...prev,
      activeFormation: nextFormation,
      lineup: remapped,
    }));
  };

  const handleChangeGameFormat = (nextFormat: GameFormat) => {
    if (nextFormat === gameFormat) return;
    const nextFormation = getDefaultFormationForFormat(nextFormat);
    const remapped = remapLineupToFormation(
      state.activeFormation,
      nextFormation,
      state.lineup
    );

    // If scaling up (e.g. 9v9 -> 11v11), auto-fill vacant slots with available bench players
    const targetSlots = FORMATIONS[nextFormation].slots;
    const assigned = new Set(Object.values(remapped).filter(Boolean));
    const availableBench = state.players
      .filter((p) => !p.archived && p.status !== 'fehlt' && !assigned.has(p.id))
      .sort((a, b) => b.pace + b.technique + b.defense - (a.pace + a.technique + a.defense));

    for (const slot of targetSlots) {
      if (remapped[slot.slotId]) continue;
      const naturalIdx = availableBench.findIndex((p) => p.primaryPositions.includes(slot.position));
      const pickIdx = naturalIdx >= 0 ? naturalIdx : 0;
      if (availableBench[pickIdx]) {
        remapped[slot.slotId] = availableBench[pickIdx].id;
        availableBench.splice(pickIdx, 1);
      }
    }

    setUndoStack((prev) => [
      ...prev.slice(-14),
      { formation: state.activeFormation, lineup: state.lineup },
    ]);
    setLastDiff(null);
    setState((prev) => ({
      ...prev,
      gameFormat: nextFormat,
      matchDuration: GAME_FORMAT_INFO[nextFormat].defaultDuration,
      activeFormation: nextFormation,
      lineup: remapped,
    }));
  };

  const handleChangeAgeGroup = (nextAgeGroup: AgeGroup) => {
    if (nextAgeGroup === ageGroup) return;
    const cfg = AGE_GROUPS[nextAgeGroup];
    const formatChanged = cfg.defaultFormat !== gameFormat;
    const nextFormation = formatChanged ? cfg.defaultFormation : state.activeFormation;
    let nextLineup = state.lineup;

    if (formatChanged) {
      const remapped = remapLineupToFormation(
        state.activeFormation,
        nextFormation,
        state.lineup
      );
      const targetSlots = FORMATIONS[nextFormation].slots;
      const assigned = new Set(Object.values(remapped).filter(Boolean));
      const availableBench = state.players
        .filter((p) => !p.archived && p.status !== 'fehlt' && !assigned.has(p.id))
        .sort((a, b) => b.pace + b.technique + b.defense - (a.pace + a.technique + a.defense));

      for (const slot of targetSlots) {
        if (remapped[slot.slotId]) continue;
        const naturalIdx = availableBench.findIndex((p) =>
          p.primaryPositions.includes(slot.position)
        );
        const pickIdx = naturalIdx >= 0 ? naturalIdx : 0;
        if (availableBench[pickIdx]) {
          remapped[slot.slotId] = availableBench[pickIdx].id;
          availableBench.splice(pickIdx, 1);
        }
      }
      nextLineup = remapped;
    }

    setUndoStack((prev) => [
      ...prev.slice(-14),
      { formation: state.activeFormation, lineup: state.lineup },
    ]);
    setLastDiff(null);
    setState((prev) => ({
      ...prev,
      ageGroup: nextAgeGroup,
      gameFormat: cfg.defaultFormat,
      matchDuration: cfg.defaultDuration,
      activeFormation: nextFormation,
      lineup: nextLineup,
    }));
  };

  const handleOptimizeLineup = () => {
    const rec = recommendBestFormationAndLineup(
      state.players,
      splits,
      synergies,
      baseline,
      activeOpponent,
      gameFormat,
      activeLeagueBriefing
    );

    const deltaXG = Math.round((rec.evaluation.expectedGoalsFor - evaluation.expectedGoalsFor) * 100) / 100;
    const deltaXGA =
      Math.round((rec.evaluation.expectedGoalsAgainst - evaluation.expectedGoalsAgainst) * 100) / 100;

    setUndoStack((prev) => [
      ...prev.slice(-14),
      { formation: state.activeFormation, lineup: state.lineup },
    ]);
    setState((prev) => ({
      ...prev,
      activeFormation: rec.formation,
      lineup: rec.lineup,
    }));
    setLastDiff({
      headline: `Optimale Aufstellung (${rec.formation}): ${deltaXG >= 0 ? '+' : ''}${deltaXG
        .toFixed(2)
        .replace('.', ',')} xG · ${deltaXGA >= 0 ? '+' : ''}${deltaXGA
        .toFixed(2)
        .replace('.', ',')} xGA`,
      detail: `Maximiert Basis-Fit, empirische Positions-Splits und das Matchup gegen ${activeOpponent.name} (Passung ${rec.evaluation.matchupFitScore}/100).`,
      deltaXG,
      deltaXGA,
      deltaMatchupFit: Math.round(rec.evaluation.matchupFitScore - evaluation.matchupFitScore),
    });
    setActiveNav('pitch');
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setState((curr) => ({
        ...curr,
        activeFormation: last.formation,
        lineup: last.lineup,
      }));
      setLastDiff(null);
      return prev.slice(0, -1);
    });
  };

  // Player mutations (automatically records development ratingHistory snapshots & cleans lineup on archive)
  const handleAddPlayers = (newPlayers: Player[]) => {
    const today = new Date().toISOString().slice(0, 10);
    const enriched = newPlayers.map((p) => ({
      ...p,
      ratingHistory: p.ratingHistory ?? [
        { date: today, pace: p.pace, technique: p.technique, defense: p.defense },
      ],
    }));
    setState((prev) => ({ ...prev, players: [...prev.players, ...enriched] }));
    setCloudEmptyWorkspace(false);
    if (isCloudSyncedActive && activeScope) {
      Promise.all(enriched.map((p) => createPlayerDoc(activeScope, p))).catch((err) => {
        console.error('Failed to save new players:', err);
        setCloudError('Spieler konnte nicht in der Cloud gespeichert werden.');
      });
    }
  };

  const handleGenerateRandomSquad = async () => {
    const current = stateRef.current;
    const generated = generateRandomPlayers(15, current.players);
    const combinedPlayers = [...current.players, ...generated];
    const nextLineup = fillVacantLineupSlots(
      current.activeFormation,
      current.lineup,
      combinedPlayers
    );

    const nextPayload = {
      activeOpponentId: current.activeOpponentId,
      activeFormation: current.activeFormation,
      lineup: nextLineup,
      ageGroup: current.ageGroup ?? DEFAULT_AGE_GROUP,
      gameFormat: current.gameFormat ?? '11v11',
      matchDuration: current.matchDuration ?? 90,
      activeSeason: current.activeSeason ?? 'alle',
      recencyWeighting: current.recencyWeighting ?? true,
    };

    setState((prev) => ({
      ...prev,
      players: [...prev.players, ...generated],
      lineup: fillVacantLineupSlots(prev.activeFormation, prev.lineup, [
        ...prev.players,
        ...generated,
      ]),
    }));
    setCloudEmptyWorkspace(false);
    setSelectedPlayerId((prev) => prev ?? Object.values(nextLineup)[0] ?? generated[0]?.id ?? null);
    setLastDiff(null);

    if (isCloudSyncedActive && activeScope) {
      setCloudBusy(true);
      setCloudError(null);
      try {
        await createPlayersBatch(activeScope, generated);
        lastSavedTacticsRef.current = serializeTacticsPayload(nextPayload);
        await updateWorkspaceTactics(activeScope, nextPayload);
      } catch (err) {
        console.error('Failed to save random squad in cloud:', err);
        setCloudError('Zufalls-Kader konnte nicht vollständig in der Cloud gespeichert werden.');
      } finally {
        setCloudBusy(false);
      }
    }
  };

  const handleUpdatePlayer = (playerId: string, patch: Partial<Player>) => {
    setState((prev) => {
      const nextPlayers = prev.players.map((p) => {
        if (p.id !== playerId) return p;
        const ratingChanged =
          (patch.pace !== undefined && patch.pace !== p.pace) ||
          (patch.technique !== undefined && patch.technique !== p.technique) ||
          (patch.defense !== undefined && patch.defense !== p.defense);
        const nextHistory = ratingChanged
          ? recordPlayerRatingHistory(p, patch)
          : p.ratingHistory;
        return { ...p, ...patch, ratingHistory: nextHistory };
      });

      let nextLineup = prev.lineup;
      if (patch.archived === true) {
        const cleaned: LineupMap = {};
        for (const [slotId, pid] of Object.entries(prev.lineup)) {
          if (pid !== playerId) cleaned[slotId] = pid;
        }
        nextLineup = cleaned;
      }

      return { ...prev, players: nextPlayers, lineup: nextLineup };
    });

    if (isCloudSyncedActive && activeScope) {
      const scopeSnapshot = activeScope;
      const existingTimer = playerSaveTimersRef.current.get(playerId);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timer = window.setTimeout(() => {
        playerSaveTimersRef.current.delete(playerId);
        const latest = stateRef.current.players.find((p) => p.id === playerId);
        if (latest) {
          updatePlayerDoc(scopeSnapshot, latest).catch((err) => {
            console.error('Failed to update player in cloud:', err);
            setCloudError('Spieler-Änderung konnte nicht in der Cloud gespeichert werden.');
          });
        }
      }, 1000);
      playerSaveTimersRef.current.set(playerId, timer);
    }
  };

  const handleDeletePlayer = (playerId: string) => {
    const pending = playerSaveTimersRef.current.get(playerId);
    if (pending) {
      window.clearTimeout(pending);
      playerSaveTimersRef.current.delete(playerId);
    }
    setState((prev) => {
      const nextLineup: LineupMap = {};
      for (const [slotId, pid] of Object.entries(prev.lineup)) {
        if (pid !== playerId) nextLineup[slotId] = pid;
      }
      return {
        ...prev,
        players: prev.players.filter((p) => p.id !== playerId),
        lineup: nextLineup,
      };
    });
    if (selectedPlayerId === playerId) {
      setSelectedPlayerId(null);
    }
    if (isCloudSyncedActive && activeScope) {
      deletePlayerDoc(activeScope, playerId).catch((err) => {
        console.error('Failed to delete player in cloud:', err);
        setCloudError('Spieler konnte nicht aus der Cloud entfernt werden.');
      });
    }
  };

  // Match mutations
  const handleAddMatch = (match: MatchRecord) => {
    const matchedOpp = findOpponentByTeamName(match.opponentName, stateRef.current.opponents);
    const enrichedMatch: MatchRecord = {
      ...match,
      opponentId: match.opponentId ?? matchedOpp?.id,
      formationPlayed: match.formationPlayed ?? stateRef.current.activeFormation,
    };

    setState((prev) => {
      const prevFixtures = prev.leagueFixtures ?? [];
      const oppKey = normalizeTeamKey(enrichedMatch.opponentName);
      let updatedFixture = false;
      const nextFixtures = prevFixtures.map((f) => {
        if (updatedFixture) return f;
        const involvesOwn =
          teamsMatch(f.homeTeam, prev.clubName) || teamsMatch(f.awayTeam, prev.clubName);
        const involvesOpp =
          normalizeTeamKey(f.homeTeam) === oppKey || normalizeTeamKey(f.awayTeam) === oppKey;
        if (involvesOwn && involvesOpp && (f.date === enrichedMatch.date || f.status === 'scheduled')) {
          updatedFixture = true;
          const ownIsHome = teamsMatch(f.homeTeam, prev.clubName);
          return {
            ...f,
            date: enrichedMatch.date,
            status: 'played' as const,
            homeGoals: ownIsHome ? enrichedMatch.goalsFor : enrichedMatch.goalsAgainst,
            awayGoals: ownIsHome ? enrichedMatch.goalsAgainst : enrichedMatch.goalsFor,
            linkedMatchId: enrichedMatch.id,
          };
        }
        return f;
      });

      const finalFixtures = updatedFixture
        ? nextFixtures
        : mergeLeagueFixtures(nextFixtures, [
            {
              id: `fix_match_${enrichedMatch.id}`,
              season: enrichedMatch.season ?? '2026/27',
              date: enrichedMatch.date,
              competition: 'Liga',
              homeTeam: enrichedMatch.isHome === false ? enrichedMatch.opponentName : prev.clubName,
              awayTeam: enrichedMatch.isHome === false ? prev.clubName : enrichedMatch.opponentName,
              homeGoals:
                enrichedMatch.isHome === false ? enrichedMatch.goalsAgainst : enrichedMatch.goalsFor,
              awayGoals:
                enrichedMatch.isHome === false ? enrichedMatch.goalsFor : enrichedMatch.goalsAgainst,
              status: 'played',
              linkedMatchId: enrichedMatch.id,
            },
          ]).merged;

      if (activeScopeKey) {
        saveScopedLeagueOverlay(activeScopeKey, {
          leagueName: prev.leagueName,
          externalTeamUrl: prev.externalTeamUrl,
          leagueFixtures: finalFixtures,
        });
      }

      return {
        ...prev,
        matches: [...prev.matches, enrichedMatch],
        leagueFixtures: finalFixtures,
      };
    });
    setCloudEmptyWorkspace(false);
    if (isCloudSyncedActive && activeScope) {
      createMatchDoc(activeScope, enrichedMatch).catch((err) => {
        console.error('Failed to save match in cloud:', err);
        setCloudError('Spielprotokoll konnte nicht in der Cloud gespeichert werden.');
      });
    }
  };

  const handleUpdateLeagueMeta = (patch: { leagueName?: string; externalTeamUrl?: string }) => {
    setState((prev) => {
      const next = {
        ...prev,
        leagueName: patch.leagueName,
        externalTeamUrl: patch.externalTeamUrl,
      };
      if (activeScopeKey) {
        saveScopedLeagueOverlay(activeScopeKey, {
          leagueName: next.leagueName,
          externalTeamUrl: next.externalTeamUrl,
          leagueFixtures: next.leagueFixtures ?? [],
        });
      }
      return next;
    });
  };

  const syncOwnPlayedFixturesToMatches = (
    fixtures: LeagueFixture[],
    existingMatches: MatchRecord[],
    clubName: string,
    opponents: OpponentProfile[],
    duration: MatchDuration
  ): { nextFixtures: LeagueFixture[]; newMatches: MatchRecord[] } => {
    const existingKeys = new Set(
      existingMatches.map((m) => `${m.date}::${normalizeTeamKey(m.opponentName)}`)
    );
    const existingIds = new Set(existingMatches.map((m) => m.id));
    const newMatches: MatchRecord[] = [];

    const nextFixtures = fixtures.map((f) => {
      if (f.status !== 'played' || typeof f.homeGoals !== 'number' || typeof f.awayGoals !== 'number') {
        return f;
      }
      const ownHome = teamsMatch(f.homeTeam, clubName);
      const ownAway = teamsMatch(f.awayTeam, clubName);
      if (!ownHome && !ownAway) return f;
      if (f.linkedMatchId && existingIds.has(f.linkedMatchId)) return f;

      const opponentName = ownHome ? f.awayTeam : f.homeTeam;
      const oppKey = normalizeTeamKey(opponentName);
      const matchKey = `${f.date}::${oppKey}`;
      if (existingKeys.has(matchKey)) return f;

      const goalsFor = ownHome ? f.homeGoals : f.awayGoals;
      const goalsAgainst = ownHome ? f.awayGoals : f.homeGoals;
      const matchedOpp = findOpponentByTeamName(opponentName, opponents);
      const id = `m_imp_${sanitizeSafeMatchId(f.id)}`;

      const created: MatchRecord = {
        id,
        date: f.date,
        season: f.season,
        durationMinutes: duration,
        opponentId: matchedOpp?.id,
        opponentName: opponentName.slice(0, 80),
        opponentStrength: goalsFor - goalsAgainst >= 3 ? 'schwach' : goalsAgainst - goalsFor >= 2 ? 'stark' : 'mittel',
        opponentStyle: 'Kompakt',
        isHome: ownHome,
        goalsFor,
        goalsAgainst,
        stints: [],
        goalEvents: [],
        notes: `${f.competition} · Aus fussball.de / Spielplan übernommen (ohne Einsatzminuten).`,
      };

      existingKeys.add(matchKey);
      existingIds.add(id);
      newMatches.push(created);

      return { ...f, linkedMatchId: id };
    });

    return { nextFixtures, newMatches };
  };

  function sanitizeSafeMatchId(raw: string): string {
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    return cleaned || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  const handleReplaceFixtures = (nextFixtures: LeagueFixture[]) => {
    let createdForCloud: MatchRecord[] = [];
    let createdNextOpp: OpponentProfile | null = null;
    setState((prev) => {
      const { nextFixtures: syncedFixtures, newMatches } = syncOwnPlayedFixturesToMatches(
        nextFixtures,
        prev.matches,
        prev.clubName,
        prev.opponents,
        prev.matchDuration ?? 90
      );
      createdForCloud = newMatches;

      // Automatically focus the earliest upcoming scheduled opponent for Tactics / Matchplan / Live
      let nextOpponents = prev.opponents;
      let nextActiveOpponentId = prev.activeOpponentId;
      const upcoming = getUpcomingOwnFixtures(syncedFixtures, prev.clubName);
      if (upcoming.length > 0) {
        const earliest = upcoming[0];
        const nextOppName = teamsMatch(earliest.homeTeam, prev.clubName)
          ? earliest.awayTeam
          : earliest.homeTeam;
        const existingOpp = findOpponentByTeamName(nextOppName, prev.opponents);
        if (existingOpp) {
          nextActiveOpponentId = existingOpp.id;
        } else if (nextOppName.trim()) {
          createdNextOpp = {
            id: `opp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            name: nextOppName.trim().slice(0, 80),
            leagueContext: prev.leagueName || 'Nächster Gegner (Spielplan)',
            pressingHeight: 5,
            buildupStrength: 5,
            wingFocus: 5,
            strongSide: 'ausgeglichen',
            counterThreat: 5,
            setPieceThreat: 5,
            notes: 'Automatisch als nächster bevorstehender Gegner aus dem Spielplan fokussiert.',
          };
          nextOpponents = [...prev.opponents, createdNextOpp];
          nextActiveOpponentId = createdNextOpp.id;
        }
      }

      if (activeScopeKey) {
        saveScopedLeagueOverlay(activeScopeKey, {
          leagueName: prev.leagueName,
          externalTeamUrl: prev.externalTeamUrl,
          leagueFixtures: syncedFixtures,
        });
      }
      return {
        ...prev,
        opponents: nextOpponents,
        activeOpponentId: nextActiveOpponentId,
        leagueFixtures: syncedFixtures,
        matches: newMatches.length > 0 ? [...prev.matches, ...newMatches] : prev.matches,
      };
    });

    if (createdNextOpp && isCloudSyncedActive && activeScope) {
      createOpponentDoc(activeScope, createdNextOpp).catch((err) => {
        console.error('Failed to persist next upcoming opponent:', err);
      });
    }

    if (createdForCloud.length > 0) {
      setCloudEmptyWorkspace(false);
      if (isCloudSyncedActive && activeScope) {
        createMatchesBatch(activeScope, createdForCloud).catch((err) => {
          console.error('Failed to sync imported matches to cloud:', err);
          setCloudError('Importierte Spiele konnten nicht vollständig in der Cloud gespeichert werden.');
        });
      }
    }
  };

  // Auto-sync any previously imported own-team played fixtures into the "Spiele" tab once
  const autoSyncedMatchesRef = useRef<string>('');
  useEffect(() => {
    const fixtures = state.leagueFixtures ?? [];
    if (fixtures.length === 0) return;
    const syncKey = `${state.clubName}::${fixtures.length}::${fixtures.filter((f) => f.status === 'played').length}::${state.matches.length}`;
    if (autoSyncedMatchesRef.current === syncKey) return;

    const { nextFixtures, newMatches } = syncOwnPlayedFixturesToMatches(
      fixtures,
      state.matches,
      state.clubName,
      state.opponents,
      state.matchDuration ?? 90
    );
    autoSyncedMatchesRef.current = syncKey;

    if (newMatches.length === 0) return;

    setState((prev) => {
      if (activeScopeKey) {
        saveScopedLeagueOverlay(activeScopeKey, {
          leagueName: prev.leagueName,
          externalTeamUrl: prev.externalTeamUrl,
          leagueFixtures: nextFixtures,
        });
      }
      return {
        ...prev,
        leagueFixtures: nextFixtures,
        matches: [...prev.matches, ...newMatches],
      };
    });
    setCloudEmptyWorkspace(false);
    if (isCloudSyncedActive && activeScope) {
      createMatchesBatch(activeScope, newMatches).catch((err) => {
        console.error('Auto-sync imported matches failed:', err);
      });
    }
  }, [state.leagueFixtures, state.matches.length, state.clubName, isCloudSyncedActive, activeScopeKey]);

  const handleEnsureOpponentsFromNames = (teamNames: string[]) => {
    const currentOpps = stateRef.current.opponents;
    const existingKeys = new Set(currentOpps.map((o) => normalizeTeamKey(o.name)));
    const toCreate: OpponentProfile[] = [];
    for (const rawName of teamNames) {
      const name = rawName.trim();
      const key = normalizeTeamKey(name);
      if (!key || existingKeys.has(key) || teamsMatch(name, stateRef.current.clubName)) continue;
      existingKeys.add(key);
      toCreate.push({
        id: `opp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.slice(0, 80),
        leagueContext: stateRef.current.leagueName || 'Staffel-Gegner',
        pressingHeight: 5,
        buildupStrength: 5,
        wingFocus: 5,
        strongSide: 'ausgeglichen',
        counterThreat: 5,
        setPieceThreat: 5,
        notes: 'Automatisch aus Liga-Spielplan angelegt. Scouting-Regler bei Bedarf verfeinern.',
      });
    }
    if (toCreate.length === 0) return;
    setState((prev) => ({ ...prev, opponents: [...prev.opponents, ...toCreate] }));
    if (isCloudSyncedActive && activeScope) {
      createOpponentsBatch(activeScope, toCreate).catch((err) => {
        console.error('Failed to persist auto-created opponents:', err);
      });
    }
  };

  const handlePrepareOpponentTactics = (opponentName: string) => {
    const existing = findOpponentByTeamName(opponentName, stateRef.current.opponents);
    if (existing) {
      setState((prev) => ({ ...prev, activeOpponentId: existing.id }));
      setLastDiff(null);
      setActiveNav('pitch');
      return;
    }
    const created: OpponentProfile = {
      id: `opp_${Date.now().toString(36)}`,
      name: opponentName.trim().slice(0, 80),
      leagueContext: stateRef.current.leagueName || 'Staffel-Gegner',
      pressingHeight: 5,
      buildupStrength: 5,
      wingFocus: 5,
      strongSide: 'ausgeglichen',
      counterThreat: 5,
      setPieceThreat: 5,
      notes: 'Aus Liga-Spielplan zur Spielvorbereitung angelegt.',
    };
    setState((prev) => ({
      ...prev,
      opponents: [...prev.opponents, created],
      activeOpponentId: created.id,
    }));
    if (isCloudSyncedActive && activeScope) {
      createOpponentDoc(activeScope, created).catch((err) => {
        console.error('Failed to save opponent in cloud:', err);
      });
    }
    setLastDiff(null);
    setActiveNav('pitch');
  };

  const handleDeleteMatch = (matchId: string) => {
    setState((prev) => ({
      ...prev,
      matches: prev.matches.filter((m) => m.id !== matchId),
    }));
    if (isCloudSyncedActive && activeScope) {
      deleteMatchDoc(activeScope, matchId).catch((err) => {
        console.error('Failed to delete match in cloud:', err);
        setCloudError('Spielprotokoll konnte nicht aus der Cloud entfernt werden.');
      });
    }
  };

  const handleSimulateMatches = async () => {
    const current = stateRef.current;
    const simulated = simulateRandomMatches({
      count: 10,
      players: current.players,
      opponents: current.opponents,
      formation: current.activeFormation,
      matchDuration: current.matchDuration ?? 90,
      existingMatches: current.matches,
    });

    if (simulated.length === 0) {
      setCloudError(
        'Für die Spiel-Simulation werden mindestens 5 aktive Spieler im Kader benötigt.'
      );
      return;
    }

    setState((prev) => ({
      ...prev,
      matches: [...prev.matches, ...simulated],
      activeSeason: 'alle',
    }));
    setCloudEmptyWorkspace(false);
    setCloudError(null);

    if (isCloudSyncedActive && activeScope) {
      setCloudBusy(true);
      try {
        await createMatchesBatch(activeScope, simulated);
      } catch (err) {
        console.error('Failed to save simulated matches in cloud:', err);
        setCloudError('Simulierte Spiele konnten nicht vollständig in der Cloud gespeichert werden.');
      } finally {
        setCloudBusy(false);
      }
    }
  };

  const handleLoadResearchedOpponents = async () => {
    const current = stateRef.current;
    const missing = getMissingResearchedOpponents(current.opponents);
    if (missing.length === 0) return;

    const shouldReplacePlaceholder =
      current.activeOpponentId === 'opp-default' ||
      !current.opponents.some((o) => o.id === current.activeOpponentId);
    const nextActiveOpponentId = shouldReplacePlaceholder
      ? missing[0].id
      : current.activeOpponentId;

    setState((prev) => ({
      ...prev,
      opponents: [...prev.opponents, ...missing],
      activeOpponentId: nextActiveOpponentId,
    }));
    setCloudError(null);

    if (isCloudSyncedActive && activeScope) {
      setCloudBusy(true);
      try {
        await createOpponentsBatch(activeScope, missing);
      } catch (err) {
        console.error('Failed to save researched opponents in cloud:', err);
        setCloudError(
          'Recherchierte Gegner konnten nicht vollständig in der Cloud gespeichert werden.'
        );
      } finally {
        setCloudBusy(false);
      }
    }
  };

  // Opponent mutations
  const handleUpdateOpponent = (id: string, patch: Partial<OpponentProfile>) => {
    setState((prev) => ({
      ...prev,
      opponents: prev.opponents.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    }));

    if (isCloudSyncedActive && activeScope) {
      const scopeSnapshot = activeScope;
      const existingTimer = opponentSaveTimersRef.current.get(id);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timer = window.setTimeout(() => {
        opponentSaveTimersRef.current.delete(id);
        const latest = stateRef.current.opponents.find((o) => o.id === id);
        if (latest) {
          updateOpponentDoc(scopeSnapshot, latest).catch((err) => {
            console.error('Failed to update opponent in cloud:', err);
            setCloudError('Gegner-Profil konnte nicht in der Cloud gespeichert werden.');
          });
        }
      }, 1000);
      opponentSaveTimersRef.current.set(id, timer);
    }
  };

  const handleAddOpponent = (opp: OpponentProfile) => {
    const alreadyExists = stateRef.current.opponents.some((o) => o.id === opp.id);
    setState((prev) => {
      const existsInPrev = prev.opponents.some((o) => o.id === opp.id);
      return {
        ...prev,
        opponents: existsInPrev
          ? prev.opponents.map((o) => (o.id === opp.id ? opp : o))
          : [...prev.opponents, opp],
      };
    });
    if (isCloudSyncedActive && activeScope) {
      const writePromise = alreadyExists
        ? updateOpponentDoc(activeScope, opp)
        : createOpponentDoc(activeScope, opp);
      writePromise.catch((err) => {
        console.error('Failed to save opponent in cloud:', err);
        setCloudError('Gegner-Profil konnte nicht in der Cloud gespeichert werden.');
      });
    }
  };

  const handleDeleteOpponent = (id: string) => {
    if (stateRef.current.opponents.length <= 1) return;
    const pending = opponentSaveTimersRef.current.get(id);
    if (pending) {
      window.clearTimeout(pending);
      opponentSaveTimersRef.current.delete(id);
    }
    setState((prev) => {
      const remaining = prev.opponents.filter((o) => o.id !== id);
      if (remaining.length === 0) return prev;
      return {
        ...prev,
        opponents: remaining,
        activeOpponentId: prev.activeOpponentId === id ? remaining[0].id : prev.activeOpponentId,
      };
    });
    if (isCloudSyncedActive && activeScope) {
      deleteOpponentDoc(activeScope, id).catch((err) => {
        console.error('Failed to delete opponent in cloud:', err);
        setCloudError('Gegner-Profil konnte nicht aus der Cloud entfernt werden.');
      });
    }
  };

  const handleContinueLocal = () => {
    setGuestMode(true);
    try {
      window.sessionStorage.setItem(LOCAL_GUEST_KEY, '1');
    } catch {
      // ignore
    }
    const localState = loadAppState();
    const bundles = loadLocalTeams(localState);
    setLocalTeams(bundles);
    setActiveTeamId(bundles[0].id);
    setState(bundles[0].state);
    setSelectedPlayerId(bundles[0].state.lineup['la'] ?? bundles[0].state.players[0]?.id ?? null);
  };

  const handleQuickSignIn = async () => {
    setCloudError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      console.error('[App] Google Sign-In error:', code, err);
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'diese Domain';
        setCloudError(
          `Domain „${host}“ ist in Firebase Auth noch nicht unter „Authorized domains“ freigegeben (auth/unauthorized-domain).`
        );
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setCloudError(
          `Google-Anmeldung fehlgeschlagen${code ? ` (${code})` : ''}. Bitte Pop-ups erlauben und erneut versuchen.`
        );
      }
    }
  };

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    try {
      await signOut(auth);
      setGuestMode(false);
      try {
        window.sessionStorage.removeItem(LOCAL_GUEST_KEY);
      } catch {
        // ignore
      }
    } catch (err) {
      console.error('Sign out failed:', err);
    }
  };

  const handleDeleteAccount = async () => {
    if (!verifiedUser) return;
    if (tacticsSaveTimerRef.current) {
      window.clearTimeout(tacticsSaveTimerRef.current);
      tacticsSaveTimerRef.current = null;
    }
    playerSaveTimersRef.current.forEach((t) => window.clearTimeout(t));
    playerSaveTimersRef.current.clear();
    opponentSaveTimersRef.current.forEach((t) => window.clearTimeout(t));
    opponentSaveTimersRef.current.clear();

    await deleteCloudWorkspace(verifiedUser.uid);
    cloudHydratedScopeRef.current = null;
    try {
      window.localStorage.removeItem('taktikpuls_state_v1');
      window.localStorage.removeItem('taktikpuls_local_teams_v1');
      window.sessionStorage.removeItem(LOCAL_GUEST_KEY);
    } catch {
      // ignore
    }

    try {
      await deleteUser(verifiedUser);
    } catch {
      await signOut(auth);
    }
    setGuestMode(false);
  };

  const applyWorkspaceDataset = async (dataset: AppDataState, markDemoSeeded: boolean) => {
    if (isCloudSyncedActive && activeScope && verifiedUser) {
      setCloudBusy(true);
      setCloudError(null);
      try {
        const displayName =
          verifiedUser.displayName || verifiedUser.email?.split('@')[0] || 'Trainer';
        const saved = await replaceCloudWorkspaceState(
          activeScope,
          displayName,
          dataset,
          markDemoSeeded
        );
        lastSavedTacticsRef.current = serializeTacticsPayload(saved);
        setState(saved);
        setCloudEmptyWorkspace(saved.players.length === 0 && saved.matches.length === 0);
        setSelectedPlayerId(saved.lineup['la'] ?? saved.players[0]?.id ?? null);
        setLastDiff(null);
        setUndoStack([]);
      } catch (err) {
        console.error('Workspace cloud save failed:', err);
        setCloudError('Daten konnten nicht in der Cloud gespeichert werden.');
      } finally {
        setCloudBusy(false);
      }
    } else {
      setState(dataset);
      setLastDiff(null);
      setUndoStack([]);
      setSelectedPlayerId(dataset.lineup['la'] ?? dataset.players[0]?.id ?? null);
    }
  };

  const activePlayerCount = state.players.filter((p) => !p.archived).length;
  const navItems: Array<{ id: NavSection; label: string; icon: typeof Target; count?: number }> = [
    { id: 'pitch', label: 'Taktikfeld', icon: Target },
    { id: 'matchday', label: 'Spieltag (Live)', icon: Radio },
    {
      id: 'league',
      label: 'Liga & Spielplan',
      icon: Trophy,
      count: upcomingOwnFixturesCount > 0 ? upcomingOwnFixturesCount : undefined,
    },
    { id: 'strategy', label: 'Matchplan', icon: FileText },
    { id: 'squad', label: 'Kader', icon: Users, count: activePlayerCount },
    { id: 'matches', label: 'Spiele', icon: ClipboardList, count: filteredMatches.length },
    { id: 'opponents', label: 'Gegner', icon: Shield, count: state.opponents.length },
  ];

  if (!authReady || cloudLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 p-4">
        <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-600">
          {cloudLoading ? 'Lade deinen Trainer-Kader aus der Cloud...' : 'Starte TaktikPuls...'}
        </p>
      </div>
    );
  }

  // Require email verification before accessing Cloud Firestore (matches firestore.rules Master Gate)
  if (user && !user.emailVerified) {
    return (
      <AuthGate
        unverifiedUser={user}
        onContinueLocal={handleContinueLocal}
        onVerificationRefreshed={() => setVerificationTick((n) => n + 1)}
      />
    );
  }

  if (!user && !guestMode) {
    return <AuthGate onContinueLocal={handleContinueLocal} />;
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar Navigation (240px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white border-r border-slate-200 no-print">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            TaktikPuls
          </span>
          <span className="font-mono text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 whitespace-nowrap">
            {ageGroupCfg.shortLabel}
          </span>
        </div>

        {/* Active Team Switcher Button */}
        <div className="px-3 pt-3 pb-1">
          <button
            type="button"
            onClick={() => setTeamsModalOpen(true)}
            data-testid="open-teams-btn"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-left transition-colors flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{state.clubName}</div>
              <div className="text-[10px] text-slate-500">
                {ageGroupCfg.shortLabel} · {gameFormat} · {matchDuration}&apos;
              </div>
            </div>
            <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Hauptnavigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                onClick={() => setActiveNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          {verifiedUser ? (
            <div className="pb-2.5 border-b border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {verifiedUser.displayName || verifiedUser.email?.split('@')[0] || 'Trainer'}
                  </div>
                  <div className="text-[11px] text-emerald-700 inline-flex items-center gap-1 mt-0.5">
                    <Cloud className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Live-Sync aktiv</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Abmelden"
                  aria-label="Abmelden"
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="pb-2.5 border-b border-slate-200 space-y-1.5">
              <div className="text-[11px] text-slate-500">Lokaler Modus (nur Browser)</div>
              <button
                type="button"
                onClick={handleQuickSignIn}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                Mit Google anmelden
              </button>
            </div>
          )}

          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {baseline.totalMatches} Spiele · {baseline.goalsForPer90.toFixed(1).replace('.', ',')}:
            {baseline.goalsAgainstPer90.toFixed(1).replace('.', ',')} /{baseline.matchDuration ?? 90}
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            Daten sichern / laden
          </button>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              data-testid="open-feedback-btn"
              onClick={() => setFeedbackOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-emerald-700 transition-colors"
            >
              <MessageSquarePlus className="w-3 h-3" aria-hidden="true" />
              Feedback
            </button>
            <button
              type="button"
              onClick={() => setLegalOpen(true)}
              className="text-[11px] text-slate-500 hover:text-slate-800 transition-colors"
            >
              Datenschutz &amp; Impressum
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 w-64 max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900">TaktikPuls</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Menü schließen"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-3 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setTeamsModalOpen(true);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-left flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">{state.clubName}</div>
                  <div className="text-[10px] text-slate-500">
                    {ageGroupCfg.shortLabel} · {gameFormat} · {matchDuration}&apos; · Teams
                  </div>
                </div>
                <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Mobile Navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className="font-mono text-xs tabular-nums opacity-75">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-slate-200 space-y-2">
              {verifiedUser ? (
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {verifiedUser.displayName || 'Trainer'}
                    </div>
                    <div className="text-[11px] text-emerald-700">Live-Sync aktiv</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-md"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Abmelden
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleQuickSignIn();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  Mit Google anmelden
                </button>
              )}
              <PWAInstallButton />

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setBackupOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                Daten sichern / laden
              </button>
              <div className="flex items-center justify-between px-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setFeedbackOpen(true);
                  }}
                  className="text-[11px] font-medium text-slate-600"
                >
                  Feedback
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setLegalOpen(true);
                  }}
                  className="text-[11px] text-slate-500"
                >
                  Datenschutz &amp; Impressum
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Top Bar */}
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Navigation öffnen"
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-md shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0 flex-1">
              <span className="hidden md:inline font-medium text-slate-500 whitespace-nowrap">
                Nächstes Spiel:
              </span>
              <label htmlFor="active-opponent-select" className="sr-only">
                Aktiven Gegner wählen
              </label>
              <select
                id="active-opponent-select"
                value={state.activeOpponentId}
                onChange={(e) => {
                  setState((prev) => ({ ...prev, activeOpponentId: e.target.value }));
                  setLastDiff(null);
                }}
                className="text-xs sm:text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-2.5 sm:px-3 py-1.5 w-full max-w-[185px] sm:max-w-[240px] truncate focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {state.opponents.map((o) => (
                  <option key={o.id} value={o.id}>
                    vs. {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOptimizeLineup}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Optimale Elf berechnen</span>
              <span className="sm:hidden">Beste Elf</span>
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-3 sm:p-4 lg:p-5 pb-24 lg:pb-5 max-w-[1440px] w-full mx-auto space-y-4">
          {isOffline && (
            <div
              role="status"
              data-testid="offline-banner"
              className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg px-4 py-2.5 text-xs flex items-center gap-2.5"
            >
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                <strong>Offline-Modus aktiv:</strong> Änderungen werden lokal zwischengespeichert
                und automatisch synchronisiert, sobald wieder Netz besteht.
              </span>
            </div>
          )}

          {cloudError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-2.5 text-xs flex items-center justify-between gap-3"
            >
              <span>{cloudError}</span>
              <button
                type="button"
                onClick={() => setCloudError(null)}
                className="text-rose-700 font-semibold hover:underline shrink-0"
              >
                Schließen
              </button>
            </div>
          )}

          {verifiedUser && cloudEmptyWorkspace && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Willkommen in deinem Cloud-Bereich,{' '}
                  {verifiedUser.displayName?.split(' ')[0] || 'Trainer'}
                </h2>
                <p className="text-xs text-slate-600">
                  Dein Kader ist noch leer. Lade den Beispiel-Kader zum Ausprobieren, übernimm deine
                  lokalen Browser-Daten oder lege direkt unter „Kader“ dein eigenes Team an.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="welcome-generate-random-btn"
                  disabled={cloudBusy}
                  onClick={() => void handleGenerateRandomSquad()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap"
                >
                  {cloudBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  15 Zufalls-Spieler generieren
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void applyWorkspaceDataset(createInitialDemoState(), true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                  Beispiel-Kader in Cloud laden
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void applyWorkspaceDataset(loadAppState(), false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  Lokale Daten übernehmen
                </button>
              </div>
            </div>
          )}

          {activeNav === 'pitch' &&
            (() => {
              const dataMaturity = getDataMaturityStatus(filteredMatches.length);
              return (
                <div className="space-y-4">
                  {dataMaturity.tier !== 'empirical' && (
                    <div
                      data-testid="cold-start-banner"
                      className="bg-amber-50/80 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                    >
                      <div className="flex items-start gap-2.5 text-xs text-amber-950">
                        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5">
                          <div className="font-semibold">{dataMaturity.headline}</div>
                          <p className="text-amber-900/90 leading-relaxed">{dataMaturity.guidance}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {activePlayerCount >= 5 && (
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={() => void handleSimulateMatches()}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                            10 Zufalls-Spiele simulieren
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveNav('matches')}
                          className="inline-flex items-center justify-center px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          Spiel protokollieren
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Compact, Pitch-First Tactical Command Bar */}
                  <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-2xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {/* Left: Scannable Core KPIs + W/D/L Bar */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500">
                            {dataMaturity.tier === 'cold' ? 'xG*' : 'xG'}
                          </span>
                          <span
                            data-testid="kpi-xg"
                            className="text-lg font-bold font-mono tabular-nums text-emerald-700 leading-none"
                          >
                            {evaluation.expectedGoalsFor.toFixed(2).replace('.', ',')}
                          </span>
                          {lastDiff && lastDiff.deltaXG !== 0 && (
                            <span
                              className={`text-[11px] font-mono font-medium ${
                                lastDiff.deltaXG > 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {lastDiff.deltaXG > 0 ? '+' : ''}
                              {lastDiff.deltaXG.toFixed(2).replace('.', ',')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500">
                            {dataMaturity.tier === 'cold' ? 'xGA*' : 'xGA'}
                          </span>
                          <span
                            data-testid="kpi-xga"
                            className="text-lg font-bold font-mono tabular-nums text-slate-900 leading-none"
                          >
                            {evaluation.expectedGoalsAgainst.toFixed(2).replace('.', ',')}
                          </span>
                          {lastDiff && lastDiff.deltaXGA !== 0 && (
                            <span
                              className={`text-[11px] font-mono font-medium ${
                                lastDiff.deltaXGA < 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {lastDiff.deltaXGA > 0 ? '+' : ''}
                              {lastDiff.deltaXGA.toFixed(2).replace('.', ',')}
                            </span>
                          )}
                        </div>

                        <div className="hidden sm:block h-6 w-px bg-slate-200" aria-hidden="true" />

                        <div className="flex items-center gap-2.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 leading-none">
                              {evaluation.winProb}%
                            </span>
                            <span className="text-[11px] text-slate-500 font-medium">Sieg</span>
                          </div>
                          <div
                            className="hidden md:flex w-20 h-2 rounded-full overflow-hidden bg-slate-100"
                            title={`Sieg ${evaluation.winProb}% · Remis ${evaluation.drawProb}% · Niederlage ${evaluation.lossProb}%`}
                          >
                            <div
                              className="bg-emerald-600 transition-all"
                              style={{ width: `${evaluation.winProb}%` }}
                            />
                            <div
                              className="bg-amber-400 transition-all"
                              style={{ width: `${evaluation.drawProb}%` }}
                            />
                            <div
                              className="bg-rose-400 transition-all"
                              style={{ width: `${evaluation.lossProb}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 hidden lg:inline">
                            {evaluation.drawProb}% U · {evaluation.lossProb}% N
                          </span>
                        </div>

                        <div className="hidden sm:block h-6 w-px bg-slate-200" aria-hidden="true" />

                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-900 font-mono text-xs font-bold tabular-nums">
                            {evaluation.matchupFitScore}/100
                          </span>
                          <span className="text-[11px] text-slate-500 hidden xl:inline">
                            {evaluation.riskRewardProfile}
                          </span>
                        </div>
                      </div>

                      {/* Right: Formation Picker + Optional League Badge + Setup Toggle */}
                      <div className="flex items-center gap-2 ml-auto">
                        {activeLeagueBriefing.standing && (
                          <button
                            type="button"
                            onClick={() => setActiveNav('league')}
                            title="Liga-Quervergleich öffnen"
                            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap"
                          >
                            <Trophy className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                            <span>
                              Pl. {activeLeagueBriefing.standing.rank} · Elo{' '}
                              {activeLeagueBriefing.standing.eloRating}
                            </span>
                          </button>
                        )}

                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor="formation-select-top"
                            className="text-[11px] font-medium text-slate-500 hidden sm:inline"
                          >
                            System
                          </label>
                          <select
                            id="formation-select-top"
                            data-testid="formation-select"
                            value={state.activeFormation}
                            onChange={(e) => handleChangeFormation(e.target.value as FormationId)}
                            className="px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          >
                            {availableFormations.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowFormatSetup((v) => !v)}
                          aria-expanded={showFormatSetup}
                          title="Altersklasse, Format & Spielzeit anpassen"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                            showFormatSetup
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">
                            {ageGroupCfg.shortLabel} · {gameFormat}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Team Setup Row (hidden by default to keep pitch above the fold) */}
                    {showFormatSetup && (
                      <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor="age-group-select"
                              className="text-xs font-medium text-slate-500 whitespace-nowrap"
                            >
                              Altersklasse
                            </label>
                            <select
                              id="age-group-select"
                              data-testid="age-group-select"
                              value={ageGroup}
                              onChange={(e) => handleChangeAgeGroup(e.target.value as AgeGroup)}
                              className="text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            >
                              {AGE_GROUP_IDS.map((ag) => (
                                <option key={ag} value={ag}>
                                  {AGE_GROUPS[ag].label} ({AGE_GROUPS[ag].defaultFormat} ·{' '}
                                  {AGE_GROUPS[ag].defaultDuration}&apos;)
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                              Format
                            </span>
                            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                              {(['11v11', '9v9', '7v7'] as GameFormat[]).map((fmt) => (
                                <button
                                  key={fmt}
                                  type="button"
                                  data-testid={`format-btn-${fmt}`}
                                  onClick={() => handleChangeGameFormat(fmt)}
                                  aria-pressed={gameFormat === fmt}
                                  className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-md transition-colors whitespace-nowrap ${
                                    gameFormat === fmt
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {fmt}
                                </button>
                              ))}
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                              {matchDuration}&apos;
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {availableFormations.map((f) => (
                            <button
                              key={f}
                              type="button"
                              data-testid={`formation-btn-${f}`}
                              onClick={() => handleChangeFormation(f)}
                              aria-pressed={state.activeFormation === f}
                              className={`px-2 py-1 text-[11px] font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                                state.activeFormation === f
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Interactive Pitch + Contextual Inspector */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <div className="lg:col-span-7 xl:col-span-7 space-y-5">
                      <TacticalPitch
                        formation={state.activeFormation}
                        lineup={state.lineup}
                        players={state.players}
                        matches={filteredMatches}
                        splits={splits}
                        synergies={synergies}
                        baseline={baseline}
                        evaluation={evaluation}
                        opponent={activeOpponent}
                        selectedPlayerId={selectedPlayerId}
                        onSelectPlayer={(id) => setSelectedPlayerId(id)}
                        onAssignPlayerToSlot={handleAssignPlayerToSlot}
                        lastDiff={lastDiff}
                        canUndo={undoStack.length > 0}
                        onUndo={handleUndo}
                        onExportNeutralPng={handleExportNeutralPng}
                      />

                      <ProAnalyticsPanel
                        formation={state.activeFormation}
                        lineup={state.lineup}
                        players={state.players}
                        matches={filteredMatches}
                        splits={splits}
                        synergies={synergies}
                        baseline={baseline}
                        evaluation={evaluation}
                        opponent={activeOpponent}
                        matchDuration={matchDuration}
                        onAssignPlayerToSlot={handleAssignPlayerToSlot}
                        onSelectPlayer={(id) => setSelectedPlayerId(id)}
                      />
                    </div>

                    <div className="lg:col-span-5 xl:col-span-5 lg:sticky lg:top-6">
                      <PitchInspector
                        selectedPlayer={selectedPlayer}
                        formation={state.activeFormation}
                        ageGroup={ageGroup}
                        lineup={state.lineup}
                        evaluation={evaluation}
                        splits={splits}
                        baseline={baseline}
                        opponent={activeOpponent}
                        onUpdatePlayer={handleUpdatePlayer}
                        onUpdateOpponent={handleUpdateOpponent}
                        onAssignPlayerToSlot={handleAssignPlayerToSlot}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

          {activeNav === 'matchday' && (
            <MatchdayView
              key={`${state.activeFormation}-${effectiveActiveTeamId}`}
              clubName={state.clubName}
              formation={state.activeFormation}
              initialLineup={state.lineup}
              players={state.players}
              opponents={state.opponents}
              activeOpponent={activeOpponent}
              matchDuration={matchDuration}
              splits={splits}
              synergies={synergies}
              baseline={baseline}
              onSaveMatch={handleAddMatch}
              onGoToMatches={() => setActiveNav('matches')}
            />
          )}

          {activeNav === 'league' && (
            <LeagueView
              clubName={state.clubName}
              leagueName={state.leagueName}
              externalTeamUrl={state.externalTeamUrl}
              activeSeason={activeSeason}
              fixtures={state.leagueFixtures ?? []}
              matches={state.matches}
              opponents={state.opponents}
              activeOpponentId={state.activeOpponentId}
              onUpdateLeagueMeta={handleUpdateLeagueMeta}
              onReplaceFixtures={handleReplaceFixtures}
              onEnsureOpponentsFromNames={handleEnsureOpponentsFromNames}
              onPrepareOpponentTactics={handlePrepareOpponentTactics}
            />
          )}

          {activeNav === 'strategy' && (
            <StrategyReportView
              report={strategyReport}
              matchCount={filteredMatches.length}
              onGoToMatches={() => setActiveNav('matches')}
              onExportNeutralPng={handleExportNeutralPng}
            />
          )}

          {activeNav === 'squad' && (
            <SquadView
              players={state.players}
              splits={splits}
              baseline={baseline}
              onAddPlayers={handleAddPlayers}
              onUpdatePlayer={handleUpdatePlayer}
              onDeletePlayer={handleDeletePlayer}
              onGenerateRandomSquad={handleGenerateRandomSquad}
              isGeneratingSquad={cloudBusy}
              onGoToPitch={() => setActiveNav('pitch')}
            />
          )}

          {activeNav === 'matches' && (
            <MatchesView
              players={state.players}
              matches={filteredMatches}
              allMatchesCount={state.matches.length}
              activeFormation={state.activeFormation}
              activeLineup={state.lineup}
              matchDuration={matchDuration}
              activeSeason={activeSeason}
              availableSeasons={availableSeasons}
              recencyWeighting={recencyWeighting}
              onChangeSeason={(nextSeason) =>
                setState((prev) => ({ ...prev, activeSeason: nextSeason }))
              }
              onToggleRecencyWeighting={(enabled) =>
                setState((prev) => ({ ...prev, recencyWeighting: enabled }))
              }
              splits={splits}
              synergies={synergies}
              baseline={baseline}
              onAddMatch={handleAddMatch}
              onDeleteMatch={handleDeleteMatch}
              onSimulateMatches={() => void handleSimulateMatches()}
              isSimulatingMatches={cloudBusy}
            />
          )}

          {activeNav === 'opponents' && (
            <OpponentsView
              opponents={state.opponents}
              activeOpponentId={state.activeOpponentId}
              ageGroup={ageGroup}
              onSelectActiveOpponent={(id) => {
                setState((prev) => ({ ...prev, activeOpponentId: id }));
                setLastDiff(null);
              }}
              onUpdateOpponent={handleUpdateOpponent}
              onAddOpponent={handleAddOpponent}
              onDeleteOpponent={handleDeleteOpponent}
              onLoadResearchedOpponents={() => void handleLoadResearchedOpponents()}
              availableResearchedCount={getMissingResearchedOpponents(state.opponents).length}
              isLoadingResearched={cloudBusy}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< 1024px) — fast one-hand sideline access */}
      <nav
        aria-label="Mobile Schnellnavigation"
        data-testid="mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 no-print"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid grid-cols-5 h-15">
          {(
            [
              { id: 'pitch' as const, label: 'Taktik', icon: Target },
              { id: 'matchday' as const, label: 'Live', icon: Radio },
              { id: 'squad' as const, label: 'Kader', icon: Users },
              { id: 'matches' as const, label: 'Spiele', icon: ClipboardList },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`bottom-nav-${item.id}`}
                onClick={() => setActiveNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.25]' : ''}`} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            data-testid="bottom-nav-more"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Mehr Bereiche und Einstellungen öffnen"
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              activeNav === 'strategy' || activeNav === 'opponents' || activeNav === 'league'
                ? 'text-emerald-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
            <span>Mehr</span>
            {(activeNav === 'strategy' || activeNav === 'opponents' || activeNav === 'league') && (
              <span
                className="absolute top-2 right-[30%] w-1.5 h-1.5 rounded-full bg-emerald-600"
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </nav>

      {/* Multi-Team & Co-Trainer Modal */}
      <TeamManagementModal
        isOpen={teamsModalOpen}
        onClose={() => setTeamsModalOpen(false)}
        user={verifiedUser}
        teams={displayedTeams}
        activeTeamId={effectiveActiveTeamId}
        activeLeagueName={state.leagueName}
        activeExternalTeamUrl={state.externalTeamUrl}
        onSelectTeam={(id) => void handleSelectTeam(id)}
        onLinkActiveTeam={handleLinkActiveTeam}
        onCreateLocalTeam={handleCreateLocalTeam}
        onCloudTeamCreatedOrJoined={handleCloudTeamCreatedOrJoined}
      />

      {/* Feedback & Bug Report Modal */}
      <FeedbackModal
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        userId={verifiedUser?.uid ?? null}
        activePage={activeNav}
      />

      {/* Backup, Export & DSGVO Account Deletion Modal */}
      <DataBackupModal
        isOpen={backupOpen}
        onClose={() => setBackupOpen(false)}
        state={state}
        isCloudSynced={Boolean(verifiedUser)}
        onImportState={(imported) => {
          void applyWorkspaceDataset(imported, false);
        }}
        onResetDemo={() => {
          void applyWorkspaceDataset(createInitialDemoState(), true);
        }}
        onDeleteAccount={verifiedUser ? handleDeleteAccount : undefined}
      />

      {/* DSGVO Privacy, AI Transparency & Editable Impressum Modal */}
      <LegalPrivacyModal isOpen={legalOpen} onClose={() => setLegalOpen(false)} />
    </div>
  );
}
