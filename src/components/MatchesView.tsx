import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  ChevronDown,
  ChevronUp,
  Dices,
  Loader2,
  Lock,
  Mic,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  FieldZone,
  FormationId,
  GoalEvent,
  LineupMap,
  MatchDuration,
  MatchRecord,
  MatchStint,
  OpponentStrength,
  OpponentStyle,
  Player,
  PositionCode,
  PositionSplitStat,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import { auth } from '../firebase';
import { ALL_POSITIONS, FORMATIONS } from '../engine/formations';
import { deriveSeasonFromDate } from '../engine/statsEngine';
import { NormalizedAiMatchDraft } from '../engine/matchAiParser';
import { ConfidenceIndicator } from './ConfidenceIndicator';

interface MatchesViewProps {
  players: Player[];
  matches: MatchRecord[];
  allMatchesCount: number;
  activeFormation: FormationId;
  activeLineup: LineupMap;
  matchDuration: MatchDuration;
  activeSeason: string;
  availableSeasons: string[];
  recencyWeighting: boolean;
  onChangeSeason: (season: string) => void;
  onToggleRecencyWeighting: (enabled: boolean) => void;
  splits: Map<string, PositionSplitStat>;
  synergies: SynergyPair[];
  baseline: TeamBaseline;
  onAddMatch: (match: MatchRecord) => void;
  onDeleteMatch: (matchId: string) => void;
  onSimulateMatches?: () => void;
  isSimulatingMatches?: boolean;
}

interface SubDraft {
  id: string;
  minute: number;
  outPlayerId: string;
  inPlayerId: string;
  position: PositionCode;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result ?? '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Audio konnte nicht kodiert werden.'));
        return;
      }
      resolve(dataUrl.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Audio konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

export function MatchesView({
  players,
  matches,
  allMatchesCount,
  activeFormation,
  activeLineup,
  matchDuration,
  activeSeason,
  availableSeasons,
  recencyWeighting,
  onChangeSeason,
  onToggleRecencyWeighting,
  splits,
  synergies,
  baseline,
  onAddMatch,
  onDeleteMatch,
  onSimulateMatches,
  isSimulatingMatches = false,
}: MatchesViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const canSimulateMatches = useMemo(
    () => players.filter((p) => !p.archived).length >= 5,
    [players]
  );

  // Match logger form state
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [season, setSeason] = useState(() => deriveSeasonFromDate(new Date().toISOString().slice(0, 10)));
  const [durationMinutes, setDurationMinutes] = useState<MatchDuration>(matchDuration);
  const [opponentName, setOpponentName] = useState('');
  const [opponentStrength, setOpponentStrength] = useState<OpponentStrength>('mittel');
  const [opponentStyle, setOpponentStyle] = useState<OpponentStyle>('Kompakt');
  const [notes, setNotes] = useState('');
  const [starterRows, setStarterRows] = useState<Array<{ playerId: string; position: PositionCode }>>(() => {
    const slots = FORMATIONS[activeFormation].slots;
    return slots
      .map((s) => ({ playerId: activeLineup[s.slotId] ?? '', position: s.position }))
      .filter((r) => Boolean(r.playerId));
  });
  const [subs, setSubs] = useState<SubDraft[]>([]);
  const [goalEvents, setGoalEvents] = useState<GoalEvent[]>([]);

  // Temp inputs for adding a sub / goal
  const [newSubMin, setNewSubMin] = useState(Math.round(matchDuration * 0.72));
  const [newSubOut, setNewSubOut] = useState('');
  const [newSubIn, setNewSubIn] = useState('');
  const [newSubPos, setNewSubPos] = useState<PositionCode>('LA');

  const [newGoalMin, setNewGoalMin] = useState(Math.round(matchDuration * 0.38));
  const [newGoalType, setNewGoalType] = useState<'for' | 'against'>('for');
  const [newGoalZone, setNewGoalZone] = useState<FieldZone | 'standard'>('left');
  const [formError, setFormError] = useState<string | null>(null);

  // AI Match Protocol Voice/Text state
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [aiText, setAiText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDurationMinutes(matchDuration);
  }, [matchDuration]);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setAuthUser(u));
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const baseDur = baseline.matchDuration ?? 90;

  const handleLoadActiveLineup = () => {
    const slots = FORMATIONS[activeFormation].slots;
    const rows = slots
      .map((s) => ({ playerId: activeLineup[s.slotId] ?? '', position: s.position }))
      .filter((r) => Boolean(r.playerId));
    setStarterRows(rows);
  };

  const submitAiMatchParse = async (payload: {
    text?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setAiError('Bitte melde dich an, um Spielprotokolle per KI-Sprachnotiz oder Text auszufüllen.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setAiSummary(null);

    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/ai/parse-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...payload,
          durationMinutes,
          players: players.map((p) => ({
            id: p.id,
            name: p.name,
            number: p.number,
            primaryPositions: p.primaryPositions,
          })),
        }),
      });
      const data = (await resp.json()) as NormalizedAiMatchDraft & { error?: string };
      if (!resp.ok) {
        setAiError(data.error || 'KI-Spielauswertung fehlgeschlagen.');
        return;
      }

      if (data.opponentName) setOpponentName(data.opponentName);
      if (data.opponentStrength) setOpponentStrength(data.opponentStrength);
      if (data.opponentStyle) setOpponentStyle(data.opponentStyle);
      if (data.notes) setNotes(data.notes);
      if (data.goalEvents && data.goalEvents.length > 0) {
        setGoalEvents(data.goalEvents);
      }
      if (data.substitutions && data.substitutions.length > 0) {
        setSubs(
          data.substitutions.map((s, idx) => ({
            id: `aisub_${Date.now()}_${idx}`,
            minute: s.minute,
            outPlayerId: s.playerOutId,
            inPlayerId: s.playerInId,
            position: s.position,
          }))
        );
      }

      setAiSummary(data.summary);
      if (!payload.audioBase64) setAiText('');
    } catch {
      setAiError('Verbindung zum KI-Dienst fehlgeschlagen.');
    } finally {
      setAiLoading(false);
    }
  };

  const startRecording = async () => {
    setAiError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setAiError('Mikrofon wird in diesem Browser nicht unterstützt. Bitte Audiodatei hochladen.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime =
        mimes.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
        '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsRecording(false);
        setRecordingSec(0);
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 200) {
          setAiError('Aufnahme war zu kurz.');
          return;
        }
        try {
          const base64 = await blobToBase64(blob);
          await submitAiMatchParse({
            text: aiText.trim() || undefined,
            audioBase64: base64,
            audioMimeType: mime,
          });
        } catch {
          setAiError('Sprachaufnahme konnte nicht verarbeitet werden.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    } catch {
      setAiError('Kein Mikrofonzugriff möglich. Bitte Berechtigung prüfen.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setAiError('Audiodatei ist zu groß (maximal 8 MB).');
      return;
    }
    try {
      const base64 = await blobToBase64(file);
      await submitAiMatchParse({
        text: aiText.trim() || undefined,
        audioBase64: base64,
        audioMimeType: file.type || 'audio/mp3',
      });
    } catch {
      setAiError('Audiodatei konnte nicht gelesen werden.');
    }
  };

  const handleAddSub = () => {
    if (!newSubOut || !newSubIn) return;
    const clampedMin = Math.max(1, Math.min(durationMinutes - 1, Number(newSubMin) || 65));
    setSubs((prev) => [
      ...prev,
      {
        id: `sub_${Date.now()}`,
        minute: clampedMin,
        outPlayerId: newSubOut,
        inPlayerId: newSubIn,
        position: newSubPos,
      },
    ]);
    setNewSubOut('');
    setNewSubIn('');
  };

  const handleAddGoal = () => {
    const clampedMin = Math.max(1, Math.min(durationMinutes, Number(newGoalMin) || 45));
    setGoalEvents((prev) =>
      [...prev, { minute: clampedMin, type: newGoalType, zone: newGoalZone }].sort(
        (a, b) => a.minute - b.minute
      )
    );
  };

  const handleSaveMatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!opponentName.trim()) {
      setFormError('Bitte den Namen des Gegners eingeben.');
      return;
    }
    if (starterRows.length < 5) {
      setFormError('Bitte mindestens 5 Startspieler eintragen (oder aktuelle Startelf übernehmen).');
      return;
    }

    const stints: MatchStint[] = [];
    for (const row of starterRows) {
      const subOut = subs
        .filter((s) => s.outPlayerId === row.playerId)
        .sort((a, b) => a.minute - b.minute)[0];
      stints.push({
        playerId: row.playerId,
        position: row.position,
        minuteStart: 0,
        minuteEnd: subOut ? Math.min(durationMinutes, subOut.minute) : durationMinutes,
      });
    }

    for (const sub of subs) {
      stints.push({
        playerId: sub.inPlayerId,
        position: sub.position,
        minuteStart: Math.min(durationMinutes - 1, sub.minute),
        minuteEnd: durationMinutes,
      });
    }

    const goalsFor = goalEvents.filter((g) => g.type === 'for').length;
    const goalsAgainst = goalEvents.filter((g) => g.type === 'against').length;

    const record: MatchRecord = {
      id: `m_${Date.now()}`,
      date,
      season: season.trim() || deriveSeasonFromDate(date),
      durationMinutes,
      opponentName: opponentName.trim(),
      opponentStrength,
      opponentStyle,
      goalsFor,
      goalsAgainst,
      stints,
      goalEvents,
      notes: notes.trim() || undefined,
    };

    onAddMatch(record);
    setOpponentName('');
    setNotes('');
    setSubs([]);
    setGoalEvents([]);
    setAiSummary(null);
    setFormError(null);
    setShowForm(false);
  };

  const topSplits = useMemo(() => {
    return Array.from(splits.values())
      .filter((s) => s.minutes >= Math.min(90, baseDur))
      .sort((a, b) => Math.abs(b.offImpact + b.defImpact) - Math.abs(a.offImpact + a.defImpact))
      .slice(0, 10);
  }, [splits, baseDur]);

  return (
    <div className="space-y-6">
      {/* Header + Season & Form Curve Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Spiele &amp; Empirische Splits
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {baseline.totalMatches} gewertete Spiele
            {allMatchesCount !== matches.length ? ` (von ${allMatchesCount} gesamt)` : ''} ·
            Team-Schnitt{' '}
            <span className="font-mono tabular-nums font-medium text-slate-800">
              {baseline.goalsForPer90.toFixed(2).replace('.', ',')} Tore
            </span>{' '}
            /{' '}
            <span className="font-mono tabular-nums font-medium text-slate-800">
              {baseline.goalsAgainstPer90.toFixed(2).replace('.', ',')} Gegentore
            </span>{' '}
            pro {baseDur} Min.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Season Filter */}
          <label htmlFor="season-filter-select" className="sr-only">
            Saison filtern
          </label>
          <select
            id="season-filter-select"
            data-testid="season-filter-select"
            value={activeSeason}
            onChange={(e) => onChangeSeason(e.target.value)}
            className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <option value="alle">Alle Saisons</option>
            {availableSeasons.map((s) => (
              <option key={s} value={s}>
                Saison {s}
              </option>
            ))}
          </select>

          {/* Recency / Form Curve Weighting Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={recencyWeighting}
            data-testid="recency-weighting-toggle"
            onClick={() => onToggleRecencyWeighting(!recencyWeighting)}
            title="Jüngere Spiele fließen exponentiell stärker in Positions-Splits und Baseline ein"
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              recencyWeighting
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            Formkurve: {recencyWeighting ? 'Aktiv' : 'Aus'}
          </button>

          {onSimulateMatches && (
            <button
              type="button"
              data-testid="simulate-matches-btn"
              disabled={isSimulatingMatches || !canSimulateMatches}
              onClick={onSimulateMatches}
              title={
                canSimulateMatches
                  ? 'Simuliert 10 realistische Saisonspiele mit deinem aktuellen Kader und hinterlegten Gegnern'
                  : 'Mindestens 5 aktive Spieler im Kader nötig'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isSimulatingMatches ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              10 Zufalls-Spiele simulieren
            </button>
          )}

          <button
            type="button"
            data-testid="toggle-match-form-btn"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {showForm ? 'Formular schließen' : 'Neues Spiel protokollieren'}
          </button>
        </div>
      </div>

      {/* Fast Match Logger Form */}
      {showForm && (
        <form
          onSubmit={handleSaveMatch}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Spiel schnell protokollieren
            </h2>
            <button
              type="button"
              onClick={handleLoadActiveLineup}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              Aus aktueller Startelf ({activeFormation}) übernehmen
            </button>
          </div>

          {/* AI Match Report Voice / Text Bar */}
          <div
            data-testid="ai-match-parser-bar"
            className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="ai-match-input" className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                KI-Spielbericht per Sprachnotiz oder Text einsprechen
              </label>
              <span className="text-[11px] text-slate-500">
                z. B. &bdquo;3:1 gegen SV Blau-Weiß, Tore 18. Brenner, 55. Demir, 65. Kraft rein für Brandt&ldquo;
              </span>
            </div>

            {!authUser ? (
              <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-2">
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  Für das automatische Ausfüllen per KI-Sprachnotiz melde dich bitte oben oder im
                  Menü an. Manuelle Eingabe funktioniert jederzeit auch lokal.
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                <input
                  id="ai-match-input"
                  type="text"
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  disabled={aiLoading || isRecording}
                  placeholder="Spielbericht kurz eintippen oder rechts einsprechen..."
                  className="flex-1 min-w-[200px] text-xs border border-slate-200 rounded-md px-3 py-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  disabled={aiLoading || isRecording || !aiText.trim()}
                  onClick={() => void submitAiMatchParse({ text: aiText.trim() })}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-md whitespace-nowrap"
                >
                  {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Ausfüllen
                </button>
                {!isRecording ? (
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={startRecording}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Sprache
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md font-mono tabular-nums whitespace-nowrap"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stopp {recordingSec}s
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
                  onChange={handleAudioUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={aiLoading || isRecording}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Spielbericht-Audio hochladen"
                  className="p-2 text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md shrink-0"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {aiError && <p className="text-xs text-rose-700">{aiError}</p>}
            {aiSummary && <p className="text-xs text-emerald-800 font-medium">{aiSummary}</p>}
          </div>

          {/* Match Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label htmlFor="m-date" className="block text-xs font-medium text-slate-600 mb-1">
                Datum
              </label>
              <input
                id="m-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setSeason(deriveSeasonFromDate(e.target.value));
                }}
                className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="lg:col-span-2">
              <label htmlFor="m-opp" className="block text-xs font-medium text-slate-600 mb-1">
                Gegner
              </label>
              <input
                id="m-opp"
                type="text"
                value={opponentName}
                onChange={(e) => setOpponentName(e.target.value)}
                placeholder="z. B. SV Grün-Weiß Park"
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="m-season" className="block text-xs font-medium text-slate-600 mb-1">
                Saison
              </label>
              <input
                id="m-season"
                type="text"
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                placeholder="2026/27"
                maxLength={16}
                className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="m-dur" className="block text-xs font-medium text-slate-600 mb-1">
                Spielzeit
              </label>
              <select
                id="m-dur"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) as MatchDuration)}
                className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value={90}>90 Min. (A-Jgd./Aktive)</option>
                <option value={80}>80 Min. (B-Jugend)</option>
                <option value={70}>70 Min. (C-Jugend)</option>
                <option value={60}>60 Min. (D-Jugend)</option>
                <option value={50}>50 Min. (E-Jugend)</option>
              </select>
            </div>

            <div>
              <label htmlFor="m-str" className="block text-xs font-medium text-slate-600 mb-1">
                Stärke &amp; Typ
              </label>
              <div className="flex gap-1">
                <select
                  id="m-str"
                  aria-label="Gegnerstärke"
                  value={opponentStrength}
                  onChange={(e) => setOpponentStrength(e.target.value as OpponentStrength)}
                  className="w-1/2 text-xs border border-slate-200 rounded-lg px-1.5 py-2 bg-white"
                >
                  <option value="schwach">Schwach</option>
                  <option value="mittel">Mittel</option>
                  <option value="stark">Stark</option>
                </select>
                <select
                  id="m-style"
                  aria-label="Spieltyp"
                  value={opponentStyle}
                  onChange={(e) => setOpponentStyle(e.target.value as OpponentStyle)}
                  className="w-1/2 text-xs border border-slate-200 rounded-lg px-1.5 py-2 bg-white"
                >
                  <option value="Kompakt">Kompakt</option>
                  <option value="Pressing">Pressing</option>
                  <option value="Ballbesitz">Ballb.</option>
                  <option value="Konter">Konter</option>
                </select>
              </div>
            </div>
          </div>

          {/* Starting XI Compact Grid */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              Startelf &amp; Positionen ({starterRows.length} Spieler)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {starterRows.map((row, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <select
                    aria-label={`Position Startspieler ${idx + 1}`}
                    value={row.position}
                    onChange={(e) => {
                      const next = [...starterRows];
                      next[idx] = { ...next[idx], position: e.target.value as PositionCode };
                      setStarterRows(next);
                    }}
                    className="w-20 text-xs font-mono border border-slate-200 rounded px-1.5 py-1 bg-white"
                  >
                    {ALL_POSITIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Name Startspieler ${idx + 1}`}
                    value={row.playerId}
                    onChange={(e) => {
                      const next = [...starterRows];
                      next[idx] = { ...next[idx], playerId: e.target.value };
                      setStarterRows(next);
                    }}
                    className="flex-1 text-xs border border-slate-200 rounded px-2 py-1 bg-white min-w-0"
                  >
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.number} {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Substitutions & Goal Timestamps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-3 border-t border-slate-100">
            {/* Substitutions */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-700">
                Ein-/Auswechslungen &amp; Positionswechsel (optional)
              </h3>
              <div className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="number"
                  min={1}
                  max={durationMinutes - 1}
                  aria-label="Wechselminute"
                  value={newSubMin}
                  onChange={(e) => setNewSubMin(Number(e.target.value))}
                  className="col-span-2 text-xs font-mono border border-slate-200 rounded-md px-2 py-1.5"
                  placeholder="Min"
                />
                <select
                  aria-label="Spieler raus"
                  value={newSubOut}
                  onChange={(e) => setNewSubOut(e.target.value)}
                  className="col-span-3 text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                >
                  <option value="">Raus...</option>
                  {starterRows.map((r) => {
                    const p = playerMap.get(r.playerId);
                    return p ? (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ) : null;
                  })}
                </select>
                <select
                  aria-label="Spieler rein"
                  value={newSubIn}
                  onChange={(e) => setNewSubIn(e.target.value)}
                  className="col-span-3 text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                >
                  <option value="">Rein...</option>
                  {players.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Zielposition Einwechselspieler"
                  value={newSubPos}
                  onChange={(e) => setNewSubPos(e.target.value as PositionCode)}
                  className="col-span-2 text-xs font-mono border border-slate-200 rounded-md px-1.5 py-1.5 bg-white"
                >
                  {ALL_POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddSub}
                  className="col-span-2 px-2 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md"
                >
                  + Wechsel
                </button>
              </div>
              {subs.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-600">
                  {subs.map((s) => (
                    <li key={s.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                      <span className="font-mono tabular-nums">
                        {s.minute}&apos;: {playerMap.get(s.outPlayerId)?.name} →{' '}
                        <strong>{playerMap.get(s.inPlayerId)?.name}</strong> ({s.position})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSubs((prev) => prev.filter((x) => x.id !== s.id))}
                        className="text-rose-600 hover:underline"
                      >
                        Entfernen
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Goal Events */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700">
                  Tor-Zeitpunkte (für exakte On/Off-Splits)
                </h3>
                <span className="text-xs font-mono font-semibold tabular-nums text-slate-800">
                  Ergebnis: {goalEvents.filter((g) => g.type === 'for').length} :{' '}
                  {goalEvents.filter((g) => g.type === 'against').length}
                </span>
              </div>
              <div className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="number"
                  min={1}
                  max={durationMinutes}
                  aria-label="Torminute"
                  value={newGoalMin}
                  onChange={(e) => setNewGoalMin(Number(e.target.value))}
                  className="col-span-2 text-xs font-mono border border-slate-200 rounded-md px-2 py-1.5"
                />
                <select
                  aria-label="Torart"
                  value={newGoalType}
                  onChange={(e) => setNewGoalType(e.target.value as 'for' | 'against')}
                  className="col-span-4 text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                >
                  <option value="for">Tor für uns</option>
                  <option value="against">Gegentor</option>
                </select>
                <select
                  aria-label="Torzone"
                  value={newGoalZone}
                  onChange={(e) => setNewGoalZone(e.target.value as FieldZone | 'standard')}
                  className="col-span-3 text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                >
                  <option value="left">Links</option>
                  <option value="center">Zentrum</option>
                  <option value="right">Rechts</option>
                  <option value="standard">Standard</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddGoal}
                  className="col-span-3 px-2 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md"
                >
                  + Tor
                </button>
              </div>
              {goalEvents.length > 0 && (
                <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums pt-1">
                  {goalEvents.map((g, idx) => (
                    <span
                      key={idx}
                      className={g.type === 'for' ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}
                    >
                      {g.minute}&apos; {g.type === 'for' ? 'Tor' : 'Gegentor'}
                      {g.scorerId ? ` (${playerMap.get(g.scorerId)?.name.split(' ').pop()})` : ''}
                      <button
                        type="button"
                        onClick={() => setGoalEvents((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Tor Minute ${g.minute} entfernen`}
                        className="ml-1 text-slate-400 hover:text-slate-800"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Kurze Spielnotiz (optional)..."
              aria-label="Kurze Spielnotiz"
              className="flex-1 min-w-[220px] text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Spiel speichern &amp; Statistik aktualisieren
            </button>
          </div>
          {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}
        </form>
      )}

      {/* Historical Match History List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Protokollierte Saisonspiele ({matches.length})
          </h2>
          <span className="text-xs text-slate-500">Zeile anklicken für Einsatzminuten &amp; Tore</span>
        </div>

        <div className="divide-y divide-slate-100">
          {matches.length === 0 && (
            <div className="px-5 py-8 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Noch keine Saisonspiele in dieser Ansicht protokolliert.
              </p>
              {onSimulateMatches && canSimulateMatches && (
                <button
                  type="button"
                  disabled={isSimulatingMatches}
                  onClick={onSimulateMatches}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg transition-colors"
                >
                  {isSimulatingMatches ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  10 Zufalls-Spiele für deinen Kader simulieren
                </button>
              )}
            </div>
          )}
          {[...matches]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((m) => {
              const isExpanded = expandedMatchId === m.id;
              const resultColor =
                m.goalsFor > m.goalsAgainst
                  ? 'text-emerald-700'
                  : m.goalsFor < m.goalsAgainst
                    ? 'text-rose-700'
                    : 'text-slate-700';

              return (
                <div key={m.id}>
                  <div className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70 transition-colors">
                    <button
                      type="button"
                      onClick={() => setExpandedMatchId(isExpanded ? null : m.id)}
                      aria-expanded={isExpanded}
                      className="flex-1 flex flex-wrap items-center justify-between gap-3 text-left"
                    >
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {m.date}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {m.opponentName}
                        </span>
                        <span className="text-xs text-slate-500">
                          {m.opponentStrength} · {m.opponentStyle}
                          {m.durationMinutes && m.durationMinutes !== 90 ? ` · ${m.durationMinutes}'` : ''}
                          {m.season ? ` · ${m.season}` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-4">
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${resultColor}`}
                        >
                          {m.goalsFor} : {m.goalsAgainst}
                        </span>
                        <span className="text-xs text-slate-400 font-mono tabular-nums">
                          {m.stints.length} Einsätze
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteMatch(m.id)}
                      aria-label={`Spiel gegen ${m.opponentName} löschen`}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="px-5 pb-4 pt-1 bg-slate-50/60 border-t border-slate-100 space-y-3">
                      {m.notes && <p className="text-xs text-slate-600">{m.notes}</p>}
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                        <span className="font-semibold text-slate-700">Tore:</span>
                        {m.goalEvents.length === 0 ? (
                          <span className="text-slate-500">0:0</span>
                        ) : (
                          m.goalEvents.map((ev, i) => (
                            <span
                              key={i}
                              className={`font-mono tabular-nums ${
                                ev.type === 'for' ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {ev.minute}&apos; {ev.type === 'for' ? 'Tor' : 'Gegentor'}
                              {ev.scorerId ? ` (${playerMap.get(ev.scorerId)?.name.split(' ').pop()})` : ''}
                            </span>
                          ))
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
                        {m.stints.map((st, idx) => (
                          <div key={idx} className="text-slate-600 font-mono tabular-nums">
                            <span className="font-semibold text-slate-800">{st.position}</span>{' '}
                            <span className="font-sans">
                              {playerMap.get(st.playerId)?.name.split(' ').pop() ?? st.playerId}
                            </span>{' '}
                            <span className="text-slate-400">
                              {st.minuteStart}–{st.minuteEnd}&apos;
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>

      {/* Empirical On/Off & Synergy Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Top On/Off Position Impacts */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Stärkste empirische Positions-Splits (Bayes-geglättet{recencyWeighting ? ' · Formkurve' : ''})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 pl-5 pr-2">Spieler · Pos.</th>
                  <th className="py-2.5 px-2 text-right">Min.</th>
                  <th className="py-2.5 px-2 text-right">Off-Δ/{baseDur}</th>
                  <th className="py-2.5 px-2 text-right">Def-Δ/{baseDur}</th>
                  <th className="py-2.5 pl-2 pr-5 text-right">Konfidenz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topSplits.map((sp) => (
                  <tr key={`${sp.playerId}-${sp.position}`} className="hover:bg-slate-50">
                    <td className="py-2.5 pl-5 pr-2 font-medium text-slate-900">
                      {playerMap.get(sp.playerId)?.name ?? sp.playerId}{' '}
                      <span className="font-mono text-slate-500">· {sp.position}</span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                      {sp.minutes}&apos;
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono tabular-nums font-medium ${
                        sp.offImpact > 0.1
                          ? 'text-emerald-700'
                          : sp.offImpact < -0.1
                            ? 'text-rose-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {sp.offImpact >= 0 ? '+' : ''}
                      {sp.offImpact.toFixed(2).replace('.', ',')}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono tabular-nums font-medium ${
                        sp.defImpact > 0.1
                          ? 'text-emerald-700'
                          : sp.defImpact < -0.1
                            ? 'text-rose-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {sp.defImpact >= 0 ? '+' : ''}
                      {sp.defImpact.toFixed(2).replace('.', ',')}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right">
                      <ConfidenceIndicator level={sp.confidence} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detected Two-Player Synergies */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Empirische Synergie-Tandems
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 pl-5 pr-2">Duo &amp; Rolle</th>
                  <th className="py-2.5 px-2 text-right">Gem. Min.</th>
                  <th className="py-2.5 px-2 text-right">Tore/{baseDur}</th>
                  <th className="py-2.5 px-2 text-right">Netto-Δ</th>
                  <th className="py-2.5 pl-2 pr-5 text-right">Konfidenz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {synergies.slice(0, 10).map((syn) => (
                  <tr
                    key={`${syn.playerAId}-${syn.playerBId}`}
                    className="hover:bg-slate-50"
                  >
                    <td className="py-2.5 pl-5 pr-2">
                      <div className="font-medium text-slate-900">
                        {syn.playerAName.split(' ').pop()} &amp; {syn.playerBName.split(' ').pop()}
                      </div>
                      <div className="text-[11px] text-slate-400">{syn.label}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                      {syn.sharedMinutes}&apos;
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                      {syn.gfPer90.toFixed(1).replace('.', ',')} :{' '}
                      {syn.gaPer90.toFixed(1).replace('.', ',')}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono tabular-nums font-semibold ${
                        syn.netDeltaPer90 >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {syn.netDeltaPer90 >= 0 ? '+' : ''}
                      {syn.netDeltaPer90.toFixed(2).replace('.', ',')}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right">
                      <ConfidenceIndicator level={syn.confidence} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
