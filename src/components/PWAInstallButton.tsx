import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap ${
          compact
            ? 'px-2.5 py-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100'
            : 'w-full px-3 py-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>App installieren</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          data-testid="pwa-install-ios-btn"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap ${
            compact
              ? 'px-2.5 py-2 text-xs text-slate-700 bg-slate-100 hover:bg-slate-200'
              : 'w-full px-3 py-2 text-xs text-slate-700 bg-slate-100 hover:bg-slate-200'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Auf Home-Bildschirm</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-pwa-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          >
            <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id="ios-pwa-title" className="text-base font-bold text-slate-900">
                  TaktikPuls auf iPhone / iPad installieren
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Anleitung schließen"
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-slate-700 space-y-2 list-decimal pl-5 leading-relaxed">
                <li>
                  Tippe unten in der Safari-Leiste auf das <strong>Teilen-Symbol</strong>.
                </li>
                <li>
                  Scrolle nach unten und tippe auf <strong>„Zum Home-Bildschirm“</strong>.
                </li>
                <li>
                  Tippe oben rechts auf <strong>„Hinzufügen“</strong> — fertig!
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                Verstanden
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
