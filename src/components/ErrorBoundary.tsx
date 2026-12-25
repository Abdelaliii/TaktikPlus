import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuotaError: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    let friendly = 'Ein unerwarteter Fehler ist aufgetreten.';
    let isQuotaError = false;

    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string };
      if (parsed.error) {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          isQuotaError = true;
          friendly =
            'Das tägliche kostenlose Datenbank-Kontingent wurde erreicht. Es wird am nächsten Tag (Mitternacht Pazifikzeit) zurückgesetzt.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          friendly =
            'Zugriff auf die Datenbank verweigert. Bitte melde dich erneut mit deinem Google-Konto an.';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      if (raw.toLowerCase().includes('quota exceeded')) {
        isQuotaError = true;
        friendly =
          'Das tägliche kostenlose Datenbank-Kontingent wurde erreicht. Es wird am nächsten Tag (Mitternacht Pazifikzeit) zurückgesetzt.';
      }
    }

    return { hasError: true, message: friendly, isQuotaError };
  }

  componentDidCatch(error: unknown) {
    console.error('TaktikPuls ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h1 className="font-display text-lg font-bold text-slate-900">
                {this.state.isQuotaError
                  ? 'Datenbank-Kontingent erreicht'
                  : 'Verbindungs- oder Berechtigungsfehler'}
              </h1>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              App neu laden
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
