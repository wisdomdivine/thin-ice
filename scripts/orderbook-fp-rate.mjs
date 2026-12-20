#!/usr/bin/env node
/**
 * Reports EXTREME_OFFER_NEW (ask >= 10x mid, created/modified within 60m OR new since prev snapshot)
 * per day per asset, snapshot count, and date range.
 * Usage: node scripts/orderbook-fp-rate.mjs [path/to/snapshots.jsonl] [--json]
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const fileArg = args.find((a) => !a.startsWith("--"));
const LOG_FILE = path.resolve(process.cwd(), fileArg ?? "logs/orderbook/snapshots.jsonl");

if (!fs.existsSync(LOG_FILE)) {
  console.error(`No snapshot log found at ${LOG_FILE}`);
  process.exit(1);
}

const lines = fs.readFileSync(LOG_FILE, "utf8").trim().split("\n").filter(Boolean);
const byAsset = new Map();
let startTime = null;
let endTime = null;

for (const line of lines) {
  const row = JSON.parse(line);
  if (row.error || !row.ts || !row.asset) continue;
  if (!startTime || row.ts < startTime) startTime = row.ts;
  if (!endTime || row.ts > endTime) endTime = row.ts;
  const day = row.ts.slice(0, 10);
  const entry = byAsset.get(row.asset) ?? { days: new Set(), snapshots: 0, newEvents: 0, resting10xSnapshots: 0 };
  entry.days.add(day);
  entry.snapshots += 1;
  entry.newEvents += Number(row.extremeOfferNewCount ?? 0);
  if (Number(row.extreme10xAsks ?? 0) > 0) entry.resting10xSnapshots += 1;
  byAsset.set(row.asset, entry);
}

const assets = [...byAsset.entries()].map(([asset, st]) => {
  const days = Math.max(1, st.days.size);
  return {
    asset,
    snapshots: st.snapshots,
    days,
    newEvents: st.newEvents,
    newPerDay: Number((st.newEvents / days).toFixed(2)),
    resting10xSnapshots: st.resting10xSnapshots,
  };
});

if (asJson) {
  console.log(JSON.stringify({ file: LOG_FILE, totalRows: lines.length, startTime, endTime, assets }, null, 2));
} else {
  console.log(`=== EXTREME_OFFER_NEW RATE (${lines.length} total rows, ${startTime ?? "-"} to ${endTime ?? "-"}) ===`);
  for (const a of assets) {
    console.log(
      `  ${a.asset.padEnd(6)} snapshots=${String(a.snapshots).padStart(4)}  days=${a.days}  EXTREME_OFFER_NEW/day=${a.newPerDay.toFixed(2).padStart(6)}  resting>=10x_snapshots=${a.resting10xSnapshots}/${a.snapshots}`
    );
  }
  if (lines.length < 500) {
    console.log("\nNote: Fewer than 500 snapshot rows recorded. EXTREME_OFFER_NEW has no historical holdout yet.");
  }
}
