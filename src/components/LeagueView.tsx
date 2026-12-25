import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  ExternalLink,
  FileSpreadsheet,
  GitCompare,
  Image as ImageIcon,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import {
  FixtureCompetition,
  LeagueFixture,
  LeagueFormChar,
  MatchRecord,
  OpponentProfile,
} from '../types/tactics';
import { auth } from '../firebase';
import {
  computeLeagueStandings,
  computeOpponentLeagueBriefing,
  getUpcomingOwnFixtures,
  isOwnTeamFixture,
  mergeLeagueFixtures,
  normalizeTeamKey,
  parseLeagueFixturesFromText,
  teamsMatch,
} from '../engine/leagueAnalytics';
import { ConfidenceIndicator } from './ConfidenceIndicator';

interface LeagueViewProps {
  clubName: string;
  leagueName?: string;
  externalTeamUrl?: string;
  activeSeason: string;
  fixtures: LeagueFixture[];
  matches: MatchRecord[];
  opponents: OpponentProfile[];
  activeOpponentId: string;
  onUpdateLeagueMeta: (patch: { leagueName?: string; externalTeamUrl?: string }) => void;
  onReplaceFixtures: (nextFixtures: LeagueFixture[]) => void;
  onEnsureOpponentsFromNames: (teamNames: string[]) => void;
  onPrepareOpponentTactics: (opponentName: string) => void;
}

type LeagueTab = 'table' | 'comparison' | 'schedule';
type ScheduleFilter = 'upcoming_own' | 'all' | 'own' | 'rivals';

function FormPill({ ch }: { ch: LeagueFormChar }) {
  const cls =
    ch === 'S'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : ch === 'U'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : 'bg-rose-100 text-rose-800 border-rose-200';
  return (
    <span
      className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold border ${cls}`}
    >
      {ch}
    </span>
  );
}

function formatGermanDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result ?? '');
      const idx = dataUrl.indexOf(',');
      if (idx === -1) {
        reject(new Error('Datei konnte nicht gelesen werden.'));
        return;
      }
      resolve(dataUrl.slice(idx + 1));
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

export function LeagueView({
  clubName,
  leagueName,
  externalTeamUrl,
  activeSeason,
  fixtures,
  matches,
  opponents,
  activeOpponentId,
  onUpdateLeagueMeta,
  onReplaceFixtures,
  onEnsureOpponentsFromNames,
  onPrepareOpponentTactics,
}: LeagueViewProps) {
  const effectiveSeason = activeSeason === 'alle' ? '2026/27' : activeSeason;

  const [activeTab, setActiveTab] = useState<LeagueTab>('table');
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('upcoming_own');
  const [showMetaEditor, setShowMetaEditor] = useState(false);
  const [metaLeagueName, setMetaLeagueName] = useState(leagueName ?? '');
  const [metaTeamUrl, setMetaTeamUrl] = useState(externalTeamUrl ?? '');

  // Quick add single fixture
  const [showAddForm, setShowAddForm] = useState(false);
  const [addMatchday, setAddMatchday] = useState('');
  const [addDate, setAddDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [addTime, setAddTime] = useState('15:00');
  const [addComp, setAddComp] = useState<FixtureCompetition>('Liga');
  const [addHome, setAddHome] = useState(clubName);
  const [addAway, setAddAway] = useState('');
  const [addPlayed, setAddPlayed] = useState(false);
  const [addHomeGoals, setAddHomeGoals] = useState('0');
  const [addAwayGoals, setAddAwayGoals] = useState('0');

  // Inline score entry on scheduled fixture
  const [scoringFixtureId, setScoringFixtureId] = useState<string | null>(null);
  const [scoreHomeDraft, setScoreHomeDraft] = useState('0');
  const [scoreAwayDraft, setScoreAwayDraft] = useState('0');

  // Import panel state (CSV / Text / AI Screenshot)
  const [showImporter, setShowImporter] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<LeagueFixture[] | null>(null);
  const [importDetectedLeague, setImportDetectedLeague] = useState<string | undefined>(undefined);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [autoCreateOpponents, setAutoCreateOpponents] = useState(true);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Selected opponent for comparison tab
  const activeOpponent = useMemo(
    () => opponents.find((o) => o.id === activeOpponentId) ?? opponents[0],
    [opponents, activeOpponentId]
  );
  const [compareOppId, setCompareOppId] = useState<string>(activeOpponent?.id ?? '');
  const compareOpponent = useMemo(
    () => opponents.find((o) => o.id === compareOppId) ?? activeOpponent,
    [opponents, compareOppId, activeOpponent]
  );

  const standingsData = useMemo(
    () => computeLeagueStandings(fixtures, clubName, opponents, activeSeason),
    [fixtures, clubName, opponents, activeSeason]
  );

  const upcomingOwn = useMemo(
    () => getUpcomingOwnFixtures(fixtures, clubName, activeSeason),
    [fixtures, clubName, activeSeason]
  );

  const nextMatch = upcomingOwn[0] ?? null;
  const nextOpponentName = nextMatch
    ? teamsMatch(nextMatch.homeTeam, clubName)
      ? nextMatch.awayTeam
      : nextMatch.homeTeam
    : null;
  const nextOpponentRow = useMemo(
    () =>
      nextOpponentName
        ? standingsData.standings.find((r) => teamsMatch(r.teamName, nextOpponentName)) ?? null
        : null,
    [standingsData.standings, nextOpponentName]
  );

  const briefing = useMemo(() => {
    if (!compareOpponent) return null;
    return computeOpponentLeagueBriefing(
      fixtures,
      matches,
      clubName,
      compareOpponent,
      opponents,
      activeSeason
    );
  }, [fixtures, matches, clubName, compareOpponent, opponents, activeSeason]);

  const knownTeamNames = useMemo(() => {
    const map = new Map<string, string>();
    map.set(normalizeTeamKey(clubName), clubName);
    for (const o of opponents) map.set(normalizeTeamKey(o.name), o.name);
    for (const f of fixtures) {
      map.set(normalizeTeamKey(f.homeTeam), f.homeTeam);
      map.set(normalizeTeamKey(f.awayTeam), f.awayTeam);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'de'));
  }, [clubName, opponents, fixtures]);

  const filteredFixtures = useMemo(() => {
    const seasonScoped = fixtures.filter(
      (f) => activeSeason === 'alle' || f.season === activeSeason
    );
    const list = seasonScoped.filter((f) => {
      if (scheduleFilter === 'upcoming_own') {
        return f.status === 'scheduled' && isOwnTeamFixture(f, clubName);
      }
      if (scheduleFilter === 'own') return isOwnTeamFixture(f, clubName);
      if (scheduleFilter === 'rivals') return !isOwnTeamFixture(f, clubName);
      return true;
    });

    return list.slice().sort((a, b) => {
      if (scheduleFilter === 'upcoming_own') {
        return a.date.localeCompare(b.date) || (a.matchday ?? 0) - (b.matchday ?? 0);
      }
      return b.date.localeCompare(a.date) || (b.matchday ?? 0) - (a.matchday ?? 0);
    });
  }, [fixtures, activeSeason, scheduleFilter, clubName]);

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateLeagueMeta({
      leagueName: metaLeagueName.trim() || undefined,
      externalTeamUrl: metaTeamUrl.trim() || undefined,
    });
    setShowMetaEditor(false);
  };

  const handleAddFixture = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addHome.trim() || !addAway.trim()) return;
    const newFix: LeagueFixture = {
      id: `fix_man_${Date.now().toString(36)}`,
      season: effectiveSeason,
      matchday: addMatchday ? Math.max(1, Math.min(60, Number(addMatchday))) : undefined,
      date: addDate || new Date().toISOString().slice(0, 10),
      time: addTime || undefined,
      competition: addComp,
      homeTeam: addHome.trim(),
      awayTeam: addAway.trim(),
      status: addPlayed ? 'played' : 'scheduled',
      homeGoals: addPlayed ? Math.max(0, Math.min(30, Number(addHomeGoals) || 0)) : undefined,
      awayGoals: addPlayed ? Math.max(0, Math.min(30, Number(addAwayGoals) || 0)) : undefined,
    };
    const { merged } = mergeLeagueFixtures(fixtures, [newFix]);
    onReplaceFixtures(merged);
    if (autoCreateOpponents) {
      const otherTeams = [newFix.homeTeam, newFix.awayTeam].filter(
        (t) => !teamsMatch(t, clubName)
      );
      if (otherTeams.length > 0) onEnsureOpponentsFromNames(otherTeams);
    }
    setAddAway('');
    setShowAddForm(false);
  };

  const handleSaveInlineScore = (fixtureId: string) => {
    const hg = Math.max(0, Math.min(30, Number(scoreHomeDraft) || 0));
    const ag = Math.max(0, Math.min(30, Number(scoreAwayDraft) || 0));
    const next = fixtures.map((f) =>
      f.id === fixtureId
        ? { ...f, status: 'played' as const, homeGoals: hg, awayGoals: ag }
        : f
    );
    onReplaceFixtures(next);
    setScoringFixtureId(null);
  };

  const handleDeleteFixture = (fixtureId: string) => {
    onReplaceFixtures(fixtures.filter((f) => f.id !== fixtureId));
  };

  const handleParseTextOffline = () => {
    setImportError(null);
    setImportSuccessMsg(null);
    if (!importText.trim()) {
      setImportError('Bitte füge zuerst einen Spielplan (Text oder CSV) ein.');
      return;
    }
    const parsed = parseLeagueFixturesFromText(importText, effectiveSeason, 'Liga');
    setImportWarnings(parsed.warnings);
    if (parsed.fixtures.length === 0) {
      setImportError(
        'Keine Partien erkannt. Tipp: Nutze das Format „13.09.2026 Team A - Team B 2:1“ oder lade eine CSV-Datei hoch.'
      );
      setImportPreview(null);
      return;
    }
    setImportPreview(parsed.fixtures);
    setImportDetectedLeague(undefined);
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccessMsg(null);
    try {
      const text = await file.text();
      setImportText(text);
      const parsed = parseLeagueFixturesFromText(text, effectiveSeason, 'Liga');
      setImportWarnings(parsed.warnings);
      if (parsed.fixtures.length === 0) {
        setImportError('In der CSV-Datei wurden keine gültigen Partien erkannt.');
        setImportPreview(null);
      } else {
        setImportPreview(parsed.fixtures);
        setImportDetectedLeague(undefined);
      }
    } catch {
      setImportError('CSV-Datei konnte nicht gelesen werden.');
    } finally {
      e.target.value = '';
    }
  };

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccessMsg(null);

    const currentUser = auth.currentUser;
    if (!currentUser) {
      setImportError(
        'Für den KI-Screenshot-Import ist eine Anmeldung erforderlich. CSV- und Text-Import funktionieren jederzeit offline ohne Anmeldung.'
      );
      e.target.value = '';
      return;
    }

    setImportLoading(true);
    try {
      const base64 = await fileToBase64(file);
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/ai/parse-league-fixtures', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: base64,
          imageMimeType: file.type || 'image/png',
          ownClubName: clubName,
          defaultSeason: effectiveSeason,
        }),
      });
      const data = (await resp.json()) as {
        error?: string;
        leagueName?: string;
        fixtures?: LeagueFixture[];
      };
      if (!resp.ok) {
        setImportError(data.error || 'Screenshot konnte nicht ausgewertet werden.');
        return;
      }
      const list = Array.isArray(data.fixtures) ? data.fixtures : [];
      if (list.length === 0) {
        setImportError('Auf dem Screenshot wurden keine Spielpaarungen erkannt.');
        return;
      }
      setImportPreview(list);
      setImportDetectedLeague(data.leagueName);
      setImportWarnings([]);
    } catch {
      setImportError('Verbindung zum KI-Import fehlgeschlagen. Bitte versuche es erneut.');
    } finally {
      setImportLoading(false);
      e.target.value = '';
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview || importPreview.length === 0) return;
    const { merged, addedCount, updatedCount } = mergeLeagueFixtures(fixtures, importPreview);
    onReplaceFixtures(merged);

    if (importDetectedLeague && !leagueName) {
      onUpdateLeagueMeta({ leagueName: importDetectedLeague, externalTeamUrl });
      setMetaLeagueName(importDetectedLeague);
    }

    if (autoCreateOpponents) {
      const teamNames = new Set<string>();
      for (const f of importPreview) {
        if (!teamsMatch(f.homeTeam, clubName)) teamNames.add(f.homeTeam);
        if (!teamsMatch(f.awayTeam, clubName)) teamNames.add(f.awayTeam);
      }
      if (teamNames.size > 0) {
        onEnsureOpponentsFromNames(Array.from(teamNames));
      }
    }

    setImportSuccessMsg(
      `${addedCount} neue Partien hinzugefügt, ${updatedCount} bestehende aktualisiert.`
    );
    setImportPreview(null);
    setImportText('');
  };

  return (
    <div className="space-y-5">
      {/* Header + League Meta */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span>{clubName}</span>
            <span>·</span>
            <span>{leagueName || 'Staffel noch nicht benannt'}</span>
            <span>·</span>
            <span className="font-mono">Saison {effectiveSeason}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Liga, Spielplan &amp; Gegner-Tracking
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Tracke kommende Spiele und alle Ergebnisse deiner Staffel — Elo, Strength-of-Schedule
            und Quervergleiche fließen direkt in deine Sieg-Prognose ein.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {externalTeamUrl && (
            <a
              href={externalTeamUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              fussball.de öffnen
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              setMetaLeagueName(leagueName ?? '');
              setMetaTeamUrl(externalTeamUrl ?? '');
              setShowMetaEditor((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            Staffel &amp; Link
          </button>
          <button
            type="button"
            data-testid="open-league-import-btn"
            onClick={() => {
              setShowImporter((v) => !v);
              setShowAddForm(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Import (CSV / Screenshot)
          </button>
          <button
            type="button"
            data-testid="open-add-fixture-btn"
            onClick={() => {
              setShowAddForm((v) => !v);
              setShowImporter(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Spiel eintragen
          </button>
        </div>
      </div>

      {/* Staffel & fussball.de URL Editor */}
      {showMetaEditor && (
        <form
          onSubmit={handleSaveMeta}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Staffel-Infos &amp; fussball.de-Team-Link für {clubName}
            </h2>
            <button
              type="button"
              onClick={() => setShowMetaEditor(false)}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Liga / Staffelname
              </label>
              <input
                type="text"
                value={metaLeagueName}
                onChange={(e) => setMetaLeagueName(e.target.value)}
                placeholder="z. B. C-Junioren Kreisliga Groß-Gerau"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                fussball.de Team- oder Staffel-URL (Direktzugriff)
              </label>
              <input
                type="url"
                value={metaTeamUrl}
                onChange={(e) => setMetaTeamUrl(e.target.value)}
                placeholder="https://www.fussball.de/mannschaft/..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowMetaEditor(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Speichern
            </button>
          </div>
        </form>
      )}

      {/* 3-Way Smart Importer (Screenshot Vision + CSV + Text) */}
      {showImporter && (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                Spielplan &amp; Staffel-Ergebnisse importieren
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Lade einen <strong>fussball.de-Screenshot</strong> hoch (KI Vision), importiere
                eine <strong>DFBnet-CSV</strong> oder füge Spieltage direkt als Text ein. Bestehende
                Spiele werden automatisch aktualisiert statt dupliziert.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImporter(false)}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleScreenshotUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={importLoading}
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors"
            >
              {importLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ImageIcon className="w-4 h-4" aria-hidden="true" />
              )}
              Screenshot / Foto auslesen (KI)
            </button>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(e) => void handleCsvFileUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              CSV / Text-Datei laden (Offline)
            </button>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Oder Spielplan / Ergebnisse direkt einfügen (CSV mit Semikolon oder Zeilen wie
              „13.09.2026 Team A - Team B 3:1“):
            </label>
            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`Spieltag 8\n27.12.2026 11:00 ${clubName} - FC Viktoria Bergheim -:-`}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={autoCreateOpponents}
                  onChange={(e) => setAutoCreateOpponents(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                Neue Mannschaften automatisch als Gegnerprofil anlegen
              </label>
              <button
                type="button"
                onClick={handleParseTextOffline}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Vorschau erstellen
              </button>
            </div>
          </div>

          {importError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {importError}
            </div>
          )}

          {importSuccessMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{importSuccessMsg}</span>
            </div>
          )}

          {importWarnings.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-0.5">
              {importWarnings.slice(0, 4).map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {importPreview && importPreview.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                <span className="text-xs font-semibold text-slate-800">
                  Vorschau: {importPreview.length} Partien erkannt
                  {importDetectedLeague ? ` · ${importDetectedLeague}` : ''}
                </span>
                <button
                  type="button"
                  data-testid="confirm-league-import-btn"
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {importPreview.length} Partien übernehmen
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs">
                {importPreview.map((f) => (
                  <div
                    key={f.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                  >
                    <span className="font-mono text-slate-500 shrink-0">
                      {f.matchday ? `ST ${f.matchday} · ` : ''}
                      {formatGermanDate(f.date)}
                    </span>
                    <span className="flex-1 text-slate-900 truncate">
                      <strong className={teamsMatch(f.homeTeam, clubName) ? 'text-emerald-800' : ''}>
                        {f.homeTeam}
                      </strong>{' '}
                      –{' '}
                      <strong className={teamsMatch(f.awayTeam, clubName) ? 'text-emerald-800' : ''}>
                        {f.awayTeam}
                      </strong>
                    </span>
                    <span className="font-mono font-semibold text-slate-800 shrink-0">
                      {f.status === 'played' && typeof f.homeGoals === 'number'
                        ? `${f.homeGoals}:${f.awayGoals}`
                        : f.status === 'postponed'
                          ? 'Verlegt'
                          : 'Offen'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Add Single Fixture Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddFixture}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Einzelnes Spiel / Gegner-Ergebnis eintragen
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <datalist id="known-league-teams">
            {knownTeamNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Spieltag</label>
              <input
                type="number"
                min={1}
                max={60}
                value={addMatchday}
                onChange={(e) => setAddMatchday(e.target.value)}
                placeholder="z. B. 8"
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Datum</label>
              <input
                type="date"
                required
                value={addDate}
                onChange={(e) => setAddDate(e.target.value)}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Anstoß</label>
              <input
                type="time"
                value={addTime}
                onChange={(e) => setAddTime(e.target.value)}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Wettbewerb</label>
              <select
                value={addComp}
                onChange={(e) => setAddComp(e.target.value as FixtureCompetition)}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="Liga">Liga</option>
                <option value="Pokal">Pokal</option>
                <option value="Testspiel">Testspiel</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Heimmannschaft</label>
                <button
                  type="button"
                  onClick={() => setAddHome(clubName)}
                  className="text-[11px] text-emerald-700 hover:underline"
                >
                  Eigenes Team
                </button>
              </div>
              <input
                type="text"
                list="known-league-teams"
                required
                value={addHome}
                onChange={(e) => setAddHome(e.target.value)}
                placeholder="Heimteam"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Gastmannschaft</label>
                <button
                  type="button"
                  onClick={() => setAddAway(clubName)}
                  className="text-[11px] text-emerald-700 hover:underline"
                >
                  Eigenes Team
                </button>
              </div>
              <input
                type="text"
                list="known-league-teams"
                required
                value={addAway}
                onChange={(e) => setAddAway(e.target.value)}
                placeholder="Gastteam"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={addPlayed}
                  onChange={(e) => setAddPlayed(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                Bereits gespielt (Ergebnis eintragen)
              </label>
              {addPlayed && (
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={addHomeGoals}
                    onChange={(e) => setAddHomeGoals(e.target.value)}
                    className="w-14 px-2 py-1 text-sm text-center font-mono border border-slate-300 rounded-md"
                  />
                  <span className="font-bold text-slate-500">:</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={addAwayGoals}
                    onChange={(e) => setAddAwayGoals(e.target.value)}
                    className="w-14 px-2 py-1 text-sm text-center font-mono border border-slate-300 rounded-md"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Spiel speichern
            </button>
          </div>
        </form>
      )}

      {/* Next Upcoming Match Hero Card */}
      {nextMatch && nextOpponentName && (
        <div
          data-testid="next-match-card"
          className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white rounded-2xl p-4 sm:p-5 shadow-sm border border-slate-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-semibold">
                  <Calendar className="w-3 h-3" aria-hidden="true" />
                  Nächstes Spiel
                </span>
                <span className="text-slate-300 font-mono">
                  {nextMatch.matchday ? `Spieltag ${nextMatch.matchday} · ` : ''}
                  {formatGermanDate(nextMatch.date)}
                  {nextMatch.time ? ` · ${nextMatch.time} Uhr` : ''}
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 text-[11px] font-medium">
                  {teamsMatch(nextMatch.homeTeam, clubName) ? 'Heimspiel' : 'Auswärtsspiel'}
                </span>
              </div>

              <div className="text-lg sm:text-xl font-bold tracking-tight">
                {nextMatch.homeTeam}{' '}
                <span className="text-emerald-400 font-normal mx-1">vs.</span>{' '}
                {nextMatch.awayTeam}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                {nextOpponentRow ? (
                  <>
                    <span>
                      Gegner aktuell <strong>Platz {nextOpponentRow.rank}</strong> (
                      {nextOpponentRow.points} Pkt. · Elo {nextOpponentRow.eloRating})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      Form:{' '}
                      {nextOpponentRow.form.map((ch, i) => (
                        <FormPill key={i} ch={ch} />
                      ))}
                    </span>
                  </>
                ) : (
                  <span>Noch keine Liga-Spiele für {nextOpponentName} erfasst.</span>
                )}
              </div>
              {nextMatch.notes && (
                <p className="text-xs text-slate-300/90 italic pt-0.5">{nextMatch.notes}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="prepare-next-match-btn"
                onClick={() => onPrepareOpponentTactics(nextOpponentName)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors whitespace-nowrap"
              >
                <Target className="w-4 h-4" aria-hidden="true" />
                Taktik &amp; Aufstellung vorbereiten
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'table' as const,
              label: `Staffel-Tabelle & Stärke (${standingsData.standings.length})`,
              icon: Trophy,
            },
            {
              id: 'comparison' as const,
              label: 'Gegner-Quervergleich',
              icon: GitCompare,
            },
            {
              id: 'schedule' as const,
              label: `Spielplan & Ergebnisse (${fixtures.length})`,
              icon: Calendar,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`league-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Standings + Strength Ratings */}
      {activeTab === 'table' && (
        <div className="space-y-4">
          {standingsData.standings.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Noch keine gespielten Staffel-Ergebnisse vorhanden.
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Importiere Spieltage per Screenshot, CSV oder Text — sobald Ergebnisse vorliegen,
                berechnet TaktikPuls automatisch Tabelle, Elo-Rating und stärkebereinigte Offensiv-/Defensiv-Indizes.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3 w-10">Pl.</th>
                      <th className="py-2.5 px-3">Mannschaft</th>
                      <th className="py-2.5 px-2 text-center">Sp</th>
                      <th className="py-2.5 px-2 text-center hidden sm:table-cell">S-U-N</th>
                      <th className="py-2.5 px-2 text-center">Tore</th>
                      <th className="py-2.5 px-2 text-center">Diff</th>
                      <th className="py-2.5 px-2 text-center">Pkt</th>
                      <th className="py-2.5 px-2 text-center hidden md:table-cell">Form</th>
                      <th className="py-2.5 px-2 text-center" title="Stärkebereinigtes Elo-Rating">
                        Elo
                      </th>
                      <th
                        className="py-2.5 px-2 text-center hidden lg:table-cell"
                        title="Strength-of-Schedule bereinigter Offensiv- / Defensiv-Index (1,00 = Liga-Schnitt)"
                      >
                        Off / Def
                      </th>
                      <th className="py-2.5 px-3 text-right">Aktion</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {standingsData.standings.map((row) => {
                      const isActiveOpp =
                        activeOpponent && teamsMatch(row.teamName, activeOpponent.name);
                      return (
                        <tr
                          key={row.teamKey}
                          className={
                            row.isOwnTeam
                              ? 'bg-emerald-50/70 font-semibold'
                              : isActiveOpp
                                ? 'bg-amber-50/60'
                                : 'hover:bg-slate-50'
                          }
                        >
                          <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums">
                            {row.rank}.
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <span className="text-slate-900 font-medium">{row.teamName}</span>
                              {row.isOwnTeam && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-emerald-700 text-white">
                                  Wir
                                </span>
                              )}
                              {isActiveOpp && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-600 text-white">
                                  Aktiver Gegner
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-700">
                            {row.played}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-600 hidden sm:table-cell">
                            {row.wins}-{row.draws}-{row.losses}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-700">
                            {row.goalsFor}:{row.goalsAgainst}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-700">
                            {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono font-bold tabular-nums text-slate-900">
                            {row.points}
                          </td>
                          <td className="py-2.5 px-2 hidden md:table-cell">
                            <div className="flex items-center justify-center gap-1">
                              {row.form.map((c, idx) => (
                                <FormPill key={idx} ch={c} />
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                                row.eloRating >= 1530
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : row.eloRating <= 1470
                                    ? 'bg-rose-100 text-rose-900'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {row.eloRating}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px] hidden lg:table-cell">
                            <span className="text-emerald-800">
                              {row.attackIndex.toFixed(2).replace('.', ',')}
                            </span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span
                              className={
                                row.defenseIndex <= 0.92
                                  ? 'text-emerald-800'
                                  : row.defenseIndex >= 1.12
                                    ? 'text-rose-700'
                                    : 'text-slate-700'
                              }
                            >
                              {row.defenseIndex.toFixed(2).replace('.', ',')}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {!row.isOwnTeam && (
                              <button
                                type="button"
                                onClick={() => onPrepareOpponentTactics(row.teamName)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors whitespace-nowrap"
                              >
                                <Target className="w-3 h-3" aria-hidden="true" />
                                Taktik
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-50 border-t border-slate-200 px-4 py-2.5 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Elo</strong> &amp; <strong>Off/Def-Index</strong> berücksichtigen die
                  Stärke der jeweiligen Gegner (Strength of Schedule). Defensiv-Index &lt; 1,00 =
                  stärker als Liga-Schnitt (Ø {standingsData.leagueAvgGoalsPerTeam.toFixed(2).replace('.', ',')} Tore/Team).
                </span>
                <span className="font-mono">{standingsData.playedFixtureCount} Liga-Spiele ausgewertet</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Cross-Comparison & Opponent Briefing */}
      {activeTab === 'comparison' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-slate-700">Gegner analysieren:</label>
              <select
                value={compareOpponent?.id ?? ''}
                onChange={(e) => setCompareOppId(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg"
              >
                {opponents.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            {compareOpponent && (
              <button
                type="button"
                onClick={() => onPrepareOpponentTactics(compareOpponent.name)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Target className="w-3.5 h-3.5" aria-hidden="true" />
                Aufstellung gegen {compareOpponent.name} planen
              </button>
            )}
          </div>

          {briefing && (
            <>
              {/* KPI Summary Grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Liga-Rang &amp; Elo</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {briefing.standing
                      ? `Platz ${briefing.standing.rank} · ${briefing.standing.eloRating}`
                      : 'Keine Daten'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Elo-Diff zu uns:{' '}
                    <strong className={briefing.eloDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {briefing.eloDelta >= 0 ? `+${briefing.eloDelta}` : briefing.eloDelta}
                    </strong>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">SOS Offensiv / Defensiv</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {briefing.standing
                      ? `${briefing.standing.attackIndex.toFixed(2).replace('.', ',')} / ${briefing.standing.defenseIndex.toFixed(2).replace('.', ',')}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    1,00 = Liga-Schnitt
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Einfluss auf xG / xGA</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {briefing.xgfAdjustment >= 0 ? '+' : ''}
                    {briefing.xgfAdjustment.toFixed(2).replace('.', ',')} /{' '}
                    {briefing.xgaAdjustment >= 0 ? '+' : ''}
                    {briefing.xgaAdjustment.toFixed(2).replace('.', ',')}
                  </div>
                  <div className="mt-1">
                    <ConfidenceIndicator level={briefing.confidence} />
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Gemeinsame Gegner</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {briefing.commonOpponents.length} Teams
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Direktduelle: {briefing.headToHead.wins}S-{briefing.headToHead.draws}U-
                    {briefing.headToHead.losses}N
                  </div>
                </div>
              </div>

              {/* Tactical Signals */}
              {briefing.tacticalSignals.length > 0 && (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                    Statistische Liga-Signale für deinen Matchplan
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-800">
                    {briefing.tacticalSignals.map((sig, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-emerald-700 font-bold">•</span>
                        <span>{sig}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Common Opponents Cross-Comparison Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">
                    Quervergleich: Gemeinsame Gegner ({clubName} vs. {briefing.opponentName})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Wie haben wir und {briefing.opponentName} jeweils gegen dieselben Staffel-Teams
                    abgeschnitten?
                  </p>
                </div>
                {briefing.commonOpponents.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Noch keine gemeinsamen Liga-Gegner erfasst. Trage weitere Staffel-Ergebnisse
                    ein, um Quervergleiche freizuschalten.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase bg-slate-50/50">
                          <th className="py-2 px-4">Gemeinsamer Gegner</th>
                          <th className="py-2 px-3">{clubName}</th>
                          <th className="py-2 px-3">{briefing.opponentName}</th>
                          <th className="py-2 px-3 text-right">Tendenz</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {briefing.commonOpponents.map((c) => (
                          <tr key={c.commonTeamName} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-medium text-slate-900">
                              {c.commonTeamName}
                              {c.commonTeamRank && (
                                <span className="ml-1.5 text-[11px] font-mono text-slate-500">
                                  (Pl. {c.commonTeamRank})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono">
                              <div className="flex flex-wrap gap-1.5">
                                {c.ownMatches.map((m, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-800"
                                  >
                                    <FormPill ch={m.result} />
                                    {m.goalsFor}:{m.goalsAgainst} ({m.isHome ? 'H' : 'A'})
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono">
                              <div className="flex flex-wrap gap-1.5">
                                {c.targetOpponentMatches.map((m, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-800"
                                  >
                                    <FormPill ch={m.result} />
                                    {m.goalsFor}:{m.goalsAgainst} ({m.isHome ? 'H' : 'A'})
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  c.edge === 'vorteil'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : c.edge === 'nachteil'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {c.edge === 'vorteil'
                                  ? 'Vorteil für uns'
                                  : c.edge === 'nachteil'
                                    ? 'Gegner stärker'
                                    : 'Ausgeglichen'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: Full Schedule & Quick Score Entry */}
      {activeTab === 'schedule' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'upcoming_own' as const, label: `Kommende Spiele (${upcomingOwn.length})` },
                { id: 'all' as const, label: 'Alle Staffel-Spiele' },
                { id: 'own' as const, label: `Nur ${clubName}` },
                { id: 'rivals' as const, label: 'Gegner untereinander' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setScheduleFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  scheduleFilter === f.id
                    ? 'bg-emerald-700 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {filteredFixtures.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Keine Spiele in diesem Filter vorhanden.
              </div>
            ) : (
              filteredFixtures.map((fix) => {
                const ownHome = teamsMatch(fix.homeTeam, clubName);
                const ownAway = teamsMatch(fix.awayTeam, clubName);
                const involvesOwn = ownHome || ownAway;
                const oppName = ownHome ? fix.awayTeam : ownAway ? fix.homeTeam : null;
                const isScoring = scoringFixtureId === fix.id;

                return (
                  <div
                    key={fix.id}
                    className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                      involvesOwn ? 'bg-emerald-50/30' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-mono">
                        {fix.matchday && <span>ST {fix.matchday}</span>}
                        <span>{formatGermanDate(fix.date)}</span>
                        {fix.time && <span>{fix.time} Uhr</span>}
                        <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-sans">
                          {fix.competition}
                        </span>
                      </div>
                      <div className="text-sm text-slate-900">
                        <span className={ownHome ? 'font-bold text-emerald-900' : 'font-medium'}>
                          {fix.homeTeam}
                        </span>{' '}
                        <span className="text-slate-400 mx-1">–</span>{' '}
                        <span className={ownAway ? 'font-bold text-emerald-900' : 'font-medium'}>
                          {fix.awayTeam}
                        </span>
                      </div>
                      {fix.notes && <div className="text-xs text-slate-500">{fix.notes}</div>}
                    </div>

                    <div className="flex items-center gap-2">
                      {isScoring ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={scoreHomeDraft}
                            onChange={(e) => setScoreHomeDraft(e.target.value)}
                            className="w-12 px-1.5 py-1 text-xs text-center font-mono border border-slate-300 rounded"
                          />
                          <span>:</span>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={scoreAwayDraft}
                            onChange={(e) => setScoreAwayDraft(e.target.value)}
                            className="w-12 px-1.5 py-1 text-xs text-center font-mono border border-slate-300 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveInlineScore(fix.id)}
                            className="px-2 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                          >
                            OK
                          </button>
                          <button
                            type="button"
                            onClick={() => setScoringFixtureId(null)}
                            className="p-1 text-slate-400 hover:text-slate-700"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : fix.status === 'played' && typeof fix.homeGoals === 'number' ? (
                        <button
                          type="button"
                          title="Ergebnis bearbeiten"
                          onClick={() => {
                            setScoringFixtureId(fix.id);
                            setScoreHomeDraft(String(fix.homeGoals ?? 0));
                            setScoreAwayDraft(String(fix.awayGoals ?? 0));
                          }}
                          className="px-2.5 py-1 rounded-md bg-slate-900 text-white font-mono text-xs font-bold tabular-nums hover:bg-slate-800"
                        >
                          {fix.homeGoals} : {fix.awayGoals}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setScoringFixtureId(fix.id);
                            setScoreHomeDraft('0');
                            setScoreAwayDraft('0');
                          }}
                          className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
                        >
                          Ergebnis eintragen
                        </button>
                      )}

                      {oppName && fix.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => onPrepareOpponentTactics(oppName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                        >
                          <Target className="w-3 h-3" aria-hidden="true" />
                          Taktik
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteFixture(fix.id)}
                        aria-label="Spiel entfernen"
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
