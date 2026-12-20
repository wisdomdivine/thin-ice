#!/usr/bin/env node
/**
 * Runs summarize-live-log.mjs, verify-live-log.mjs (up to 50 records), and
 * orderbook-fp-rate.mjs (logs/orderbook/snapshots.jsonl if present), then writes
 * evidence/oracle_watch_live_summary_YYYY_MM_DD.{json,md}.
 * Does NOT auto-commit.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const logFile = path.resolve("logs/oracle-watch.jsonl");
const hbFile = path.resolve("logs/oracle-watch.heartbeat.jsonl");
const obFile = path.resolve("logs/orderbook/snapshots.jsonl");
if (!fs.existsSync(logFile)) {
  console.error(`Missing ${logFile}. Run thinice oracle watch --log logs/oracle-watch.jsonl first.`);
  process.exit(1);
}

const date = new Date().toISOString().slice(0, 10).replace(/-/g, "_");
fs.mkdirSync(path.resolve("evidence"), { recursive: true });

const sumRaw = execFileSync(process.execPath, ["scripts/summarize-live-log.mjs", logFile, hbFile], { encoding: "utf8" });
const summary = JSON.parse(sumRaw);

const verRaw = execFileSync(process.execPath, ["scripts/verify-live-log.mjs", logFile], { encoding: "utf8" });
const verLines = verRaw.trim().split("\n");
const jsonStart = verLines.findIndex((l) => l.trim().startsWith("{"));
const verify = jsonStart >= 0 ? JSON.parse(verLines.slice(jsonStart).join("\n")) : { sampled: 0, pass: 0, fail: 0 };

let orderbook = null;
if (fs.existsSync(obFile)) {
  const obRaw = execFileSync(process.execPath, ["scripts/orderbook-fp-rate.mjs", obFile, "--json"], { encoding: "utf8" });
  orderbook = JSON.parse(obRaw);
}

const combined = { generatedAt: new Date().toISOString(), ...summary, verify, orderbook };
const jsonOut = path.resolve(`evidence/oracle_watch_live_summary_${date}.json`);
const mdOut = path.resolve(`evidence/oracle_watch_live_summary_${date}.md`);

fs.writeFileSync(jsonOut, JSON.stringify(combined, null, 2) + "\n");

const durationMin =
  summary.startTime && summary.endTime
    ? Math.round((Date.parse(summary.endTime) - Date.parse(summary.startTime)) / 60_000)
    : 0;

const obSection = orderbook
  ? `\n## Orderbook Recorder (\`logs/orderbook/snapshots.jsonl\`)\n\n- **Snapshots:** ${orderbook.totalRows}\n- **Date range:** \`${orderbook.startTime ?? "-"}\` to \`${orderbook.endTime ?? "-"}\`\n` +
    orderbook.assets
      .map(
        (a) =>
          `- \`${a.asset}\`: ${a.snapshots} snapshots, ${a.days} day(s), \`EXTREME_OFFER_NEW/day=${a.newPerDay}\``
      )
      .join("\n") +
    "\n"
  : "\n## Orderbook Recorder\n\nNo snapshots found at `logs/orderbook/snapshots.jsonl`.\n";

const md = `# Live Oracle Watch Summary (${date.replace(/_/g, "-")})

- **Window:** \`${summary.startTime ?? "-"}\` to \`${summary.endTime ?? "-"}\` (**${durationMin} minutes**)
- **Distinct records seen:** ${summary.distinctRecordsSeen}
- **Total alerts logged:** ${summary.alertsTotal}
- **Alerts by kind:** \`${JSON.stringify(summary.alertsByKind)}\`
- **Alerts by severity:** \`${JSON.stringify(summary.alertsBySeverity)}\`
- **Deviation (%):** \`p50=${summary.deviationPct.p50}%\`, \`p95=${summary.deviationPct.p95}%\`, \`max=${summary.deviationPct.max}%\` (\`${summary.deviationPct.samples}\` samples)
- **Longest record gap:** \`${summary.longestGapSec}s\`
- **Oracle gaps (>10m, from record timestamps):** \`${summary.oracleGapsOver10m.length}\`
- **Watcher downtime gaps (>2m, from heartbeats):** \`${summary.watcherDowntimeGaps.length}\` (heartbeats seen: \`${summary.heartbeatCount}\`, uptime: \`${summary.watcherUptimePct !== null ? `${summary.watcherUptimePct}%` : "not measured yet (no heartbeat file)"}\`)
- **Horizon verification sample (up to 50):** \`${verify.pass}/${verify.sampled}\` PASS (\`${verify.fail}\` FAIL)
${obSection}`;
fs.writeFileSync(mdOut, md);
console.log(`Wrote ${jsonOut} and ${mdOut}`);
