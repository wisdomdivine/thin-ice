#!/usr/bin/env node
/**
 * Generates web/public/report.json AND lazy-loaded detail files under web/public/data/
 * (with SHA-256 manifest) + sample files under web/public/samples/ strictly from
 * CLI output + shared engine helpers + pinned fixtures.
 * Zero hand-written grade constants in UI code.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { computeExploitability, gradeExploitability, printToMove } from "../dist/packages/engine/src/index.js";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "web/public/report.json");
const DATA_DIR = path.join(ROOT, "web/public/data");
const SAMPLES_DIR = path.join(ROOT, "web/public/samples");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SAMPLES_DIR, { recursive: true });

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function writeDataFile(name, obj) {
  const text = JSON.stringify(obj);
  fs.writeFileSync(path.join(DATA_DIR, name), text);
  return { file: `data/${name}`, sha256: sha256(text), bytes: Buffer.byteLength(text) };
}

// 1. Call the actual built CLI for replay JSON
const replayRaw = execFileSync(process.execPath, ["dist/packages/cli/src/index.js", "replay", "yieldblox", "--json"], {
  cwd: ROOT,
  encoding: "utf8",
});
const replay = JSON.parse(replayRaw);

// 1b. Call the actual built CLI for oracle watch --replay yieldblox --pool historical (JSONL)
const oracleWatchRaw = execFileSync(
  process.execPath,
  ["dist/packages/cli/src/index.js", "oracle", "watch", "--replay", "yieldblox", "--pool", "historical", "--min-severity", "info"],
  { cwd: ROOT, encoding: "utf8" }
);
const oracleWatchEvents = oracleWatchRaw
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l))
  .filter((a) => a.kind === "JUMP" || a.kind === "STALE_PRICE_PERSISTS" || a.kind === "RECORD_CORRECTED");
// 2. Read pinned fixtures + build fixture hash map
const weekText = fs.readFileSync(path.join(ROOT, "fixtures/reflector_week_2026_02_15.json"), "utf8");
const tradesText = fs.readFileSync(path.join(ROOT, "fixtures/ustry_trades_week.json"), "utf8");
const dualText = fs.readFileSync(path.join(ROOT, "fixtures/live_controls_dual.json"), "utf8");
const febControlsText = fs.readFileSync(path.join(ROOT, "fixtures/feb_2026_controls.json"), "utf8");
const manifestText = fs.readFileSync(path.join(ROOT, "fixtures/MANIFEST.sha256"), "utf8");

const week = JSON.parse(weekText);
const trades = JSON.parse(tradesText);
const dual = JSON.parse(dualText);
const febControls = JSON.parse(febControlsText);
const manifestSha256 = sha256(manifestText);

const fixtureHashes = {};
for (const line of manifestText.split("\n")) {
  const trimmed = line.trim();
  if (!trimmed) continue;
  const [h, f] = trimmed.split(/\s+/);
  fixtureHashes[f] = h;
}

// 3. Build 2026-02-21T23:30Z to 2026-02-22T00:35Z chart points (on-chain set_price vs predicted VWAP)
const MIN_VOLUME = 100n;
const toStroops = (s) => {
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 10_000_000n + BigInt(f.padEnd(7, "0").slice(0, 7));
};
const bucketMap = new Map();
for (const t of trades) {
  const b = toStroops(t.base_amount);
  const q = toStroops(t.counter_amount);
  if (b < MIN_VOLUME || q < MIN_VOLUME) continue;
  const sec = Math.floor(Date.parse(t.ledger_close_time) / 1000);
  const t0 = Math.floor(sec / 300) * 300;
  const prev = bucketMap.get(t0) ?? { b: 0n, q: 0n, count: 0 };
  prev.b += b;
  prev.q += q;
  prev.count += 1;
  bucketMap.set(t0, prev);
}

const chartStart = Date.parse("2026-02-21T23:30:00Z") / 1000;
const chartEnd = Date.parse("2026-02-22T00:35:00Z") / 1000;
const chartPoints = week.records
  .filter((r) => r.setPriceTsSec >= chartStart && r.setPriceTsSec <= chartEnd)
  .map((r) => {
    const b = bucketMap.get(r.setPriceTsSec - 300);
    const predUsd = b && b.b > 0n ? Number((b.q * 10n ** 14n) / b.b) / 1e14 : null;
    return {
      tsSec: r.setPriceTsSec,
      label: new Date(r.setPriceTsSec * 1000).toISOString().slice(11, 16),
      txHash: r.txHash,
      ledger: r.ledger,
      onchainUsd: Number(r.ustryPrice14) / 1e14,
      predictedUsd: predUsd,
    };
  });

// 4. Compute Grades tab using the EXACT same engine functions as the CLI
const feb21 = replay.daily[replay.daily.length - 1];
const histExposure = 10_842_256;
const evalPair = (p50, exposure) => {
  const ratio = Number(computeExploitability(exposure, p50).toFixed(1));
  return { ratio, grade: gradeExploitability(computeExploitability(exposure, p50)) };
};
const evalPrintTriplet = (p50_10x) => {
  const q = p50_10x / 9;
  return {
    k2: Number(printToMove(q, 2).toFixed(4)),
    k10: Number(printToMove(q, 10).toFixed(4)),
    k100: Number(printToMove(q, 100).toFixed(4)),
  };
};

const dualGrades = dual.rows.map((r) => ({
  asset: r.asset,
  sdexOnly: {
    p50Print10x: r.sdexOnly.p50Print10x,
    printToMove: evalPrintTriplet(r.sdexOnly.p50Print10x),
    pctEmptyBuckets: r.sdexOnly.pctEmptyBuckets,
    realExposure: evalPair(r.sdexOnly.p50Print10x, dual.refExposureUsd),
    hypothetical10m: evalPair(r.sdexOnly.p50Print10x, dual.hypotheticalExposureUsd),
  },
  withCrossAndAqua: {
    p50Print10x: r.withCrossAndAqua.p50Print10x,
    printToMove: evalPrintTriplet(r.withCrossAndAqua.p50Print10x),
    pctEmptyBuckets: r.withCrossAndAqua.pctEmptyBuckets,
    realExposure: evalPair(r.withCrossAndAqua.p50Print10x, dual.refExposureUsd),
    hypothetical10m: evalPair(r.withCrossAndAqua.p50Print10x, dual.hypotheticalExposureUsd),
  },
}));

const gradesMeta = {
  refExposureUsd: dual.refExposureUsd,
  hypotheticalExposureUsd: dual.hypotheticalExposureUsd,
  capturedAt: dual.capturedAt,
  historicalYieldBlox: {
    asset: "USTRY (Feb 21, 2026 replay)",
    p50Print10x: feb21.p50Print10x,
    printToMove: evalPrintTriplet(feb21.p50Print10x),
    exposureUsd: histExposure,
    ...evalPair(feb21.p50Print10x, histExposure),
    pctBucketsUnder1k: feb21.pctBucketsUnder1k,
  },
  notAssessedExample: {
    label: "Blend V2 pool, address withheld (read 2026-12-19)",
    oracleKind: "Reflector CEX+DEX",
    grade: "NOT_ASSESSED",
    reason: "Pool reads Reflector external CEX+DEX oracle; Stellar-on-chain volume does not model global CEX liquidity.",
  },
};

// Same-week Feb 15-21 controls alongside USTRY active buckets
const ustryActiveByDay = new Map();
for (const t of trades) {
  const day = t.ledger_close_time.slice(0, 10);
  if (day < "2026-02-15" || day > "2026-02-21") continue;
  const b = toStroops(t.base_amount);
  const q = toStroops(t.counter_amount);
  if (b < MIN_VOLUME || q < MIN_VOLUME) continue;
  const t0 = Math.floor(Date.parse(t.ledger_close_time) / 1000 / 300) * 300;
  if (!ustryActiveByDay.has(day)) ustryActiveByDay.set(day, new Set());
  ustryActiveByDay.get(day).add(t0);
}
const dailyControls = replay.daily.map((d) => {
  const findAsset = (sym) => {
    const row = febControls.assets[sym]?.find((r) => r.date === d.date);
    return row ? { p50Print10x: row.p50Print10x, activeBuckets: row.activeBuckets } : null;
  };
  return {
    date: d.date,
    ustry: { p50Print10x: d.p50Print10x, activeBuckets: ustryActiveByDay.get(d.date)?.size ?? 0 },
    xlm: findAsset("XLM"),
    eurc: findAsset("EURC"),
    pyusd: findAsset("PYUSD"),
  };
});

// Feb 21 standalone empty-bucket rate
const feb21Trades = trades.filter((t) => t.ledger_close_time >= "2026-02-21T00:00:00Z" && t.ledger_close_time < "2026-02-22T00:00:00Z");
const feb21Buckets = new Set(feb21Trades.map((t) => Math.floor(Date.parse(t.ledger_close_time) / 1000 / 300) * 300));
const feb21EmptyPct = ((288 - feb21Buckets.size) / 288) * 100;

let gitCommit = "unknown";
try {
  gitCommit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
} catch {
  // leave unknown
}

// 5. Emit lazy-loaded detail files under web/public/data/
const attackBucketTrades = trades.filter(
  (t) => t.ledger_close_time >= "2026-02-22T00:10:00Z" && t.ledger_close_time < "2026-02-22T00:15:00Z"
);
const incidentRecords = week.records.filter(
  (r) => r.setPriceTsSec >= chartStart && r.setPriceTsSec <= chartEnd
);
const windowTrades = trades.filter(
  (t) => t.ledger_close_time >= "2026-02-21T23:30:00Z" && t.ledger_close_time <= "2026-02-22T00:35:00Z"
);

// Build threshold lab healthy baseline from Dec 14-19 holdout (if present) or Feb controls
let decHoldout = null;
const decHoldoutPath = path.join(ROOT, "docs/watch_holdout_dec14_19.json");
if (fs.existsSync(decHoldoutPath)) {
  decHoldout = JSON.parse(fs.readFileSync(decHoldoutPath, "utf8"));
}

const inspectorData = writeDataFile("inspector.json", {
  fixtures: {
    ustryTradesWeek: { file: "fixtures/ustry_trades_week.json", sha256: fixtureHashes["fixtures/ustry_trades_week.json"] ?? "" },
    reflectorWeek: { file: "fixtures/reflector_week_2026_02_15.json", sha256: fixtureHashes["fixtures/reflector_week_2026_02_15.json"] ?? "" },
    liveControlsDual: { file: "fixtures/live_controls_dual.json", sha256: fixtureHashes["fixtures/live_controls_dual.json"] ?? "" },
    feb2026Controls: { file: "fixtures/feb_2026_controls.json", sha256: fixtureHashes["fixtures/feb_2026_controls.json"] ?? "" },
  },
  attackBucketTrades,
  incidentRecords,
  windowTrades,
  priorRecordPriceUsd: 1.05742379403813,
  onchainAttackPrice14: "10673728301028137",
  firstBorrowIso: "2026-02-22T00:20:50Z",
});

const thresholdLabData = writeDataFile("threshold_lab.json", {
  inSampleNotice: "in-sample: thresholds were tuned on this data",
  yieldBloxWindow: {
    label: "YieldBlox Feb 21-22 (23:30-00:35Z)",
    referencePrice: 1.0574,
    firstBorrowIso: "2026-02-22T00:20:50Z",
    trades: windowTrades,
    records: incidentRecords.map((r) => ({
      tsSec: r.setPriceTsSec,
      t: r.ledgerCloseTime,
      priceUsd: Number(r.ustryPrice14) / 1e14,
      txHash: r.txHash,
      ledger: r.ledger,
    })),
  },
  healthyControls: febControls.assets,
  decHoldout,
});

const dataManifest = {
  generatedAt: new Date().toISOString(),
  gitCommit,
  files: [inspectorData, thresholdLabData],
};
fs.writeFileSync(path.join(DATA_DIR, "manifest.json"), JSON.stringify(dataManifest, null, 2) + "\n");

// 6. Copy examples/ files into web/public/samples/ for one-click Import Viewer testing
const samples = [];
const examplesDir = path.join(ROOT, "examples");
if (fs.existsSync(examplesDir)) {
  for (const name of fs.readdirSync(examplesDir).sort()) {
    const src = path.join(examplesDir, name);
    if (!fs.statSync(src).isFile()) continue;
    fs.copyFileSync(src, path.join(SAMPLES_DIR, name));
    samples.push({ name, url: `./samples/${name}` });
  }
}

const report = {
  meta: {
    generatedAt: new Date().toISOString(),
    gitCommit,
    manifestSha256,
    mode: "snapshot",
  },
  replay,
  weekSummary: {
    totalRecords: week.summary.totalRecords,
    activeBucketsCompared: week.summary.activeBucketsCompared,
    exactMatches: week.summary.exactMatches,
    exactMatchRatePct: week.summary.exactMatchRatePct,
    meanAbsErrPct: week.summary.meanAbsErrPct,
    empiricalPersistenceGte2Pct: week.summary.empiricalPersistenceGte2Pct,
    feb21EmptyPct: Number(feb21EmptyPct.toFixed(1)),
  },
  chartPoints,
  oracleWatchEvents,
  dailyControls,
  dualGrades,
  gradesMeta,
  samples,
};

fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
console.log(
  `Generated web/public/report.json (generatedFrom=${gitCommit}, chartPoints=${chartPoints.length}, dualGrades=${dualGrades.length}, dataFiles=${dataManifest.files.length}, samples=${samples.length})`
);
