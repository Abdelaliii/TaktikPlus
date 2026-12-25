import React, { useRef, useState } from 'react';
import { Download, Loader2, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { AppDataState } from '../types/tactics';
import { validateImportedState } from '../data/storage';

interface DataBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: AppDataState;
  isCloudSynced: boolean;
  onImportState: (nextState: AppDataState) => void;
  onResetDemo: () => void;
  onDeleteAccount?: () => Promise<void>;
}

export function DataBackupModal({
  isOpen,
  onClose,
  state,
  isCloudSynced,
  onImportState,
  onResetDemo,
  onDeleteAccount,
}: DataBackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (!isOpen) return null;

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taktikpuls-${state.clubName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({ type: 'ok', text: 'Saison-Daten erfolgreich als JSON exportiert.' });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = validateImportedState(String(reader.result ?? ''));
      if (result.ok) {
        onImportState(result.data);
        setStatusMsg({
          type: 'ok',
          text: `${result.data.players.length} Spieler und ${result.data.matches.length} Spiele importiert.`,
        });
      } else {
        setStatusMsg({ type: 'error', text: result.error });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmDeleteAccount = async () => {
    if (!onDeleteAccount || deleteConfirmText.trim().toUpperCase() !== 'LÖSCHEN') return;
    setDeleting(true);
    setStatusMsg(null);
    try {
      await onDeleteAccount();
      setShowDeleteConfirm(false);
      setDeleteConfirmText('');
      onClose();
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Die Löschung konnte nicht vollständig abgeschlossen werden. Bitte erneut versuchen.';
      setStatusMsg({ type: 'error', text: msg });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <h2 id="backup-modal-title" className="text-base font-bold text-slate-900">
            Saison-Daten sichern &amp; verwalten
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dialog schließen"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            {isCloudSynced
              ? 'Deine Daten werden automatisch in deiner privaten Cloud gespeichert und zusätzlich für schwaches Netz am Sportplatz lokal zwischengespeichert. Hier kannst du jederzeit ein JSON-Backup sichern oder wiederherstellen.'
              : 'Im lokalen Testmodus werden Änderungen nur in diesem Browser gespeichert. Exportiere ein JSON-Backup oder melde dich mit Google an, um deine Daten dauerhaft in der Cloud zu sichern.'}
          </p>

          <div className="text-xs text-slate-500 font-mono tabular-nums py-2 border-y border-slate-100 flex items-center justify-between">
            <span>{state.players.length} Spieler</span>
            <span>{state.matches.length} Spiele</span>
            <span>{state.opponents.length} Gegnerprofile</span>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Saison-Backup als JSON herunterladen
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              JSON-Backup importieren
            </button>

            <button
              type="button"
              onClick={() => {
                onResetDemo();
                setStatusMsg({
                  type: 'ok',
                  text: 'Demo-Kader und 7 Beispielspiele wiederhergestellt.',
                });
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Auf realistische Demo-Daten zurücksetzen
            </button>
          </div>

          {isCloudSynced && onDeleteAccount && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Alle Cloud-Daten &amp; Konto löschen (DSGVO)
                </button>
              ) : (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-3.5 space-y-2.5">
                  <p className="text-xs text-rose-900 leading-relaxed">
                    <strong>Unwiderrufliche Löschung:</strong> Alle deine Spieler, Spiele,
                    Gegnerprofile und Kontodaten werden aus der Cloud entfernt. Tippe{' '}
                    <code className="font-mono font-bold">LÖSCHEN</code> zur Bestätigung:
                  </p>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="LÖSCHEN"
                    aria-label="Bestätigungswort LÖSCHEN eingeben"
                    className="w-full text-xs border border-rose-300 rounded-md px-2.5 py-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteConfirmText('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      disabled={deleting || deleteConfirmText.trim().toUpperCase() !== 'LÖSCHEN'}
                      onClick={handleConfirmDeleteAccount}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 rounded-md transition-colors"
                    >
                      {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      Endgültig löschen
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {statusMsg && (
            <p
              className={`text-xs px-3 py-2 rounded-md border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {statusMsg.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

