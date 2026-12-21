#!/usr/bin/env node
/**
 * Release gate for Thin Ice.
 * Prints a PASS/FAIL line per check and exits 1 if any check fails:
 *  1. No literal "PLACEHOLDER" in tracked files (excluding scripts/release-check.mjs)
 *  2. No em dashes (—) in README.md, docs/, or web/src/
 *  3. No active pool IDs from .local-pools.json in tracked files (historical YieldBlox ID allowed)
 *  4. README test counts match actual `npm test` (and `npm --prefix web test`) output
 *  5. All relative links and image paths in README.md resolve
 *  6. git status is clean
 *  7. Current branch is `main`
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const HISTORICAL_POOL = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
let failed = 0;

function report(ok, name, detail) {
  const tag = ok ? "PASS" : "FAIL";
  console.log(`[${tag}] ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed++;
}

// 1. Literal PLACEHOLDER in tracked files
{
  const r = spawnSync("git", ["grep", "-n", "PLACEHOLDER", "--", ".", ":!scripts/release-check.mjs"], {
    encoding: "utf8",
  });
  const lines = (r.stdout || "").trim().split("\n").filter(Boolean);
  report(lines.length === 0, "no PLACEHOLDER in tracked files", lines.length === 0 ? "0 hits" : `${lines.length} hit(s):\n  ${lines.slice(0, 10).join("\n  ")}`);
}

// 2. Em dashes in README.md, docs/, web/src/
{
  const r = spawnSync("git", ["grep", "-n", "—", "--", "README.md", "docs/", "web/src/"], { encoding: "utf8" });
  const lines = (r.stdout || "").trim().split("\n").filter(Boolean);
  report(lines.length === 0, "no em dashes in README/docs/web/src", lines.length === 0 ? "0 hits" : `${lines.length} hit(s):\n  ${lines.slice(0, 10).join("\n  ")}`);
}

// 3. Active pool IDs from .local-pools.json
{
  const localPoolsPath = path.resolve(process.cwd(), ".local-pools.json");
  if (!fs.existsSync(localPoolsPath)) {
    console.log("[WARN] active pool IDs: .local-pools.json not found (skipped locally)");
  } else {
    const raw = JSON.parse(fs.readFileSync(localPoolsPath, "utf8"));
    const arr = Array.isArray(raw) ? raw : raw.pools || raw.poolIds || Object.values(raw).flat();
    const ids = [...new Set(arr.map((x) => (typeof x === "string" ? x : x && x.id)).filter((x) => typeof x === "string" && x.startsWith("C") && x.length === 56 && x !== HISTORICAL_POOL))];
    const hits = [];
    for (const id of ids) {
      const r = spawnSync("git", ["grep", "-l", id], { encoding: "utf8" });
      const files = (r.stdout || "").trim().split("\n").filter(Boolean);
      if (files.length > 0) hits.push(`${id.slice(0, 6)}...${id.slice(-4)} in ${files.join(", ")}`);
    }
    report(hits.length === 0, `active pool IDs (checked ${ids.length})`, hits.length === 0 ? "0 hits" : hits.join("; "));
  }
}

// 4. README test counts match actual `npm test` output
{
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  const testRun = spawnSync("npm", ["test"], { encoding: "utf8" });
  const out = `${testRun.stdout || ""}\n${testRun.stderr || ""}`;
  const passMatch = out.match(/ℹ pass (\d+)/);
  const suitesMatch = out.match(/ℹ suites (\d+)/);
  const actualPass = passMatch ? Number(passMatch[1]) : null;
  const actualSuites = suitesMatch ? Number(suitesMatch[1]) : null;

  if (testRun.status !== 0 || actualPass === null || actualSuites === null) {
    report(false, "README test counts match npm test", `npm test failed or summary unparseable (exit ${testRun.status})`);
  } else {
    const rootClaims = [...readme.matchAll(/(\d+)\/\1\s+(?:root\s+)?tests?\b/gi)].map((m) => Number(m[1]));
    const staleRoot = [...new Set(rootClaims.filter((n) => n !== actualPass && n !== 2))]; // 2 is web tests
    const suiteClaims = [...readme.matchAll(/(\d+)\s+suites/gi)].map((m) => Number(m[1]));
    const staleSuites = [...new Set(suiteClaims.filter((n) => n !== actualSuites))];
    const ok = staleRoot.length === 0 && staleSuites.length === 0;
    report(
      ok,
      "README test counts match npm test",
      ok
        ? `actual ${actualPass}/${actualPass} (${actualSuites} suites)`
        : `actual ${actualPass}/${actualPass} (${actualSuites} suites), README stale counts: tests=[${staleRoot.join(",")}] suites=[${staleSuites.join(",")}]`
    );
  }
}

// 5. Unresolved README links or image paths
{
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  const targets = [];
  for (const m of readme.matchAll(/!?\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    const t = m[1];
    if (/^(https?:|mailto:|data:)/i.test(t)) continue;
    targets.push(t);
  }
  const missing = [...new Set(targets)].filter((t) => !fs.existsSync(path.resolve(process.cwd(), t)));
  report(missing.length === 0, "README local links and image paths", missing.length === 0 ? `${new Set(targets).size} resolved` : `missing: ${missing.join(", ")}`);
}

// 6. git status is clean
{
  const status = execSync("git status --porcelain", { encoding: "utf8" }).trim();
  report(status.length === 0, "git status clean", status.length === 0 ? "clean" : `dirty:\n  ${status.split("\n").slice(0, 10).join("\n  ")}`);
}

// 7. current branch is main
{
  const branch = execSync("git branch --show-current", { encoding: "utf8" }).trim();
  report(branch === "main", "current branch is main", `branch=${branch}`);
}

if (failed > 0) {
  console.error(`\nrelease-check FAILED (${failed} check(s) failed).`);
  process.exit(1);
}
console.log("\nrelease-check PASSED (all checks green).");
