import { useEffect, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import {
  AgeGroup,
  FitnessStatus,
  FormationId,
  LineupEvaluation,
  LineupMap,
  OpponentProfile,
  Player,
  PositionSplitStat,
  TeamBaseline,
} from '../types/tactics';
import { FORMATIONS, POSITION_LABELS } from '../engine/formations';
import { evaluatePlayerForPosition, getPlayerSplits } from '../engine/statsEngine';
import { NormalizedClassificationResponse } from '../engine/aiClassifier';
import { NormalizedOpponentClassificationResponse } from '../engine/opponentAiClassifier';
import { ConfidenceIndicator } from './ConfidenceIndicator';
import { PlayerAiInputBar } from './PlayerAiInputBar';
import { OpponentAiInputBar } from './OpponentAiInputBar';
import { RatingHistorySparkline } from './RatingHistorySparkline';

interface PitchInspectorProps {
  selectedPlayer: Player | null;
  formation: FormationId;
  ageGroup?: AgeGroup;
  lineup: LineupMap;
  evaluation: LineupEvaluation;
  splits: Map<string, PositionSplitStat>;
  baseline: TeamBaseline;
  opponent: OpponentProfile;
  onUpdatePlayer: (playerId: string, patch: Partial<Player>) => void;
  onUpdateOpponent: (opponentId: string, patch: Partial<OpponentProfile>) => void;
  onAssignPlayerToSlot: (playerId: string, targetSlotId: string) => void;
}

export function PitchInspector({
  selectedPlayer,
  formation,
  ageGroup,
  lineup,
  evaluation,
  splits,
  baseline,
  opponent,
  onUpdatePlayer,
  onUpdateOpponent,
  onAssignPlayerToSlot,
}: PitchInspectorProps) {
  const [tab, setTab] = useState<'player' | 'opponent'>('player');
  const [targetSlotId, setTargetSlotId] = useState<string>('');
  const [showPlayerAi, setShowPlayerAi] = useState(false);
  const [showOpponentAi, setShowOpponentAi] = useState(false);
  const [undoPlayerSnapshot, setUndoPlayerSnapshot] = useState<Partial<Player> | null>(null);
  const [undoOpponentSnapshot, setUndoOpponentSnapshot] = useState<Partial<OpponentProfile> | null>(
    null
  );

  const selectedId = selectedPlayer?.id;
  useEffect(() => {
    setUndoPlayerSnapshot(null);
  }, [selectedId]);

  useEffect(() => {
    setUndoOpponentSnapshot(null);
  }, [opponent.id]);

  const activeTab = selectedPlayer ? tab : 'opponent';
  const formationSlots = FORMATIONS[formation].slots;

  // Locate current slot of selected player (if starting)
  const currentSlotEntry = selectedPlayer
    ? evaluation.slotEvaluations.find((se) => se.player?.id === selectedPlayer.id) ?? null
    : null;

  const playerSplits = selectedPlayer ? getPlayerSplits(selectedPlayer.id, splits) : [];

  const handleQuickSwap = () => {
    if (!selectedPlayer || !targetSlotId) return;
    onAssignPlayerToSlot(selectedPlayer.id, targetSlotId);
    setTargetSlotId('');
  };

  const handleApplyAiPatch = (result: NormalizedClassificationResponse) => {
    if (!selectedPlayer) return;
    const prev: Partial<Player> = {
      name: selectedPlayer.name,
      number: selectedPlayer.number,
      foot: selectedPlayer.foot,
      primaryPositions: [...selectedPlayer.primaryPositions],
      pace: selectedPlayer.pace,
      technique: selectedPlayer.technique,
      defense: selectedPlayer.defense,
      status: selectedPlayer.status,
    };
    setUndoPlayerSnapshot(prev);
    onUpdatePlayer(selectedPlayer.id, result.patch);
  };

  const handleUndoAiPatch = () => {
    if (!selectedPlayer || !undoPlayerSnapshot) return;
    onUpdatePlayer(selectedPlayer.id, undoPlayerSnapshot);
    setUndoPlayerSnapshot(null);
  };

  const handleApplyOpponentAiPatch = (result: NormalizedOpponentClassificationResponse) => {
    if (Object.keys(result.patch).length > 0) {
      setUndoOpponentSnapshot({
        name: opponent.name,
        leagueContext: opponent.leagueContext,
        pressingHeight: opponent.pressingHeight,
        buildupStrength: opponent.buildupStrength,
        wingFocus: opponent.wingFocus,
        strongSide: opponent.strongSide,
        counterThreat: opponent.counterThreat,
        setPieceThreat: opponent.setPieceThreat,
        notes: opponent.notes,
      });
      onUpdateOpponent(opponent.id, result.patch);
    }
  };

  const handleUndoOpponentAiPatch = () => {
    if (!undoOpponentSnapshot) return;
    onUpdateOpponent(opponent.id, undoOpponentSnapshot);
    setUndoOpponentSnapshot(null);
  };

  return (
    <aside className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
      {/* Inspector Mode Tabs */}
      <div className="p-3 border-b border-slate-200 bg-slate-50/60">
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('player')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'player'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Spieler-Inspektor
          </button>
          <button
            type="button"
            onClick={() => setTab('opponent')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'opponent'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Gegner &amp; Matchup
          </button>
        </div>
      </div>

      {/* Player Inspector Content */}
      {activeTab === 'player' && selectedPlayer && (
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Header Identity + Clean Score Badge */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {currentSlotEntry && (
                <div
                  className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 font-mono font-bold tabular-nums border ${
                    currentSlotEntry.opponentAdjustedScore >= 80
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : currentSlotEntry.opponentAdjustedScore >= 65
                        ? 'bg-slate-50 border-slate-200 text-slate-900'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <span className="text-base leading-none">
                    {currentSlotEntry.opponentAdjustedScore.toFixed(0)}
                  </span>
                  <span className="text-[9px] font-sans font-medium uppercase tracking-wide opacity-70 mt-0.5">
                    {currentSlotEntry.slot.position}
                  </span>
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums">
                    #{selectedPlayer.number}
                  </span>
                  <h2 className="text-base font-bold text-slate-900 truncate">
                    {selectedPlayer.name}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {selectedPlayer.primaryPositions.join(' / ')} · {selectedPlayer.foot} ·{' '}
                  {currentSlotEntry ? currentSlotEntry.slot.label : 'Bank'}
                </p>
              </div>
            </div>

            <label className="sr-only" htmlFor="inspector-fitness-select">
              Fitnessstatus von {selectedPlayer.name}
            </label>
            <select
              id="inspector-fitness-select"
              value={selectedPlayer.status}
              onChange={(e) =>
                onUpdatePlayer(selectedPlayer.id, { status: e.target.value as FitnessStatus })
              }
              className={`text-xs font-semibold border rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0 ${
                selectedPlayer.status === 'fit'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : selectedPlayer.status === 'angeschlagen'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <option value="fit">Fit</option>
              <option value="angeschlagen">Angeschlagen</option>
              <option value="fehlt">Fehlt</option>
            </select>
          </div>

          {/* Inline Alerts only when actionable */}
          {currentSlotEntry?.matchupWarning && (
            <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 leading-snug">
              <strong>Achtung:</strong> {currentSlotEntry.matchupWarning}
            </p>
          )}
          {currentSlotEntry?.matchupAdvantage && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 leading-snug">
              <strong>Vorteil:</strong> {currentSlotEntry.matchupAdvantage}
            </p>
          )}

          {/* 3 Compact Base Profile Sliders — Front & Center */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            {(
              [
                { key: 'pace', label: 'Tempo', value: selectedPlayer.pace },
                { key: 'technique', label: 'Technik & Aufbau', value: selectedPlayer.technique },
                { key: 'defense', label: 'Zweikampf & Defense', value: selectedPlayer.defense },
              ] as const
            ).map((attr) => (
              <div key={attr.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={`attr-${attr.key}`} className="text-slate-600 font-medium">
                    {attr.label}
                  </label>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {attr.value}/10
                  </span>
                </div>
                <input
                  id={`attr-${attr.key}`}
                  type="range"
                  min={1}
                  max={10}
                  value={attr.value}
                  onChange={(e) =>
                    onUpdatePlayer(selectedPlayer.id, { [attr.key]: Number(e.target.value) })
                  }
                  className="w-full tactical-slider"
                />
              </div>
            ))}
          </div>

          {/* Accessible Quick Position Swap Control */}
          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <label
              htmlFor="quick-slot-assign"
              className="block text-xs font-semibold text-slate-700"
            >
              Position wechseln / tauschen
            </label>
            <div className="flex items-center gap-2">
              <select
                id="quick-slot-assign"
                value={targetSlotId}
                onChange={(e) => setTargetSlotId(e.target.value)}
                className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">Zielposition wählen...</option>
                {formationSlots.map((s) => {
                  const occupantId = lineup[s.slotId];
                  const isSame = occupantId === selectedPlayer.id;
                  return (
                    <option key={s.slotId} value={s.slotId} disabled={isSame}>
                      {s.label} — {POSITION_LABELS[s.position]}
                      {isSame ? ' (aktuell)' : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={!targetSlotId}
                onClick={handleQuickSwap}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                Setzen
              </button>
            </div>
          </div>

          {/* Collapsible AI Keyword & Voice Note Bar */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <button
              type="button"
              onClick={() => setShowPlayerAi((v) => !v)}
              aria-expanded={showPlayerAi}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                Per KI bewerten (Text / Sprache)
              </span>
              {showPlayerAi ? (
                <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
              )}
            </button>
            {showPlayerAi && (
              <div className="pt-1">
                <PlayerAiInputBar
                  mode="update"
                  currentPlayer={selectedPlayer}
                  onApplyResult={handleApplyAiPatch}
                  onUndoLast={handleUndoAiPatch}
                  canUndoLast={Boolean(undoPlayerSnapshot)}
                  compact
                />
              </div>
            )}
          </div>

          {/* Compact Role Summary & Trend */}
          {currentSlotEntry && currentSlotEntry.evaluation && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Basis-Fit{' '}
                  <strong className="font-mono text-slate-800">
                    {currentSlotEntry.evaluation.baseFitScore.toFixed(0)}
                  </strong>{' '}
                  · Empirie{' '}
                  <strong className="font-mono text-slate-800">
                    {Math.round(currentSlotEntry.evaluation.empiricalWeight * 100)}%
                  </strong>
                </span>
                <ConfidenceIndicator level={currentSlotEntry.evaluation.confidence} compact />
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {currentSlotEntry.evaluation.explanation}
              </p>
            </div>
          )}

          <RatingHistorySparkline history={selectedPlayer.ratingHistory} />

          {/* Empirical Position Splits Table */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-xs font-semibold text-slate-700">
                Empirische Positions-Splits
              </h3>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                Team: {baseline.goalsForPer90.toFixed(2).replace('.', ',')} :{' '}
                {baseline.goalsAgainstPer90.toFixed(2).replace('.', ',')}/
                {baseline.matchDuration ?? 90}
              </span>
            </div>

            {playerSplits.length === 0 ? (
              <p className="text-xs text-slate-500">
                Noch keine historischen Spielminuten protokolliert. Sobald Spiele erfasst sind,
                erscheinen hier Tore &amp; Gegentore pro {baseline.matchDuration ?? 90} Min. je Position.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 font-medium">
                      <th className="py-1.5 pr-2">Pos.</th>
                      <th className="py-1.5 px-1.5 text-right">Min.</th>
                      <th className="py-1.5 px-1.5 text-right">Tore/{baseline.matchDuration ?? 90}</th>
                      <th className="py-1.5 px-1.5 text-right">GT/{baseline.matchDuration ?? 90}</th>
                      <th className="py-1.5 pl-2 text-right">Konfidenz</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {playerSplits.map((sp) => {
                      const evalPos = evaluatePlayerForPosition(
                        selectedPlayer,
                        sp.position,
                        splits,
                        baseline
                      );
                      const offGood = sp.offImpact >= 0.15;
                      const defGood = sp.defImpact >= 0.15;
                      return (
                        <tr key={sp.position} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-medium text-slate-900">
                            {sp.position}
                            <span className="block text-[10px] text-slate-400 font-mono tabular-nums">
                              Score {evalPos.combinedScore.toFixed(0)}
                            </span>
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono tabular-nums text-slate-600">
                            {sp.minutes}&apos;
                          </td>
                          <td
                            className={`py-2 px-1.5 text-right font-mono tabular-nums ${
                              offGood ? 'text-emerald-700 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            {sp.rawGF90.toFixed(2).replace('.', ',')}
                          </td>
                          <td
                            className={`py-2 px-1.5 text-right font-mono tabular-nums ${
                              defGood
                                ? 'text-emerald-700 font-semibold'
                                : sp.defImpact <= -0.2
                                  ? 'text-rose-600 font-semibold'
                                  : 'text-slate-700'
                            }`}
                          >
                            {sp.rawGA90.toFixed(2).replace('.', ',')}
                          </td>
                          <td className="py-2 pl-2 text-right">
                            <ConfidenceIndicator level={sp.confidence} compact />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Opponent & Matchup Quick-Adjustment Content */}
      {activeTab === 'opponent' && (
        <div className="p-4 space-y-5 overflow-y-auto">
          <div>
            <h2 className="text-base font-bold text-slate-900">{opponent.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{opponent.leagueContext}</p>
          </div>

          {/* Collapsible AI Opponent Voice & Keyword Assessment */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowOpponentAi((v) => !v)}
              aria-expanded={showOpponentAi}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                Gegner per KI bewerten (Text / Sprache)
              </span>
              {showOpponentAi ? (
                <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
              )}
            </button>
            {showOpponentAi && (
              <OpponentAiInputBar
                currentOpponent={opponent}
                ageGroup={ageGroup}
                onApplyResult={handleApplyOpponentAiPatch}
                onUndoLast={handleUndoOpponentAiPatch}
                canUndoLast={Boolean(undoOpponentSnapshot)}
                compact
              />
            )}
          </div>

          {/* Strong Side Segmented Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">
              Stärkste Angriffsseite des Gegners
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
              {(
                [
                  { id: 'links', label: 'Links' },
                  { id: 'ausgeglichen', label: 'Ausgeglichen' },
                  { id: 'rechts', label: 'Rechts' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateOpponent(opponent.id, { strongSide: opt.id })}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    opponent.strongSide === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 5 Compact Opponent Sliders */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            {(
              [
                { key: 'pressingHeight', label: 'Pressing-Höhe', value: opponent.pressingHeight },
                { key: 'buildupStrength', label: 'Aufbaustärke', value: opponent.buildupStrength },
                {
                  key: 'wingFocus',
                  label: 'Flügel- vs. Zentrumsfokus',
                  value: opponent.wingFocus,
                },
                { key: 'counterThreat', label: 'Kontergefahr', value: opponent.counterThreat },
                { key: 'setPieceThreat', label: 'Standards-Stärke', value: opponent.setPieceThreat },
              ] as const
            ).map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={`opp-${item.key}`} className="text-slate-600">
                    {item.label}
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {item.value}/10
                  </span>
                </div>
                <input
                  id={`opp-${item.key}`}
                  type="range"
                  min={1}
                  max={10}
                  value={item.value}
                  onChange={(e) =>
                    onUpdateOpponent(opponent.id, { [item.key]: Number(e.target.value) })
                  }
                  className="w-full tactical-slider"
                />
              </div>
            ))}
          </div>

          {/* Active Matchup Warnings & Advantages */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-700">
              Matchup-Analyse zur aktuellen Elf
            </h3>

            {evaluation.warnings.length > 0 && (
              <div className="space-y-1.5">
                {evaluation.warnings.slice(0, 3).map((w, i) => (
                  <p
                    key={i}
                    className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2"
                  >
                    Risiko: {w}
                  </p>
                ))}
              </div>
            )}

            {evaluation.advantages.length > 0 && (
              <div className="space-y-1.5">
                {evaluation.advantages.slice(0, 3).map((a, i) => (
                  <p
                    key={i}
                    className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2"
                  >
                    Hebel: {a}
                  </p>
                ))}
              </div>
            )}

            {evaluation.activeSynergies.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <h4 className="text-xs font-semibold text-slate-700">
                  Aktive Synergien auf dem Feld
                </h4>
                {evaluation.activeSynergies.slice(0, 3).map((syn) => (
                  <div
                    key={`${syn.playerAId}-${syn.playerBId}`}
                    className="flex items-center justify-between text-xs py-1"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900">
                        {syn.playerAName.split(' ').pop()} &amp; {syn.playerBName.split(' ').pop()}
                      </span>
                      <span className="text-slate-400"> · {syn.label}</span>
                    </div>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums shrink-0 ml-2">
                      +{syn.netDeltaPer90.toFixed(2).replace('.', ',')}/90
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
