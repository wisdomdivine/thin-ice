#!/usr/bin/env node
/**
 * Scans web/dist after build for:
 *  - any active pool ID from .local-pools.json (excluding historical on-ice YieldBlox V2 pool)
 *  - absolute local paths (/Users/)
 *  - "localhost"
 *  - API-key-like strings
 *
 * Flags:
 *  --dist <dir>             Directory to scan (default: web/dist)
 *  --local-pools <path>     Path to .local-pools.json (default: .local-pools.json)
 *  --require-local-pools    Exit 1 if .local-pools.json is missing (default: warn & continue)
 *
 * Fails loudly (exit 1) on any hit without printing secret values or active pool IDs.
 */
import fs from "node:fs";
import path from "node:path";

const HISTORICAL_POOL = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
const TEXT_EXTS = new Set([".html", ".js", ".mjs", ".css", ".json", ".jsonl", ".md", ".svg", ".txt", ".map"]);

const args = process.argv.slice(2);
function getFlagValue(name) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}

const DIST_DIR = path.resolve(process.cwd(), getFlagValue("--dist") ?? "web/dist");
const localPoolsPath = path.resolve(process.cwd(), getFlagValue("--local-pools") ?? ".local-pools.json");
const requireLocalPools = args.includes("--require-local-pools");

if (!fs.existsSync(DIST_DIR)) {
  console.error(`Missing build directory: ${DIST_DIR}. Run 'npm run web:build' first.`);
  process.exit(1);
}

// Load active pool IDs from local untracked file if present
const activePoolIds = new Set();
let localPoolsPresent = false;
if (fs.existsSync(localPoolsPath)) {
  localPoolsPresent = true;
  const raw = JSON.parse(fs.readFileSync(localPoolsPath, "utf8"));
  const arr = Array.isArray(raw) ? raw : raw.pools || raw.poolIds || Object.values(raw).flat();
  for (const item of arr) {
    const id = typeof item === "string" ? item : item && typeof item.id === "string" ? item.id : null;
    if (id && id.startsWith("C") && id.length === 56 && id !== HISTORICAL_POOL) {
      activePoolIds.add(id);
    }
  }
} else if (requireLocalPools) {
  console.error(`FAILED: --require-local-pools was set, but ${localPoolsPath} does not exist.`);
  process.exit(1);
} else {
  console.warn(`WARN: ${path.basename(localPoolsPath)} not found; skipping active-pool check. Run locally with --require-local-pools before deploying.`);
}

const API_KEY_PATTERNS = [
  { name: "OpenAI/Anthropic-like key (sk-...)", re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Stripe live key (pk_live_/sk_live_)", re: /\b(?:pk|sk)_live_[A-Za-z0-9]{16,}\b/g },
  { name: "Google API key (AIza...)", re: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: "GitHub token (ghp_/github_pat_)", re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { name: "AWS access key (AKIA...)", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "Slack token (xox[bp]-...)", re: /\bxox[bp]-[0-9A-Za-z-]{20,}\b/g },
];

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(DIST_DIR).filter((f) => TEXT_EXTS.has(path.extname(f).toLowerCase()));
const hits = [];

for (const file of files) {
  const rel = path.relative(process.cwd(), file);
  const text = fs.readFileSync(file, "utf8");

  for (const id of activePoolIds) {
    if (text.includes(id)) {
      hits.push({ file: rel, rule: "active_pool_id", detail: `${id.slice(0, 6)}...${id.slice(-4)}` });
    }
  }
  if (text.includes("/Users/")) {
    hits.push({ file: rel, rule: "absolute_local_path", detail: "/Users/" });
  }
  if (/localhost/i.test(text)) {
    hits.push({ file: rel, rule: "localhost_reference", detail: "localhost" });
  }
  for (const p of API_KEY_PATTERNS) {
    if (p.re.test(text)) {
      hits.push({ file: rel, rule: "api_key_like", detail: p.name });
    }
    p.re.lastIndex = 0;
  }
}

console.log(
  `Scanned ${files.length} text file(s) in ${path.relative(process.cwd(), DIST_DIR) || DIST_DIR} (` +
    (localPoolsPresent
      ? `checked ${activePoolIds.size} active pool ID(s) from ${path.basename(localPoolsPath)}`
      : `active-pool check skipped: missing ${path.basename(localPoolsPath)}`) +
    `).`
);
if (hits.length > 0) {
  console.error(`\nFAILED: ${hits.length} forbidden hit(s) found:`);
  for (const h of hits) {
    console.error(`  - [${h.rule}] ${h.file} (${h.detail})`);
  }
  process.exit(1);
}
console.log("PASS: 0 active pool IDs, 0 /Users/ paths, 0 localhost refs, 0 API-key-like strings.");
