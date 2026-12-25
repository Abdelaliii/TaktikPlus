import { RatingHistoryEntry } from '../types/tactics';

interface RatingHistorySparklineProps {
  history?: RatingHistoryEntry[];
  compact?: boolean;
}

function buildPolyline(
  entries: RatingHistoryEntry[],
  field: 'pace' | 'technique' | 'defense',
  width: number,
  height: number,
  padX: number,
  padY: number
): string {
  if (entries.length < 2) return '';
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  return entries
    .map((entry, idx) => {
      const x = padX + (idx / (entries.length - 1)) * innerW;
      const norm = (Math.max(1, Math.min(10, entry[field])) - 1) / 9;
      const y = padY + innerH - norm * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function formatDelta(val: number): string {
  if (val > 0) return `+${val}`;
  return String(val);
}

export function RatingHistorySparkline({ history, compact = false }: RatingHistorySparklineProps) {
  if (!history || history.length < 2) return null;

  const first = history[0];
  const last = history[history.length - 1];
  const dPace = last.pace - first.pace;
  const dTech = last.technique - first.technique;
  const dDef = last.defense - first.defense;
  const avgStart = (first.pace + first.technique + first.defense) / 3;
  const avgEnd = (last.pace + last.technique + last.defense) / 3;
  const totalDelta = Math.round((avgEnd - avgStart) * 10) / 10;

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-2 mt-0.5"
        title={`Entwicklung seit ${first.date}: Tempo ${formatDelta(dPace)}, Technik ${formatDelta(dTech)}, Zweikampf ${formatDelta(dDef)}`}
      >
        <svg
          width="54"
          height="16"
          viewBox="0 0 54 16"
          className="shrink-0 overflow-visible"
          aria-hidden="true"
        >
          <polyline
            fill="none"
            stroke="#047857"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buildPolyline(history, 'pace', 54, 16, 2, 2)}
          />
          <polyline
            fill="none"
            stroke="#0284c7"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buildPolyline(history, 'technique', 54, 16, 2, 2)}
          />
          <polyline
            fill="none"
            stroke="#64748b"
            strokeWidth="1.2"
            strokeDasharray="2 1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buildPolyline(history, 'defense', 54, 16, 2, 2)}
          />
        </svg>
        <span
          className={`text-[10px] font-mono tabular-nums font-semibold ${
            totalDelta > 0
              ? 'text-emerald-700'
              : totalDelta < 0
                ? 'text-rose-600'
                : 'text-slate-500'
          }`}
        >
          Ø {totalDelta > 0 ? `+${totalDelta.toFixed(1).replace('.', ',')}` : totalDelta.toFixed(1).replace('.', ',')}
        </span>
      </div>
    );
  }

  return (
    <div
      data-testid="rating-history-card"
      className="bg-slate-50 border border-slate-200/80 rounded-lg p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-700">
          Entwicklungshistorie ({history.length} Stände)
        </span>
        <span className="font-mono text-slate-400 tabular-nums">
          {first.date} → {last.date}
        </span>
      </div>

      <svg
        viewBox="0 0 240 52"
        className="w-full h-12 overflow-visible"
        role="img"
        aria-label={`Entwicklung der Basiswerte von ${first.date} bis ${last.date}`}
      >
        <line x1="6" y1="8" x2="234" y2="8" stroke="#e2e8f0" strokeWidth="0.7" />
        <line x1="6" y1="26" x2="234" y2="26" stroke="#e2e8f0" strokeWidth="0.7" strokeDasharray="3 3" />
        <line x1="6" y1="44" x2="234" y2="44" stroke="#e2e8f0" strokeWidth="0.7" />

        <polyline
          fill="none"
          stroke="#047857"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={buildPolyline(history, 'pace', 240, 52, 6, 6)}
        />
        <polyline
          fill="none"
          stroke="#0284c7"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={buildPolyline(history, 'technique', 240, 52, 6, 6)}
        />
        <polyline
          fill="none"
          stroke="#475569"
          strokeWidth="1.75"
          strokeDasharray="3 2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={buildPolyline(history, 'defense', 240, 52, 6, 6)}
        />
      </svg>

      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums pt-0.5">
        <div className="flex items-center justify-between bg-white border border-slate-200/70 rounded px-2 py-1">
          <span className="font-sans text-emerald-700 font-medium">Tempo</span>
          <span className={dPace > 0 ? 'text-emerald-700 font-semibold' : dPace < 0 ? 'text-rose-600 font-semibold' : 'text-slate-600'}>
            {formatDelta(dPace)}
          </span>
        </div>
        <div className="flex items-center justify-between bg-white border border-slate-200/70 rounded px-2 py-1">
          <span className="font-sans text-sky-700 font-medium">Technik</span>
          <span className={dTech > 0 ? 'text-emerald-700 font-semibold' : dTech < 0 ? 'text-rose-600 font-semibold' : 'text-slate-600'}>
            {formatDelta(dTech)}
          </span>
        </div>
        <div className="flex items-center justify-between bg-white border border-slate-200/70 rounded px-2 py-1">
          <span className="font-sans text-slate-700 font-medium">Zweikampf</span>
          <span className={dDef > 0 ? 'text-emerald-700 font-semibold' : dDef < 0 ? 'text-rose-600 font-semibold' : 'text-slate-600'}>
            {formatDelta(dDef)}
          </span>
        </div>
      </div>
    </div>
  );
}
