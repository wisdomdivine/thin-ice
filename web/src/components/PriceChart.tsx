export type ChartPoint = {
  tsSec: number;
  label: string;
  txHash: string;
  onchainUsd: number;
  predictedUsd: number | null;
};

/**
 * Dependency-free SVG log-scale chart of USTRY Reflector records & predicted VWAP (00:00Z–00:35Z).
 */
export function PriceChart({ points }: { points: ChartPoint[] }) {
  if (points.length === 0) return null;
  const W = 760;
  const H = 220;
  const PAD = { top: 22, right: 24, bottom: 34, left: 56 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const minLog = Math.log10(0.8);
  const maxLog = Math.log10(160);
  const yOf = (v: number) => {
    const lv = Math.log10(Math.max(v, 0.8));
    return PAD.top + (1 - (lv - minLog) / (maxLog - minLog)) * innerH;
  };
  const xOf = (i: number) =>
    PAD.left + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);

  const onchainPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(p.onchainUsd).toFixed(1)}`)
    .join(" ");

  const yTicks = [1, 10, 100];

  return (
    <div className="mb-8 rounded-xl border border-[#ECEEF2] bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[14px] font-medium text-[#1E2433]">
          USTRY/USDC price · 00:00–00:35 UTC (log scale)
        </div>
        <div className="flex items-center gap-5 text-[12.5px] text-[#6B7280]">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
            On-chain set_price
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
            Predicted VWAP
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="USTRY log-scale price chart">
        {yTicks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={yOf(t)}
              y2={yOf(t)}
              stroke="#ECEEF2"
              strokeWidth="1"
            />
            <text
              x={PAD.left - 10}
              y={yOf(t) + 4}
              textAnchor="end"
              fill="#6B7280"
              fontSize="11"
            >
              ${t}
            </text>
          </g>
        ))}

        <path d={onchainPath} fill="none" stroke="#0D9488" strokeWidth="2" />

        {points.map((p, i) => (
          <g key={p.tsSec}>
            <circle cx={xOf(i)} cy={yOf(p.onchainUsd)} r="4" fill="#0D9488" />
            {p.predictedUsd != null && (
              <circle cx={xOf(i)} cy={yOf(p.predictedUsd)} r="3" fill="none" stroke="#4F46E5" strokeWidth="2" />
            )}
            <text
              x={xOf(i)}
              y={H - 10}
              textAnchor="middle"
              fill="#6B7280"
              fontSize="11"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
