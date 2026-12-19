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

type EvalPair = { ratio: number; grade: "A" | "B" | "C" | "D" | "F" };
type PrintTriplet = { k2: number; k10: number; k100: number };
type DualGradeRow = {
  asset: string;
  sdexOnly: {
    p50Print10x: number;
    printToMove: PrintTriplet;
    pctEmptyBuckets: number;
    realExposure: EvalPair;
    hypothetical10m: EvalPair;
  };
  withCrossAndAqua: {
    p50Print10x: number;
    printToMove: PrintTriplet;
    pctEmptyBuckets: number;
    realExposure: EvalPair;
    hypothetical10m: EvalPair;
  };
};

type DailyControlCell = { p50Print10x: number; activeBuckets: number };
type DailyControlRow = {
  date: string;
  ustry: DailyControlCell;
  xlm: DailyControlCell | null;
  eurc: DailyControlCell | null;
  pyusd: DailyControlCell | null;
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
    empiricalPersistenceGte2Pct: number;
    feb21EmptyPct: number;
  };
  chartPoints: ChartPoint[];
  dailyControls: DailyControlRow[];
  dualGrades: DualGradeRow[];
  gradesMeta: {
    refExposureUsd: number;
    hypotheticalExposureUsd: number;
    capturedAt: string;
    historicalYieldBlox: {
      asset: string;
      p50Print10x: number;
      printToMove: PrintTriplet;
      exposureUsd: number;
      ratio: number;
      grade: string;
      pctBucketsUnder1k: number;
    };
    notAssessedExample: {
      label: string;
      oracleKind: string;
      grade: string;
      reason: string;
    };
  };
};

type OverlayState =
  | { kind: "event"; data: TimelineEvent }
  | { kind: "daily"; data: DailyRow }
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

function fmtUsd(v: number): string {
  if (v < 1) return `$${v.toFixed(4)}`;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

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
              ? ` · USTRY, Feb 15-22 measured: ${report.weekSummary.empiricalPersistenceGte2Pct.toFixed(1)}% · Feb 21 empty rate: ${report.weekSummary.feb21EmptyPct.toFixed(1)}%`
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
              className="space-y-5"
            >
              <p className="text-[13.5px] text-[#6B7280]">
                Full-week check: {report.weekSummary.exactMatches}/{report.weekSummary.activeBucketsCompared} exact 14-decimal matches ({report.weekSummary.exactMatchRatePct.toFixed(2)}%), MAE {report.weekSummary.meanAbsErrPct.toFixed(6)}%. Same-week Feb 15-21 controls (direct USDC pair only, SDEX+Classic LP, 288 max 300s buckets/day): <span className="font-medium text-[#1E2433]">XLM is the healthy control</span>; the clearest contrast in February is USTRY vs XLM. EURC and PYUSD exclude cross-pair and AMM volume that Reflector counts (upper bound on fragility).
              </p>

              <div className="overflow-x-auto rounded-xl border border-[#ECEEF2] bg-white">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-[#ECEEF2] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">USTRY p50 10x (active)</th>
                      <th className="px-4 py-3 font-medium">XLM p50 10x (healthy control)</th>
                      <th className="px-4 py-3 font-medium">EURC* (direct USDC only)</th>
                      <th className="px-4 py-3 font-medium">PYUSD* (direct USDC only)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2]">
                    {report.dailyControls.map((c) => (
                      <tr key={c.date}>
                        <td className="px-4 py-3 font-medium text-[#1E2433]">{c.date}</td>
                        <td className="px-4 py-3 text-[#4F46E5] font-medium">
                          {fmtUsd(c.ustry.p50Print10x)} <span className="font-normal text-[#6B7280]">({c.ustry.activeBuckets}/288)</span>
                        </td>
                        <td className="px-4 py-3 text-[#374151]">
                          {c.xlm ? <>{fmtUsd(c.xlm.p50Print10x)} <span className="text-[#6B7280]">({c.xlm.activeBuckets}/288)</span></> : "-"}
                        </td>
                        <td className="px-4 py-3 text-[#374151]">
                          {c.eurc ? <>{fmtUsd(c.eurc.p50Print10x)} <span className="text-[#6B7280]">({c.eurc.activeBuckets}/288)</span></> : "-"}
                        </td>
                        <td className="px-4 py-3 text-[#374151]">
                          {c.pyusd ? <>{fmtUsd(c.pyusd.p50Print10x)} <span className="text-[#6B7280]">({c.pyusd.activeBuckets}/288)</span></> : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[12px] text-[#6B7280]">
                *EURC and PYUSD: direct USDC pair only; excludes cross-pair and AMM volume that Reflector counts; upper bound on fragility.
              </p>

              <div className="flex flex-col gap-3">
                {report.replay.daily.map((d, i) => (
                  <RowCard
                    key={d.date}
                    index={i}
                    title={d.date}
                    subtitle={`USTRY daily volume $${d.usdVolume.toFixed(2)} · ${d.pctBucketsUnder1k.toFixed(1)}% of active 300s buckets movable 10x under $1,000`}
                    meta={`$${d.p50Print10x.toFixed(4)} p50 10x`}
                    onClick={() => setOverlay({ kind: "daily", data: d })}
                  />
                ))}
              </div>
            </motion.section>
          )}

          {tab === "grades" && report && (
            <motion.section
              key="grades"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <p className="text-[13.5px] text-[#6B7280]">
                Grades are a heuristic generated by the same engine code path as the CLI and depend on the exposure basis. Real basis: ${report.gradesMeta.refExposureUsd.toLocaleString("en-US")}. Hypothetical stress basis: ${report.gradesMeta.hypotheticalExposureUsd.toLocaleString("en-US")} (HYPOTHETICAL).
              </p>

              <div className="rounded-xl border border-[#ECEEF2] bg-white px-5 py-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-[15px] font-medium text-[#1E2433]">{report.gradesMeta.historicalYieldBlox.asset}</div>
                  <div className="mt-0.5 text-[13.5px] text-[#6B7280]">
                    p50 print_to_move: k=2 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k2)} · k=10 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k10)} · k=100 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k100)}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[#6B7280]">
                    Exposure basis: ${report.gradesMeta.historicalYieldBlox.exposureUsd.toLocaleString("en-US")} (historical drain)
                  </div>
                </div>
                <div className="text-[15px] font-semibold text-[#4F46E5]">{report.gradesMeta.historicalYieldBlox.grade}</div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#ECEEF2] bg-white">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="border-b border-[#ECEEF2] text-[#6B7280]">
                    <tr>
                      <th className="px-5 py-3 font-medium">Asset</th>
                      <th className="px-5 py-3 font-medium">SDEX + Classic only (real / $10M HYPOTHETICAL)</th>
                      <th className="px-5 py-3 font-medium">with cross-pair + Aqua, approximate (real / $10M HYPOTHETICAL)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2]">
                    {report.dualGrades.map((g) => (
                      <tr key={g.asset}>
                        <td className="px-5 py-3.5 font-medium text-[#1E2433] align-top">{g.asset}</td>
                        <td className="px-5 py-3.5 text-[#374151] align-top">
                          <div>
                            <span className="font-medium text-[#0D9488]">{g.sdexOnly.realExposure.grade}</span> /{" "}
                            <span className="font-medium text-[#4F46E5]">{g.sdexOnly.hypothetical10m.grade}</span> (HYPOTHETICAL)
                          </div>
                          <div className="mt-1 text-[12.5px] text-[#6B7280]">
                            k=2 {fmtUsd(g.sdexOnly.printToMove.k2)} · k=10 {fmtUsd(g.sdexOnly.printToMove.k10)} · k=100 {fmtUsd(g.sdexOnly.printToMove.k100)}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-[#374151] align-top">
                          <div>
                            <span className="font-medium text-[#0D9488]">{g.withCrossAndAqua.realExposure.grade}</span> /{" "}
                            <span className="font-medium text-[#4F46E5]">{g.withCrossAndAqua.hypothetical10m.grade}</span> (HYPOTHETICAL)
                          </div>
                          <div className="mt-1 text-[12.5px] text-[#6B7280]">
                            k=2 {fmtUsd(g.withCrossAndAqua.printToMove.k2)} · k=10 {fmtUsd(g.withCrossAndAqua.printToMove.k10)} · k=100 {fmtUsd(g.withCrossAndAqua.printToMove.k100)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[12.5px] leading-relaxed text-[#6B7280]">
                Limits: k=10 is a fixed stress multiple. The multiple an attacker really needs depends on collateral factor and capital, and grades are relative to the exposure basis and are not safety ratings.
              </p>

              <div className="rounded-xl border border-[#ECEEF2] bg-white px-5 py-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-[15px] font-medium text-[#1E2433]">{report.gradesMeta.notAssessedExample.label}</div>
                  <div className="mt-0.5 text-[13.5px] text-[#6B7280]">{report.gradesMeta.notAssessedExample.reason}</div>
                </div>
                <div className="text-[13.5px] font-medium text-[#6B7280]">{report.gradesMeta.notAssessedExample.grade}</div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-[#ECEEF2] bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-[12.5px] text-[#6B7280] md:px-10">
          <span>
            Mode: {report?.meta.mode ?? "snapshot"}
            {report ? ` · Generated from: ${report.meta.gitCommit}` : ""}
          </span>
          <span>
            {report ? `Fixtures MANIFEST: ${report.meta.manifestSha256.slice(0, 12)} · Generated ${report.meta.generatedAt}` : "Loading report metadata"}
          </span>
        </div>
      </footer>

      <FullOverlay
        open={overlay !== null}
        title={overlay?.kind === "event" ? overlay.data.kind : overlay?.kind === "daily" ? overlay.data.date : ""}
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
              <div className="mt-1 text-[22px] font-semibold text-[#1E2433]">${overlay.data.usdVolume.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Median 10x wash-print notional</div>
              <div className="mt-1 text-[22px] font-semibold text-[#4F46E5]">${overlay.data.p50Print10x.toFixed(4)}</div>
            </div>
            <div>
              <div className="text-[13px] font-medium text-[#6B7280]">Active 300s buckets under $1,000 for 10x move</div>
              <div className="mt-1 font-medium text-[#1E2433]">{overlay.data.pctBucketsUnder1k.toFixed(1)}%</div>
            </div>
          </div>
        )}
      </FullOverlay>
    </div>
  );
}
export default App;
