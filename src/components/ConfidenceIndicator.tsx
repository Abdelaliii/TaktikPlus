import { ConfidenceLevel } from '../types/tactics';

interface ConfidenceIndicatorProps {
  level: ConfidenceLevel;
  minutes?: number;
  compact?: boolean;
}

const CONFIG: Record<
  ConfidenceLevel,
  { label: string; bars: number; colorClass: string; textClass: string }
> = {
  niedrig: {
    label: 'Niedrig',
    bars: 1,
    colorClass: 'bg-amber-500',
    textClass: 'text-amber-700',
  },
  mittel: {
    label: 'Mittel',
    bars: 2,
    colorClass: 'bg-sky-600',
    textClass: 'text-sky-700',
  },
  hoch: {
    label: 'Hoch',
    bars: 3,
    colorClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
  },
};

export function ConfidenceIndicator({ level, minutes, compact = false }: ConfidenceIndicatorProps) {
  const cfg = CONFIG[level];
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
      title={
        minutes !== undefined
          ? `Statistische Konfidenz: ${cfg.label} (${minutes} Einsatzminuten)`
          : `Statistische Konfidenz: ${cfg.label}`
      }
    >
      <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <span
            key={step}
            className={`w-1 rounded-xs ${
              step <= cfg.bars ? cfg.colorClass : 'bg-slate-200'
            }`}
            style={{ height: `${step * 4}px` }}
          />
        ))}
      </span>
      <span className={`font-medium ${cfg.textClass}`}>{cfg.label}</span>
      {!compact && minutes !== undefined && (
        <span className="text-slate-400 font-mono tabular-nums">({minutes}&apos;)</span>
      )}
    </span>
  );
}
