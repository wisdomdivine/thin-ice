import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Header } from "./components/Header";
import { Tabs } from "./components/Tabs";
import { FilterSelect } from "./components/FilterSelect";
import { RowCard } from "./components/RowCard";
import { FullOverlay } from "./components/FullOverlay";
import { GRADE_ROWS, type GradeRow } from "./data/grades";

type TimelineEvent = {
  t: string;
  kind: string;
  visibility: "public_trades" | "on_chain";
  txHash?: string;
  detail: string;
  secondsBeforeFirstBorrow?: number;
};

type DailyRow = {
  date: string;
  usdVolume: number;
  p50Print10x: number;
  pctBucketsUnder1k: number;
};

type ReplayData = {
  predictedPrice: string;
  onchainPrice: string;
  errorPct: number;
  daily: DailyRow[];
  timeline: TimelineEvent[];
};

type OverlayState =
  | { kind: "event"; data: TimelineEvent }
  | { kind: "daily"; data: DailyRow }
  | { kind: "grade"; data: GradeRow }
  | null;

const TABS = [
  { id: "timeline", label: "Timeline" },
  { id: "daily", label: "Daily Print-to-Move" },
  { id: "grades", label: "Grades" },
];

const VISIBILITY_OPTIONS = [
  { value: "all", label: "All events" },
  { value: "public_trades", label: "Visible from public trades" },
  { value: "on_chain", label: "Visible on-chain" },
];

export function App() {
  const [tab, setTab] = useState("timeline");
  const [visFilter, setVisFilter] = useState("all");
  const [replay, setReplay] = useState<ReplayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<OverlayState>(null);

  useEffect(() => {
    fetch("./replay.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: ReplayData) => setReplay(d))
      .catch((e) => setError(String(e)));
  }, []);

  const events = (replay?.timeline ?? []).filter(
    (e) => visFilter === "all" || e.visibility === visFilter
  );

  const predUsd = replay ? (Number(replay.predictedPrice) / 1e14).toFixed(6) : "—";
  const chainUsd = replay ? (Number(replay.onchainPrice) / 1e14).toFixed(6) : "—";

  return (
    <div id="top" className="min-h-screen bg-white text-[#1E2433]">
      <Header />

      <main className="mx-auto max-w-5xl px-6 py-12 md:px-10 md:py-16">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
          className="mb-10"
        >
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1E2433]">
            YieldBlox Replay
          </h1>
          <p className="mt-2 max-w-2xl text-[14.5px] font-normal leading-relaxed text-[#6B7280]">
            Predicted Reflector 300s VWAP: <span className="font-medium text-[#4F46E5]">${predUsd}</span>
            {" · "}On-chain set_price: <span className="font-medium text-[#0D9488]">${chainUsd}</span>
            {replay ? ` · Error: ${replay.errorPct.toFixed(4)}%` : ""}
          </p>
        </motion.div>

        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Tabs items={TABS} active={tab} onChange={setTab} />
          {tab === "timeline" && (
            <FilterSelect
              label="Filter events by visibility"
              value={visFilter}
              options={VISIBILITY_OPTIONS}
              onChange={setVisFilter}
            />
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-[#ECEEF2] px-5 py-4 text-[14px] text-[#6B7280]">
            Could not load replay.json ({error}). Run via Vite preview or a local static server.
          </div>
        )}

        <AnimatePresence mode="wait">
          {tab === "timeline" && (
            <motion.section
              key="timeline"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <div className="mb-5 flex flex-wrap items-center gap-6 text-[13px] text-[#6B7280]">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
                  Visible from public trades
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
                  Visible on-chain
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {events.map((ev, i) => {
                  const lead =
                    ev.secondsBeforeFirstBorrow != null && ev.secondsBeforeFirstBorrow > 0
                      ? `-${Math.round(ev.secondsBeforeFirstBorrow / 60)}m before borrow`
                      : ev.secondsBeforeFirstBorrow === 0
                        ? "First borrow"
                        : ev.t.slice(11, 19) + " UTC";
                  return (
                    <RowCard
                      key={`${ev.t}-${ev.kind}`}
                      index={i}
                      accent={ev.visibility === "on_chain" ? "#0D9488" : "#4F46E5"}
                      title={ev.kind}
                      subtitle={ev.detail}
                      meta={lead}
                      onClick={() => setOverlay({ kind: "event", data: ev })}
                    />
                  );
                })}
              </div>
            </motion.section>
          )}

          {tab === "daily" && (
            <motion.section
              key="daily"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <p className="mb-2 text-[13.5px] text-[#6B7280]">
                USTRY/USDC daily volume and median 10x wash-print notional (Feb 15–21, 2026).
              </p>
              {(replay?.daily ?? []).map((d, i) => (
                <RowCard
                  key={d.date}
                  index={i}
                  title={d.date}
                  subtitle={`Daily volume $${d.usdVolume.toFixed(2)} · ${d.pctBucketsUnder1k.toFixed(1)}% of active 300s buckets movable 10x under $1,000`}
                  meta={`$${d.p50Print10x.toFixed(4)} p50 10x`}
                  onClick={() => setOverlay({ kind: "daily", data: d })}
                />
              ))}
            </motion.section>
          )}

          {tab === "grades" && (
            <motion.section
              key="grades"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <p className="mb-2 text-[13.5px] text-[#6B7280]">
                Heuristic grades apply only to reserves backed by a verified Reflector Stellar-DEX-only oracle. Non-DEX feeds return NOT_ASSESSED.
              </p>
              {GRADE_ROWS.map((g, i) => (
                <RowCard
                  key={g.id}
                  index={i}
                  accent={g.grade === "NOT_ASSESSED" ? "#9CA3AF" : g.grade === "F" ? "#4F46E5" : "#0D9488"}
                  title={g.asset}
                  subtitle={`${g.context} · ${g.reason}`}
                  meta={g.grade}
                  onClick={() => setOverlay({ kind: "grade", data: g })}
                />
              ))}
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <FullOverlay
        open={overlay !== null}
        title={
          overlay?.kind === "event"
            ? overlay.data.kind
            : overlay?.kind === "daily"
              ? overlay.data.date
              : overlay?.kind === "grade"
                ? overlay.data.asset
                : ""
        }
        onClose={() => setOverlay(null)}
      >
        {overlay?.kind === "event" && (
          <div className="space-y-6 text-[15px] leading-relaxed text-[#374151]">
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Timestamp (UTC)</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.t}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Source visibility</div>
              <div className="mt-1 font-medium text-[#4F46E5]">
                {overlay.data.visibility === "on_chain" ? "Visible on-chain" : "Visible from public trades"}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Detail</div>
              <div className="mt-1">{overlay.data.detail}</div>
            </div>
            {overlay.data.txHash && (
              <div>
                <div className="text-[13px] font-medium text-[#6B7280]">Transaction Hash</div>
                <code className="mt-1 block break-all rounded-lg border border-[#ECEEF2] bg-[#F9FAFB] px-3.5 py-2.5 text-[13px]">
                  {overlay.data.txHash}
                </code>
              </div>
            )}
          </div>
        )}

        {overlay?.kind === "daily" && (
          <div className="space-y-6 text-[15px] leading-relaxed text-[#374151]">
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Daily SDEX Volume</div>
              <div className="mt-1 text-[22px] font-semibold text-[#1E2433]">
                ${overlay.data.usdVolume.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Median 10x wash-print notional</div>
              <div className="mt-1 text-[22px] font-semibold text-[#4F46E5]">
                ${overlay.data.p50Print10x.toFixed(4)}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Active 300s buckets under $1,000 for 10x move</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.pctBucketsUnder1k.toFixed(1)}%</div>
            </div>
          </div>
        )}

        {overlay?.kind === "grade" && (
          <div className="space-y-6 text-[15px] leading-relaxed text-[#374151]">
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Grade (heuristic)</div>
              <div className="mt-1 text-[24px] font-semibold text-[#4F46E5]">{overlay.data.grade}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Oracle classification</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.oracleKind}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Median 10x print · Persistence (N≥2)</div>
              <div className="mt-1 font-medium text-[#1E2433]">
                {overlay.data.p50Print10x} · {overlay.data.persistence2}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Reason</div>
              <div className="mt-1">{overlay.data.reason}</div>
            </div>
          </div>
        )}
      </FullOverlay>
    </div>
  );
}
export default App;
