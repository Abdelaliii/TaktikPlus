import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, BarChart3, Clock, Grid3X3 } from 'lucide-react';
import {
  FormationId,
  LineupEvaluation,
  LineupMap,
  MatchRecord,
  OpponentProfile,
  Player,
  PositionSplitStat,
  SynergyPair,
  TeamBaseline,
} from '../types/tactics';
import {
  computeBenchImpactOptions,
  computeMatchPhaseAnalysis,
  computePoissonMatchModel,
  computeTeamTacticalIndices,
} from '../engine/proAnalytics';

interface ProAnalyticsPanelProps {
  formation: FormationId;
  lineup: LineupMap;
  players: Player[];
  matches: MatchRecord[];
  splits: Map<string, PositionSplitStat>;
  synergies: SynergyPair[];
  baseline: TeamBaseline;
  evaluation: LineupEvaluation;
  opponent: OpponentProfile;
  matchDuration: number;
  onAssignPlayerToSlot: (playerId: string, targetSlotId: string) => void;
  onSelectPlayer: (playerId: string) => void;
}

type AnalyticsTab = 'poisson' | 'bench' | 'phases';

function fmtSigned(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals).replace('.', ',')}`;
}

export function ProAnalyticsPanel({
  formation,
  lineup,
  players,
  matches,
  splits,
  synergies,
  baseline,
  evaluation,
  opponent,
  matchDuration,
  onAssignPlayerToSlot,
  onSelectPlayer,
}: ProAnalyticsPanelProps) {
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('poisson');

  const poisson = useMemo(
    () =>
      computePoissonMatchModel(evaluation.expectedGoalsFor, evaluation.expectedGoalsAgainst),
    [evaluation.expectedGoalsFor, evaluation.expectedGoalsAgainst]
  );

  const benchOptions = useMemo(
    () =>
      computeBenchImpactOptions(
        formation,
        lineup,
        players,
        splits,
        synergies,
        baseline,
        opponent,
        evaluation
      ),
    [formation, lineup, players, splits, synergies, baseline, opponent, evaluation]
  );

  const phaseAnalysis = useMemo(
    () => computeMatchPhaseAnalysis(matches, opponent, matchDuration),
    [matches, opponent, matchDuration]
  );

  const tacticalIndices = useMemo(
    () => computeTeamTacticalIndices(evaluation, opponent),
    [evaluation, opponent]
  );

  const maxMatrixPct = useMemo(() => {
    let m = 1;
    for (const row of poisson.matrix) {
      for (const v of row) if (v > m) m = v;
    }
    return m;
  }, [poisson.matrix]);

  const maxPhaseGoals = useMemo(() => {
    let m = 1;
    for (const b of phaseAnalysis.buckets) {
      if (b.goalsFor > m) m = b.goalsFor;
      if (b.goalsAgainst > m) m = b.goalsAgainst;
    }
    return m;
  }, [phaseAnalysis.buckets]);

  return (
    <section
      data-testid="pro-analytics-panel"
      aria-label="Profi-Statistik und Match-Mathematik"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Header + Segmented Mode Switcher */}
      <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">
            Match-Mathematik &amp; Profi-Statistik
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Poisson-Modell, Wechsel-Gewinn (ΔxPts) und Spielphasen — reagiert live auf deine Elf.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Statistik-Ansichten"
          className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80 w-full sm:w-auto"
        >
          {(
            [
              { id: 'poisson', label: 'Ergebnis-Matrix', shortLabel: 'Matrix', icon: Grid3X3 },
              { id: 'bench', label: 'Wechsel-Impact', shortLabel: 'Wechsel', icon: ArrowLeftRight },
              { id: 'phases', label: 'Spielphasen & Profil', shortLabel: 'Phasen', icon: Clock },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const selected = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`pro-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Bivariate Poisson Score Matrix & Expected Points (xPts) */}
      {activeTab === 'poisson' && (
        <div className="p-4 space-y-4" data-testid="pro-panel-poisson">
          {/* Key Probability Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3.5 border-b border-slate-100">
            <div>
              <div className="text-[11px] text-slate-500">Erwartete Punkte (xPts)</div>
              <div className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {poisson.expectedPoints.toFixed(2).replace('.', ',')}
                <span className="text-xs font-normal text-slate-400"> / 3,00</span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {poisson.winProbPct}% S · {poisson.drawProbPct}% U · {poisson.lossProbPct}% N
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Zu-Null-Chance</div>
              <div className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {poisson.cleanSheetProbPct} %
              </div>
              <div className="text-[11px] text-slate-500">
                Basis: {poisson.xGA.toFixed(2).replace('.', ',')} xGA
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Über 2,5 Tore gesamt</div>
              <div className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {poisson.over25ProbPct} %
              </div>
              <div className="text-[11px] text-slate-500">
                Beide treffen: {poisson.bttsProbPct} %
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Wahrscheinlichste Ergebnisse</div>
              <div className="mt-1 space-y-0.5 text-xs font-mono tabular-nums">
                {poisson.topScorelines.map((sc) => (
                  <div
                    key={`${sc.goalsFor}-${sc.goalsAgainst}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span
                      className={`font-semibold ${
                        sc.outcome === 'win'
                          ? 'text-emerald-700'
                          : sc.outcome === 'draw'
                            ? 'text-slate-700'
                            : 'text-rose-700'
                      }`}
                    >
                      {sc.goalsFor}:{sc.goalsAgainst}
                    </span>
                    <span className="text-slate-500">
                      {sc.probabilityPct.toFixed(1).replace('.', ',')} %
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 5x5 Exact Scoreline Matrix */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-slate-800">
                Tor-Wahrscheinlichkeitsmatrix (Poisson · Zeilen = Unsere Tore, Spalten = {opponent.name})
              </span>
              <span className="text-[11px] text-slate-500">
                Grün = Sieg · Grau = Remis · Rot = Niederlage
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                    <th className="py-1.5 px-2 text-left font-sans font-medium text-slate-600">
                      Wir \ Geg.
                    </th>
                    {[0, 1, 2, 3, 4].map((g) => (
                      <th key={g} className="py-1.5 px-2 font-medium">
                        {g}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {poisson.matrix.map((row, gf) => (
                    <tr key={gf}>
                      <th className="py-1.5 px-2 text-left font-semibold text-slate-700 bg-slate-50/70">
                        {gf} {gf === 1 ? 'Tor' : 'Tore'}
                      </th>
                      {row.map((pct, ga) => {
                        const intensity = pct / maxMatrixPct;
                        const isTop =
                          poisson.topScorelines[0]?.goalsFor === gf &&
                          poisson.topScorelines[0]?.goalsAgainst === ga;
                        const bgClass =
                          gf > ga
                            ? intensity > 0.65
                              ? 'bg-emerald-100 text-emerald-950 font-semibold'
                              : intensity > 0.3
                                ? 'bg-emerald-50 text-emerald-900'
                                : 'text-slate-600'
                            : gf === ga
                              ? intensity > 0.6
                                ? 'bg-slate-200 text-slate-900 font-semibold'
                                : intensity > 0.3
                                  ? 'bg-slate-100 text-slate-800'
                                  : 'text-slate-500'
                              : intensity > 0.65
                                ? 'bg-rose-100 text-rose-950 font-semibold'
                                : intensity > 0.3
                                  ? 'bg-rose-50 text-rose-900'
                                  : 'text-slate-500';
                        return (
                          <td
                            key={ga}
                            className={`py-1.5 px-2 transition-colors ${bgClass} ${
                              isTop ? 'ring-1 ring-inset ring-slate-900/40' : ''
                            }`}
                          >
                            {pct.toFixed(1).replace('.', ',')}%
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Marginal Bench Impact Calculator (ΔxPts) */}
      {activeTab === 'bench' && (
        <div className="p-4 space-y-3" data-testid="pro-panel-bench">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs text-slate-600">
              Berechnet für jeden fitten Bankspieler die beste Zielposition und den exakten
              mathematischen Zugewinn an erwarteten Punkten (<strong>ΔxPts</strong>) gegenüber der
              aktuellen Startelf.
            </p>
            <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
              Aktuell: {poisson.expectedPoints.toFixed(2).replace('.', ',')} xPts
            </span>
          </div>

          {benchOptions.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Aktuell stehen keine fitten Bankspieler zur Berechnung zur Verfügung.
            </p>
          ) : (
            <>
              {benchOptions[0].deltaXPts <= 0 && (
                <p className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-3 py-2">
                  Deine aktuelle Startelf ist bereits mathematisch optimal — die folgenden Optionen
                  zeigen die stärksten Alternativen für Spielverlauf &amp; Belastungssteuerung.
                </p>
              )}
              <div className="divide-y divide-slate-100 border-t border-slate-100">
              {benchOptions.slice(0, 5).map((opt) => {
                const isGain = opt.deltaXPts > 0.01;
                const isLoss = opt.deltaXPts < -0.02;
                return (
                  <div
                    key={`${opt.playerId}-${opt.slotId}`}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-slate-900">
                          #{opt.playerNumber} {opt.playerName}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">
                          →
                        </span>
                        <span className="font-medium text-slate-700">
                          {opt.slotLabel} (für {opt.replacedPlayerName})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">{opt.reason}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div
                          className={`text-xs font-semibold ${
                            isGain
                              ? 'text-emerald-700'
                              : isLoss
                                ? 'text-rose-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {fmtSigned(opt.deltaXPts)} xPts
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {fmtSigned(opt.deltaXGF)} xG · {fmtSigned(opt.deltaXGA)} xGA
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid={`bench-impact-apply-${opt.playerId}`}
                        onClick={() => {
                          onAssignPlayerToSlot(opt.playerId, opt.slotId);
                          onSelectPlayer(opt.playerId);
                        }}
                        className="px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        Testen
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: Match Phases (6 Intervals) & Structural Team Tactical Indices */}
      {activeTab === 'phases' && (
        <div className="p-4 space-y-5" data-testid="pro-panel-phases">
          {/* 6-Interval Goal Timing Distribution */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <h4 className="text-xs font-semibold text-slate-800">
                  Tor- &amp; Gegentor-Verteilung nach Spielphase ({phaseAnalysis.matchCount} Spiele)
                </h4>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                Standards: {phaseAnalysis.standardGoalsFor}:{phaseAnalysis.standardGoalsAgainst}{' '}
                ({phaseAnalysis.standardConcededSharePct} % der GT)
              </span>
            </div>

            <div className="grid grid-cols-6 gap-2 pt-1">
              {phaseAnalysis.buckets.map((b) => {
                const forH = Math.round((b.goalsFor / maxPhaseGoals) * 56);
                const agH = Math.round((b.goalsAgainst / maxPhaseGoals) * 56);
                return (
                  <div key={b.index} className="flex flex-col items-center gap-1.5">
                    <div className="h-[64px] w-full flex items-end justify-center gap-1 border-b border-slate-200 pb-1">
                      <div
                        title={`${b.label}: ${b.goalsFor} eigene Tore`}
                        style={{ height: `${Math.max(b.goalsFor > 0 ? 6 : 2, forH)}px` }}
                        className={`w-3 sm:w-3.5 rounded-t-xs transition-all ${
                          b.goalsFor > 0 ? 'bg-emerald-600' : 'bg-slate-100'
                        }`}
                      />
                      <div
                        title={`${b.label}: ${b.goalsAgainst} Gegentore`}
                        style={{ height: `${Math.max(b.goalsAgainst > 0 ? 6 : 2, agH)}px` }}
                        className={`w-3 sm:w-3.5 rounded-t-xs transition-all ${
                          b.goalsAgainst > 0 ? 'bg-rose-500' : 'bg-slate-100'
                        }`}
                      />
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-600">
                      {b.label}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums font-medium text-slate-800">
                      {b.goalsFor}:{b.goalsAgainst}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-4 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-emerald-600 rounded-xs inline-block" aria-hidden="true" />
                Eigene Tore ({phaseAnalysis.totalGoalsFor})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-rose-500 rounded-xs inline-block" aria-hidden="true" />
                Gegentore ({phaseAnalysis.totalGoalsAgainst})
              </span>
            </div>

            {phaseAnalysis.insights.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-700 pt-1">
                {phaseAnalysis.insights.map((ins, i) => (
                  <li key={i} className="leading-relaxed">
                    • {ins}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 4 Structural Team Tactical Indices */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-800">
              Struktur-Indizes der aktuellen Startelf vs. {opponent.name}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {tacticalIndices.map((idx) => {
                const barColor =
                  idx.status === 'stark'
                    ? 'bg-emerald-600'
                    : idx.status === 'solide'
                      ? 'bg-amber-500'
                      : 'bg-rose-600';
                const statusText =
                  idx.status === 'stark'
                    ? 'text-emerald-700'
                    : idx.status === 'solide'
                      ? 'text-amber-700'
                      : 'text-rose-700';
                return (
                  <div key={idx.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900">{idx.label}</span>
                      <span className={`font-mono font-semibold tabular-nums ${statusText}`}>
                        {idx.score}/100 · {idx.status}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${idx.score}%` }}
                        className={`h-full rounded-full transition-all ${barColor}`}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      <span className="text-slate-600 font-medium">{idx.benchmarkLabel}:</span>{' '}
                      {idx.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
