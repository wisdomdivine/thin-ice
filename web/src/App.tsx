import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconCopy, IconDownload } from "@tabler/icons-react";
import { Header } from "./components/Header";
import { Tabs } from "./components/Tabs";
import { FilterSelect } from "./components/FilterSelect";
import { RowCard } from "./components/RowCard";
import { FullOverlay } from "./components/FullOverlay";
import { PriceChart, type ChartPoint } from "./components/PriceChart";
import { ReplayScrubber } from "./components/ReplayScrubber";
import { SimulatorPanel, type InspectorData } from "./components/SimulatorPanel";
import { InspectorDrawer, type InspectionSpec } from "./components/InspectorDrawer";
import { ImportViewer } from "./components/ImportViewer";
import { ThresholdLab } from "./components/ThresholdLab";
import { LiveChecker } from "./components/LiveChecker";
import { LiveOracleHeartbeat } from "./components/LiveOracleHeartbeat";
import { AttackReplayHero } from "./components/AttackReplayHero";
import { WebhookPreview } from "./components/WebhookPreview";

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

type FullInspectorPayload = InspectorData & {
  fixtures: Record<string, { file: string; sha256: string }>;
  incidentRecords: { setPriceTsSec: number; ledger: number; ledgerCloseTime: string; txHash: string; ustryPrice14: string }[];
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
  oracleWatchEvents?: {
    t: string;
    kind: string;
    severity: string;
    evidence: string;
    record: { ts: number; price: number; ledger: number; txHash: string };
  }[];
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
  samples: { name: string; url: string }[];
};

type OverlayState =
  | { kind: "event"; data: TimelineEvent }
  | { kind: "daily"; data: DailyRow }
  | null;

const TABS = [
  { id: "timeline", label: "Timeline" },
  { id: "daily", label: "Daily" },
  { id: "grades", label: "Grades" },
  { id: "simulator", label: "Simulator" },
  { id: "import", label: "Load output" },
  { id: "lab", label: "Threshold lab" },
];

const VISIBILITY_OPTIONS = [
  { value: "all", label: "All events" },
  { value: "public_trades", label: "Visible from public trades" },
  { value: "on_chain", label: "Visible on-chain" },
];

const DEFAULT_CURSOR = Date.parse("2026-02-22T00:15:22Z") / 1000;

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

function readHashState(): { tab: string; t: number; asset: string } {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const tab = params.get("tab") ?? "timeline";
  const t = Number(params.get("t") ?? DEFAULT_CURSOR);
  const asset = params.get("asset") ?? "USTRY";
  return {
    tab: TABS.some((x) => x.id === tab) ? tab : "timeline",
    t: Number.isFinite(t) && t > 1e9 ? t : DEFAULT_CURSOR,
    asset,
  };
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const initial = readHashState();
  const [tab, setTab] = useState(initial.tab);
  const [cursorTs, setCursorTs] = useState(initial.t);
  const [selectedAsset, setSelectedAsset] = useState(initial.asset);
  const [playing, setPlaying] = useState(false);
  const [visFilter, setVisFilter] = useState("all");
  const [report, setReport] = useState<ReportData | null>(null);
  const [inspectorData, setInspectorData] = useState<FullInspectorPayload | null>(null);
  const [inspectSpec, setInspectSpec] = useState<InspectionSpec | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<OverlayState>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("./report.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: ReportData) => setReport(d))
      .catch((e) => setError(String(e)));
  }, []);

  // Lazy-load inspector detail file only when needed (simulator or inspector drawer)
  const ensureInspectorData = async (): Promise<FullInspectorPayload | null> => {
    if (inspectorData) return inspectorData;
    try {
      const r = await fetch("./data/inspector.json");
      if (!r.ok) return null;
      const d = (await r.json()) as FullInspectorPayload;
      setInspectorData(d);
      return d;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (tab === "simulator" && !inspectorData) {
      void ensureInspectorData();
    }
  }, [tab]);

  // Sync URL hash state
  useEffect(() => {
    const params = new URLSearchParams();
    params.set("tab", tab);
    if (tab === "timeline") params.set("t", String(cursorTs));
    if (selectedAsset) params.set("asset", selectedAsset);
    window.history.replaceState(null, "", `#${params.toString()}`);
  }, [tab, cursorTs, selectedAsset]);

  const events = (report?.replay.timeline ?? []).filter(
    (e) => visFilter === "all" || e.visibility === visFilter
  );

  const predUsd = report ? (Number(report.replay.predictedPrice) / 1e14).toFixed(6) : "-";
  const chainUsd = report ? (Number(report.replay.onchainPrice) / 1e14).toFixed(6) : "-";

  const openMetricInspector = async (kind: "vwap" | "onchain" | "persistence" | "empty" | "grade") => {
    if (!report) return;
    const det = await ensureInspectorData();
    if (kind === "vwap") {
      setInspectSpec({
        title: "Predicted 300s VWAP",
        value: `$${predUsd}`,
        formula: "quoteVolume * 10^14 / baseVolume (MIN_VOLUME = 100 stroops per side)",
        inputs: `Bucket [2026-02-22T00:10:00Z, 00:15:00Z), raw=${report.replay.predictedPrice}`,
        fixtureFile: det?.fixtures.ustryTradesWeek.file ?? "fixtures/ustry_trades_week.json",
        fixtureSha256: det?.fixtures.ustryTradesWeek.sha256 ?? "",
        rows: (det?.attackBucketTrades ?? []).map((t) => ({
          label: t.ledger_close_time,
          detail: `${t.base_amount} USTRY for ${t.counter_amount} USDC`,
        })),
      });
    } else if (kind === "onchain") {
      setInspectSpec({
        title: "On-chain set_price Record",
        value: `$${chainUsd}`,
        formula: "Reflector CALI2BY... set_price(ts=1771719300000) USTRY[13] / 10^14",
        inputs: `Raw integer ${report.replay.onchainPrice} (error vs predicted: ${report.replay.errorPct.toFixed(4)}%)`,
        fixtureFile: det?.fixtures.reflectorWeek.file ?? "fixtures/reflector_week_2026_02_15.json",
        fixtureSha256: det?.fixtures.reflectorWeek.sha256 ?? "",
        rows: (det?.incidentRecords ?? []).map((r) => ({
          label: `${r.ledgerCloseTime} (ledger ${r.ledger})`,
          detail: `USTRY[13] = $${(Number(r.ustryPrice14) / 1e14).toFixed(6)}`,
          txHash: r.txHash,
        })),
      });
    } else if (kind === "persistence") {
      setInspectSpec({
        title: "Empirical Persistence (N >= 2)",
        value: `${report.weekSummary.empiricalPersistenceGte2Pct.toFixed(1)}%`,
        formula: "Count of active buckets followed by >=1 repeated record / total active buckets",
        inputs: `${report.weekSummary.totalRecords} total records, ${report.weekSummary.activeBucketsCompared} active buckets (Feb 15-22)`,
        fixtureFile: det?.fixtures.reflectorWeek.file ?? "fixtures/reflector_week_2026_02_15.json",
        fixtureSha256: det?.fixtures.reflectorWeek.sha256 ?? "",
        note: "Measured directly from on-chain repeats; empty-bucket carry-forward mechanism was not found in reflector-node master source.",
      });
    } else if (kind === "empty") {
      setInspectSpec({
        title: "Feb 21 Empty-Bucket Rate",
        value: `${report.weekSummary.feb21EmptyPct.toFixed(1)}%`,
        formula: "(288 - active_300s_buckets) / 288 * 100",
        inputs: "2026-02-21T00:00:00Z to 2026-02-22T00:00:00Z (USTRY/USDC)",
        fixtureFile: det?.fixtures.ustryTradesWeek.file ?? "fixtures/ustry_trades_week.json",
        fixtureSha256: det?.fixtures.ustryTradesWeek.sha256 ?? "",
      });
    } else {
      const h = report.gradesMeta.historicalYieldBlox;
      setInspectSpec({
        title: "Historical YieldBlox Grade",
        value: `${h.grade} (ratio ${h.ratio.toLocaleString("en-US")})`,
        formula: "exploitability = exposureUsd / max(p50_print_to_move_10x, 1)",
        inputs: `exposureUsd=$${h.exposureUsd.toLocaleString("en-US")}, k=2 $${h.printToMove.k2.toFixed(4)}, k=10 $${h.printToMove.k10.toFixed(4)}, k=100 $${h.printToMove.k100.toFixed(2)}`,
        fixtureFile: det?.fixtures.ustryTradesWeek.file ?? "fixtures/ustry_trades_week.json",
        fixtureSha256: det?.fixtures.ustryTradesWeek.sha256 ?? "",
        note: "Heuristic grading band; k=10 is a fixed stress multiple and grades are relative to the exposure basis.",
      });
    }
  };

  const cliCommand =
    tab === "grades"
      ? `npm run thinice -- metric ${selectedAsset}`
      : tab === "simulator"
      ? "npm run thinice -- replay yieldblox --json"
      : "npm run thinice -- replay yieldblox";

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked
    }
  };

  const handleExportJson = () => {
    if (!report) return;
    downloadFile("thin-ice-report.json", JSON.stringify(report, null, 2), "application/json");
  };

  const handleExportCsv = () => {
    if (!report) return;
    const header = "date,ustry_p50_10x,ustry_active,xlm_p50_10x,xlm_active,eurc_p50_10x,eurc_active,pyusd_p50_10x,pyusd_active";
    const rows = report.dailyControls.map(
      (c) =>
        `${c.date},${c.ustry.p50Print10x},${c.ustry.activeBuckets},${c.xlm?.p50Print10x ?? ""},${c.xlm?.activeBuckets ?? ""},${c.eurc?.p50Print10x ?? ""},${c.eurc?.activeBuckets ?? ""},${c.pyusd?.p50Print10x ?? ""},${c.pyusd?.activeBuckets ?? ""}`
    );
    downloadFile("thin-ice-daily-controls.csv", [header, ...rows].join("\n") + "\n", "text/csv");
  };

  const handleExportMarkdown = () => {
    if (!report) return;
    const h = report.gradesMeta.historicalYieldBlox;
    const md = `# Thin Ice Summary (heuristic)\n\n- Predicted VWAP: $${predUsd}\n- On-chain set_price: $${chainUsd}\n- Error: ${report.replay.errorPct.toFixed(4)}%\n- YieldBlox Feb 21 grade: ${h.grade} (heuristic, not a safety rating)\n- p50 print_to_move: k=2 $${h.printToMove.k2.toFixed(4)}, k=10 $${h.printToMove.k10.toFixed(4)}, k=100 $${h.printToMove.k100.toFixed(2)}\n`;
    downloadFile("thin-ice-summary.md", md, "text/markdown");
  };

  return (
    <div id="top" data-ready={report ? "true" : "false"} className="flex min-h-screen flex-col bg-white text-[#1E2433]">
      <Header />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 md:px-10 md:py-14">
        <LiveOracleHeartbeat />

        {report && (
          <AttackReplayHero
            timeline={report.replay.timeline}
            onchainPrice14={report.replay.onchainPrice}
            exposureUsd={report.gradesMeta.historicalYieldBlox.exposureUsd}
            jumpLeadLabel="5m 28s"
            onJumpToSimulator={() => setTab("simulator")}
          />
        )}

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
          className="mb-8 flex flex-col gap-4 md:flex-row md:items-start md:justify-between"
        >
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-[#1E2433]">YieldBlox Replay</h1>
            <p className="mt-2 max-w-3xl text-[14px] font-normal leading-relaxed text-[#6B7280]">
              Predicted 300s VWAP:{" "}
              <button
                type="button"
                onClick={() => void openMetricInspector("vwap")}
                className="cursor-pointer font-medium text-[#4F46E5] underline-offset-2 hover:underline"
              >
                ${predUsd}
              </button>
              {" · "}On-chain set_price:{" "}
              <button
                type="button"
                onClick={() => void openMetricInspector("onchain")}
                className="cursor-pointer font-medium text-[#0D9488] underline-offset-2 hover:underline"
              >
                ${chainUsd}
              </button>
              {report ? ` · Error: ${report.replay.errorPct.toFixed(4)}%` : ""}
              {report && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => void openMetricInspector("persistence")}
                    className="cursor-pointer underline-offset-2 hover:underline"
                  >
                    USTRY, Feb 15-22 measured: {report.weekSummary.empiricalPersistenceGte2Pct.toFixed(1)}%
                  </button>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => void openMetricInspector("empty")}
                    className="cursor-pointer underline-offset-2 hover:underline"
                  >
                    Feb 21 empty rate: {report.weekSummary.feb21EmptyPct.toFixed(1)}%
                  </button>
                </>
              )}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 whitespace-nowrap text-[12px]">
            <button
              type="button"
              onClick={() => void handleCopyCli()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
            >
              <IconCopy size={13} stroke={1.75} />
              {copied ? "Copied" : "Copy CLI"}
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
            >
              <IconDownload size={13} stroke={1.75} />
              JSON
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="cursor-pointer rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="cursor-pointer rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
            >
              MD
            </button>
          </div>
        </motion.div>

        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="overflow-x-auto">
            <Tabs items={TABS} active={tab} onChange={setTab} />
          </div>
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
                cursorTsSec={cursorTs}
              />

              <ReplayScrubber
                points={report.chartPoints}
                events={report.replay.timeline}
                cursorTs={cursorTs}
                setCursorTs={setCursorTs}
                playing={playing}
                setPlaying={setPlaying}
              />

              <div className="mb-5 flex flex-wrap items-center gap-6 text-[13px] text-[#6B7280]">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
                  Trade-based early signals (public trades)
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
                  Record-based (visible on-chain)
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {events.map((ev, i) => (
                  <RowCard
                    key={`${ev.t}-${ev.kind}`}
                    index={i}
                    accent={ev.visibility === "on_chain" ? "#0D9488" : "#4F46E5"}
                    title={`${ev.kind}${ev.visibility === "public_trades" ? " (trade-based)" : ""}`}
                    subtitle={ev.detail}
                    meta={formatLead(ev)}
                    onClick={() => setOverlay({ kind: "event", data: ev })}
                  />
                ))}
              </div>

              {report.oracleWatchEvents && report.oracleWatchEvents.length > 0 && (
                <div className="mt-8">
                  <h2 className="mb-3 text-[15px] font-medium text-[#1E2433]">
                    Oracle Watch Alerts (generated from oracle watch --replay)
                  </h2>
                  <div className="flex flex-col gap-3">
                    {report.oracleWatchEvents.map((ow, i) => (
                      <RowCard
                        key={`${ow.t}-${ow.kind}`}
                        index={i}
                        accent="#0D9488"
                        title={`${ow.kind} (${ow.severity})`}
                        subtitle={ow.evidence}
                        meta={`${ow.t.slice(11, 19)} UTC`}
                        onClick={() =>
                          setOverlay({
                            kind: "event",
                            data: {
                              t: ow.t,
                              kind: ow.kind,
                              visibility: "on_chain",
                              txHash: ow.record.txHash,
                              detail: ow.evidence,
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                  <WebhookPreview
                    alert={report.oracleWatchEvents.find((e) => e.kind === "JUMP")}
                    exposureUsd={report.gradesMeta.historicalYieldBlox.exposureUsd}
                    leadLabel="5m 28s"
                  />
                </div>
              )}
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
                        <td className="px-4 py-3 font-medium text-[#4F46E5]">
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

              <button
                type="button"
                onClick={() => void openMetricInspector("grade")}
                className="flex w-full cursor-pointer flex-col gap-2 rounded-xl border border-[#ECEEF2] bg-white px-5 py-4 text-left transition-colors hover:border-[#4F46E5] sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="text-[15px] font-medium text-[#1E2433]">{report.gradesMeta.historicalYieldBlox.asset}</div>
                  <div className="mt-0.5 text-[13.5px] text-[#6B7280]">
                    p50 print_to_move: k=2 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k2)} · k=10 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k10)} · k=100 {fmtUsd(report.gradesMeta.historicalYieldBlox.printToMove.k100)}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[#6B7280]">
                    Exposure basis: ${report.gradesMeta.historicalYieldBlox.exposureUsd.toLocaleString("en-US")} (historical drain) · click to inspect
                  </div>
                </div>
                <div className="text-[15px] font-semibold text-[#4F46E5]">{report.gradesMeta.historicalYieldBlox.grade}</div>
              </button>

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
                      <tr
                        key={g.asset}
                        onClick={() => setSelectedAsset(g.asset)}
                        className={`cursor-pointer transition-colors hover:bg-[#F9FAFB] ${selectedAsset === g.asset ? "bg-[#F9FAFB]" : ""}`}
                      >
                        <td className="px-5 py-3.5 align-top font-medium text-[#1E2433]">{g.asset}</td>
                        <td className="px-5 py-3.5 align-top text-[#374151]">
                          <div>
                            <span className="font-medium text-[#0D9488]">{g.sdexOnly.realExposure.grade}</span> /{" "}
                            <span className="font-medium text-[#4F46E5]">{g.sdexOnly.hypothetical10m.grade}</span> (HYPOTHETICAL)
                          </div>
                          <div className="mt-1 text-[12.5px] text-[#6B7280]">
                            k=2 {fmtUsd(g.sdexOnly.printToMove.k2)} · k=10 {fmtUsd(g.sdexOnly.printToMove.k10)} · k=100 {fmtUsd(g.sdexOnly.printToMove.k100)}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 align-top text-[#374151]">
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
                Limits: k=10 is a fixed stress multiple. The multiple an attacker really needs depends on collateral factor and capital, and grades are relative to the exposure basis and are not ratings of risk-free status.
              </p>

              <div className="flex flex-col gap-2 rounded-xl border border-[#ECEEF2] bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-[15px] font-medium text-[#1E2433]">{report.gradesMeta.notAssessedExample.label}</div>
                  <div className="mt-0.5 text-[13.5px] text-[#6B7280]">{report.gradesMeta.notAssessedExample.reason}</div>
                </div>
                <div className="text-[13.5px] font-medium text-[#6B7280]">{report.gradesMeta.notAssessedExample.grade}</div>
              </div>

              <LiveChecker />
            </motion.section>
          )}

          {tab === "simulator" && (
            <motion.section
              key="simulator"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <SimulatorPanel data={inspectorData} />
            </motion.section>
          )}

          {tab === "import" && report && (
            <motion.section
              key="import"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <ImportViewer samples={report.samples ?? []} />
            </motion.section>
          )}

          {tab === "lab" && (
            <motion.section
              key="lab"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <ThresholdLab />
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-[#ECEEF2] bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-[12.5px] text-[#6B7280] sm:px-6 md:px-10">
          <span>
            Mode: {report?.meta.mode ?? "snapshot"} · Generated from: {report?.meta.gitCommit ?? "-"}
          </span>
          <span>
            Fixtures MANIFEST: {report ? report.meta.manifestSha256.slice(0, 12) : "-"} · Generated{" "}
            {report?.meta.generatedAt ?? "-"}
          </span>
        </div>
      </footer>

      <FullOverlay
        open={overlay !== null}
        title={overlay?.kind === "event" ? overlay.data.kind : overlay?.data.date ?? ""}
        onClose={() => setOverlay(null)}
      >
        {overlay?.kind === "event" && (
          <div className="space-y-4 text-[14.5px] leading-relaxed text-[#6B7280]">
            <p className="text-[#1E2433]">{overlay.data.detail}</p>
            <p>Timestamp: {overlay.data.t}</p>
            <p>Source: {overlay.data.visibility === "on_chain" ? "Visible on-chain" : "Visible from public trades"}</p>
            {overlay.data.txHash && (
              <p>
                Transaction:{" "}
                <a
                  href={`https://horizon.stellar.org/transactions/${overlay.data.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all font-mono text-[13px] text-[#4F46E5] hover:underline"
                >
                  {overlay.data.txHash}
                </a>
              </p>
            )}
          </div>
        )}
        {overlay?.kind === "daily" && (
          <div className="space-y-3 text-[14.5px] text-[#6B7280]">
            <p>Daily volume: ${overlay.data.usdVolume.toFixed(2)}</p>
            <p>Median 10x print-to-move: ${overlay.data.p50Print10x.toFixed(4)}</p>
            <p>Active 300s buckets movable 10x under $1,000: {overlay.data.pctBucketsUnder1k.toFixed(1)}%</p>
          </div>
        )}
      </FullOverlay>

      <InspectorDrawer spec={inspectSpec} onClose={() => setInspectSpec(null)} />
    </div>
  );
}

export default App;
