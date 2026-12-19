#!/usr/bin/env node
/**
 * Generates web/public/report.json strictly from CLI output + pinned fixtures.
 * Zero hand-written grade constants in UI code.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "web/public/report.json");

// 1. Call the actual built CLI for replay JSON
const replayRaw = execFileSync(process.execPath, ["dist/packages/cli/src/index.js", "replay", "yieldblox", "--json"], {
  cwd: ROOT,
  encoding: "utf8",
});
const replay = JSON.parse(replayRaw);

// 2. Read pinned fixtures
const week = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/reflector_week_2026_02_15.json"), "utf8"));
const trades = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/ustry_trades_week.json"), "utf8"));
const t5t6 = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/detectability_t5_t6.json"), "utf8"));
const manifestText = fs.readFileSync(path.join(ROOT, "fixtures/MANIFEST.sha256"), "utf8");
const manifestSha256 = crypto.createHash("sha256").update(manifestText).digest("hex");

// 3. Build 00:00Z to 00:35Z chart points (on-chain set_price vs predicted VWAP)
const toStroops = (s) => {
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 10_000_000n + BigInt(f.padEnd(7, "0").slice(0, 7));
};
const bucketMap = new Map();
for (const t of trades) {
  const sec = Math.floor(Date.parse(t.ledger_close_time) / 1000);
  const t0 = Math.floor(sec / 300) * 300;
  const prev = bucketMap.get(t0) ?? { b: 0n, q: 0n };
  prev.b += toStroops(t.base_amount);
  prev.q += toStroops(t.counter_amount);
  bucketMap.set(t0, prev);
}

const chartStart = Date.parse("2026-02-22T00:00:00Z") / 1000;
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
      onchainUsd: Number(r.ustryPrice14) / 1e14,
      predictedUsd: predUsd,
    };
  });

// 4. Compute grades strictly from fixtures + explicit exposure basis
const gradeOf = (ratio) => (ratio < 1 ? "A" : ratio < 10 ? "B" : ratio < 100 ? "C" : ratio < 1000 ? "D" : "F");
const feb21 = replay.daily[replay.daily.length - 1];
const histExposure = 10_842_256;
const grades = [
  {
    id: "ustry-feb21",
    asset: "USTRY (Feb 21, 2026 replay)",
    oracleKind: "Reflector DEX-only",
    p50Print10x: `$${feb21.p50Print10x.toFixed(4)}`,
    exposureBasis: `$${histExposure.toLocaleString("en-US")} historical drained exposure`,
    ratio: Number((histExposure / Math.max(feb21.p50Print10x, 1)).toFixed(1)),
    persistence2: `${week.summary.empiricalPersistenceGte2Pct.toFixed(2)}% (empirical, full week)`,
    grade: gradeOf(histExposure / Math.max(feb21.p50Print10x, 1)),
    reason: `${feb21.pctBucketsUnder1k.toFixed(1)}% of active 300s buckets movable 10x under $1,000.`,
  },
  ...["XLM/USDC", "EURC/USDC", "PYUSD/USDC"].map((pair) => {
    const row = t5t6.t6Results.find((x) => x.label === pair);
    const refExposure = 82_915; // YieldBloxV2 unborrowed reference exposure (snapshot)
    const ratio = row.print10x_p50 > 0 ? refExposure / Math.max(row.print10x_p50, 1) : 0;
    return {
      id: pair.toLowerCase().replace("/", "-"),
      asset: `${pair} (snapshot fixture)`,
      oracleKind: "Reflector DEX-only",
      p50Print10x: `$${row.print10x_p50.toFixed(2)}`,
      exposureBasis: `$${refExposure.toLocaleString("en-US")} YieldBloxV2 unborrowed reference exposure`,
      ratio: Number(ratio.toFixed(1)),
      persistence2: `${(Math.max(0, 1 - row.nonEmptyBuckets / 288) * 100).toFixed(1)}% (i.i.d. heuristic)`,
      grade: gradeOf(ratio),
      reason: "Computed from direct USDC SDEX snapshot fixture (see docs/method.md for AMM/cross-pair comparison).",
    };
  }),
  {
    id: "fixedv2-not-assessed",
    asset: "CAJJZS...BXBD (read 2026-12-19)",
    oracleKind: "Reflector CEX+DEX",
    p50Print10x: "n/a",
    exposureBasis: "Not assessed (external CEX+DEX feed)",
    ratio: 0,
    persistence2: "n/a",
    grade: "NOT_ASSESSED",
    reason: "Pool reads Reflector external CEX+DEX oracle CAFJZQ...4DLN; Stellar-on-chain volume does not model global CEX liquidity.",
  },
];

let gitCommit = "unknown";
try {
  gitCommit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
} catch {
  // leave unknown
}

const report = {
  meta: {
    generatedAt: new Date().toISOString(),
    gitCommit,
    manifestSha256,
    mode: "snapshot",
  },
  replay,
  weekSummary: week.summary,
  chartPoints,
  grades,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(`Generated web/public/report.json (git=${gitCommit}, manifest=${manifestSha256.slice(0, 12)}..., chartPoints=${chartPoints.length})`);
