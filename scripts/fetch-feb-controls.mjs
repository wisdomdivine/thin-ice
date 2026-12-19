#!/usr/bin/env node
/**
 * Fetches Feb 15-21, 2026 (7 days, 300s resolution) Horizon /trade_aggregations
 * for XLM/USDC, EURC/USDC, and PYUSD/USDC as same-week controls alongside USTRY/USDC.
 * Pins daily summaries to fixtures/feb_2026_controls.json and updates fixtures/MANIFEST.sha256.
 * Read-only, zero API keys.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const HORIZON = "https://horizon.stellar.org";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const RES_MS = 300_000;
const DAYS = [
  "2026-02-15",
  "2026-02-16",
  "2026-02-17",
  "2026-02-18",
  "2026-02-19",
  "2026-02-20",
  "2026-02-21",
];

const ASSETS = [
  { sym: "XLM", base: "base_asset_type=native" },
  {
    sym: "EURC",
    base: "base_asset_type=credit_alphanum4&base_asset_code=EURC&base_asset_issuer=GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
  },
  {
    sym: "PYUSD",
    base: "base_asset_type=credit_alphanum12&base_asset_code=PYUSD&base_asset_issuer=GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5",
  },
];

const COUNTER = `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}`;
const OUT_FILE = path.resolve("fixtures/feb_2026_controls.json");
const MANIFEST_FILE = path.resolve("fixtures/MANIFEST.sha256");

async function fetchJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) {
      await new Promise((z) => setTimeout(z, 600 * (i + 1)));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }
  throw new Error(`Failed: ${url}`);
}

function p50(sorted) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.5))];
}

async function fetchDay(asset, day) {
  const startMs = Date.parse(`${day}T00:00:00Z`);
  const endMs = startMs + 86_400_000;
  const rows = [];
  let cursor = startMs;
  while (cursor < endMs) {
    const url = `${HORIZON}/trade_aggregations?start_time=${cursor}&end_time=${endMs}&resolution=${RES_MS}&limit=200&order=asc&${asset.base}&${COUNTER}`;
    const j = await fetchJson(url);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    rows.push(...recs);
    const lastTs = Number(recs[recs.length - 1].timestamp);
    if (recs.length < 200 || lastTs <= cursor) break;
    cursor = lastTs + RES_MS;
  }
  const vols = rows.map((r) => Number(r.counter_volume)).filter((v) => v > 0).sort((a, b) => a - b);
  const totalVolUsd = vols.reduce((s, v) => s + v, 0);
  const p50Vol = p50(vols);
  const p50Print10x = p50Vol * 9;
  return {
    date: day,
    activeBuckets: vols.length,
    totalBuckets: 288,
    usdVolume: Number(totalVolUsd.toFixed(2)),
    p50Vol: Number(p50Vol.toFixed(4)),
    p50Print10x: Number(p50Print10x.toFixed(2)),
  };
}

function updateManifest(relPath, hash) {
  const lines = fs
    .readFileSync(MANIFEST_FILE, "utf8")
    .split("\n")
    .filter((l) => l.trim() && !l.endsWith(`  ${relPath}`));
  lines.push(`${hash}  ${relPath}`);
  lines.sort((a, b) => a.split("  ")[1].localeCompare(b.split("  ")[1]));
  fs.writeFileSync(MANIFEST_FILE, lines.join("\n") + "\n");
}

async function main() {
  const assets = {};
  for (const a of ASSETS) {
    const daily = [];
    for (const day of DAYS) {
      daily.push(await fetchDay(a, day));
    }
    assets[a.sym] = daily;
    const avgP50 = daily.reduce((s, d) => s + d.p50Print10x, 0) / daily.length;
    const totalActive = daily.reduce((s, d) => s + d.activeBuckets, 0);
    console.log(`${a.sym.padEnd(6)} active=${totalActive}/${7 * 288} avg_p50_10x=$${avgP50.toFixed(2)}`);
  }

  const out = {
    source: `${HORIZON}/trade_aggregations (300s, SDEX+Classic LP)`,
    capturedAt: new Date().toISOString(),
    windowStart: "2026-02-15T00:00:00Z",
    windowEnd: "2026-02-22T00:00:00Z",
    resolutionSec: 300,
    assets,
  };
  const body = JSON.stringify(out, null, 2) + "\n";
  fs.writeFileSync(OUT_FILE, body);
  const hash = crypto.createHash("sha256").update(body).digest("hex");
  updateManifest("fixtures/feb_2026_controls.json", hash);
  console.log(`Wrote fixtures/feb_2026_controls.json (sha256=${hash})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
