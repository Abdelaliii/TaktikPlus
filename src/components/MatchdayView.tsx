import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  FieldZone,
  FormationId,
  GoalEvent,
  LineupMap,
  MatchDuration,
  MatchRecord,
  MatchStint,
  OpponentProfile,
  OpponentStrength,
  OpponentStyle,
  Player,
  PositionCode,
  PositionSplitStat,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import { FORMATIONS } from '../engine/formations';
import { evaluateLineup } from '../engine/matchupEngine';
import { generateSubstitutionScenarios } from '../engine/strategyGenerator';
import { deriveSeasonFromDate } from '../engine/statsEngine';

interface MatchdayViewProps {
  clubName: string;
  formation: FormationId;
  initialLineup: LineupMap;
  players: Player[];
  opponents: OpponentProfile[];
  activeOpponent: OpponentProfile;
  matchDuration: MatchDuration;
  splits: Map<string, PositionSplitStat>;
  synergies: SynergyPair[];
  baseline: TeamBaseline;
  onSaveMatch: (record: MatchRecord) => void;
  onGoToMatches: () => void;
}

interface LiveStint {
  id: string;
  slotId: string;
  playerId: string;
  position: PositionCode;
  minuteStart: number;
  minuteEnd: number | null; // null = currently on pitch
}

interface LiveSubLog {
  id: string;
  minute: number;
  outPlayerId: string;
  inPlayerId: string;
  slotId: string;
  position: PositionCode;
}

function initStintsFromLineup(formation: FormationId, lineup: LineupMap): LiveStint[] {
  const slots = FORMATIONS[formation].slots;
  const list: LiveStint[] = [];
  for (const s of slots) {
    const pid = lineup[s.slotId];
    if (pid) {
      list.push({
        id: `st_${s.slotId}_${pid}_0`,
        slotId: s.slotId,
        playerId: pid,
        position: s.position,
        minuteStart: 0,
        minuteEnd: null,
      });
    }
  }
  return list;
}

export function MatchdayView({
  clubName,
  formation,
  initialLineup,
  players,
  opponents,
  activeOpponent,
  matchDuration,
  splits,
  synergies,
  baseline,
  onSaveMatch,
  onGoToMatches,
}: MatchdayViewProps) {
  const [selectedOpponentId, setSelectedOpponentId] = useState(activeOpponent.id);
  const [opponentStrength, setOpponentStrength] = useState<OpponentStrength>('mittel');
  const [opponentStyle, setOpponentStyle] = useState<OpponentStyle>('Kompakt');
  const [matchNotes, setMatchNotes] = useState('');

  // Live clock state (seconds elapsed -> displayed minute)
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [running, setRunning] = useState(false);

  // Live lineup, stints, subs, goals
  const [liveLineup, setLiveLineup] = useState<LineupMap>(() => ({ ...initialLineup }));
  const [stints, setStints] = useState<LiveStint[]>(() =>
    initStintsFromLineup(formation, initialLineup)
  );
  const [subLogs, setSubLogs] = useState<LiveSubLog[]>([]);
  const [goalEvents, setGoalEvents] = useState<GoalEvent[]>([]);
  const [selectedOutSlotId, setSelectedOutSlotId] = useState<string | null>(null);

  // Quick goal composer options
  const [goalZone, setGoalZone] = useState<FieldZone | 'standard'>('center');
  const [scorerId, setScorerId] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (next >= matchDuration * 60) {
          setRunning(false);
          return matchDuration * 60;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, matchDuration]);

  const currentMinute = Math.min(matchDuration, Math.floor(elapsedSeconds / 60));
  const currentSecRemainder = elapsedSeconds % 60;

  const opponent = useMemo(
    () => opponents.find((o) => o.id === selectedOpponentId) ?? activeOpponent,
    [opponents, selectedOpponentId, activeOpponent]
  );

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const formationSlots = FORMATIONS[formation].slots;

  const onPitchIds = useMemo(
    () => new Set(Object.values(liveLineup).filter(Boolean)),
    [liveLineup]
  );

  const benchPlayers = useMemo(
    () =>
      players
        .filter((p) => !p.archived && p.status !== 'fehlt' && !onPitchIds.has(p.id))
        .sort((a, b) => a.number - b.number),
    [players, onPitchIds]
  );

  const liveGoalsFor = useMemo(
    () => goalEvents.filter((g) => g.type === 'for').length,
    [goalEvents]
  );
  const liveGoalsAgainst = useMemo(
    () => goalEvents.filter((g) => g.type === 'against').length,
    [goalEvents]
  );

  // Live tactical evaluation & score-aware substitution recommendations
  const liveEvaluation = useMemo(
    () => evaluateLineup(formation, liveLineup, players, splits, synergies, baseline, opponent),
    [formation, liveLineup, players, splits, synergies, baseline, opponent]
  );

  const prioritizedSubs = useMemo(() => {
    const allSubs = generateSubstitutionScenarios(
      formation,
      liveLineup,
      liveEvaluation,
      players,
      splits,
      synergies,
      baseline,
      opponent
    );
    const scoreDiff = liveGoalsFor - liveGoalsAgainst;
    return [...allSubs].sort((a, b) => {
      const scoreTrigger = (trigger: string) => {
        if (scoreDiff < 0 && trigger.toLowerCase().includes('rückstand')) return 3;
        if (scoreDiff > 0 && trigger.toLowerCase().includes('führung')) return 3;
        if (scoreDiff === 0 && trigger.toLowerCase().includes('belastung')) return 2;
        return 1;
      };
      return scoreTrigger(b.trigger) - scoreTrigger(a.trigger);
    });
  }, [
    formation,
    liveLineup,
    liveEvaluation,
    players,
    splits,
    synergies,
    baseline,
    opponent,
    liveGoalsFor,
    liveGoalsAgainst,
  ]);

  const advanceMinutes = (deltaMin: number) => {
    setElapsedSeconds((prev) =>
      Math.max(0, Math.min(matchDuration * 60, prev + deltaMin * 60))
    );
  };

  const handleJumpHalftime = () => {
    setRunning(false);
    setElapsedSeconds(Math.round(matchDuration / 2) * 60);
  };

  const handleResetMatchday = () => {
    setRunning(false);
    setElapsedSeconds(0);
    setLiveLineup({ ...initialLineup });
    setStints(initStintsFromLineup(formation, initialLineup));
    setSubLogs([]);
    setGoalEvents([]);
    setSelectedOutSlotId(null);
    setSavedNotice(null);
  };

  const handleRecordGoal = (type: 'for' | 'against') => {
    const minute = Math.max(1, Math.min(matchDuration, currentMinute || 1));
    const ev: GoalEvent = {
      minute,
      type,
      zone: goalZone,
      scorerId: type === 'for' && scorerId ? scorerId : undefined,
    };
    setGoalEvents((prev) => [...prev, ev].sort((a, b) => a.minute - b.minute));
    if (type === 'for') setScorerId('');
    setSavedNotice(null);
  };

  const executeLiveSubstitution = (slotId: string, inPlayerId: string) => {
    const slot = formationSlots.find((s) => s.slotId === slotId);
    const outPlayerId = liveLineup[slotId];
    if (!slot || !outPlayerId || outPlayerId === inPlayerId) return;

    const minute = Math.max(1, Math.min(matchDuration - 1, currentMinute || 1));

    setStints((prev) => {
      const updated = prev.map((st) =>
        st.slotId === slotId && st.playerId === outPlayerId && st.minuteEnd === null
          ? { ...st, minuteEnd: Math.max(st.minuteStart + 1, minute) }
          : st
      );
      updated.push({
        id: `st_${slotId}_${inPlayerId}_${Date.now()}`,
        slotId,
        playerId: inPlayerId,
        position: slot.position,
        minuteStart: minute,
        minuteEnd: null,
      });
      return updated;
    });

    setLiveLineup((prev) => ({ ...prev, [slotId]: inPlayerId }));
    setSubLogs((prev) => [
      ...prev,
      {
        id: `lsub_${Date.now()}`,
        minute,
        outPlayerId,
        inPlayerId,
        slotId,
        position: slot.position,
      },
    ]);
    setSelectedOutSlotId(null);
    setSavedNotice(null);
  };

  const handleSaveAsMatchRecord = () => {
    const today = new Date().toISOString().slice(0, 10);
    const finalStints: MatchStint[] = stints
      .map((st) => ({
        playerId: st.playerId,
        position: st.position,
        minuteStart: st.minuteStart,
        minuteEnd: st.minuteEnd ?? matchDuration,
      }))
      .filter((st) => st.minuteEnd > st.minuteStart);

    const record: MatchRecord = {
      id: `m_${Date.now()}`,
      date: today,
      season: deriveSeasonFromDate(today),
      durationMinutes: matchDuration,
      opponentName: opponent.name,
      opponentStrength,
      opponentStyle,
      goalsFor: liveGoalsFor,
      goalsAgainst: liveGoalsAgainst,
      stints: finalStints,
      goalEvents,
      notes: matchNotes.trim() || `Live-Spieltag (${formation}, ${matchDuration} Min.)`,
    };

    setRunning(false);
    onSaveMatch(record);
    setSavedNotice(
      `Spiel gegen ${opponent.name} (${liveGoalsFor}:${liveGoalsAgainst}) wurde gespeichert und in alle Empirie-Statistiken eingerechnet.`
    );
  };

  const scoreContextLabel =
    liveGoalsFor < liveGoalsAgainst
      ? 'Rückstand – Offensiv-Impulse priorisiert'
      : liveGoalsFor > liveGoalsAgainst
        ? 'Führung – Defensiv-Absicherung priorisiert'
        : 'Unentschieden – Frische & Spielkontrolle';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Live-Spieltags- &amp; Wechsel-Assistent
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Tore und Wechsel direkt am Spielfeldrand per 1-Klick erfassen – beim Abpfiff automatisch
            als komplettes Spielprotokoll speichern.
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetMatchday}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Spieltag zurücksetzen
        </button>
      </div>

      {savedNotice && (
        <div
          data-testid="matchday-saved-banner"
          className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950"
        >
          <div className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{savedNotice}</span>
          </div>
          <button
            type="button"
            onClick={onGoToMatches}
            className="px-3 py-1.5 font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-md whitespace-nowrap"
          >
            Zu den Spielen →
          </button>
        </div>
      )}

      {/* Live Scoreboard & Match Clock */}
      <section className="bg-slate-950 text-white rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Teams & Live Score */}
          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
            <div className="text-sm sm:text-base font-bold text-white">{clubName}</div>
            <div
              data-testid="matchday-scoreline"
              className="font-mono text-3xl sm:text-4xl font-bold tabular-nums tracking-tight px-4 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-emerald-400"
            >
              {liveGoalsFor} : {liveGoalsAgainst}
            </div>
            <div>
              <label htmlFor="md-opp-select" className="sr-only">
                Gegner auswählen
              </label>
              <select
                id="md-opp-select"
                value={selectedOpponentId}
                onChange={(e) => setSelectedOpponentId(e.target.value)}
                className="text-sm font-semibold bg-slate-900 text-white border border-slate-700 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {opponents.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Clock Display & Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              data-testid="matchday-clock"
              className="font-mono text-2xl font-bold tabular-nums px-3 py-1 rounded-lg bg-slate-900 border border-slate-800 min-w-[92px] text-center"
            >
              {String(currentMinute).padStart(2, '0')}:{String(currentSecRemainder).padStart(2, '0')}
              <span className="text-xs text-slate-400 ml-1">/{matchDuration}&apos;</span>
            </div>

            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              data-testid="matchday-clock-toggle"
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                running
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {running ? (
                <>
                  <Pause className="w-3.5 h-3.5" /> Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" /> {elapsedSeconds > 0 ? 'Weiter' : 'Anpfiff'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => advanceMinutes(5)}
              data-testid="matchday-plus5-btn"
              className="px-2.5 py-2 text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors"
            >
              +5&apos;
            </button>
            <button
              type="button"
              onClick={handleJumpHalftime}
              className="px-2.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Halbzeit ({Math.round(matchDuration / 2)}&apos;)
            </button>
          </div>
        </div>

        {/* 1-Tap Goal Bar */}
        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Torschütze (optional)"
              value={scorerId}
              onChange={(e) => setScorerId(e.target.value)}
              className="text-xs bg-slate-900 text-slate-200 border border-slate-700 rounded-md px-2.5 py-1.5"
            >
              <option value="">Torschütze (optional)</option>
              {formationSlots.map((s) => {
                const pid = liveLineup[s.slotId];
                const p = pid ? playerMap.get(pid) : null;
                return p ? (
                  <option key={p.id} value={p.id}>
                    #{p.number} {p.name} ({s.label})
                  </option>
                ) : null;
              })}
            </select>

            <select
              aria-label="Torzone"
              value={goalZone}
              onChange={(e) => setGoalZone(e.target.value as FieldZone | 'standard')}
              className="text-xs bg-slate-900 text-slate-200 border border-slate-700 rounded-md px-2.5 py-1.5"
            >
              <option value="left">Zone: Links</option>
              <option value="center">Zone: Zentrum</option>
              <option value="right">Zone: Rechts</option>
              <option value="standard">Zone: Standard</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRecordGoal('for')}
              data-testid="matchday-goal-for-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tor für uns ({Math.max(1, currentMinute)}&apos;)
            </button>
            <button
              type="button"
              onClick={() => handleRecordGoal('against')}
              data-testid="matchday-goal-against-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Gegentor ({Math.max(1, currentMinute)}&apos;)
            </button>
          </div>
        </div>
      </section>

      {/* Main Two-Column Sideline Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Active Pitch XI & 1-Tap Bench Swapper */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Aktuell auf dem Platz ({formation})
              </h2>
              <span className="text-xs text-slate-500">
                {selectedOutSlotId
                  ? 'Jetzt unten einen Bankspieler für den Wechsel antippen'
                  : 'Spieler antippen zum Auswechseln'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {formationSlots.map((slot) => {
                const pid = liveLineup[slot.slotId];
                const player = pid ? playerMap.get(pid) : null;
                const isSelectedOut = selectedOutSlotId === slot.slotId;
                const openStint = stints.find(
                  (st) => st.slotId === slot.slotId && st.minuteEnd === null
                );
                const playedMin = openStint
                  ? Math.max(0, currentMinute - openStint.minuteStart)
                  : currentMinute;

                return (
                  <button
                    key={slot.slotId}
                    type="button"
                    data-testid={`matchday-slot-${slot.slotId}`}
                    onClick={() =>
                      setSelectedOutSlotId((prev) => (prev === slot.slotId ? null : slot.slotId))
                    }
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
                      isSelectedOut
                        ? 'border-emerald-700 bg-emerald-50 ring-1 ring-emerald-600'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 text-center font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                        {slot.label}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {player ? `#${player.number} ${player.name}` : 'Unbesetzt'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {playedMin}&apos; auf dem Platz
                        </div>
                      </div>
                    </div>
                    {isSelectedOut && (
                      <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                        Raus →
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bench 1-Tap Sub Selector */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Auswechselbank ({benchPlayers.length} verfügbar)
              </h2>
              {selectedOutSlotId && (
                <button
                  type="button"
                  onClick={() => setSelectedOutSlotId(null)}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  Auswahl aufheben
                </button>
              )}
            </div>

            {benchPlayers.length === 0 ? (
              <p className="text-xs text-slate-500">Keine weiteren fitten Bankspieler verfügbar.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {benchPlayers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`matchday-bench-${p.id}`}
                    disabled={!selectedOutSlotId}
                    onClick={() => {
                      if (selectedOutSlotId) {
                        executeLiveSubstitution(selectedOutSlotId, p.id);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
                      selectedOutSlotId
                        ? 'border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50 cursor-pointer'
                        : 'border-slate-200 bg-slate-50/60 opacity-75 cursor-not-allowed'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        #{p.number} {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {p.primaryPositions.join(' / ')}
                        {p.status === 'angeschlagen' ? ' · angeschlagen' : ''}
                      </div>
                    </div>
                    {selectedOutSlotId && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                        <ArrowLeftRight className="w-3 h-3" /> Rein
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Score-Aware Live Recommendations + Timeline + Finalize */}
        <div className="lg:col-span-5 space-y-4">
          {/* Live Tactical Sub Recommendations */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  Live-Wechselempfehlungen
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{scoreContextLabel}</p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0">
                xG {liveEvaluation.expectedGoalsFor.toFixed(1).replace('.', ',')} :{' '}
                {liveEvaluation.expectedGoalsAgainst.toFixed(1).replace('.', ',')}
              </span>
            </div>

            {prioritizedSubs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Keine datengestützten Wechsel-Szenarien verfügbar.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {prioritizedSubs.map((sub, idx) => {
                  const targetSlot = formationSlots.find(
                    (s) => liveLineup[s.slotId] === sub.playerOutId
                  );
                  return (
                    <div key={`${sub.playerInId}-${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-emerald-700">
                          {sub.trigger}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-600">
                          {sub.deltaXG >= 0 ? '+' : ''}
                          {sub.deltaXG.toFixed(2).replace('.', ',')} xG ·{' '}
                          {sub.deltaXGA >= 0 ? '+' : ''}
                          {sub.deltaXGA.toFixed(2).replace('.', ',')} xGA
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-900">
                        {sub.playerInName} für {sub.playerOutName} ({sub.targetPosition})
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{sub.rationale}</p>
                      {targetSlot && (
                        <button
                          type="button"
                          onClick={() => executeLiveSubstitution(targetSlot.slotId, sub.playerInId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          Wechsel jetzt ({Math.max(1, currentMinute)}&apos;) ausführen
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Timeline (Goals & Subs) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Spielverlauf ({goalEvents.length} Tore · {subLogs.length} Wechsel)
            </h2>

            {goalEvents.length === 0 && subLogs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Noch keine Ereignisse erfasst. Nutze oben die Tor-Buttons oder wähle einen Spieler
                zum Auswechseln.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {goalEvents.map((g, idx) => (
                  <li key={`g-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums">
                      <strong>{g.minute}&apos;</strong>{' '}
                      <span className={g.type === 'for' ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                        {g.type === 'for' ? 'Tor für uns' : 'Gegentor'}
                      </span>
                      {g.scorerId ? ` (${playerMap.get(g.scorerId)?.name.split(' ').pop()})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGoalEvents((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Tor entfernen"
                      className="text-slate-400 hover:text-rose-600 p-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
                {subLogs.map((s) => (
                  <li key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-slate-700">
                      <strong>{s.minute}&apos;</strong> Wechsel ({s.position}):{' '}
                      {playerMap.get(s.outPlayerId)?.name.split(' ').pop()} →{' '}
                      <strong>{playerMap.get(s.inPlayerId)?.name.split(' ').pop()}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Finalize & Save Match Record */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Flag className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              Abpfiff &amp; Protokoll sichern
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Gegnerstärke"
                value={opponentStrength}
                onChange={(e) => setOpponentStrength(e.target.value as OpponentStrength)}
                className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
              >
                <option value="schwach">Gegner: Schwach</option>
                <option value="mittel">Gegner: Mittel</option>
                <option value="stark">Gegner: Stark</option>
              </select>
              <select
                aria-label="Spieltyp"
                value={opponentStyle}
                onChange={(e) => setOpponentStyle(e.target.value as OpponentStyle)}
                className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
              >
                <option value="Kompakt">Typ: Kompakt</option>
                <option value="Pressing">Typ: Pressing</option>
                <option value="Ballbesitz">Typ: Ballbesitz</option>
                <option value="Konter">Typ: Konter</option>
              </select>
            </div>
            <input
              type="text"
              value={matchNotes}
              onChange={(e) => setMatchNotes(e.target.value)}
              placeholder="Kurze Trainer-Notiz zum Spiel (optional)..."
              className="w-full text-xs border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              onClick={handleSaveAsMatchRecord}
              data-testid="matchday-save-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              <Save className="w-4 h-4" />
              Abpfiff → als Spielprotokoll speichern ({liveGoalsFor}:{liveGoalsAgainst})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
