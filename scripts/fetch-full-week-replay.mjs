#!/usr/bin/env node
/**
 * Fetches every Reflector admin `set_price` transaction from 2026-02-15T00:00Z to 2026-02-22T01:00Z
 * AND every USTRY/USDC trade for the same window from Horizon Mainnet.
 * Writes pinned fixtures to fixtures/reflector_week_2026_02_15.json and fixtures/ustry_trades_week.json.
 */
import fs from "node:fs";
import path from "node:path";
import { xdr, scValToNative } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon.stellar.org";
const ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";
const USTRY_ISSUER = "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const START = "2026-02-15T00:00:00Z";
const END = "2026-02-22T01:00:00Z";
const USTRY_IDX = 13;

async function fetchJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) {
      await new Promise((res) => setTimeout(res, 500 * (i + 1)));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }
  throw new Error(`Failed after retries: ${url}`);
}

async function fetchCursorForLedgerTime(targetIso) {
  // Binary search on Horizon ledger sequence between 61200000 and 61360000
  let lo = 61200000, hi = 61360000;
  const targetMs = Date.parse(targetIso);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const l = await fetchJson(`${HORIZON}/ledgers/${mid}`);
    if (Date.parse(l.closed_at) < targetMs) lo = mid + 1;
    else hi = mid;
  }
  return { ledger: lo, cursor: String(BigInt(lo) * 4294967296n) };
}

console.log("Locating start ledger for", START);
const startInfo = await fetchCursorForLedgerTime(START);
console.log("Start ledger:", startInfo.ledger, "cursor:", startInfo.cursor);

// 1. Fetch all admin operations (invoke_host_function) in [START, END]
const records = [];
let cursor = startInfo.cursor;
let done = false;
let pages = 0;
while (!done && pages < 20) {
  pages++;
  const j = await fetchJson(`${HORIZON}/accounts/${ADMIN}/operations?cursor=${cursor}&limit=200&order=asc`);
  const recs = j._embedded?.records ?? [];
  if (!recs.length) break;
  for (const op of recs) {
    if (op.created_at > END) { done = true; break; }
    if (op.created_at < START) continue;
    if (op.type !== "invoke_host_function" || !op.parameters || op.parameters.length < 4) continue;
    try {
      const fn = scValToNative(xdr.ScVal.fromXDR(op.parameters[1].value, "base64"));
      if (fn !== "set_price") continue;
      const args = op.parameters.slice(2).map((p) => scValToNative(xdr.ScVal.fromXDR(p.value, "base64")));
      const ts = args.find((x) => typeof x === "bigint");
      const prices = args.find((x) => Array.isArray(x));
      if (ts == null || !Array.isArray(prices) || prices.length <= USTRY_IDX) continue;
      records.push({
        txHash: op.transaction_hash,
        ledgerCloseTime: op.created_at,
        setPriceTsMs: ts.toString(),
        setPriceTsSec: Number(ts / 1000n),
        ustryPrice14: prices[USTRY_IDX].toString(),
      });
    } catch {
      // skip non-set_price or undecodable op
    }
  }
  cursor = recs[recs.length - 1].paging_token;
  if (recs.length < 200) break;
}
console.log(`Fetched ${records.length} Reflector set_price records in ${pages} pages`);

// 2. Fetch all USTRY/USDC trades in [START, END]
const trades = [];
cursor = `${startInfo.cursor}-0`;
done = false;
pages = 0;
while (!done && pages < 20) {
  pages++;
  const url = `${HORIZON}/trades?trade_type=all&base_asset_type=credit_alphanum12&base_asset_code=USTRY&base_asset_issuer=${USTRY_ISSUER}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&limit=200&order=asc&cursor=${encodeURIComponent(cursor)}`;
  const j = await fetchJson(url);
  const recs = j._embedded?.records ?? [];
  if (!recs.length) break;
  for (const t of recs) {
    if (t.ledger_close_time > END) { done = true; break; }
    if (t.ledger_close_time < START) continue;
    trades.push({
      ledger_close_time: t.ledger_close_time,
      base_amount: t.base_amount,
      counter_amount: t.counter_amount,
      trade_type: t.trade_type,
      base_offer_id: t.base_offer_id,
    });
  }
  cursor = recs[recs.length - 1].paging_token;
  if (recs.length < 200) break;
}
console.log(`Fetched ${trades.length} USTRY/USDC trades in ${pages} pages`);

// 3. Compare each set_price record to predicted VWAP of preceding bucket (ts - 300, ts]
const toStroops = (s) => {
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 10_000_000n + BigInt(f.padEnd(7, "0").slice(0, 7));
};
const bucketMap = new Map();
for (const t of trades) {
  const sec = Math.floor(Date.parse(t.ledger_close_time) / 1000);
  const t0 = Math.floor(sec / 300) * 300;
  const prev = bucketMap.get(t0) ?? { base: 0n, quote: 0n, count: 0 };
  prev.base += toStroops(t.base_amount);
  prev.quote += toStroops(t.counter_amount);
  prev.count += 1;
  bucketMap.set(t0, prev);
}

let compared = 0, exact = 0, within1pct = 0, repeats = 0;
let sumAbsErrPct = 0;
let lastPredicted = null;
let lastOnchain = null;
const repeatRuns = [];
let curRun = 1;
const mismatches = [];

for (const rec of records) {
  const t0 = rec.setPriceTsSec - 300;
  const b = bucketMap.get(t0);
  const isRepeat = lastOnchain !== null && rec.ustryPrice14 === lastOnchain;
  if (isRepeat) {
    repeats++;
    curRun++;
  } else {
    if (lastOnchain !== null) repeatRuns.push(curRun);
    curRun = 1;
  }
  lastOnchain = rec.ustryPrice14;

  if (b && b.base > 0n) {
    const pred14 = (b.quote * 10n ** 14n) / b.base;
    lastPredicted = pred14.toString();
    compared++;
    const onUsd = Number(rec.ustryPrice14) / 1e14;
    const prUsd = Number(pred14) / 1e14;
    const absErrPct = onUsd > 0 ? (Math.abs(prUsd - onUsd) / onUsd) * 100 : 0;
    sumAbsErrPct += absErrPct;
    if (pred14.toString() === rec.ustryPrice14) exact++;
    if (absErrPct <= 1.0) within1pct++;
    else if (mismatches.length < 10) {
      mismatches.push({ ts: new Date(rec.setPriceTsSec * 1000).toISOString(), onUsd, prUsd, absErrPct, trades: b.count });
    }
  }
}
if (lastOnchain !== null) repeatRuns.push(curRun);

const runDist = {};
for (const r of repeatRuns) runDist[r] = (runDist[r] ?? 0) + 1;
const summary = {
  window: { start: START, end: END },
  totalRecords: records.length,
  totalTrades: trades.length,
  activeBucketsCompared: compared,
  exactMatches: exact,
  exactMatchRatePct: compared ? (exact / compared) * 100 : 0,
  within1pct: within1pct,
  meanAbsErrPct: compared ? sumAbsErrPct / compared : 0,
  repeatsPreviousPrice: repeats,
  repeatRatePct: records.length > 1 ? (repeats / (records.length - 1)) * 100 : 0,
  empiricalPersistenceGte2Pct: repeatRuns.length ? (repeatRuns.filter((x) => x >= 2).length / repeatRuns.length) * 100 : 0,
  empiricalPersistenceGte3Pct: repeatRuns.length ? (repeatRuns.filter((x) => x >= 3).length / repeatRuns.length) * 100 : 0,
  repeatRunLengthDistribution: runDist,
  sampleMismatches: mismatches,
};

console.log("\n=== FULL-WEEK SUMMARY ===");
console.log(JSON.stringify(summary, null, 2));

const fxDir = path.resolve(process.cwd(), "fixtures");
fs.writeFileSync(path.join(fxDir, "reflector_week_2026_02_15.json"), JSON.stringify({ summary, records }, null, 2) + "\n");
fs.writeFileSync(path.join(fxDir, "ustry_trades_week.json"), JSON.stringify(trades, null, 2) + "\n");
