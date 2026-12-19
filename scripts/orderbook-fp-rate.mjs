#!/usr/bin/env node
/**
 * Computes EXTREME_OFFER false-positive rate from fixtures/orderbook-log/snapshots.jsonl.
 * Note: Honest limitation — EXTREME_OFFER has no historical holdout until enough snapshots exist.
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
  if (row.error) continue;
  const arr = byAsset.get(row.asset) ?? [];
  arr.push(row);
  byAsset.set(row.asset, arr);
}

console.log(`=== EXTREME_OFFER SNAPSHOT AUDIT (${lines.length} total rows) ===`);
for (const [asset, arr] of byAsset.entries()) {
  const n = arr.length;
  const hit5x = arr.filter((r) => r.extreme5xAsks > 0).length;
  const hit10x = arr.filter((r) => r.extreme10xAsks > 0).length;
  console.log(
    `  ${asset.padEnd(6)} snapshots=${String(n).padStart(4)}  >=5x_rate=${((hit5x / n) * 100).toFixed(1).padStart(5)}% (${hit5x}/${n})  >=10x_rate=${((hit10x / n) * 100).toFixed(1).padStart(5)}% (${hit10x}/${n})`
  );
}
if (lines.length < 500) {
  console.log("\nNote: Fewer than 500 snapshot rows recorded. EXTREME_OFFER has no historical holdout yet.");
}
