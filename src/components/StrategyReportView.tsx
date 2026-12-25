import { useState } from 'react';
import { Check, Copy, Download, ImageDown, Info, Printer } from 'lucide-react';
import { MatchStrategyReport } from '../types/tactics';
import { formatStrategyAsMarkdown } from '../engine/strategyGenerator';
import { getAgeGroupConfig } from '../engine/ageGroups';
import { getDataMaturityStatus } from '../engine/productionReadiness';
import { ConfidenceIndicator } from './ConfidenceIndicator';

interface StrategyReportViewProps {
  report: MatchStrategyReport;
  matchCount: number;
  onGoToMatches?: () => void;
  onExportNeutralPng?: () => void;
}

export function StrategyReportView({
  report,
  matchCount,
  onGoToMatches,
  onExportNeutralPng,
}: StrategyReportViewProps) {
  const [copied, setCopied] = useState(false);
  const { evaluation, opponent } = report;
  const ageCfg = getAgeGroupConfig(report.ageGroup);
  const dataMaturity = getDataMaturityStatus(matchCount);

  const handleCopyMarkdown = async () => {
    const md = formatStrategyAsMarkdown(report);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback download if clipboard blocked
      handleDownloadMarkdown();
    }
  };

  const handleDownloadMarkdown = () => {
    const md = formatStrategyAsMarkdown(report);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `matchplan-${opponent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `matchplan-${opponent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 print-container">
      {/* Header + Export Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Strategie-Bericht · {report.clubName} ({ageCfg.label}) vs. {opponent.name}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Matchplan &amp; Spielstrategie ({report.formation})
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Altersklassen-Fokus: {ageCfg.coachingFocus}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          {onExportNeutralPng && (
            <button
              type="button"
              onClick={onExportNeutralPng}
              title="Neutrale Aufstellungsgrafik für Kabine & WhatsApp (ohne Bewertungen)"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
              Kabinen-Grafik (PNG)
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? 'Kopiert' : 'Markdown kopieren'}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Markdown
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Druckansicht
          </button>
        </div>
      </div>

      {dataMaturity.tier !== 'empirical' && (
        <div
          data-testid="strategy-cold-start-notice"
          className="bg-amber-50/80 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 no-print"
        >
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold">{dataMaturity.headline}</div>
              <p className="text-amber-900/90 leading-relaxed">{dataMaturity.guidance}</p>
            </div>
          </div>
          {onGoToMatches && (
            <button
              type="button"
              onClick={onGoToMatches}
              className="inline-flex items-center justify-center px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Spiel protokollieren
            </button>
          )}
        </div>
      )}

      {/* Executive Summary & Probabilities */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <div className="text-xs text-slate-500">
              {dataMaturity.tier === 'cold' ? 'Basis-Erwartung Tore (xG)' : 'Erwartete Tore (xG)'}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
              {dataMaturity.tier === 'cold' ? '~' : ''}
              {evaluation.expectedGoalsFor.toFixed(2).replace('.', ',')}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {dataMaturity.tier === 'cold' ? 'Basis-Erwartung Gegentore' : 'Erwartete Gegentore (xGA)'}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {dataMaturity.tier === 'cold' ? '~' : ''}
              {evaluation.expectedGoalsAgainst.toFixed(2).replace('.', ',')}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {dataMaturity.tier === 'cold' ? 'Basis-Tendenz (S/U/N)' : 'Sieg / Remis / Niederlage'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {dataMaturity.tier === 'cold' ? '~' : ''}
              {evaluation.winProb}% · {evaluation.drawProb}% · {evaluation.lossProb}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Matchup-Passung &amp; Profil</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {evaluation.matchupFitScore}/100{' '}
              <span className="font-sans text-xs font-medium text-slate-500">
                · {evaluation.riskRewardProfile}
              </span>
            </div>
          </div>
        </div>

        {/* Visual Probability Bar */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100">
            <div
              className="bg-emerald-600 transition-all"
              style={{ width: `${evaluation.winProb}%` }}
            />
            <div
              className="bg-slate-400 transition-all"
              style={{ width: `${evaluation.drawProb}%` }}
            />
            <div
              className="bg-rose-500 transition-all"
              style={{ width: `${evaluation.lossProb}%` }}
            />
          </div>
          <p className="text-sm text-slate-700 leading-relaxed pt-1">{report.formationRationale}</p>
        </div>
      </section>

      {/* Offensive & Defensive Focus Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="text-xs font-semibold text-emerald-700">01. Offensiv-Fokus</div>
          <h2 className="text-base font-bold text-slate-900">{report.offensiveFocus.headline}</h2>
          <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed list-disc pl-5">
            {report.offensiveFocus.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="text-xs font-semibold text-rose-700">02. Defensiv-Fokus &amp; Absicherung</div>
          <h2 className="text-base font-bold text-slate-900">{report.defensiveFocus.headline}</h2>
          <ul className="space-y-2.5 text-sm text-slate-700 leading-relaxed list-disc pl-5">
            {report.defensiveFocus.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </section>
      </div>

      {/* Top-3 Statistical Levers */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <div className="text-xs font-semibold text-slate-500">03. Daten-Hebel</div>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            Top-3-Statistik-Hebel für dieses Spiel
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {report.topLevers.map((lever, idx) => (
            <div
              key={idx}
              className={`${idx > 0 ? 'pt-4 md:pt-0 md:pl-5' : ''} flex flex-col justify-between gap-2`}
            >
              <div className="space-y-1.5">
                <div className="font-mono text-sm font-bold tabular-nums text-emerald-700">
                  {lever.metric}
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{lever.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{lever.detail}</p>
              </div>
              <div className="pt-1">
                <ConfidenceIndicator level={lever.confidence} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Substitution Scenarios */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <div className="text-xs font-semibold text-slate-500">04. In-Game-Steuerung</div>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            Datengestützte Wechsel-Szenarien
          </h2>
        </div>

        {report.substitutions.length === 0 ? (
          <p className="text-sm text-slate-500">
            Füge mindestens einen fitten Bankspieler hinzu, um Wechsel-Szenarien zu berechnen.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {report.substitutions.map((sub, i) => (
              <div
                key={i}
                className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="space-y-1 max-w-2xl">
                  <div className="text-xs font-semibold text-slate-500">{sub.trigger}</div>
                  <div className="text-sm font-semibold text-slate-900">
                    {sub.playerInName} rein für {sub.playerOutName}{' '}
                    <span className="font-mono text-xs text-slate-500">({sub.targetPosition})</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{sub.rationale}</p>
                </div>
                <div className="text-right font-mono text-xs tabular-nums shrink-0 space-y-0.5">
                  <div
                    className={
                      sub.deltaXG > 0
                        ? 'text-emerald-700 font-semibold'
                        : sub.deltaXG < 0
                          ? 'text-rose-600'
                          : 'text-slate-600'
                    }
                  >
                    {sub.deltaXG >= 0 ? '+' : ''}
                    {sub.deltaXG.toFixed(2).replace('.', ',')} xG
                  </div>
                  <div
                    className={
                      sub.deltaXGA < 0
                        ? 'text-emerald-700 font-semibold'
                        : sub.deltaXGA > 0
                          ? 'text-rose-600'
                          : 'text-slate-600'
                    }
                  >
                    {sub.deltaXGA >= 0 ? '+' : ''}
                    {sub.deltaXGA.toFixed(2).replace('.', ',')} xGA
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Complete Starting XI Rationale Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="text-xs font-semibold text-slate-500">05. Aufstellungs-Nachweis</div>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            Startelf &amp; statistische Begründung ({report.formation})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 pl-6 pr-2">Pos.</th>
                <th className="py-2.5 px-3">Spieler</th>
                <th className="py-2.5 px-3 text-right">Score</th>
                <th className="py-2.5 px-3">Konfidenz</th>
                <th className="py-2.5 pl-3 pr-6">Statistische &amp; taktische Begründung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {evaluation.slotEvaluations.map((se) => (
                <tr key={se.slot.slotId}>
                  <td className="py-3 pl-6 pr-2 font-mono font-semibold text-slate-700 whitespace-nowrap">
                    {se.slot.label}
                  </td>
                  <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                    {se.player ? `#${se.player.number} ${se.player.name}` : 'Unbesetzt'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                    {se.opponentAdjustedScore.toFixed(0)}/100
                  </td>
                  <td className="py-3 px-3">
                    {se.evaluation ? (
                      <ConfidenceIndicator
                        level={se.evaluation.confidence}
                        minutes={se.evaluation.split?.minutes}
                        compact
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3 pl-3 pr-6 text-slate-600 leading-relaxed">
                    {se.evaluation?.explanation ?? 'Position nicht besetzt.'}
                    {se.matchupWarning && (
                      <span className="block text-rose-700 font-medium mt-0.5">
                        Achtung: {se.matchupWarning}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* League & Cross-Comparison Intelligence */}
      {report.leagueBriefing && report.leagueBriefing.tacticalSignals.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-emerald-700">
                06. Liga- &amp; Quervergleichs-Kontext
              </div>
              <h2 className="text-base font-bold text-slate-900 mt-0.5">
                Objektive Staffel-Daten gegen {opponent.name}
              </h2>
            </div>
            <ConfidenceIndicator level={report.leagueBriefing.confidence} />
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700">
            {report.leagueBriefing.tacticalSignals.map((signal, idx) => (
              <li key={idx} className="flex items-start gap-2 leading-relaxed">
                <span className="text-emerald-700 font-bold">•</span>
                <span>{signal}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
