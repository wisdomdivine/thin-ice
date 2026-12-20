#!/usr/bin/env node
/**
 * Summarizes a live `thinice oracle watch --log logs/oracle-watch.jsonl` JSONL file:
 * records seen, alerts per rule, deviation p50/p95/max, and longest gap between records.
 */
import fs from "node:fs";
import path from "node:path";

const file = process.argv[2] ?? path.resolve("logs/oracle-watch.jsonl");
if (!fs.existsSync(file)) {
  console.error(`Log file not found: ${file}`);
  process.exit(1);
}

const lines = fs
  .readFileSync(file, "utf8")
  .split("\n")
  .filter((l) => l.trim());

const recordTs = new Set();
const byKind = {};
const devs = [];
for (const line of lines) {
  try {
    const a = JSON.parse(line);
    if (a.record?.ts) recordTs.add(Number(a.record.ts));
    byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;
    if (typeof a.deviationPct === "number") devs.push(a.deviationPct);
  } catch {
    // skip malformed line
  }
}

const sortedTs = [...recordTs].sort((a, b) => a - b);
let longestGapSec = 0;
for (let i = 1; i < sortedTs.length; i++) {
  const g = sortedTs[i] - sortedTs[i - 1];
  if (g > longestGapSec) longestGapSec = g;
}

devs.sort((a, b) => a - b);
const pct = (p) => (devs.length ? devs[Math.min(devs.length - 1, Math.floor(devs.length * p))] : 0);

console.log(
  JSON.stringify(
    {
      file,
      alertsTotal: lines.length,
      distinctRecordsSeen: recordTs.size,
      startTime: sortedTs.length ? new Date(sortedTs[0] * 1000).toISOString() : null,
      endTime: sortedTs.length ? new Date(sortedTs[sortedTs.length - 1] * 1000).toISOString() : null,
      alertsByKind: byKind,
      deviationPct: {
        samples: devs.length,
        p50: Number(pct(0.5).toFixed(4)),
        p95: Number(pct(0.95).toFixed(4)),
        max: Number((devs[devs.length - 1] ?? 0).toFixed(4)),
      },
      longestGapSec,
    },
    null,
    2
  )
);
