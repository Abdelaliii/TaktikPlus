import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { AgeGroup, OpponentProfile } from '../types/tactics';
import { NormalizedOpponentWebSearchResult } from '../engine/opponentWebSearch';

interface OpponentWebSearchPanelProps {
  ageGroup?: AgeGroup;
  currentOpponent?: OpponentProfile;
  onImportAsNewOpponent: (opp: OpponentProfile) => void;
  onOverwriteCurrentOpponent?: (patch: Partial<OpponentProfile>) => void;
}

const QUICK_EXAMPLES = [
  { query: 'VfL Osnabrück', league: '3. Liga' },
  { query: 'FC Carl Zeiss Jena', league: 'Regionalliga Nordost' },
  { query: 'SV Meppen', league: 'Regionalliga Nord' },
  { query: 'FC Schalke 04', league: '2. Bundesliga' },
];

const QUALITY_STYLES = {
  hoch: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  mittel: 'bg-amber-50 text-amber-800 border-amber-200',
  gering: 'bg-slate-100 text-slate-700 border-slate-200',
} as const;

const QUALITY_LABELS = {
  hoch: 'Quellenlage: Gut belegt',
  mittel: 'Quellenlage: Teilweise belegt',
  gering: 'Quellenlage: Wenige Webdaten',
} as const;

export function OpponentWebSearchPanel({
  ageGroup,
  currentOpponent,
  onImportAsNewOpponent,
  onOverwriteCurrentOpponent,
}: OpponentWebSearchPanelProps) {
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [query, setQuery] = useState('');
  const [leagueHint, setLeagueHint] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NormalizedOpponentWebSearchResult | null>(null);
  const [importedName, setImportedName] = useState<string | null>(null);
  const [importedOpponentId, setImportedOpponentId] = useState<string | null>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setAuthUser(u));
  }, []);

  const runSearch = async (searchQuery: string, searchLeague: string) => {
    const cleanQuery = searchQuery.trim();
    if (cleanQuery.length < 2) {
      setError('Bitte gib mindestens 2 Zeichen als Vereinsnamen ein.');
      return;
    }

    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError('Bitte melde dich an, um echte Gegner live im Internet zu suchen.');
      return;
    }

    setLoading(true);
    setError(null);
    setImportedName(null);
    setImportedOpponentId(null);

    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/ai/search-opponent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          query: cleanQuery,
          leagueHint: searchLeague.trim() || undefined,
          ageGroup,
        }),
      });

      const data = (await resp.json()) as NormalizedOpponentWebSearchResult & { error?: string };
      if (!resp.ok) {
        setError(data.error || 'Live-Gegnersuche fehlgeschlagen.');
        return;
      }

      setResult(data);
    } catch {
      setError('Verbindung zum Recherche-Dienst fehlgeschlagen. Bitte prüfe deine Internetverbindung.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, leagueHint);
  };

  const handleImportNew = () => {
    if (!result || importedOpponentId === result.opponent.id) return;
    onImportAsNewOpponent(result.opponent);
    setImportedName(result.opponent.name);
    setImportedOpponentId(result.opponent.id);
  };

  const handleOverwriteCurrent = () => {
    if (!result || !onOverwriteCurrentOpponent) return;
    const { id: _ignoredId, ...patch } = result.opponent;
    onOverwriteCurrentOpponent(patch);
    setImportedName(result.opponent.name);
  };

  return (
    <section
      data-testid="opponent-web-search-panel"
      aria-label="Echten Gegner im Internet suchen"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Echten Gegner live im Internet suchen &amp; laden
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Durchsucht öffentliche Vereinsseiten, Spielberichte und Tabellen (z. B. Regionalliga bis
            Kreisliga / Jugend) und erstellt daraus ein editierbares Gegner-Profil mit Quellenlinks.
          </p>
        </div>
      </div>

      {!authUser ? (
        <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span>
            Melde dich links im Menü an, um beliebige reale Vereine live im Internet zu recherchieren
            und direkt als Gegner-Profil zu laden.
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-6">
              <label htmlFor="web-opp-query" className="sr-only">
                Vereinsname oder Mannschaft
              </label>
              <input
                id="web-opp-query"
                data-testid="web-search-query-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={loading}
                maxLength={140}
                placeholder="Vereinsname (z. B. SV Meppen, TuS Musterstadt U17)"
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="md:col-span-4">
              <label htmlFor="web-opp-league" className="sr-only">
                Liga oder Ort (optional)
              </label>
              <input
                id="web-opp-league"
                data-testid="web-search-league-input"
                type="text"
                value={leagueHint}
                onChange={(e) => setLeagueHint(e.target.value)}
                disabled={loading}
                maxLength={80}
                placeholder="Optional: Liga / Ort (z. B. Kreisliga A)"
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                data-testid="web-search-submit-btn"
                disabled={loading || query.trim().length < 2}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Suche…
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" aria-hidden="true" />
                    Suchen
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span>Schnell-Beispiele:</span>
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.query}
                type="button"
                disabled={loading}
                onClick={() => {
                  setQuery(ex.query);
                  setLeagueHint(ex.league);
                  void runSearch(ex.query, ex.league);
                }}
                className="text-emerald-800 hover:text-emerald-950 underline underline-offset-2 font-medium disabled:opacity-50"
              >
                {ex.query}
              </button>
            ))}
          </div>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div
          data-testid="web-search-result-card"
          className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">{result.opponent.name}</h3>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded border ${QUALITY_STYLES[result.dataQuality]}`}
                >
                  {QUALITY_LABELS[result.dataQuality]}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">{result.opponent.leagueContext}</p>
            </div>
            <button
              type="button"
              onClick={() => setResult(null)}
              aria-label="Suchergebnis schließen"
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed">{result.summary}</p>

          {/* Neutral Fallback Banner when no public match/club stats exist */}
          {(() => {
            const opp = result.opponent;
            const isAllNeutral =
              opp.pressingHeight === 5 &&
              opp.buildupStrength === 5 &&
              opp.wingFocus === 5 &&
              opp.counterThreat === 5 &&
              opp.setPieceThreat === 5 &&
              opp.strongSide === 'ausgeglichen';
            if (!isAllNeutral && result.found) return null;
            return (
              <div
                data-testid="web-search-neutral-notice"
                className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Neutrale Startwerte (5/10):</strong> Für diesen Verein lagen online keine
                  ausreichenden Spiel- oder Tabellendaten vor. Übernimm das Profil als Basis und
                  bewerte die Stärken unten per Sprachnotiz oder Regler selbst.
                </span>
              </div>
            );
          })()}

          {/* Compact Scouting Ratings Preview */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            {[
              { label: 'Pressing', val: `${result.opponent.pressingHeight}/10` },
              { label: 'Aufbau', val: `${result.opponent.buildupStrength}/10` },
              { label: 'Flügel', val: `${result.opponent.wingFocus}/10` },
              { label: 'Konter', val: `${result.opponent.counterThreat}/10` },
              { label: 'Standards', val: `${result.opponent.setPieceThreat}/10` },
              { label: 'Starke Seite', val: result.opponent.strongSide },
            ].map((item) => (
              <div
                key={item.label}
                className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5"
              >
                <div className="text-[10px] text-slate-500">{item.label}</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums capitalize">
                  {item.val}
                </div>
              </div>
            ))}
          </div>

          {result.foundFacts.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-700">Gefundene Indizien:</div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-700">
                {result.foundFacts.map((fact, idx) => (
                  <li key={idx}>{fact}</li>
                ))}
              </ul>
            </div>
          )}

          {result.caveat && (
            <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              {result.caveat}
            </div>
          )}

          {result.sources.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-slate-200/80">
              <div className="text-[11px] font-semibold text-slate-600">
                Quellen ({result.sources.length}):
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {result.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-emerald-800 hover:text-emerald-950 underline underline-offset-2 max-w-full"
                  >
                    <span className="truncate max-w-[220px]">{src.title || src.domain}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80">
            <button
              type="button"
              data-testid="web-search-import-btn"
              disabled={importedOpponentId === result.opponent.id}
              onClick={handleImportNew}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-emerald-700 disabled:cursor-default rounded-lg transition-colors whitespace-nowrap"
            >
              {importedOpponentId === result.opponent.id ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Geladen &amp; aktiv
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Als neuen Gegner laden &amp; aktivieren
                </>
              )}
            </button>

            {currentOpponent && onOverwriteCurrentOpponent && (
              <button
                type="button"
                onClick={handleOverwriteCurrent}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                In „{currentOpponent.name}“ übernehmen
              </button>
            )}

            {importedName && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {importedName} wurde geladen &amp; aktiviert
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
