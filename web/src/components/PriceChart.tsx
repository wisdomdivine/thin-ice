import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export type ChartPoint = {
  tsSec: number;
  label: string;
  txHash: string;
  onchainUsd: number;
  predictedUsd: number | null;
};

/**
 * Dependency-free SVG log-scale chart of USTRY Reflector records & predicted VWAP (00:00Z-00:35Z)
 * with continuous carry-forward predicted line, pathLength draw animation, and flat tooltips.
 */
export function PriceChart({
  points,
  visibility = "all",
}: {
  points: ChartPoint[];
  visibility?: "all" | "public_trades" | "on_chain";
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const showOnchain = visibility === "all" || visibility === "on_chain";
  const showPredicted = visibility === "all" || visibility === "public_trades";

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

  // Continuous carry-forward predicted VWAP series (falls back to prior value on empty buckets)
  let lastPred: number | null = null;
  const predictedSeries = points.map((p) => {
    if (p.predictedUsd != null) {
      lastPred = p.predictedUsd;
      return { value: p.predictedUsd, isCarry: false };
    }
    return lastPred != null ? { value: lastPred, isCarry: true } : null;
  });

  const onchainPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yOf(p.onchainUsd).toFixed(1)}`)
    .join(" ");

  const predictedPath = predictedSeries
    .map((s, i) => (s ? `${xOf(i).toFixed(1)},${yOf(s.value).toFixed(1)}` : null))
    .filter((v): v is string => v !== null)
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt}`)
    .join(" ");

  const yTicks = [1, 10, 100];
  const active = hovered !== null ? points[hovered] : null;
  const activePred = hovered !== null ? predictedSeries[hovered] : null;
  const activeX = hovered !== null ? (xOf(hovered) / W) * 100 : 0;
  const alignRight = activeX > 65;

  return (
    <div className="mb-8 rounded-xl border border-[#ECEEF2] bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[14px] font-medium text-[#1E2433]">
          USTRY/USDC price · 00:00-00:35 UTC (log scale)
        </div>
        <div className="flex items-center gap-5 text-[12.5px] text-[#6B7280]">
          {showOnchain && (
            <span className="flex items-center gap-1.5">
              <span className="h-[2px] w-3.5 bg-[#0D9488]" />
              On-chain set_price
            </span>
          )}
          {showPredicted && (
            <span className="flex items-center gap-1.5">
              <span className="h-[2px] w-3.5 border-t-2 border-dashed border-[#4F46E5]" />
              Predicted VWAP
            </span>
          )}
        </div>
      </div>

      <div className="relative" onMouseLeave={() => setHovered(null)}>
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

          {hovered !== null && (
            <line
              x1={xOf(hovered)}
              x2={xOf(hovered)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="#C7D2FE"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {showOnchain && (
            <motion.path
              d={onchainPath}
              fill="none"
              stroke="#0D9488"
              strokeWidth="2"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
            />
          )}

          {showPredicted && predictedPath && (
            <motion.path
              d={predictedPath}
              fill="none"
              stroke="#4F46E5"
              strokeWidth="1.75"
              strokeDasharray="4 4"
              initial={{ pathLength: 0, opacity: 0.4 }}
              animate={{ pathLength: 1, opacity: 0.9 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
            />
          )}

          {points.map((p, i) => {
            const isActive = hovered === i;
            const colW = points.length > 1 ? innerW / (points.length - 1) : innerW;
            const pred = predictedSeries[i];
            return (
              <g key={p.tsSec}>
                {showOnchain && (
                  <circle
                    cx={xOf(i)}
                    cy={yOf(p.onchainUsd)}
                    r={isActive ? "6" : "4"}
                    fill="#0D9488"
                    className="transition-all duration-150"
                  />
                )}
                {showPredicted && pred && (
                  <circle
                    cx={xOf(i)}
                    cy={yOf(pred.value)}
                    r={isActive ? "5" : pred.isCarry ? "2.5" : "3.5"}
                    fill={pred.isCarry ? "#FFFFFF" : "none"}
                    stroke="#4F46E5"
                    strokeWidth="2"
                    className="transition-all duration-150"
                  />
                )}
                <text
                  x={xOf(i)}
                  y={H - 10}
                  textAnchor="middle"
                  fill={isActive ? "#4F46E5" : "#6B7280"}
                  fontSize="11"
                  fontWeight={isActive ? "600" : "400"}
                >
                  {p.label}
                </text>
                <a
                  href={`https://horizon.stellar.org/transactions/${p.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${p.label} UTC on-chain $${p.onchainUsd.toFixed(6)}`}
                >
                  <rect
                    x={xOf(i) - colW / 2}
                    y={PAD.top - 8}
                    width={colW}
                    height={H - PAD.top + 8}
                    fill="transparent"
                    className="cursor-pointer outline-none"
                    onMouseEnter={() => setHovered(i)}
                    onFocus={() => setHovered(i)}
                    onBlur={() => setHovered(null)}
                  />
                </a>
              </g>
            );
          })}
        </svg>

        <AnimatePresence>
          {active && hovered !== null && (
            <motion.div
              key={active.tsSec}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 2 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              style={{
                left: alignRight ? undefined : `calc(${activeX}% + 10px)`,
                right: alignRight ? `calc(${100 - activeX}% + 10px)` : undefined,
                top: "12px",
              }}
              className="pointer-events-none absolute z-10 min-w-[220px] rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2.5 text-[12.5px] text-[#374151]"
            >
              <div className="mb-1.5 font-semibold text-[#1E2433]">{active.label} UTC</div>
              {showOnchain && (
                <div className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-[#6B7280]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488]" />
                    On-chain
                  </span>
                  <span className="font-medium text-[#1E2433]">${active.onchainUsd.toFixed(6)}</span>
                </div>
              )}
              {showPredicted && (
                <div className={`${showOnchain ? "mt-1 " : ""}flex items-center justify-between gap-4`}>
                  <span className="flex items-center gap-1.5 text-[#6B7280]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4F46E5]" />
                    Predicted
                  </span>
                  <span className="font-medium text-[#1E2433]">
                    {activePred
                      ? `$${activePred.value.toFixed(6)}${activePred.isCarry ? " (carried)" : ""}`
                      : "n/a"}
                  </span>
                </div>
              )}
              {showOnchain && showPredicted && activePred && (
                <div className="mt-1.5 border-t border-[#ECEEF2] pt-1.5 flex items-center justify-between gap-4 text-[11.5px] text-[#6B7280]">
                  <span>Diff</span>
                  <span className="font-medium text-[#4F46E5]">
                    {(((activePred.value - active.onchainUsd) / active.onchainUsd) * 100).toFixed(4)}%
                  </span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
