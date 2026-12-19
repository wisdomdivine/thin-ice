import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Header } from "./components/Header";
import { Tabs } from "./components/Tabs";
import { FilterSelect } from "./components/FilterSelect";
import { RowCard } from "./components/RowCard";
import { FullOverlay } from "./components/FullOverlay";
import { PriceChart, type ChartPoint } from "./components/PriceChart";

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

type GradeRow = {
  id: string;
  asset: string;
  oracleKind: string;
  p50Print10x: string;
  exposureBasis: string;
  ratio: number;
  persistence2: string;
  grade: "A" | "B" | "C" | "D" | "F" | "NOT_ASSESSED";
  reason: string;
};

type ReportData = {
  meta: {
    generatedAt: string;
    gitCommit: string;
    manifestSha256: string;
    mode: "snapshot" | "live";
  };
  replay: {
    predictedPrice: string;
    onchainPrice: string;
    errorPct: number;
    daily: DailyRow[];
    timeline: TimelineEvent[];
  };
  weekSummary: {
    totalRecords: number;
    activeBucketsCompared: number;
    exactMatches: number;
    exactMatchRatePct: number;
    meanAbsErrPct: number;
    repeatsPreviousPrice: number;
    repeatRatePct: number;
    empiricalPersistenceGte2Pct: number;
    empiricalPersistenceGte3Pct: number;
  };
  chartPoints: ChartPoint[];
  grades: GradeRow[];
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

function formatLead(ev: TimelineEvent): string {
  const s = ev.secondsBeforeFirstBorrow;
  if (s === undefined) return ev.t.slice(11, 19) + " UTC";
  if (s === 0) return "First borrow";
  if (s < 60) return `-${s}s before borrow`;
  return `-${Math.round(s / 60)}m before borrow`;
}

export function App() {
  const [tab, setTab] = useState("timeline");
  const [visFilter, setVisFilter] = useState("all");
  const [report, setReport] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<OverlayState>(null);

  useEffect(() => {
    fetch("./report.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: ReportData) => setReport(d))
      .catch((e) => setError(String(e)));
  }, []);

  const events = (report?.replay.timeline ?? []).filter(
    (e) => visFilter === "all" || e.visibility === visFilter
  );

  const predUsd = report ? (Number(report.replay.predictedPrice) / 1e14).toFixed(6) : "-";
  const chainUsd = report ? (Number(report.replay.onchainPrice) / 1e14).toFixed(6) : "-";

  return (
    <div id="top" data-ready={report ? "true" : "false"} className="flex min-h-screen flex-col bg-white text-[#1E2433]">
      <Header />

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12 md:px-10 md:py-16">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
          className="mb-10"
        >
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1E2433]">
            YieldBlox Replay
          </h1>
          <p className="mt-2 max-w-3xl text-[14.5px] font-normal leading-relaxed text-[#6B7280]">
            Predicted Reflector 300s VWAP: <span className="font-medium text-[#4F46E5]">${predUsd}</span>
            {" · "}On-chain set_price: <span className="font-medium text-[#0D9488]">${chainUsd}</span>
            {report ? ` · Error: ${report.replay.errorPct.toFixed(4)}%` : ""}
            {report
              ? ` · Empirical USTRY persistence (N≥2): ${report.weekSummary.empiricalPersistenceGte2Pct.toFixed(1)}%`
              : ""}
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
            Could not load report.json ({error}). Run via Vite preview or a local static server.
          </div>
        )}

        <AnimatePresence mode="wait">
          {tab === "timeline" && report && (
            <motion.section
              key="timeline"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <PriceChart
                points={report.chartPoints}
                visibility={visFilter as "all" | "public_trades" | "on_chain"}
              />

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
                {events.map((ev, i) => (
                  <RowCard
                    key={`${ev.t}-${ev.kind}`}
                    index={i}
                    accent={ev.visibility === "on_chain" ? "#0D9488" : "#4F46E5"}
                    title={ev.kind}
                    subtitle={ev.detail}
                    meta={formatLead(ev)}
                    onClick={() => setOverlay({ kind: "event", data: ev })}
                  />
                ))}
              </div>
            </motion.section>
          )}

          {tab === "daily" && report && (
            <motion.section
              key="daily"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <p className="mb-2 text-[13.5px] text-[#6B7280]">
                Full-week check: {report.weekSummary.exactMatches}/{report.weekSummary.activeBucketsCompared} exact 14-decimal matches ({report.weekSummary.exactMatchRatePct.toFixed(2)}%), MAE {report.weekSummary.meanAbsErrPct.toFixed(6)}%.
              </p>
              {report.replay.daily.map((d, i) => (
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

          {tab === "grades" && report && (
            <motion.section
              key="grades"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-3"
            >
              <p className="mb-2 text-[13.5px] text-[#6B7280]">
                Grades are a heuristic and depend on the exposure basis shown on each row. Non-DEX-only oracles return NOT_ASSESSED.
              </p>
              {report.grades.map((g, i) => (
                <RowCard
                  key={g.id}
                  index={i}
                  accent={g.grade === "NOT_ASSESSED" ? "#9CA3AF" : g.grade === "F" ? "#4F46E5" : "#0D9488"}
                  title={g.asset}
                  subtitle={`p50 10x print: ${g.p50Print10x} · Exposure basis: ${g.exposureBasis} · ${g.reason}`}
                  meta={g.grade}
                  onClick={() => setOverlay({ kind: "grade", data: g })}
                />
              ))}
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-[#ECEEF2] bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-[12.5px] text-[#6B7280] md:px-10">
          <span>
            Mode: {report?.meta.mode ?? "snapshot"}
            {report ? ` · Commit: ${report.meta.gitCommit}` : ""}
          </span>
          <span>
            {report ? `Fixtures MANIFEST: ${report.meta.manifestSha256.slice(0, 12)} · Generated ${report.meta.generatedAt}` : "Loading report metadata"}
          </span>
        </div>
      </footer>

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
                <a
                  href={`https://horizon.stellar.org/transactions/${overlay.data.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block break-all rounded-lg border border-[#ECEEF2] bg-[#F9FAFB] px-3.5 py-2.5 text-[13px] text-[#4F46E5] hover:underline"
                >
                  {overlay.data.txHash}
                </a>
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
              <div className="text-[13px] font-medium text-[#6B7280]">Grade (heuristic - depends on exposure basis)</div>
              <div className="mt-1 text-[24px] font-semibold text-[#4F46E5]">{overlay.data.grade}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Exposure basis</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.exposureBasis}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Oracle classification · Median 10x print</div>
              <div className="mt-1 font-medium text-[#1E2433]">
                {overlay.data.oracleKind} · {overlay.data.p50Print10x}
              </div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Persistence (N≥2)</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.persistence2}</div>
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
