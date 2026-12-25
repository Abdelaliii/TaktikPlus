import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  Loader2,
  Lock,
  Mic,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { auth } from '../firebase';
import { AgeGroup, OpponentProfile } from '../types/tactics';
import { NormalizedOpponentClassificationResponse } from '../engine/opponentAiClassifier';
import { getAgeGroupConfig } from '../engine/ageGroups';

interface OpponentAiInputBarProps {
  currentOpponent: OpponentProfile;
  ageGroup?: AgeGroup;
  onApplyResult: (result: NormalizedOpponentClassificationResponse) => void;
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
        reject(new Error('Audiodaten konnten nicht kodiert werden.'));
        return;
      }
      resolve(dataUrl.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Audiodatei konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

const THREAT_BADGE_STYLES: Record<'niedrig' | 'mittel' | 'hoch', string> = {
  niedrig: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  mittel: 'bg-amber-50 text-amber-800 border-amber-200',
  hoch: 'bg-rose-50 text-rose-800 border-rose-200',
};

const THREAT_LABELS: Record<'niedrig' | 'mittel' | 'hoch', string> = {
  niedrig: 'Geringe Gefahr',
  mittel: 'Mittlere Gefahr',
  hoch: 'Hohe Gefahr',
};

export function OpponentAiInputBar({
  currentOpponent,
  ageGroup,
  onApplyResult,
  onUndoLast,
  canUndoLast = false,
  compact = false,
}: OpponentAiInputBarProps) {
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [text, setText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<NormalizedOpponentClassificationResponse | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ageConfig = getAgeGroupConfig(ageGroup);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setAuthUser(u));
  }, []);

  useEffect(() => {
    setLastResult(null);
    setError(null);
  }, [currentOpponent.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const submitToAi = async (payload: {
    text?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError(
        'Bitte melde dich mit deinem Google-Konto an, um die KI-Gegnerbewertung per Sprache oder Text zu nutzen.'
      );
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch('/api/ai/classify-opponent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...payload,
          currentOpponent,
          ageGroup: ageConfig.id,
        }),
      });

      const data = (await response.json()) as NormalizedOpponentClassificationResponse & {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || 'Die KI-Gegnerauswertung konnte nicht durchgeführt werden.');
        return;
      }

      setLastResult(data);
      onApplyResult(data);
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
    await submitToAi({ text: trimmed });
  };

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError(
        'Mikrofon-Aufnahme wird in diesem Browser nicht unterstützt. Nutze den Audio-Upload daneben.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
          : '';

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setIsRecording(false);
        setRecordingSec(0);

        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 400) {
          setError('Die Sprachnotiz war zu kurz. Bitte mindestens 1–2 Sekunden sprechen.');
          return;
        }

        try {
          const base64 = await blobToBase64(blob);
          await submitToAi({
            audioBase64: base64,
            audioMimeType: mime,
            text: text.trim() || undefined,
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
        setRecordingSec((s) => {
          if (s >= 59) {
            recorder.stop();
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError('Mikrofon-Zugriff wurde blockiert. Bitte Berechtigung erlauben oder Audio hochladen.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setError('Die Audiodatei ist zu groß (maximal 8 MB).');
      return;
    }

    try {
      const base64 = await blobToBase64(file);
      await submitToAi({
        audioBase64: base64,
        audioMimeType: file.type || 'audio/mpeg',
        text: text.trim() || undefined,
      });
    } catch {
      setError('Die Audiodatei konnte nicht gelesen werden.');
    }
  };

  const placeholder = compact
    ? 'z. B. „Pressen hoch, stark über links, anfällig bei Kontern“'
    : 'z. B. „Gegner steht tief, lauert auf Konter über ihren schnellen Linksaußen, stark bei Ecken“';

  return (
    <div
      data-testid="opponent-ai-input-bar"
      className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>KI-Gegnerbewertung per Sprache oder Stichworten</span>
          <span className="text-[10px] font-medium text-slate-500 bg-white border border-slate-200 rounded px-1.5 py-0.5">
            {ageConfig.shortLabel}
          </span>
        </div>

        {canUndoLast && onUndoLast && (
          <button
            type="button"
            onClick={() => {
              onUndoLast();
              setLastResult(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            KI-Änderung rückgängig
          </button>
        )}
      </div>

      {!authUser ? (
        <div
          data-testid="opponent-ai-auth-notice"
          className="flex items-start gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2.5 text-xs text-slate-600"
        >
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Melde dich links im Menü an, um Gegner per <strong>Sprachnotiz oder Text</strong> mit
            KI auszuwerten und ein Leistungsprofil abzuleiten. Die manuellen Regler funktionieren
            jederzeit direkt.
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleTextSubmit();
              }
            }}
            disabled={isLoading || isRecording}
            placeholder={placeholder}
            aria-label="Gegner-Einschätzung per Stichworten"
            className="flex-1 min-w-[180px] text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-100"
          />

          <button
            type="button"
            disabled={isLoading || isRecording || !text.trim()}
            onClick={() => void handleTextSubmit()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isLoading ? 'Analysiert…' : 'Auswerten'}</span>
          </button>

          {!isRecording ? (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void startRecording()}
              title="Gegner-Beobachtung per Mikrofon einsprechen"
              aria-label="Sprachnotiz zum Gegner aufnehmen"
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sprache</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              aria-label="Sprachaufnahme stoppen und auswerten"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums"
            >
              <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              <span>Stopp {recordingSec}s</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
            onChange={(e) => void handleAudioFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={isLoading || isRecording}
            onClick={() => fileInputRef.current?.click()}
            title="Audiodatei (MP3/WAV/M4A/WebM) hochladen"
            aria-label="Gegner-Audiodatei hochladen"
            className="p-2 text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors shrink-0"
          >
            <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {!compact && (
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Sprich deine Beobachtung vom Spielfeldrand oder aus der Tabelle ein — die KI stellt die
          Scouting-Regler automatisch ein und leitet Stärken, Schwachstellen &amp; Match-Tipp ab.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {lastResult && (
        <div className="space-y-3 pt-1">
          {/* Transcript & applied triggers */}
          <div className="bg-white border border-emerald-200 rounded-lg p-3 space-y-2">
            <div className="flex items-start gap-2 text-xs font-medium text-emerald-900">
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{lastResult.summary}</span>
            </div>

            {lastResult.transcript && (
              <p className="text-[11px] text-slate-500 italic border-l-2 border-slate-200 pl-2">
                &bdquo;{lastResult.transcript}&ldquo;
              </p>
            )}

            {lastResult.triggers.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-slate-100">
                {lastResult.triggers.map((t, i) => (
                  <div
                    key={`${t.field}-${i}`}
                    className="flex flex-wrap items-baseline justify-between gap-1 text-[11px]"
                  >
                    <span className="text-slate-600">
                      &bdquo;{t.keyword}&ldquo; →{' '}
                      <strong className="text-slate-900">{t.fieldLabel}</strong>
                    </span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {t.previousValue ? `${t.previousValue} → ` : ''}
                      {t.newValue}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Derived AI Opponent Performance Profile */}
          <div
            data-testid="opponent-ai-profile"
            className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <ShieldAlert className="w-3.5 h-3.5 text-slate-700 shrink-0" aria-hidden="true" />
                <span>KI-Leistungsprofil: {lastResult.performanceProfile.playstyleLabel}</span>
              </div>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                  THREAT_BADGE_STYLES[lastResult.performanceProfile.overallThreatLevel]
                }`}
              >
                {THREAT_LABELS[lastResult.performanceProfile.overallThreatLevel]}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {lastResult.performanceProfile.expectedBehavior}
            </p>

            <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
              <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-md p-2.5 space-y-1">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-900">
                  <TrendingUp className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                  Erwartete Stärken
                </div>
                <ul className="space-y-0.5 text-[11px] text-slate-700 list-disc pl-3.5">
                  {lastResult.performanceProfile.strengths.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>

              <div className="bg-rose-50/50 border border-rose-200/70 rounded-md p-2.5 space-y-1">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-900">
                  <TrendingDown className="w-3 h-3 text-rose-700" aria-hidden="true" />
                  Verwundbarkeiten
                </div>
                <ul className="space-y-0.5 text-[11px] text-slate-700 list-disc pl-3.5">
                  {lastResult.performanceProfile.weaknesses.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="text-xs text-slate-800 bg-slate-50 border border-slate-200/80 rounded-md px-3 py-2">
              <span className="font-semibold text-slate-900">Match-Tipp ({ageConfig.shortLabel}): </span>
              {lastResult.performanceProfile.matchTip}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
