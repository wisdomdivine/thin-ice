#!/usr/bin/env node
/**
 * Prints status of thinice launchd agents, last oracle record age,
 * last watcher heartbeat age, and whether a caffeinate assertion is active.
 * Read-only; does not modify pmset or use sudo.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function formatAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "unknown";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return `${min}m${rem}s ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h${min % 60}m ago`;
}

function readLastJsonlLine(file) {
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i]);
    } catch {
      // skip malformed line
    }
  }
  return null;
}

console.log("=== launchctl list | grep thinice ===");
try {
  const out = execSync("launchctl list | grep thinice", { encoding: "utf8" }).trim();
  console.log(out || "No thinice launchd jobs loaded");
} catch {
  console.log("No thinice launchd jobs loaded");
}

const nowMs = Date.now();
const lastRecord = readLastJsonlLine(path.resolve("logs/oracle-watch.jsonl"));
const lastRecMs =
  lastRecord?.record?.ts != null
    ? Number(lastRecord.record.ts) * 1000
    : lastRecord?.t
      ? Date.parse(lastRecord.t)
      : NaN;
console.log(
  `\nLast oracle record: ${
    Number.isFinite(lastRecMs)
      ? `${new Date(lastRecMs).toISOString()} (${formatAge(nowMs - lastRecMs)})`
      : "none"
  }`
);

const lastHb = readLastJsonlLine(path.resolve("logs/oracle-watch.heartbeat.jsonl"));
const lastHbMs = lastHb?.t ? Date.parse(lastHb.t) : NaN;
console.log(
  `Last heartbeat:     ${
    Number.isFinite(lastHbMs)
      ? `${lastHb.t} (${formatAge(nowMs - lastHbMs)}) ledger=${lastHb.lastLedger ?? "-"} recordsSeen=${lastHb.recordsSeen ?? 0}`
      : "none"
  }`
);

console.log("\n=== caffeinate assertion (pmset -g assertions) ===");
try {
  const assertions = execSync("pmset -g assertions", { encoding: "utf8" });
  const hits = assertions
    .split("\n")
    .filter((l) => /caffeinate/i.test(l))
    .map((l) => l.trim());
  if (hits.length > 0) {
    console.log(`ACTIVE (${hits.length} line(s)):`);
    for (const h of hits) console.log(`  ${h}`);
  } else {
    console.log("NONE (no active caffeinate assertion found)");
  }
} catch (err) {
  console.log(`Unable to read pmset assertions: ${err instanceof Error ? err.message : String(err)}`);
}
