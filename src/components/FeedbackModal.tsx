import { FormEvent, useState } from 'react';
import { Check, Loader2, MessageSquarePlus, X } from 'lucide-react';
import { submitUserFeedback } from '../data/firestoreWorkspace';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  activePage: string;
}

type FeedbackCategory = 'bug' | 'idee' | 'lob' | 'sonstiges';

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: 'Fehler melden',
  idee: 'Wunsch / Idee',
  lob: 'Positives Feedback',
  sonstiges: 'Sonstiges',
};

export function FeedbackModal({ isOpen, onClose, userId, activePage }: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>('idee');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError('Bitte gib mindestens eine kurze Beschreibung ein.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      if (userId) {
        await submitUserFeedback(userId, {
          category,
          message: trimmed,
          page: activePage,
        });
        setSent(true);
        setMessage('');
      } else {
        // Guest mode: copy feedback text to clipboard so user can share directly
        try {
          await navigator.clipboard.writeText(
            `[TaktikPuls Feedback · ${CATEGORY_LABELS[category]} · Bereich: ${activePage}]\n${trimmed}`
          );
        } catch {
          // Ignore clipboard errors in restricted contexts
        }
        setSent(true);
        setMessage('');
      }
    } catch {
      setError('Feedback konnte nicht gesendet werden. Bitte versuche es später erneut.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <h2 id="feedback-modal-title" className="text-base font-bold text-slate-900">
              Feedback &amp; Fehler melden
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setSent(false);
              onClose();
            }}
            aria-label="Schließen"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {sent ? (
            <div className="text-center py-4 space-y-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <Check className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-900">Vielen Dank für deine Rückmeldung!</p>
              <p className="text-xs text-slate-600">
                {userId
                  ? 'Dein Hinweis wurde direkt im TaktikPuls-Feedback-Postfach gespeichert.'
                  : 'Im lokalen Testmodus wurde deine Nachricht in die Zwischenablage kopiert – melde dich an, um Feedback direkt in die Cloud zu senden.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSent(false);
                  onClose();
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Schließen
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-xs text-slate-600">
                Fehlt dir eine Funktion für deinen Trainingsalltag oder hakt etwas? Schreib es uns
                direkt.
              </p>

              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(CATEGORY_LABELS) as FeedbackCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      category === cat
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Deine Nachricht
                </label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1500}
                  placeholder="Was können wir verbessern oder welcher Fehler ist aufgetreten?"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 resize-none"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  data-testid="feedback-submit-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg transition-colors"
                >
                  {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Feedback senden
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
