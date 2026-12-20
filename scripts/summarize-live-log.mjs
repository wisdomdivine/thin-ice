#!/usr/bin/env node
/**
 * Summarizes a live `thinice oracle watch --log logs/oracle-watch.jsonl` JSONL file
 * and optional heartbeat log (`logs/oracle-watch.heartbeat.jsonl`):
 * records seen, alerts by kind & severity, deviation p50/p95/max,
 * oracle gaps > 10m (from record timestamps), and watcher downtime (from heartbeat gaps).
 */
import fs from "node:fs";
import path from "node:path";

const file = process.argv[2] ?? path.resolve("logs/oracle-watch.jsonl");
const hbFile = process.argv[3] ?? path.resolve("logs/oracle-watch.heartbeat.jsonl");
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
const bySeverity = {};
const devs = [];
for (const line of lines) {
  try {
    const a = JSON.parse(line);
    if (a.record?.ts) recordTs.add(Number(a.record.ts));
    if (a.kind) byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;
    if (a.severity) bySeverity[a.severity] = (bySeverity[a.severity] ?? 0) + 1;
    if (typeof a.deviationPct === "number") devs.push(a.deviationPct);
  } catch {
    // skip malformed line
  }
}

const sortedTs = [...recordTs].sort((a, b) => a - b);
let longestGapSec = 0;
const oracleGapsOver10m = [];
for (let i = 1; i < sortedTs.length; i++) {
  const g = sortedTs[i] - sortedTs[i - 1];
  if (g > longestGapSec) longestGapSec = g;
  if (g > 600) {
    oracleGapsOver10m.push({
      from: new Date(sortedTs[i - 1] * 1000).toISOString(),
      to: new Date(sortedTs[i] * 1000).toISOString(),
      gapSec: g,
    });
  }
}

// Watcher heartbeat analysis (separate from oracle record gaps)
const watcherDowntimeGaps = [];
let heartbeatCount = 0;
let watcherUptimePct = null;
let startEvents = 0;
if (fs.existsSync(hbFile)) {
  const hbLines = fs.readFileSync(hbFile, "utf8").split("\n").filter((l) => l.trim());
  const hbMs = [];
  for (const l of hbLines) {
    try {
      const h = JSON.parse(l);
      if (h.event === "START") startEvents++;
      const t = h.t ? Date.parse(h.t) : NaN;
      if (Number.isFinite(t)) hbMs.push(t);
    } catch {
      // skip malformed line
    }
  }
  hbMs.sort((a, b) => a - b);
  heartbeatCount = hbMs.length;
  const thresholdMs = 120_000; // >2 minutes between 30s polls = downtime gap
  let downMs = 0;
  for (let i = 1; i < hbMs.length; i++) {
    const gap = hbMs[i] - hbMs[i - 1];
    if (gap > thresholdMs) {
      downMs += gap - 30_000;
      watcherDowntimeGaps.push({
        from: new Date(hbMs[i - 1]).toISOString(),
        to: new Date(hbMs[i]).toISOString(),
        gapSec: Math.round(gap / 1000),
      });
    }
  }
  if (hbMs.length >= 2) {
    const spanMs = Math.max(1, hbMs[hbMs.length - 1] - hbMs[0]);
    watcherUptimePct = Number((Math.max(0, Math.min(1, (spanMs - downMs) / spanMs)) * 100).toFixed(2));
  } else if (hbMs.length === 1) {
    watcherUptimePct = 100;
  }
}

devs.sort((a, b) => a - b);
const pct = (p) => (devs.length ? devs[Math.min(devs.length - 1, Math.floor(devs.length * p))] : 0);

console.log(
  JSON.stringify(
    {
      file,
      heartbeatFile: fs.existsSync(hbFile) ? hbFile : null,
      alertsTotal: lines.length,
      distinctRecordsSeen: recordTs.size,
      startTime: sortedTs.length ? new Date(sortedTs[0] * 1000).toISOString() : null,
      endTime: sortedTs.length ? new Date(sortedTs[sortedTs.length - 1] * 1000).toISOString() : null,
      alertsByKind: byKind,
      alertsBySeverity: bySeverity,
      deviationPct: {
        samples: devs.length,
        p50: Number(pct(0.5).toFixed(4)),
        p95: Number(pct(0.95).toFixed(4)),
        max: Number((devs[devs.length - 1] ?? 0).toFixed(4)),
      },
      longestGapSec,
      oracleGapsOver10m,
      heartbeatCount,
      startEvents,
      watcherDowntimeGaps,
      watcherUptimePct,
    },
    null,
    2
  )
);
