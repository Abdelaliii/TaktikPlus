import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, User } from 'firebase/auth';
import { Loader2, Lock, LogIn, Mic, Paperclip, RotateCcw, Sparkles, Square } from 'lucide-react';
import {
  NormalizedClassificationResponse,
} from '../engine/aiClassifier';
import { auth, googleProvider } from '../firebase';
import { Player } from '../types/tactics';

interface PlayerAiInputBarProps {
  mode: 'update' | 'create';
  currentPlayer?: Partial<Player> | null;
  onApplyResult: (result: NormalizedClassificationResponse) => void;
  onUndoLast?: () => void;
  canUndoLast?: boolean;
  compact?: boolean;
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

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function PlayerAiInputBar({
  mode,
  currentPlayer,
  onApplyResult,
  onUndoLast,
  canUndoLast = false,
  compact = false,
}: PlayerAiInputBarProps) {
  const [text, setText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<NormalizedClassificationResponse | null>(null);
  const [usedAudio, setUsedAudio] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [signingIn, setSigningIn] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
    });
  }, []);

  // Reset feedback when switching selected player in update mode
  const currentPlayerId = currentPlayer?.id;
  useEffect(() => {
    setLastResult(null);
    setError(null);
    setText('');
  }, [currentPlayerId]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleInlineSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError('Google-Anmeldung fehlgeschlagen. Bitte Pop-ups erlauben und erneut versuchen.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const submitClassification = async (payload: {
    text?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError('Bitte melde dich mit deinem Google-Konto an, um die KI-Bewertung zu nutzen.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setUsedAudio(Boolean(payload.audioBase64));

    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/ai/classify-player', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...payload,
          mode,
          currentPlayer: mode === 'update' ? currentPlayer : null,
        }),
      });

      const data = (await resp.json()) as NormalizedClassificationResponse & { error?: string };

      if (!resp.ok) {
        setError(data.error || 'Die KI-Auswertung ist fehlgeschlagen.');
        return;
      }

      setLastResult(data);
      if (Object.keys(data.patch).length > 0) {
        onApplyResult(data);
      }
      if (!payload.audioBase64) {
        setText('');
      }
    } catch {
      setError('Verbindung zum KI-Dienst fehlgeschlagen. Bitte erneut versuchen.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTextSubmit = async () => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;
    await submitClassification({ text: trimmed });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleTextSubmit();
    }
  };

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Mikrofon-Aufnahme wird in diesem Browser nicht unterstützt. Nutze den Audio-Upload.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime =
        preferredMimes.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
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

        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: mimeType });
        if (audioBlob.size < 200) {
          setError('Die Aufnahme war zu kurz. Bitte sprich 1–2 Sekunden länger.');
          return;
        }

        try {
          const base64 = await blobToBase64(audioBlob);
          await submitClassification({
            text: text.trim() || undefined,
            audioBase64: base64,
            audioMimeType: mimeType,
          });
        } catch {
          setError('Die Sprachaufnahme konnte nicht verarbeitet werden.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setError(
        'Kein Mikrofonzugriff möglich. Bitte erlaube das Mikrofon im Browser oder lade eine Audiodatei hoch.'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('Die Audiodatei ist zu groß (maximal 8 MB).');
      return;
    }

    try {
      const base64 = await blobToBase64(file);
      await submitClassification({
        text: text.trim() || undefined,
        audioBase64: base64,
        audioMimeType: file.type || 'audio/mp3',
      });
    } catch {
      setError('Audiodatei konnte nicht gelesen werden.');
    }
  };

  const inputId = mode === 'create' ? 'ai-quickadd-input' : 'ai-inspector-input';

  return (
    <div
      data-testid={mode === 'create' ? 'ai-create-assistant' : 'ai-update-assistant'}
      className={`${compact ? 'space-y-2' : 'space-y-2.5'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-semibold text-slate-700">
          {mode === 'create'
            ? 'KI-Schnelleingabe per Stichwort oder Sprachnotiz'
            : 'Per Stichwort oder Sprachnotiz bewerten'}
        </label>
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          z. B. &bdquo;schnell, zweikampfstark&ldquo;
        </span>
      </div>

      {!authUser ? (
        <div
          data-testid="ai-auth-required"
          className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span>KI-Text- &amp; Sprachbewertung steht nach Google-Anmeldung bereit.</span>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={handleInlineSignIn}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {signingIn ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="w-3 h-3" aria-hidden="true" />
            )}
            Mit Google anmelden
          </button>
        </div>
      ) : (
        <>
          {/* Input Row + Mic & Audio Upload Controls */}
          <div className={compact ? 'flex flex-col gap-1.5' : 'flex flex-wrap sm:flex-nowrap items-center gap-1.5'}>
            <input
              id={inputId}
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isLoading || isRecording}
              placeholder={
                mode === 'create'
                  ? 'z. B. Tim Bauer, Nr 20, sehr schneller Linksaußen, starker linker Fuß...'
                  : 'z. B. extrem schnell, starker Aufbau, leicht angeschlagen...'
              }
              className={
                compact
                  ? 'w-full text-xs border border-slate-200 rounded-md px-2.5 py-2 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50'
                  : 'flex-1 min-w-[180px] text-xs border border-slate-200 rounded-md px-2.5 py-2 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50'
              }
            />

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isLoading || isRecording || !text.trim()}
                onClick={handleTextSubmit}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap"
              >
                {isLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Auswerten
              </button>

              {!isRecording ? (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={startRecording}
                  aria-label="Sprachnotiz aufnehmen"
                  title="Sprachnotiz direkt über Mikrofon einsprechen"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className={compact ? 'sr-only sm:not-sr-only' : ''}>Sprache</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  aria-label="Aufnahme stoppen und auswerten"
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md transition-colors whitespace-nowrap font-mono tabular-nums"
                >
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  Stopp {formatSeconds(recordingSec)}
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
                onChange={handleAudioFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={isLoading || isRecording}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Audiodatei hochladen"
                title="Bestehende Sprachnachricht (MP3, WAV, M4A, WebM) hochladen"
                className="inline-flex items-center justify-center p-2 text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors shrink-0"
              >
                <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Eingaben &amp; Sprachnotizen werden nur beim Klick per KI ausgewertet, nicht dauerhaft gespeichert.
          </p>
        </>
      )}

      {/* Error State */}
      {error && (
        <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5">
          {error}
        </p>
      )}

      {/* Transparent Keyword -> Trigger Result Panel */}
      {lastResult && (
        <div
          data-testid="ai-trigger-result"
          className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2.5 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-900">{lastResult.summary}</p>
              {usedAudio && lastResult.transcript && (
                <p className="text-[11px] text-slate-500">
                  Transkript: &bdquo;{lastResult.transcript}&ldquo;
                </p>
              )}
            </div>
            {canUndoLast && onUndoLast && (
              <button
                type="button"
                onClick={() => {
                  onUndoLast();
                  setLastResult(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Rückgängig
              </button>
            )}
          </div>

          {lastResult.triggers.length > 0 && (
            <ul className="divide-y divide-slate-200/70 text-[11px]">
              {lastResult.triggers.map((t, idx) => (
                <li key={`${t.field}-${idx}`} className="py-1.5 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <div className="text-slate-700 min-w-0">
                    <span className="font-medium text-slate-900">&bdquo;{t.keyword}&ldquo;</span>
                    <span className="text-slate-400"> → </span>
                    <span className="font-medium text-slate-800">{t.fieldLabel}</span>
                    <span className="text-slate-500"> · {t.reason}</span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 whitespace-nowrap shrink-0">
                    {t.previousValue && t.previousValue !== t.newValue
                      ? `${t.previousValue} → ${t.newValue}`
                      : t.newValue}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
