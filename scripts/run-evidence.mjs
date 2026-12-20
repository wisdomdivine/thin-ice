#!/usr/bin/env node
/**
 * Runs summarize-live-log.mjs and verify-live-log.mjs on logs/oracle-watch.jsonl
 * and writes evidence/oracle_watch_live_summary_YYYY_MM_DD.{json,md}.
 * Does NOT auto-commit.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const logFile = path.resolve("logs/oracle-watch.jsonl");
if (!fs.existsSync(logFile)) {
  console.error(`Missing ${logFile}. Run thinice oracle watch --log logs/oracle-watch.jsonl first.`);
  process.exit(1);
}

const date = new Date().toISOString().slice(0, 10).replace(/-/g, "_");
fs.mkdirSync(path.resolve("evidence"), { recursive: true });

const sumRaw = execFileSync(process.execPath, ["scripts/summarize-live-log.mjs", logFile], { encoding: "utf8" });
const summary = JSON.parse(sumRaw);

const verRaw = execFileSync(process.execPath, ["scripts/verify-live-log.mjs", logFile], { encoding: "utf8" });
const verLines = verRaw.trim().split("\n");
const jsonStart = verLines.findIndex((l) => l.trim().startsWith("{"));
const verify = jsonStart >= 0 ? JSON.parse(verLines.slice(jsonStart).join("\n")) : { sampled: 0, pass: 0, fail: 0 };

const combined = { generatedAt: new Date().toISOString(), ...summary, verify };
const jsonOut = path.resolve(`evidence/oracle_watch_live_summary_${date}.json`);
const mdOut = path.resolve(`evidence/oracle_watch_live_summary_${date}.md`);

fs.writeFileSync(jsonOut, JSON.stringify(combined, null, 2) + "\n");

const durationMin =
  summary.startTime && summary.endTime
    ? Math.round((Date.parse(summary.endTime) - Date.parse(summary.startTime)) / 60_000)
    : 0;

const md = `# Live Oracle Watch Summary (${date.replace(/_/g, "-")})

- **Window:** \`${summary.startTime ?? "-"}\` to \`${summary.endTime ?? "-"}\` (**${durationMin} minutes**)
- **Distinct records seen:** ${summary.distinctRecordsSeen}
- **Total alerts logged:** ${summary.alertsTotal}
- **Alerts by kind:** \`${JSON.stringify(summary.alertsByKind)}\`
- **Deviation (%):** \`p50=${summary.deviationPct.p50}%\`, \`p95=${summary.deviationPct.p95}%\`, \`max=${summary.deviationPct.max}%\` (\`${summary.deviationPct.samples}\` samples)
- **Longest gap:** \`${summary.longestGapSec}s\`
- **Horizon verification sample:** \`${verify.pass}/${verify.sampled}\` PASS (\`${verify.fail}\` FAIL)
`;
fs.writeFileSync(mdOut, md);
console.log(`Wrote ${jsonOut} and ${mdOut}`);
