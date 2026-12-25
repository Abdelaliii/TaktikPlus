import React, { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, ClipboardList, Dices, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import {
  FitnessStatus,
  Player,
  PositionCode,
  PositionSplitStat,
  PreferredFoot,
  TeamBaseline,
} from '../types/tactics';
import { ALL_POSITIONS } from '../engine/formations';
import { getPlayerSplits } from '../engine/statsEngine';
import { NormalizedClassificationResponse } from '../engine/aiClassifier';
import { parseBulkPlayerList } from '../data/storage';
import { ConfidenceIndicator } from './ConfidenceIndicator';
import { PlayerAiInputBar } from './PlayerAiInputBar';
import { RatingHistorySparkline } from './RatingHistorySparkline';

interface SquadViewProps {
  players: Player[];
  splits: Map<string, PositionSplitStat>;
  baseline: TeamBaseline;
  onAddPlayers: (newPlayers: Player[]) => void;
  onUpdatePlayer: (playerId: string, patch: Partial<Player>) => void;
  onDeletePlayer: (playerId: string) => void;
  onGenerateRandomSquad: () => Promise<void> | void;
  isGeneratingSquad?: boolean;
  onGoToPitch?: () => void;
}

export function SquadView({
  players,
  splits,
  baseline,
  onAddPlayers,
  onUpdatePlayer,
  onDeletePlayer,
  onGenerateRandomSquad,
  isGeneratingSquad = false,
  onGoToPitch,
}: SquadViewProps) {
  // Quick-add form state
  const [name, setName] = useState('');
  const [number, setNumber] = useState(() => {
    const used = new Set(players.map((p) => p.number));
    let n = 1;
    while (used.has(n)) n += 1;
    return String(n);
  });
  const [pos1, setPos1] = useState<PositionCode>('ZM');
  const [pos2, setPos2] = useState<PositionCode | ''>('');
  const [foot, setFoot] = useState<PreferredFoot>('rechts');
  const [pace, setPace] = useState(7);
  const [technique, setTechnique] = useState(7);
  const [defense, setDefense] = useState(6);
  const [draftStatus, setDraftStatus] = useState<FitnessStatus>('fit');
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk paste drawer & random squad feedback
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [generatedNotice, setGeneratedNotice] = useState(false);

  // Search & filter
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'alle' | FitnessStatus | 'archiviert'>('alle');

  const activeCount = useMemo(() => players.filter((p) => !p.archived).length, [players]);
  const archivedCount = useMemo(() => players.filter((p) => Boolean(p.archived)).length, [players]);

  const filteredPlayers = useMemo(() => {
    return players
      .filter((p) => {
        if (statusFilter === 'archiviert') {
          if (!p.archived) return false;
        } else {
          if (p.archived) return false;
          if (statusFilter !== 'alle' && p.status !== statusFilter) return false;
        }
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            p.name.toLowerCase().includes(q) ||
            String(p.number).includes(q) ||
            p.primaryPositions.some((pos) => pos.toLowerCase().includes(q))
          );
        }
        return true;
      })
      .sort((a, b) => a.number - b.number);
  }, [players, search, statusFilter]);

  const handleApplyAiToQuickAdd = (result: NormalizedClassificationResponse) => {
    const p = result.patch;
    if (p.name) setName(p.name);
    if (p.number !== undefined) setNumber(String(p.number));
    if (p.primaryPositions && p.primaryPositions.length > 0) {
      setPos1(p.primaryPositions[0]);
      setPos2(p.primaryPositions[1] ?? '');
    }
    if (p.foot) setFoot(p.foot);
    if (p.pace !== undefined) setPace(p.pace);
    if (p.technique !== undefined) setTechnique(p.technique);
    if (p.defense !== undefined) setDefense(p.defense);
    if (p.status) setDraftStatus(p.status);
    setFormError(null);
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Bitte einen Spielernamen eingeben.');
      return;
    }
    const parsedNum = Number(number);
    if (!Number.isInteger(parsedNum) || parsedNum < 1 || parsedNum > 99) {
      setFormError('Rückennummer muss zwischen 1 und 99 liegen.');
      return;
    }

    const positions: PositionCode[] = pos2 && pos2 !== pos1 ? [pos1, pos2] : [pos1];
    const newPlayer: Player = {
      id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      number: parsedNum,
      foot,
      primaryPositions: positions,
      pace,
      technique,
      defense,
      status: draftStatus,
    };

    onAddPlayers([newPlayer]);
    setName('');
    setDraftStatus('fit');
    setFormError(null);
    const used = new Set([...players.map((p) => p.number), parsedNum]);
    let nextN = parsedNum + 1;
    while (used.has(nextN) && nextN < 99) nextN += 1;
    setNumber(String(nextN));
  };

  const handleBulkImport = () => {
    const existingNums = new Set(players.map((p) => p.number));
    const parsed = parseBulkPlayerList(bulkText, existingNums);
    if (parsed.length === 0) {
      setFormError('Keine gültigen Namen in der Liste erkannt.');
      return;
    }
    const created: Player[] = parsed.map((item, idx) => ({
      id: `p_${Date.now()}_${idx}`,
      name: item.name,
      number: item.number,
      foot: 'rechts',
      primaryPositions: [item.primaryPosition],
      pace: 6,
      technique: 6,
      defense: 6,
      status: 'fit',
    }));
    onAddPlayers(created);
    setBulkText('');
    setShowBulk(false);
    setFormError(null);
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Kader &amp; Spielerprofile
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Schlanke Basisprofile (3 Regler, Stichworte oder Sprachnotiz) — die strategische Tiefe
            entsteht aus den erfassten Spiel-Splits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="generate-random-squad-btn"
            disabled={isGeneratingSquad}
            onClick={async () => {
              await onGenerateRandomSquad();
              setGeneratedNotice(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isGeneratingSquad ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Dices className="w-4 h-4" aria-hidden="true" />
            )}
            15 Zufalls-Spieler
          </button>

          <button
            type="button"
            onClick={() => setShowBulk((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
            Namensliste einfügen
          </button>
        </div>
      </div>

      {generatedNotice && (
        <div
          role="status"
          data-testid="random-squad-notice"
          className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <span>
            <strong>15 ausgewogene Zufalls-Spieler erstellt</strong> (2 TW, 5 Abwehr, 4 Mittelfeld,
            4 Offensive) und gespeichert. Freie Positionen auf dem Taktikfeld wurden automatisch
            besetzt.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onGoToPitch && (
              <button
                type="button"
                onClick={onGoToPitch}
                className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap"
              >
                Auf Taktikfeld simulieren
              </button>
            )}
            <button
              type="button"
              onClick={() => setGeneratedNotice(false)}
              className="text-emerald-800 font-medium hover:underline px-1"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Bulk Paste Drawer */}
      {showBulk && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Schnell-Import über Namensliste
            </h2>
            <span className="text-xs text-slate-500">
              Format pro Zeile: z. B. &bdquo;12 Tim Bauer (IV)&ldquo; oder einfach &bdquo;Max
              Weber&ldquo;
            </span>
          </div>
          <label htmlFor="bulk-player-input" className="sr-only">
            Spielerliste zum Einfügen
          </label>
          <textarea
            id="bulk-player-input"
            rows={4}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`20 Tim Bauer (IV)\n21 Marco Klein (LA)\n22 Paul Seidel (ST)`}
            className="w-full text-sm font-mono border border-slate-200 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBulk(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Abbrechen
            </button>
            <button
              type="button"
              onClick={handleBulkImport}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              Spieler importieren
            </button>
          </div>
        </div>
      )}

      {/* Low-Friction Quick-Add Form */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Quick-Add Spieler</h2>
          <span className="text-xs text-slate-500">Pflichtfelder: Name, Nr., Hauptposition</span>
        </div>

        {/* AI Keyword / Voice Auto-Fill Bar */}
        <div className="pb-3 border-b border-slate-100">
          <PlayerAiInputBar
            mode="create"
            onApplyResult={handleApplyAiToQuickAdd}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="qa-name" className="block text-xs font-medium text-slate-600 mb-1">
              Name
            </label>
            <input
              id="qa-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="z. B. Moritz Keller"
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="md:col-span-1">
            <label htmlFor="qa-number" className="block text-xs font-medium text-slate-600 mb-1">
              Nr.
            </label>
            <input
              id="qa-number"
              type="number"
              min={1}
              max={99}
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              className="w-full text-sm font-mono tabular-nums border border-slate-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="qa-pos1" className="block text-xs font-medium text-slate-600 mb-1">
              Hauptpos.
            </label>
            <select
              id="qa-pos1"
              value={pos1}
              onChange={(e) => setPos1(e.target.value as PositionCode)}
              className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {ALL_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="qa-pos2" className="block text-xs font-medium text-slate-600 mb-1">
              Nebenpos. (opt.)
            </label>
            <select
              id="qa-pos2"
              value={pos2}
              onChange={(e) => setPos2(e.target.value as PositionCode | '')}
              className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="">Keine</option>
              {ALL_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="qa-foot" className="block text-xs font-medium text-slate-600 mb-1">
              Starker Fuß
            </label>
            <select
              id="qa-foot"
              value={foot}
              onChange={(e) => setFoot(e.target.value as PreferredFoot)}
              className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="rechts">Rechts</option>
              <option value="links">Links</option>
              <option value="beidfüßig">Beidfüßig</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Hinzufügen
            </button>
          </div>
        </div>

        {/* 3 Compact Base Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2 border-t border-slate-100">
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <label htmlFor="qa-pace" className="text-slate-600">
                Tempo / Dynamik
              </label>
              <span className="font-mono font-semibold tabular-nums text-slate-900">{pace}/10</span>
            </div>
            <input
              id="qa-pace"
              type="range"
              min={1}
              max={10}
              value={pace}
              onChange={(e) => setPace(Number(e.target.value))}
              className="w-full tactical-slider"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <label htmlFor="qa-tech" className="text-slate-600">
                Technik / Spielaufbau
              </label>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {technique}/10
              </span>
            </div>
            <input
              id="qa-tech"
              type="range"
              min={1}
              max={10}
              value={technique}
              onChange={(e) => setTechnique(Number(e.target.value))}
              className="w-full tactical-slider"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <label htmlFor="qa-def" className="text-slate-600">
                Zweikampf / Defensivstärke
              </label>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {defense}/10
              </span>
            </div>
            <input
              id="qa-def"
              type="range"
              min={1}
              max={10}
              value={defense}
              onChange={(e) => setDefense(Number(e.target.value))}
              className="w-full tactical-slider"
            />
          </div>
        </div>

        {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}
      </form>

      {/* Filter Toolbar & High-Density Squad Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="squad-search" className="sr-only">
              Kader durchsuchen
            </label>
            <input
              id="squad-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Spieler, Nummer oder Position..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'alle', label: `Aktiv (${activeCount})` },
                { id: 'fit', label: 'Fit' },
                { id: 'angeschlagen', label: 'Angeschlagen' },
                { id: 'fehlt', label: 'Fehlt' },
                { id: 'archiviert', label: `Archiviert (${archivedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`squad-filter-${tab.id}`}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredPlayers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">Keine Spieler gefunden</p>
            <p className="text-xs text-slate-500">
              Filter zurücksetzen oder oben einen neuen Spieler im Quick-Add erfassen.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (< 768px) — zero horizontal overflow, thumb-friendly touch targets */}
            <div className="md:hidden divide-y divide-slate-100" data-testid="squad-mobile-cards">
              {filteredPlayers.map((p) => {
                const pSplits = getPlayerSplits(p.id, splits);
                const topSplit = pSplits[0] ?? null;

                return (
                  <div key={p.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-slate-900 text-white font-mono text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                          {p.number}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 flex items-center flex-wrap gap-1.5">
                            <span className="truncate">{p.name}</span>
                            {p.archived && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                Archiv
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center flex-wrap gap-1.5 mt-0.5">
                            <span className="font-mono font-semibold text-slate-700">
                              {p.primaryPositions.join(' / ')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Fuß: {p.foot}</span>
                          </div>
                          <RatingHistorySparkline history={p.ratingHistory} compact />
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdatePlayer(p.id, { archived: !p.archived })}
                          aria-label={
                            p.archived
                              ? `Spieler ${p.name} reaktivieren`
                              : `Spieler ${p.name} archivieren`
                          }
                          className="p-2 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
                        >
                          {p.archived ? (
                            <ArchiveRestore className="w-4 h-4" />
                          ) : (
                            <Archive className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePlayer(p.id)}
                          aria-label={`Spieler ${p.name} entfernen`}
                          className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* 3 Touch-Friendly Rating Selects */}
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { field: 'pace', label: 'Tempo' },
                          { field: 'technique', label: 'Technik' },
                          { field: 'defense', label: 'Zweikampf' },
                        ] as const
                      ).map(({ field, label }) => (
                        <div key={field} className="space-y-1">
                          <label
                            htmlFor={`mobile-${p.id}-${field}`}
                            className="block text-[11px] font-medium text-slate-500"
                          >
                            {label}
                          </label>
                          <select
                            id={`mobile-${p.id}-${field}`}
                            value={p[field]}
                            onChange={(e) =>
                              onUpdatePlayer(p.id, { [field]: Number(e.target.value) })
                            }
                            className="w-full min-h-[38px] font-mono text-xs font-semibold tabular-nums border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          >
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                              <option key={val} value={val}>
                                {val}/10
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>

                    {/* Status + Empirical Split Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <div className="min-w-0">
                        {topSplit ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-mono tabular-nums text-slate-800">
                              <strong className="font-sans font-semibold">
                                {topSplit.position}
                              </strong>
                              <span className="text-slate-400"> · </span>
                              <span
                                className={
                                  topSplit.rawGF90 > baseline.goalsForPer90 + 0.25
                                    ? 'text-emerald-700 font-semibold'
                                    : ''
                                }
                              >
                                {topSplit.rawGF90.toFixed(2).replace('.', ',')} GF
                              </span>
                              <span className="text-slate-400"> / </span>
                              <span
                                className={
                                  topSplit.rawGA90 < baseline.goalsAgainstPer90 - 0.25
                                    ? 'text-emerald-700 font-semibold'
                                    : ''
                                }
                              >
                                {topSplit.rawGA90.toFixed(2).replace('.', ',')} GA
                              </span>
                            </div>
                            <ConfidenceIndicator
                              level={topSplit.confidence}
                              minutes={topSplit.minutes}
                            />
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Noch keine Einsatzminuten</span>
                        )}
                      </div>

                      <div className="shrink-0">
                        <label className="sr-only" htmlFor={`mobile-status-${p.id}`}>
                          Status von {p.name}
                        </label>
                        <select
                          id={`mobile-status-${p.id}`}
                          value={p.status}
                          onChange={(e) =>
                            onUpdatePlayer(p.id, { status: e.target.value as FitnessStatus })
                          }
                          className={`min-h-[38px] text-xs font-medium border rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                            p.status === 'fit'
                              ? 'border-slate-200 text-slate-800'
                              : p.status === 'angeschlagen'
                                ? 'border-amber-300 text-amber-800'
                                : 'border-rose-300 text-rose-700'
                          }`}
                        >
                          <option value="fit">Fit</option>
                          <option value="angeschlagen">Angeschlagen</option>
                          <option value="fehlt">Fehlt</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop High-Density Table (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pl-4 pr-2 w-12">#</th>
                    <th className="py-2.5 px-3">Spieler</th>
                    <th className="py-2.5 px-3">Positionen</th>
                    <th className="py-2.5 px-3 text-center">Tempo</th>
                    <th className="py-2.5 px-3 text-center">Technik</th>
                    <th className="py-2.5 px-3 text-center">Zweikampf</th>
                    <th className="py-2.5 px-3">Stärkster Empirie-Split</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-2 pr-4 w-10">
                      <span className="sr-only">Aktionen</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredPlayers.map((p) => {
                    const pSplits = getPlayerSplits(p.id, splits);
                    const topSplit = pSplits[0] ?? null;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 pl-4 pr-2 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          {p.number}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 flex items-center gap-1.5">
                            <span>{p.name}</span>
                            {p.archived && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                Archiv
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400">Fuß: {p.foot}</div>
                          <RatingHistorySparkline history={p.ratingHistory} compact />
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-slate-700">
                          {p.primaryPositions.join(' / ')}
                        </td>
                        {(['pace', 'technique', 'defense'] as const).map((field) => (
                          <td key={field} className="py-3 px-2 text-center">
                            <label className="sr-only" htmlFor={`${p.id}-${field}`}>
                              {field} von {p.name}
                            </label>
                            <select
                              id={`${p.id}-${field}`}
                              value={p[field]}
                              onChange={(e) =>
                                onUpdatePlayer(p.id, { [field]: Number(e.target.value) })
                              }
                              className="font-mono text-xs tabular-nums border border-slate-200 rounded px-1.5 py-1 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            >
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                                <option key={val} value={val}>
                                  {val}
                                </option>
                              ))}
                            </select>
                          </td>
                        ))}
                        <td className="py-3 px-3">
                          {topSplit ? (
                            <div className="space-y-0.5">
                              <div className="text-xs font-mono tabular-nums text-slate-800">
                                <strong className="font-sans font-semibold">
                                  {topSplit.position}
                                </strong>
                                <span className="text-slate-400"> · </span>
                                <span
                                  className={
                                    topSplit.rawGF90 > baseline.goalsForPer90 + 0.25
                                      ? 'text-emerald-700 font-semibold'
                                      : ''
                                  }
                                >
                                  {topSplit.rawGF90.toFixed(2).replace('.', ',')} GF
                                </span>
                                <span className="text-slate-400"> / </span>
                                <span
                                  className={
                                    topSplit.rawGA90 < baseline.goalsAgainstPer90 - 0.25
                                      ? 'text-emerald-700 font-semibold'
                                      : ''
                                  }
                                >
                                  {topSplit.rawGA90.toFixed(2).replace('.', ',')} GA
                                </span>
                              </div>
                              <ConfidenceIndicator
                                level={topSplit.confidence}
                                minutes={topSplit.minutes}
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Noch keine Einsatzminuten</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <label className="sr-only" htmlFor={`status-${p.id}`}>
                            Status von {p.name}
                          </label>
                          <select
                            id={`status-${p.id}`}
                            value={p.status}
                            onChange={(e) =>
                              onUpdatePlayer(p.id, { status: e.target.value as FitnessStatus })
                            }
                            className={`text-xs font-medium border rounded-md px-2 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                              p.status === 'fit'
                                ? 'border-slate-200 text-slate-800'
                                : p.status === 'angeschlagen'
                                  ? 'border-amber-300 text-amber-800'
                                  : 'border-rose-300 text-rose-700'
                            }`}
                          >
                            <option value="fit">Fit</option>
                            <option value="angeschlagen">Angeschlagen</option>
                            <option value="fehlt">Fehlt</option>
                          </select>
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              data-testid={`archive-player-${p.id}`}
                              onClick={() => onUpdatePlayer(p.id, { archived: !p.archived })}
                              title={
                                p.archived
                                  ? 'Spieler wieder in den aktiven Kader aufnehmen'
                                  : 'Spieler archivieren (historische Spiel-Statistiken bleiben erhalten)'
                              }
                              aria-label={
                                p.archived
                                  ? `Spieler ${p.name} reaktivieren`
                                  : `Spieler ${p.name} archivieren`
                              }
                              className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md hover:bg-slate-100 transition-colors"
                            >
                              {p.archived ? (
                                <ArchiveRestore className="w-4 h-4" />
                              ) : (
                                <Archive className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeletePlayer(p.id)}
                              title="Spieler endgültig löschen"
                              aria-label={`Spieler ${p.name} entfernen`}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
