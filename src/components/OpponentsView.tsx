import { useEffect, useState } from 'react';
import { Check, Globe, Loader2, Plus, Trash2 } from 'lucide-react';
import { AgeGroup, OpponentProfile } from '../types/tactics';
import { NormalizedOpponentClassificationResponse } from '../engine/opponentAiClassifier';
import { OpponentAiInputBar } from './OpponentAiInputBar';
import { OpponentWebSearchPanel } from './OpponentWebSearchPanel';

interface OpponentsViewProps {
  opponents: OpponentProfile[];
  activeOpponentId: string;
  ageGroup?: AgeGroup;
  onSelectActiveOpponent: (id: string) => void;
  onUpdateOpponent: (id: string, patch: Partial<OpponentProfile>) => void;
  onAddOpponent: (opp: OpponentProfile) => void;
  onDeleteOpponent: (id: string) => void;
  onLoadResearchedOpponents?: () => void;
  availableResearchedCount?: number;
  isLoadingResearched?: boolean;
}

export function OpponentsView({
  opponents,
  activeOpponentId,
  ageGroup,
  onSelectActiveOpponent,
  onUpdateOpponent,
  onAddOpponent,
  onDeleteOpponent,
  onLoadResearchedOpponents,
  availableResearchedCount = 0,
  isLoadingResearched = false,
}: OpponentsViewProps) {
  const [editingId, setEditingId] = useState<string>(activeOpponentId);
  const [undoSnapshot, setUndoSnapshot] = useState<Partial<OpponentProfile> | null>(null);
  const current = opponents.find((o) => o.id === editingId) ?? opponents[0];

  useEffect(() => {
    setUndoSnapshot(null);
  }, [current?.id]);

  const handleApplyAiOpponentPatch = (result: NormalizedOpponentClassificationResponse) => {
    if (!current) return;
    if (Object.keys(result.patch).length > 0) {
      setUndoSnapshot({
        name: current.name,
        leagueContext: current.leagueContext,
        pressingHeight: current.pressingHeight,
        buildupStrength: current.buildupStrength,
        wingFocus: current.wingFocus,
        strongSide: current.strongSide,
        counterThreat: current.counterThreat,
        setPieceThreat: current.setPieceThreat,
        notes: current.notes,
      });
      onUpdateOpponent(current.id, result.patch);
    }
  };

  const handleUndoAiPatch = () => {
    if (!current || !undoSnapshot) return;
    onUpdateOpponent(current.id, undoSnapshot);
    setUndoSnapshot(null);
  };

  const handleCreateNew = () => {
    const created: OpponentProfile = {
      id: `opp_${Date.now()}`,
      name: 'Neuer Gegner',
      leagueContext: 'Liga-Spiel · Scouting-Entwurf',
      pressingHeight: 5,
      buildupStrength: 5,
      wingFocus: 5,
      strongSide: 'ausgeglichen',
      counterThreat: 5,
      setPieceThreat: 5,
      notes: '',
    };
    onAddOpponent(created);
    setEditingId(created.id);
    onSelectActiveOpponent(created.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Gegner-Einschätzung &amp; Profile
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Bewerte den kommenden Gegner per <strong>Sprachnotiz, Text-Stichworten</strong> oder
            über die 5 Scouting-Regler — oder lade recherchierte deutsche Vereinsprofile zum Testen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onLoadResearchedOpponents && (
            <button
              type="button"
              data-testid="load-researched-opponents-btn"
              disabled={isLoadingResearched || availableResearchedCount === 0}
              onClick={onLoadResearchedOpponents}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                availableResearchedCount > 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                  : 'bg-slate-50 border-slate-200 text-slate-500 cursor-default'
              }`}
            >
              {isLoadingResearched ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : availableResearchedCount > 0 ? (
                <Globe className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              )}
              {availableResearchedCount > 0
                ? `Recherchierte Gegner laden (+${availableResearchedCount})`
                : 'Recherchierte Gegner aktiv'}
            </button>
          )}

          <button
            type="button"
            onClick={handleCreateNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Neuen Gegner anlegen
          </button>
        </div>
      </div>

      {/* Live Web Opponent Search */}
      <OpponentWebSearchPanel
        ageGroup={ageGroup}
        currentOpponent={current}
        onImportAsNewOpponent={(opp) => {
          onAddOpponent(opp);
          setEditingId(opp.id);
          onSelectActiveOpponent(opp.id);
        }}
        onOverwriteCurrentOpponent={(patch) => {
          if (!current) return;
          onUpdateOpponent(current.id, patch);
        }}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Opponent List */}
        <div
          data-testid="opponents-list"
          className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden lg:max-h-[74vh] lg:overflow-y-auto"
        >
          {opponents.map((opp) => {
            const isSelected = opp.id === current.id;
            const isActive = opp.id === activeOpponentId;
            return (
              <button
                key={opp.id}
                type="button"
                onClick={() => setEditingId(opp.id)}
                className={`w-full text-left p-4 transition-colors ${
                  isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 truncate">{opp.name}</span>
                  {isActive && (
                    <span className="text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
                      Aktiv
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{opp.leagueContext}</p>
                <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1.5">
                  Pressing {opp.pressingHeight} · Aufbau {opp.buildupStrength} · Konter{' '}
                  {opp.counterThreat} · Seite: {opp.strongSide}
                </p>
              </button>
            );
          })}
        </div>

        {/* Opponent Compact Scouting Editor */}
        {current && (
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex-1 min-w-[200px] space-y-2">
                <div>
                  <label
                    htmlFor="opp-edit-name"
                    className="block text-xs font-medium text-slate-500 mb-1"
                  >
                    Vereinsname
                  </label>
                  <input
                    id="opp-edit-name"
                    type="text"
                    value={current.name}
                    onChange={(e) => onUpdateOpponent(current.id, { name: e.target.value })}
                    className="w-full text-base font-semibold text-slate-900 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="opp-edit-context"
                    className="block text-xs font-medium text-slate-500 mb-1"
                  >
                    Einordnung / Kurzinfo
                  </label>
                  <input
                    id="opp-edit-context"
                    type="text"
                    value={current.leagueContext}
                    onChange={(e) =>
                      onUpdateOpponent(current.id, { leagueContext: e.target.value })
                    }
                    className="w-full text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectActiveOpponent(current.id)}
                  disabled={current.id === activeOpponentId}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    current.id === activeOpponentId
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {current.id === activeOpponentId ? 'Aktiver Gegner' : 'Als Gegner aktivieren'}
                </button>

                {opponents.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const fallback = opponents.find((o) => o.id !== current.id)!;
                      onDeleteOpponent(current.id);
                      setEditingId(fallback.id);
                    }}
                    aria-label={`Gegner ${current.name} löschen`}
                    className="p-2.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* AI Voice & Text Opponent Scouting Bar */}
            <OpponentAiInputBar
              currentOpponent={current}
              ageGroup={ageGroup}
              onApplyResult={handleApplyAiOpponentPatch}
              onUndoLast={handleUndoAiPatch}
              canUndoLast={Boolean(undoSnapshot)}
            />

            {/* Strong Side Segmented Control */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700">
                Stärkste Angriffsseite des Gegners
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg w-full max-w-lg">
                {(
                  [
                    { id: 'links', label: 'Links (trifft unseren RV)' },
                    { id: 'ausgeglichen', label: 'Ausgeglichen' },
                    { id: 'rechts', label: 'Rechts (trifft unseren LV)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateOpponent(current.id, { strongSide: opt.id })}
                    className={`py-2.5 px-2.5 text-xs font-medium rounded-md transition-colors text-center ${
                      current.strongSide === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 5 Core Scouting Sliders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
              {(
                [
                  {
                    key: 'pressingHeight',
                    label: 'Pressing-Höhe',
                    low: 'Tief stehend',
                    high: 'Hohes Angriffspressing',
                  },
                  {
                    key: 'buildupStrength',
                    label: 'Aufbaustärke',
                    low: 'Direkt / Lang',
                    high: 'Dominanter Aufbau',
                  },
                  {
                    key: 'wingFocus',
                    label: 'Flügel- vs. Zentrumsfokus',
                    low: 'Zentrumslastig',
                    high: 'Flügellastig',
                  },
                  {
                    key: 'counterThreat',
                    label: 'Kontergefahr',
                    low: 'Gering',
                    high: 'Sehr schnell',
                  },
                  {
                    key: 'setPieceThreat',
                    label: 'Standards-Stärke',
                    low: 'Unauffällig',
                    high: 'Sehr gefährlich',
                  },
                ] as const
              ).map((s) => (
                <div key={s.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`edit-${s.key}`} className="font-medium text-slate-800">
                      {s.label}
                    </label>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {current[s.key]}/10
                    </span>
                  </div>
                  <input
                    id={`edit-${s.key}`}
                    type="range"
                    min={1}
                    max={10}
                    value={current[s.key]}
                    onChange={(e) =>
                      onUpdateOpponent(current.id, { [s.key]: Number(e.target.value) })
                    }
                    className="w-full tactical-slider"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{s.low}</span>
                    <span>{s.high}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Scouting Notes */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <label htmlFor="opp-notes" className="block text-xs font-semibold text-slate-700">
                Beobachtungsnotizen (optional)
              </label>
              <textarea
                id="opp-notes"
                rows={3}
                value={current.notes}
                onChange={(e) => onUpdateOpponent(current.id, { notes: e.target.value })}
                placeholder="Besonderheiten, Schlüsselspieler, Schwachstellen bei Umschaltmomenten..."
                className="w-full text-sm text-slate-700 border border-slate-200 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
