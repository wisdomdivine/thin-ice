import { useEffect } from "react";
import { IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";
import type { ChartPoint } from "./PriceChart";

type TimelineEvent = {
  t: string;
  kind: string;
  visibility: "public_trades" | "on_chain";
  txHash?: string;
  detail: string;
  secondsBeforeFirstBorrow?: number;
};

const FIRST_BORROW_SEC = Date.parse("2026-02-22T00:20:50Z") / 1000;

function fmtUtc(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(11, 19) + " UTC";
}

function fmtDelta(sec: number): string {
  const diff = FIRST_BORROW_SEC - sec;
  if (diff === 0) return "At first borrow";
  if (diff > 0) {
    return diff < 60 ? `${diff}s before first borrow` : `${Math.floor(diff / 60)}m${diff % 60}s before first borrow`;
  }
  const abs = Math.abs(diff);
  return abs < 60 ? `${abs}s after first borrow` : `${Math.floor(abs / 60)}m${abs % 60}s after first borrow`;
}

export function ReplayScrubber({
  points,
  events,
  cursorTs,
  setCursorTs,
  playing,
  setPlaying,
}: {
  points: ChartPoint[];
  events: TimelineEvent[];
  cursorTs: number;
  setCursorTs: (ts: number) => void;
  playing: boolean;
  setPlaying: (v: boolean | ((p: boolean) => boolean)) => void;
}) {
  const minTs = points[0]?.tsSec ?? Date.parse("2026-02-21T23:30:00Z") / 1000;
  const maxTs = points[points.length - 1]?.tsSec ?? Date.parse("2026-02-22T00:35:00Z") / 1000;

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setCursorTs(cursorTs + 30 > maxTs ? minTs : cursorTs + 30);
    }, 180);
    return () => window.clearInterval(id);
  }, [playing, cursorTs, minTs, maxTs, setCursorTs]);

  const latestPoint = [...points].reverse().find((p) => p.tsSec <= cursorTs) ?? points[0];
  const activeEvents = events.filter((e) => Math.floor(Date.parse(e.t) / 1000) <= cursorTs);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === " ") {
      e.preventDefault();
      setPlaying((p) => !p);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setCursorTs(Math.min(maxTs, cursorTs + (e.shiftKey ? 300 : 60)));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setCursorTs(Math.max(minTs, cursorTs - (e.shiftKey ? 300 : 60)));
    }
  };

  const jumpLabels: Record<string, string> = {
    EXTREME_OFFER: "Extreme offer",
    WASH_PRINT: "Wash print",
    PREDICTED_RECORD_JUMP: "Pred. jump",
    BORROW: "Borrow",
  };

  return (
    <div
      className="mb-8 rounded-xl border border-[#ECEEF2] bg-white p-5 outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label="Replay scrubber controls (Arrow keys to scrub, Space to play or pause)"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause replay" : "Play replay"}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#ECEEF2] text-[#1E2433] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5] focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
          >
            {playing ? <IconPlayerPause size={16} stroke={1.75} /> : <IconPlayerPlay size={16} stroke={1.75} />}
          </button>
          <div>
            <div className="text-[13.5px] font-medium text-[#1E2433]">Replay cursor: {fmtUtc(cursorTs)}</div>
            <div className="text-[12.5px] text-[#6B7280]">{fmtDelta(cursorTs)}</div>
          </div>
        </div>
        <div className="text-[12px] text-[#6B7280]">Keys: Arrow Left/Right, Space</div>
      </div>

      <input
        type="range"
        min={minTs}
        max={maxTs}
        step={1}
        value={cursorTs}
        aria-label="Replay timestamp slider"
        onChange={(e) => {
          setPlaying(false);
          setCursorTs(Number(e.target.value));
        }}
        className="mt-4 w-full cursor-pointer accent-[#4F46E5]"
      />

      <div className="mt-3 flex flex-wrap gap-2">
        {events.map((ev) => {
          const ts = Math.floor(Date.parse(ev.t) / 1000);
          const lbl =
            ev.kind === "ON_CHAIN_RECORD"
              ? `Record ${ev.t.slice(11, 16)}`
              : ev.kind === "BORROW"
              ? `Borrow ${ev.t.slice(11, 16)}`
              : jumpLabels[ev.kind] ?? ev.kind;
          const active = Math.abs(cursorTs - ts) < 10;
          return (
            <button
              key={`${ev.t}-${ev.kind}`}
              type="button"
              onClick={() => {
                setPlaying(false);
                setCursorTs(Math.min(maxTs, Math.max(minTs, ts)));
              }}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-[#4F46E5] ${
                active
                  ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]"
                  : "border-[#ECEEF2] bg-white text-[#6B7280] hover:border-[#D1D5DB] hover:text-[#1E2433]"
              }`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid gap-4 border-t border-[#ECEEF2] pt-4 sm:grid-cols-3">
        <div>
          <div className="text-[12px] text-[#6B7280]">Latest on-chain record</div>
          <div className="mt-0.5 text-[15px] font-medium text-[#0D9488]">
            {latestPoint ? `$${latestPoint.onchainUsd.toFixed(6)}` : "-"}
          </div>
          {latestPoint?.txHash && (
            <a
              href={`https://horizon.stellar.org/transactions/${latestPoint.txHash}`}
              target="_blank"
              rel="noreferrer"
              className="mt-0.5 inline-block text-[12px] text-[#4F46E5] hover:underline"
            >
              tx {latestPoint.txHash.slice(0, 10)}...
            </a>
          )}
        </div>

        <div>
          <div className="text-[12px] text-[#6B7280]">Predicted bucket VWAP</div>
          <div className="mt-0.5 text-[15px] font-medium text-[#4F46E5]">
            {latestPoint?.predictedUsd != null ? `$${latestPoint.predictedUsd.toFixed(6)}` : "Carry-forward (no trade)"}
          </div>
          <div className="mt-0.5 text-[12px] text-[#6B7280]">Active alerts so far: {activeEvents.length}</div>
        </div>

        <div>
          <div className="text-[12px] text-[#6B7280]">Pool status note</div>
          <div className="mt-0.5 text-[12.5px] leading-snug text-[#374151]">
            A pool On-Ice status would disable borrowing per Blend docs (not tested by this tool).
          </div>
        </div>
      </div>
    </div>
  );
}
