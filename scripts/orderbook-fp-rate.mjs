#!/usr/bin/env node
/**
 * Reports EXTREME_OFFER_NEW (ask >= 10x mid, created/modified within 60m OR new since prev snapshot)
 * per day per asset from fixtures/orderbook-log/snapshots.jsonl.
 */
import fs from "node:fs";
import path from "node:path";

const LOG_FILE = path.resolve(process.cwd(), "fixtures/orderbook-log/snapshots.jsonl");
if (!fs.existsSync(LOG_FILE)) {
  console.error("No snapshot log found at fixtures/orderbook-log/snapshots.jsonl");
  process.exit(1);
}

const lines = fs.readFileSync(LOG_FILE, "utf8").trim().split("\n").filter(Boolean);
const byAsset = new Map();
for (const line of lines) {
  const row = JSON.parse(line);
  if (row.error || !row.ts || !row.asset) continue;
  const day = row.ts.slice(0, 10);
  const entry = byAsset.get(row.asset) ?? { days: new Set(), snapshots: 0, newEvents: 0, resting10xSnapshots: 0 };
  entry.days.add(day);
  entry.snapshots += 1;
  entry.newEvents += Number(row.extremeOfferNewCount ?? 0);
  if (Number(row.extreme10xAsks ?? 0) > 0) entry.resting10xSnapshots += 1;
  byAsset.set(row.asset, entry);
}

console.log(`=== EXTREME_OFFER_NEW RATE (${lines.length} total rows) ===`);
for (const [asset, st] of byAsset.entries()) {
  const days = Math.max(1, st.days.size);
  console.log(
    `  ${asset.padEnd(6)} snapshots=${String(st.snapshots).padStart(4)}  days=${days}  EXTREME_OFFER_NEW/day=${(st.newEvents / days).toFixed(2).padStart(6)}  resting>=10x_snapshots=${st.resting10xSnapshots}/${st.snapshots}`
  );
}
if (lines.length < 500) {
  console.log("\nNote: Fewer than 500 snapshot rows recorded. EXTREME_OFFER_NEW has no historical holdout yet.");
}
