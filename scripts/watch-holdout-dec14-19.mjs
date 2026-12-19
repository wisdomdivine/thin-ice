#!/usr/bin/env node
/**
 * Holdout audit for `thinice watch` trade-based detectors (WASH_PRINT, PREDICTED_RECORD_JUMP)
 * over 2026-12-14T00:00:00Z .. 2026-12-19T00:00:00Z for XLM, USDC, EURC, PYUSD, and USTRY.
 *
 * Uses Horizon /trade_aggregations (300s resolution, 1,440 buckets = 5 days) with exact
 * detector thresholds from packages/engine/src/index.ts (detectWashPrint, detectOracleJump).
 * For USDC (quote asset of CALI2BY...), evaluates USDC/XLM inverted or XLM/USDC counter.
 * Note: EXTREME_OFFER_NEW has no historical holdout (Horizon does not retain historical orderbooks).
 */
import fs from "node:fs";
import path from "node:path";
import { detectOracleJump, detectWashPrint } from "../dist/packages/engine/src/index.js";

const HORIZON = "https://horizon.stellar.org";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const START_MS = Date.parse("2026-12-14T00:00:00Z");
const END_MS = Date.parse("2026-12-19T00:00:00Z");
const RES_MS = 300_000;

const ASSETS = [
  { sym: "XLM", base: "base_asset_type=native", counter: `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}` },
  { sym: "USDC", base: `base_asset_type=credit_alphanum4&base_asset_code=USDC&base_asset_issuer=${USDC_ISSUER}`, counter: "counter_asset_type=native" },
  { sym: "EURC", base: "base_asset_type=credit_alphanum4&base_asset_code=EURC&base_asset_issuer=GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2", counter: `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}` },
  { sym: "PYUSD", base: "base_asset_type=credit_alphanum12&base_asset_code=PYUSD&base_asset_issuer=GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5", counter: `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}` },
  { sym: "USTRY", base: "base_asset_type=credit_alphanum12&base_asset_code=USTRY&base_asset_issuer=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", counter: `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}` },
];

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

async function fetchBuckets(asset) {
  const rows = [];
  let start = START_MS;
  while (start < END_MS) {
    const url = `${HORIZON}/trade_aggregations?start_time=${start}&end_time=${END_MS}&resolution=${RES_MS}&limit=200&order=asc&${asset.base}&${asset.counter}`;
    const j = await fetchJson(url);
    const recs = j._embedded?.records ?? [];
    if (recs.length === 0) break;
    rows.push(...recs);
    const lastTs = Number(recs[recs.length - 1].timestamp);
    if (recs.length < 200 || lastTs <= start) break;
    start = lastTs + RES_MS;
  }
  return rows;
}

async function main() {
  const summary = {
    windowStart: "2026-12-14T00:00:00Z",
    windowEnd: "2026-12-19T00:00:00Z",
    resolutionSec: 300,
    extremeOfferNewNote: "EXTREME_OFFER_NEW has no historical holdout; Horizon does not retain historical orderbook snapshots.",
    assets: {},
  };

  for (const a of ASSETS) {
    const rows = await fetchBuckets(a);
    const avgPrices = rows.map((r) => Number(r.avg)).filter((p) => p > 0).sort((x, y) => x - y);
    const refPrice = avgPrices.length > 0 ? avgPrices[Math.floor(avgPrices.length / 2)] : 0;
    let washHits = 0;
    let jumpHits = 0;
    for (const r of rows) {
      const high = Number(r.high);
      const vwap = Number(r.avg);
      const counterVol = Number(r.counter_volume);
      if (detectWashPrint(high, counterVol, refPrice, 3, 100)) washHits++;
      if (detectOracleJump(vwap, refPrice, 3)) jumpHits++;
    }
    summary.assets[a.sym] = {
      pair: a.sym === "USDC" ? "USDC/XLM" : `${a.sym}/USDC`,
      activeBuckets: rows.length,
      referencePrice: Number(refPrice.toFixed(6)),
      washPrintHits: washHits,
      predictedRecordJumpHits: jumpHits,
    };
    console.log(
      `${a.sym.padEnd(6)} pair=${(a.sym === "USDC" ? "USDC/XLM" : `${a.sym}/USDC`).padEnd(10)} buckets=${String(rows.length).padStart(4)}/1440 ref=${refPrice.toFixed(6)} WASH_PRINT=${washHits} PREDICTED_RECORD_JUMP=${jumpHits}`
    );
  }

  fs.writeFileSync(path.resolve("docs/watch_holdout_dec14_19.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log("Saved docs/watch_holdout_dec14_19.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
