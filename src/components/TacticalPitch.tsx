import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, CheckCircle2, ImageDown, RotateCcw, X } from 'lucide-react';
import {
  FieldZone,
  FormationId,
  FormationSlot,
  LineupDiffSummary,
  LineupEvaluation,
  LineupMap,
  MatchRecord,
  OpponentProfile,
  Player,
  PositionSplitStat,
  SlotEvaluation,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import { findNearestSlot, FORMATIONS } from '../engine/formations';
import {
  computeGoalZoneEmpiricalStats,
  findBestBenchFixForSlot,
  getCorridorVerdict,
} from '../engine/proAnalytics';

export type PitchOverlayMode = 'clean' | 'zones' | 'duels' | 'tandems';

interface TacticalPitchProps {
  formation: FormationId;
  lineup: LineupMap;
  players: Player[];
  matches: MatchRecord[];
  splits: Map<string, PositionSplitStat>;
  synergies: SynergyPair[];
  baseline: TeamBaseline;
  evaluation: LineupEvaluation;
  opponent: OpponentProfile;
  selectedPlayerId: string | null;
  onSelectPlayer: (playerId: string) => void;
  onAssignPlayerToSlot: (playerId: string, targetSlotId: string) => void;
  lastDiff: LineupDiffSummary | null;
  canUndo: boolean;
  onUndo: () => void;
  onExportNeutralPng?: () => void;
}

interface DragState {
  playerId: string;
  originSlotId: string | null;
  pointerX: number;
  pointerY: number;
  startX: number;
  startY: number;
  isDragging: boolean;
  hoveredSlotId: string | null;
}

function getShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : fullName;
}

function getCorridorFill(status: 'vorteil' | 'ausgeglichen' | 'risiko'): string {
  if (status === 'vorteil') return 'rgba(16, 185, 129, 0.22)';
  if (status === 'risiko') return 'rgba(220, 38, 38, 0.24)';
  return 'rgba(245, 158, 11, 0.14)';
}

function getCorridorStroke(status: 'vorteil' | 'ausgeglichen' | 'risiko'): string {
  if (status === 'vorteil') return 'rgba(110, 231, 183, 0.65)';
  if (status === 'risiko') return 'rgba(252, 165, 165, 0.72)';
  return 'rgba(253, 230, 138, 0.5)';
}

export function TacticalPitch({
  formation,
  lineup,
  players,
  matches,
  splits,
  synergies,
  baseline,
  evaluation,
  opponent,
  selectedPlayerId,
  onSelectPlayer,
  onAssignPlayerToSlot,
  lastDiff,
  canUndo,
  onUndo,
  onExportNeutralPng,
}: TacticalPitchProps) {
  const pitchRef = useRef<HTMLDivElement>(null);
  const [overlayMode, setOverlayMode] = useState<PitchOverlayMode>('clean');
  const [drag, setDrag] = useState<DragState | null>(null);
  const [swapPlayerId, setSwapPlayerId] = useState<string | null>(null);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const slotEvalMap = useMemo(
    () => new Map<string, SlotEvaluation>(evaluation.slotEvaluations.map((se) => [se.slot.slotId, se])),
    [evaluation.slotEvaluations]
  );
  const formationDef = FORMATIONS[formation];

  const assignedIds = useMemo(() => new Set(Object.values(lineup).filter(Boolean)), [lineup]);
  const benchPlayers = useMemo(
    () => players.filter((p) => !p.archived && !assignedIds.has(p.id)),
    [players, assignedIds]
  );

  // Map playerId -> FormationSlot for tandem line coordinates
  const playerSlotCoords = useMemo(() => {
    const map = new Map<string, FormationSlot>();
    for (const slot of formationDef.slots) {
      const pid = lineup[slot.slotId];
      if (pid) map.set(pid, slot);
    }
    return map;
  }, [formationDef.slots, lineup]);

  const empiricalZones = useMemo(() => computeGoalZoneEmpiricalStats(matches), [matches]);

  const duelWarningsWithFix = useMemo(() => {
    return evaluation.slotEvaluations
      .filter((se) => Boolean(se.matchupWarning))
      .map((se) => ({
        slotEval: se,
        benchFix: findBestBenchFixForSlot(
          se.slot.slotId,
          formation,
          lineup,
          players,
          splits,
          synergies,
          baseline,
          opponent,
          evaluation
        ),
      }));
  }, [evaluation, formation, lineup, players, splits, synergies, baseline, opponent]);

  const duelAdvantages = useMemo(
    () => evaluation.slotEvaluations.filter((se) => Boolean(se.matchupAdvantage)).slice(0, 3),
    [evaluation.slotEvaluations]
  );

  const getNearestSlotFromClient = useCallback(
    (clientX: number, clientY: number): FormationSlot | null => {
      const rect = pitchRef.current?.getBoundingClientRect();
      if (!rect) return null;
      if (
        clientX < rect.left - 30 ||
        clientX > rect.right + 30 ||
        clientY < rect.top - 30 ||
        clientY > rect.bottom + 30
      ) {
        return null;
      }
      const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
      return findNearestSlot(formation, xPct, yPct);
    },
    [formation]
  );

  const handlePointerDown = (
    e: React.PointerEvent,
    playerId: string,
    originSlotId: string | null
  ) => {
    if (e.button !== 0) return;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture?.(e.pointerId);

    setDrag({
      playerId,
      originSlotId,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      isDragging: false,
      hoveredSlotId: originSlotId,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const isDragging = drag.isDragging || dist >= 6;
    const nearest = isDragging ? getNearestSlotFromClient(e.clientX, e.clientY) : null;

    setDrag((prev) =>
      prev
        ? {
            ...prev,
            pointerX: e.clientX,
            pointerY: e.clientY,
            isDragging,
            hoveredSlotId: nearest ? nearest.slotId : null,
          }
        : null
    );
  };

  const handlePointerUp = () => {
    if (!drag) return;
    if (!drag.isDragging) {
      if (swapPlayerId) {
        if (drag.playerId === swapPlayerId) {
          setSwapPlayerId(null);
        } else if (drag.originSlotId) {
          onAssignPlayerToSlot(swapPlayerId, drag.originSlotId);
          onSelectPlayer(swapPlayerId);
          setSwapPlayerId(null);
        } else {
          setSwapPlayerId(drag.playerId);
          onSelectPlayer(drag.playerId);
        }
      } else {
        onSelectPlayer(drag.playerId);
      }
    } else if (drag.hoveredSlotId && drag.hoveredSlotId !== drag.originSlotId) {
      onAssignPlayerToSlot(drag.playerId, drag.hoveredSlotId);
      onSelectPlayer(drag.playerId);
      setSwapPlayerId(null);
    }
    setDrag(null);
  };

  const startSwapForPlayer = (playerId: string, scrollToPitch = false) => {
    setSwapPlayerId((prev) => (prev === playerId ? null : playerId));
    onSelectPlayer(playerId);
    if (scrollToPitch) {
      pitchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const draggedPlayer = drag?.isDragging ? playerMap.get(drag.playerId) ?? null : null;
  const swapPlayer = swapPlayerId ? playerMap.get(swapPlayerId) ?? null : null;
  const selectedPlayerObj = selectedPlayerId ? playerMap.get(selectedPlayerId) ?? null : null;

  const zoneColumns: Array<{ zone: FieldZone; x: number; width: number }> = [
    { zone: 'left', x: 3, width: 31 },
    { zone: 'center', x: 34.5, width: 31 },
    { zone: 'right', x: 66, width: 31 },
  ];

  // Opponent attacks downward toward our goal: their LEFT hits our RIGHT (x~80)
  const threatArrowsX: number[] =
    opponent.strongSide === 'links'
      ? [82, 74]
      : opponent.strongSide === 'rechts'
        ? [18, 26]
        : [35, 50, 65];

  const overlayModes: Array<{ id: PitchOverlayMode; label: string; shortLabel: string }> = [
    { id: 'clean', label: 'Nur Feld', shortLabel: 'Feld' },
    { id: 'duels', label: 'Schlüsselduelle', shortLabel: 'Duelle' },
    { id: 'zones', label: 'Zonen-Bilanz', shortLabel: 'Zonen' },
    { id: 'tandems', label: 'Tandems (+/-)', shortLabel: 'Tandems' },
  ];

  return (
    <div
      className="flex flex-col gap-3 select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      {/* Clean Single-Active Pitch Analysis Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label="Spielfeld-Analysemodus"
          className="grid grid-cols-4 sm:inline-flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg border border-slate-200/80 w-full sm:w-auto"
        >
          {overlayModes.map((m) => {
            const active = overlayMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`pitch-mode-${m.id}`}
                onClick={() => setOverlayMode(m.id)}
                className={`px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="hidden sm:inline">{m.label}</span>
                <span className="sm:hidden">{m.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          {selectedPlayerObj && (
            <button
              type="button"
              data-testid="toggle-swap-mode-btn"
              onClick={() => startSwapForPlayer(selectedPlayerObj.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                swapPlayerId === selectedPlayerObj.id
                  ? 'bg-emerald-700 text-white'
                  : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{swapPlayerId === selectedPlayerObj.id ? 'Abbrechen' : 'Tauschen'}</span>
            </button>
          )}
          {onExportNeutralPng && (
            <button
              type="button"
              onClick={onExportNeutralPng}
              data-testid="export-neutral-lineup-btn"
              title="Neutrale Aufstellungsgrafik für Kabine & WhatsApp herunterladen (ohne interne Bewertungen)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ImageDown className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>PNG</span>
            </button>
          )}
        </div>
      </div>

      {/* Tap-to-Swap Guidance Strip */}
      {swapPlayer && (
        <div
          role="status"
          data-testid="tap-swap-banner"
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-700 text-white rounded-lg text-xs shadow-xs"
        >
          <span className="leading-snug">
            <strong>
              #{swapPlayer.number} {swapPlayer.name}
            </strong>{' '}
            ausgewählt — tippe jetzt auf eine Zielposition auf dem Feld.
          </span>
          <button
            type="button"
            onClick={() => setSwapPlayerId(null)}
            aria-label="Tausch-Modus abbrechen"
            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white/15 hover:bg-white/25 rounded-md font-medium whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Abbrechen
          </button>
        </div>
      )}

      {/* 2D Football Pitch Canvas */}
      <div
        ref={pitchRef}
        data-testid="tactical-pitch"
        className="relative w-full aspect-[10/10.1] max-h-[560px] rounded-xl overflow-hidden border border-emerald-900/20 shadow-sm touch-none"
        style={{
          background:
            'repeating-linear-gradient(180deg, #166534 0%, #166534 9.09%, #15803d 9.09%, #15803d 18.18%)',
        }}
      >
        {/* Pitch Lines + Mode-Specific SVG Overlays */}
        <svg
          viewBox="0 0 100 115"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <rect
            x="3"
            y="3"
            width="94"
            height="109"
            fill="none"
            stroke="rgba(255,255,255,0.52)"
            strokeWidth="0.45"
          />
          <line
            x1="3"
            y1="57.5"
            x2="97"
            y2="57.5"
            stroke="rgba(255,255,255,0.5)"
            strokeWidth="0.45"
          />
          <circle
            cx="50"
            cy="57.5"
            r="10"
            fill="none"
            stroke="rgba(255,255,255,0.5)"
            strokeWidth="0.45"
          />
          <circle cx="50" cy="57.5" r="0.8" fill="rgba(255,255,255,0.65)" />

          {/* Top (Opponent) Penalty Area */}
          <rect
            x="22"
            y="3"
            width="56"
            height="17"
            fill="none"
            stroke="rgba(255,255,255,0.52)"
            strokeWidth="0.45"
          />
          <rect
            x="36"
            y="3"
            width="28"
            height="6.5"
            fill="none"
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="0.4"
          />
          <circle cx="50" cy="14.5" r="0.65" fill="rgba(255,255,255,0.65)" />
          <path
            d="M 41 20 A 10 10 0 0 0 59 20"
            fill="none"
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="0.4"
          />

          {/* Bottom (Own) Penalty Area */}
          <rect
            x="22"
            y="95"
            width="56"
            height="17"
            fill="none"
            stroke="rgba(255,255,255,0.52)"
            strokeWidth="0.45"
          />
          <rect
            x="36"
            y="105.5"
            width="28"
            height="6.5"
            fill="none"
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="0.4"
          />
          <circle cx="50" cy="100.5" r="0.65" fill="rgba(255,255,255,0.65)" />
          <path
            d="M 41 95 A 10 10 0 0 1 59 95"
            fill="none"
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="0.4"
          />

          {/* MODE: Zonen-Bilanz (Net Matchup Dominance per Corridor) */}
          {overlayMode === 'zones' &&
            zoneColumns.map((col) => {
              const verdict = getCorridorVerdict(col.zone, evaluation, opponent);
              return (
                <rect
                  key={col.zone}
                  x={col.x}
                  y="4"
                  width={col.width}
                  height="107"
                  rx="1.5"
                  fill={getCorridorFill(verdict.status)}
                  stroke={getCorridorStroke(verdict.status)}
                  strokeWidth="0.4"
                  strokeDasharray="1.8 1.2"
                />
              );
            })}

          {/* MODE: Schlüsselduelle (Opponent Main Attack Channel) */}
          {overlayMode === 'duels' && (
            <g>
              <defs>
                <marker
                  id="threat-arrow"
                  markerWidth="6"
                  markerHeight="6"
                  refX="3"
                  refY="3"
                  orient="auto"
                >
                  <path d="M 0 0 L 6 3 L 0 6 z" fill="rgba(252, 165, 165, 0.9)" />
                </marker>
              </defs>
              {threatArrowsX.map((tx, idx) => (
                <line
                  key={idx}
                  x1={tx}
                  y1="9"
                  x2={tx}
                  y2="34"
                  stroke="rgba(252, 165, 165, 0.85)"
                  strokeWidth="0.9"
                  strokeDasharray="2 1.5"
                  markerEnd="url(#threat-arrow)"
                />
              ))}
            </g>
          )}

          {/* MODE: Tandems (+/-) — Connecting Lines */}
          {overlayMode === 'tandems' &&
            evaluation.activeSynergies.slice(0, 3).map((syn) => {
              const slotA = playerSlotCoords.get(syn.playerAId);
              const slotB = playerSlotCoords.get(syn.playerBId);
              if (!slotA || !slotB) return null;
              const yA = (slotA.y / 100) * 115;
              const yB = (slotB.y / 100) * 115;
              return (
                <line
                  key={`${syn.playerAId}-${syn.playerBId}`}
                  x1={slotA.x}
                  y1={yA}
                  x2={slotB.x}
                  y2={yB}
                  stroke="rgba(167, 243, 208, 0.9)"
                  strokeWidth="0.95"
                  strokeDasharray="2 1.2"
                />
              );
            })}
        </svg>

        {/* Pitch Orientation & Opponent Focus Label */}
        <div className="absolute top-2 inset-x-4 flex items-center justify-between pointer-events-none text-[11px] font-medium text-white/85">
          <span>Tor {opponent.name}</span>
          {overlayMode === 'duels' && (
            <span className="bg-slate-950/70 px-2 py-0.5 rounded text-[10px] text-rose-200">
              {opponent.strongSide === 'links'
                ? 'Gegner-Fokus: Links → trifft unseren RV'
                : opponent.strongSide === 'rechts'
                  ? 'Gegner-Fokus: Rechts → trifft unseren LV'
                  : 'Gegner greift ausgeglichen über alle Zonen an'}
            </span>
          )}
        </div>

        {/* Inline Plus/Minus Midpoint Labels for Tandems Mode */}
        {overlayMode === 'tandems' &&
          evaluation.activeSynergies.slice(0, 3).map((syn) => {
            const slotA = playerSlotCoords.get(syn.playerAId);
            const slotB = playerSlotCoords.get(syn.playerBId);
            if (!slotA || !slotB) return null;
            const midX = (slotA.x + slotB.x) / 2;
            const midY = (slotA.y + slotB.y) / 2;
            return (
              <div
                key={`label-${syn.playerAId}-${syn.playerBId}`}
                style={{ left: `${midX}%`, top: `${midY}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-15 pointer-events-none px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-300/60 text-emerald-100 font-mono text-[10px] font-semibold tabular-nums shadow-sm whitespace-nowrap"
              >
                +{syn.netDeltaPer90.toFixed(2).replace('.', ',')}/90
              </div>
            );
          })}

        {/* Corridor Top Strip in Zones Mode */}
        {overlayMode === 'zones' && (
          <div className="absolute inset-x-3 bottom-2 grid grid-cols-3 gap-1.5 pointer-events-none text-center z-20">
            {(['left', 'center', 'right'] as FieldZone[]).map((z) => {
              const verdict = getCorridorVerdict(z, evaluation, opponent);
              const emp = empiricalZones[z];
              const deltaStr = `${verdict.netDefenseDelta >= 0 ? '+' : ''}${verdict.netDefenseDelta}`;
              return (
                <div
                  key={z}
                  className="bg-slate-950/85 text-white rounded-md py-1 px-1.5 text-[10px] sm:text-[11px] font-mono tabular-nums"
                >
                  <div className="font-sans text-[10px] text-white/75">
                    {z === 'left' ? 'Links' : z === 'center' ? 'Zentrum' : 'Rechts'}
                  </div>
                  <div
                    className={
                      verdict.status === 'vorteil'
                        ? 'text-emerald-300 font-semibold'
                        : verdict.status === 'risiko'
                          ? 'text-rose-300 font-semibold'
                          : 'text-amber-200 font-semibold'
                    }
                  >
                    Duell {deltaStr} · Tore {emp.goalsFor}:{emp.goalsAgainst}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Formation Slots & Interactive Player Tokens */}
        {formationDef.slots.map((slot) => {
          const playerId = lineup[slot.slotId];
          const player = playerId ? playerMap.get(playerId) ?? null : null;
          const se = slotEvalMap.get(slot.slotId);
          const isSelected = Boolean(player && selectedPlayerId === player.id);
          const isHoveredTarget = drag?.isDragging && drag.hoveredSlotId === slot.slotId;
          const isBeingDragged = drag?.isDragging && drag.playerId === player?.id;
          const score = se?.opponentAdjustedScore ?? 0;

          const ringColor =
            score >= 78
              ? 'ring-emerald-300'
              : score >= 66
                ? 'ring-amber-300'
                : 'ring-rose-400';

          return (
            <div
              key={slot.slotId}
              style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-10"
            >
              {player ? (
                <button
                  type="button"
                  onPointerDown={(e) => handlePointerDown(e, player.id, slot.slotId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (swapPlayerId && swapPlayerId !== player.id) {
                        onAssignPlayerToSlot(swapPlayerId, slot.slotId);
                        onSelectPlayer(swapPlayerId);
                        setSwapPlayerId(null);
                      } else {
                        onSelectPlayer(player.id);
                      }
                    }
                  }}
                  aria-label={`${player.name}, Nummer ${player.number}, Position ${slot.label}, Score ${score.toFixed(0)}`}
                  data-testid={`pitch-slot-${slot.slotId}`}
                  className={`group relative flex flex-col items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg p-0.5 transition-transform duration-150 cursor-grab active:cursor-grabbing touch-none ${
                    isBeingDragged ? 'opacity-35 scale-95' : 'hover:scale-105'
                  }`}
                >
                  {(isHoveredTarget || (swapPlayerId && swapPlayerId !== player.id)) && (
                    <span
                      className={`absolute -inset-2 rounded-full border-2 border-dashed pointer-events-none ${
                        isHoveredTarget
                          ? 'border-white bg-white/20'
                          : 'border-emerald-200/90 bg-emerald-400/10'
                      }`}
                      aria-hidden="true"
                    />
                  )}

                  <div
                    className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center font-mono text-xs sm:text-sm font-semibold tabular-nums shadow-md transition-all ${
                      slot.position === 'TW'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-950 text-white'
                    } ring-2 ${
                      swapPlayerId === player.id
                        ? 'ring-emerald-300 ring-offset-2 ring-offset-emerald-800 scale-110'
                        : isSelected
                          ? 'ring-white ring-offset-2 ring-offset-emerald-800 scale-105'
                          : ringColor
                    }`}
                  >
                    {player.number}
                    {overlayMode === 'duels' && se?.matchupWarning && (
                      <span
                        title={se.matchupWarning}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs border border-white"
                      >
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      </span>
                    )}
                    {overlayMode === 'duels' && !se?.matchupWarning && se?.matchupAdvantage && (
                      <span
                        title={se.matchupAdvantage}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs border border-white"
                      >
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>

                  <div className="mt-1 px-1.5 py-0.5 rounded-sm bg-slate-950/80 text-white text-center leading-tight max-w-[84px] sm:max-w-[92px]">
                    <div className="text-[10px] sm:text-[11px] font-medium truncate">
                      {getShortName(player.name)}
                    </div>
                    <div className="text-[9px] sm:text-[10px] font-mono tabular-nums text-emerald-200/90 flex items-center justify-center gap-1">
                      <span>{slot.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{score.toFixed(0)}</span>
                    </div>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid={`pitch-slot-${slot.slotId}`}
                  onClick={() => {
                    if (swapPlayerId) {
                      onAssignPlayerToSlot(swapPlayerId, slot.slotId);
                      onSelectPlayer(swapPlayerId);
                      setSwapPlayerId(null);
                    }
                  }}
                  aria-label={`Freie Position ${slot.label}`}
                  className={`w-11 h-11 rounded-full border-2 border-dashed flex items-center justify-center text-xs font-mono text-white/90 transition-transform ${
                    isHoveredTarget || swapPlayerId
                      ? 'border-emerald-200 bg-emerald-500/25 scale-110 cursor-pointer'
                      : 'border-white/50 bg-slate-950/35'
                  }`}
                >
                  {slot.position}
                </button>
              )}
            </div>
          );
        })}

        {/* Floating Ghost Token while Dragging */}
        {drag?.isDragging && draggedPlayer && (
          <div
            className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{ left: drag.pointerX, top: drag.pointerY }}
          >
            <div className="w-12 h-12 rounded-full bg-slate-950 text-white font-mono text-sm font-semibold flex items-center justify-center ring-2 ring-white shadow-xl">
              {draggedPlayer.number}
            </div>
            <div className="mt-1 px-2 py-0.5 rounded-sm bg-slate-950 text-white text-xs font-medium shadow-md whitespace-nowrap">
              {getShortName(draggedPlayer.name)}
              {drag.hoveredSlotId
                ? ` → ${formationDef.slots.find((s) => s.slotId === drag.hoveredSlotId)?.label ?? ''}`
                : ''}
            </div>
          </div>
        )}
      </div>

      {/* Contextual Plain-German Explanation Strip for the Active Pitch Analysis Mode */}
      {overlayMode === 'duels' && (
        <div
          data-testid="pitch-mode-detail-duels"
          className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Schlüsselduelle gegen {opponent.name}
            </h3>
            <span className="text-[11px] text-slate-500">
              Rote Dreiecke = Risiko · Grüne Haken = Vorteil
            </span>
          </div>

          {duelWarningsWithFix.length === 0 && duelAdvantages.length === 0 ? (
            <p className="text-xs text-slate-600">
              Aktuell keine kritischen 1-gegen-1-Schwachstellen gegen {opponent.name} erkannt —
              alle Positionen passen solide zum Gegnerprofil.
            </p>
          ) : (
            <div className="space-y-2">
              {duelWarningsWithFix.slice(0, 3).map(({ slotEval, benchFix }) => (
                <div
                  key={slotEval.slot.slotId}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-rose-50/70 border border-rose-200/80 rounded-md px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-rose-900">
                      Risiko {slotEval.slot.label}
                      {slotEval.player ? ` (${getShortName(slotEval.player.name)})` : ''}:
                    </span>{' '}
                    <span className="text-rose-800">{slotEval.matchupWarning}</span>
                  </div>
                  {benchFix && (
                    <button
                      type="button"
                      onClick={() => {
                        onAssignPlayerToSlot(benchFix.playerId, benchFix.slotId);
                        onSelectPlayer(benchFix.playerId);
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      Bank-Tipp: #{benchFix.playerNumber} {getShortName(benchFix.playerName)}
                    </button>
                  )}
                </div>
              ))}
              {duelAdvantages.slice(0, 2).map((se) => (
                <div
                  key={`adv-${se.slot.slotId}`}
                  className="text-xs bg-emerald-50/70 border border-emerald-200/80 rounded-md px-3 py-2 text-emerald-900"
                >
                  <span className="font-semibold">
                    Vorteil {se.slot.label} ({se.player ? getShortName(se.player.name) : ''}):
                  </span>{' '}
                  {se.matchupAdvantage}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {overlayMode === 'zones' && (
        <div
          data-testid="pitch-mode-detail-zones"
          className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Zonen-Bilanz: Echte Saisontore &amp; Duellwert gegen {opponent.name}
            </h3>
            <span className="text-[11px] text-slate-500">
              Standards gesamt: {empiricalZones.standard.goalsFor}:{empiricalZones.standard.goalsAgainst} Tore
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(['left', 'center', 'right'] as FieldZone[]).map((z) => {
              const verdict = getCorridorVerdict(z, evaluation, opponent);
              const emp = empiricalZones[z];
              const statusColor =
                verdict.status === 'vorteil'
                  ? 'text-emerald-700'
                  : verdict.status === 'risiko'
                    ? 'text-rose-700'
                    : 'text-amber-700';
              const statusLabel =
                verdict.status === 'vorteil'
                  ? 'Vorteil'
                  : verdict.status === 'risiko'
                    ? 'Risiko'
                    : 'Ausgeglichen';
              return (
                <div key={z} className="border border-slate-200/80 rounded-md p-2.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {z === 'left' ? 'Links' : z === 'center' ? 'Zentrum' : 'Rechts'}
                    </span>
                    <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-700">
                    Saison-Tore: {emp.goalsFor}:{emp.goalsAgainst} · Duell:{' '}
                    {verdict.netDefenseDelta >= 0 ? `+${verdict.netDefenseDelta}` : verdict.netDefenseDelta}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{verdict.headline}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {overlayMode === 'tandems' && (
        <div
          data-testid="pitch-mode-detail-tandems"
          className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Eingespielte Tandems (Empirisches Plus/Minus pro Spiel)
            </h3>
            <span className="text-[11px] text-slate-500">
              Tordifferenz gemeinsam auf dem Feld vs. Teamschnitt
            </span>
          </div>

          {evaluation.activeSynergies.length === 0 ? (
            <p className="text-xs text-slate-600 leading-relaxed">
              Aktuell erfüllen noch keine zwei Spieler in dieser Startelf die statistische
              Mindest-Spielzeit (mind. 2 gemeinsame Spiele / 180 Min. mit positivem Plus/Minus).
              Sobald mehr Spielberichte erfasst sind, zeigt dir diese Ansicht automatisch eure
              stärksten Achsen und Flügel-Tandems direkt mit ihrem Torbilanz-Wert.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {evaluation.activeSynergies.slice(0, 3).map((syn) => (
                <div
                  key={`${syn.playerAId}-${syn.playerBId}`}
                  className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">
                      {syn.playerAName} &amp; {syn.playerBName}
                    </span>
                    <span className="text-slate-500">
                      {' '}
                      · {syn.label} ({syn.sharedMatches} Spiele, {syn.sharedMinutes}&apos;)
                    </span>
                  </div>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums shrink-0">
                    +{syn.netDeltaPer90.toFixed(2).replace('.', ',')} Tordiff./90
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Live Drag & Swap Feedback Strip */}
      {lastDiff && (
        <div
          data-testid="live-diff-banner"
          className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 bg-white border border-slate-200 rounded-lg"
        >
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
              <span>Live-Neuberechnung:</span>
              <span className="font-mono tabular-nums text-xs font-medium text-slate-700">
                {lastDiff.headline}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{lastDiff.detail}</p>
          </div>
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Rückgängig
            </button>
          )}
        </div>
      )}

      {/* Auswechselbank (Interactive Bench Strip) */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Auswechselbank &amp; Kader-Reserve
          </h3>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {benchPlayers.length} Spieler · ziehen oder tippen zum Einwechseln
          </span>
        </div>

        {benchPlayers.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Alle erfassten Spieler stehen aktuell in der Startelf.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {benchPlayers.map((p) => {
              const isSelected = selectedPlayerId === p.id;
              const isSwapActive = swapPlayerId === p.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 p-2 rounded-lg border transition-colors ${
                    isSwapActive
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : isSelected
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                  } ${p.status === 'fehlt' ? 'opacity-55' : ''}`}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => handlePointerDown(e, p.id, null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectPlayer(p.id);
                      }
                    }}
                    aria-label={`Bankspieler ${p.name}, Nummer ${p.number}, Positionen ${p.primaryPositions.join('/')}`}
                    data-testid={`bench-player-${p.id}`}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-grab active:cursor-grabbing touch-none"
                  >
                    <span className="w-9 h-9 rounded-full bg-slate-900 text-white font-mono text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                      {p.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        <span>{p.primaryPositions.join(' / ')}</span>
                        {p.status !== 'fit' && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                p.status === 'fehlt'
                                  ? 'text-rose-600 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              {p.status === 'fehlt' ? 'Fehlt' : 'Angeschlagen'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    data-testid={`bench-sub-btn-${p.id}`}
                    onClick={() => startSwapForPlayer(p.id, true)}
                    title={`${p.name} per Antippen auf eine Position setzen`}
                    className={`px-2.5 py-1.5 min-h-[34px] text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isSwapActive
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800'
                    }`}
                  >
                    {isSwapActive ? 'Ziel wählen' : 'Aufstellen'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
