import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export type ChartPoint = {
  tsSec: number;
  label: string;
  txHash: string;
  onchainUsd: number;
  predictedUsd: number | null;
};

type Marker = {
  tsSec: number;
  label: string;
  color: string;
  visibility: "public_trades" | "on_chain";
  yOffset: number;
  anchor: "start" | "middle" | "end";
  dx?: number;
};

const MARKERS: Marker[] = [
  { tsSec: Date.parse("2026-02-21T23:38:51Z") / 1000, label: "Extreme offer", color: "#4F46E5", visibility: "public_trades", yOffset: -10, anchor: "middle" },
  { tsSec: Date.parse("2026-02-22T00:10:21Z") / 1000, label: "Wash print", color: "#4F46E5", visibility: "public_trades", yOffset: -10, anchor: "end", dx: -4 },
  { tsSec: Date.parse("2026-02-22T00:20:50Z") / 1000, label: "1st borrow", color: "#0D9488", visibility: "on_chain", yOffset: -10, anchor: "end", dx: -3 },
  { tsSec: Date.parse("2026-02-22T00:24:27Z") / 1000, label: "Last borrow", color: "#0D9488", visibility: "on_chain", yOffset: 28, anchor: "end", dx: -4 },
  { tsSec: Date.parse("2026-02-22T00:25:24Z") / 1000, label: "Correction", color: "#0D9488", visibility: "on_chain", yOffset: -10, anchor: "start", dx: 3 },
];

const BAD_START = Date.parse("2026-02-22T00:15:22Z") / 1000;
const BAD_END = Date.parse("2026-02-22T00:25:24Z") / 1000;

/**
 * Dependency-free SVG log-scale step chart (23:30Z-00:35Z) with shaded live bad-record window,
 * event markers, continuous carry-forward predicted line, and flat animated tooltips.
 */
export function PriceChart({
  points,
  visibility = "all",
  cursorTsSec,
}: {
  points: ChartPoint[];
  visibility?: "all" | "public_trades" | "on_chain";
  cursorTsSec?: number | null;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const showOnchain = visibility === "all" || visibility === "on_chain";
  const showPredicted = visibility === "all" || visibility === "public_trades";

  if (points.length === 0) return null;
  const W = 780;
  const H = 250;
  const PAD = { top: 34, right: 24, bottom: 38, left: 56 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const minTs = points[0].tsSec;
  const maxTs = points[points.length - 1].tsSec;
  const xOfTs = (ts: number) => PAD.left + ((ts - minTs) / Math.max(1, maxTs - minTs)) * innerW;

  const minLog = Math.log10(0.8);
  const maxLog = Math.log10(160);
  const yOf = (v: number) => {
    const lv = Math.log10(Math.max(v, 0.8));
    return PAD.top + (1 - (lv - minLog) / (maxLog - minLog)) * innerH;
  };

  let lastPred: number | null = null;
  const predictedSeries = points.map((p) => {
    if (p.predictedUsd != null) {
      lastPred = p.predictedUsd;
      return { value: p.predictedUsd, isCarry: false };
    }
    return lastPred != null ? { value: lastPred, isCarry: true } : null;
  });

  // Step-after path builder
  const stepAfterPath = (vals: { x: number; y: number }[]) =>
    vals
      .map((pt, i) => {
        if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        const prevY = vals[i - 1].y;
        return `L ${pt.x.toFixed(1)} ${prevY.toFixed(1)} L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      })
      .join(" ");

  const onchainPath = stepAfterPath(points.map((p) => ({ x: xOfTs(p.tsSec), y: yOf(p.onchainUsd) })));
  const predVals = predictedSeries
    .map((s, i) => (s ? { x: xOfTs(points[i].tsSec), y: yOf(s.value) } : null))
    .filter((v): v is { x: number; y: number } => v !== null);
  const predictedPath = predVals.length > 0 ? stepAfterPath(predVals) : "";

  const yTicks = [1, 10, 100];
  const xTicks = points.filter((_, i) => i % 2 === 0 || i === points.length - 1);
  const visibleMarkers = MARKERS.filter((m) => visibility === "all" || m.visibility === visibility);

  const active = hovered !== null ? points[hovered] : null;
  const activePred = hovered !== null ? predictedSeries[hovered] : null;
  const activeX = hovered !== null ? (xOfTs(points[hovered].tsSec) / W) * 100 : 0;
  const alignRight = activeX > 65;

  return (
    <div className="mb-8 rounded-xl border border-[#ECEEF2] bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[14px] font-medium text-[#1E2433]">
          USTRY/USDC price · 23:30-00:35 UTC (log scale, step-after)
        </div>
        <div className="flex flex-wrap items-center gap-5 text-[12.5px] text-[#6B7280]">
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
          {showOnchain && (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-3 bg-[#EEF2FF] border border-[#C7D2FE]" />
              Bad record live (00:15:22-00:25:24)
            </span>
          )}
        </div>
      </div>

      <div className="relative" onMouseLeave={() => setHovered(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="USTRY step-after log-scale price chart">
          {showOnchain && (
            <rect
              x={xOfTs(BAD_START)}
              y={PAD.top}
              width={Math.max(0, xOfTs(BAD_END) - xOfTs(BAD_START))}
              height={innerH}
              fill="#EEF2FF"
            />
          )}

          {cursorTsSec != null && cursorTsSec >= minTs && cursorTsSec <= maxTs && (
            <g>
              <line
                x1={xOfTs(cursorTsSec)}
                x2={xOfTs(cursorTsSec)}
                y1={PAD.top - 4}
                y2={H - PAD.bottom + 4}
                stroke="#1E2433"
                strokeWidth="1.5"
              />
              <circle cx={xOfTs(cursorTsSec)} cy={PAD.top - 4} r="3" fill="#1E2433" />
            </g>
          )}

          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={yOf(t)} y2={yOf(t)} stroke="#ECEEF2" strokeWidth="1" />
              <text x={PAD.left - 10} y={yOf(t) + 4} textAnchor="end" fill="#6B7280" fontSize="11">
                ${t}
              </text>
            </g>
          ))}

          {visibleMarkers.map((m) => (
            <g key={m.label}>
              <line
                x1={xOfTs(m.tsSec)}
                x2={xOfTs(m.tsSec)}
                y1={PAD.top}
                y2={H - PAD.bottom}
                stroke={m.color}
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              <text
                x={xOfTs(m.tsSec) + (m.dx ?? 0)}
                y={PAD.top + m.yOffset}
                textAnchor={m.anchor}
                fill={m.color}
                fontSize="9.5"
                fontWeight="500"
              >
                {m.label}
              </text>
            </g>
          ))}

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
                  <circle cx={xOfTs(p.tsSec)} cy={yOf(p.onchainUsd)} r={isActive ? "5.5" : "3"} fill="#0D9488" />
                )}
                {showPredicted && pred && (
                  <circle
                    cx={xOfTs(p.tsSec)}
                    cy={yOf(pred.value)}
                    r={isActive ? "4.5" : "2.5"}
                    fill={pred.isCarry ? "#FFFFFF" : "none"}
                    stroke="#4F46E5"
                    strokeWidth="1.75"
                  />
                )}
                <a
                  href={`https://horizon.stellar.org/transactions/${p.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${p.label} UTC on-chain $${p.onchainUsd.toFixed(6)}`}
                >
                  <rect
                    x={xOfTs(p.tsSec) - colW / 2}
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

          {xTicks.map((p) => (
            <text
              key={`xt-${p.tsSec}`}
              x={xOfTs(p.tsSec)}
              y={H - 12}
              textAnchor="middle"
              fill="#6B7280"
              fontSize="10.5"
            >
              {p.label}
            </text>
          ))}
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
                    {activePred ? `$${activePred.value.toFixed(6)}${activePred.isCarry ? " (carried)" : ""}` : "n/a"}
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
