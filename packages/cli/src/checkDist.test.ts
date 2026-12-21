import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(process.cwd(), "scripts/check-dist.mjs");
const HISTORICAL_POOL = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
const SYNTHETIC_POOL = "CSYNTHETICPOOLID00000000000000000000000000000000000000AA";

function runCheck(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

function makeTempFixtures() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "thinice-checkdist-"));
  const distDir = path.join(dir, "dist");
  const realDist = path.resolve(process.cwd(), "web/dist");
  if (fs.existsSync(realDist)) {
    fs.cpSync(realDist, distDir, { recursive: true });
  } else {
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, "index.html"), `<html><body>${HISTORICAL_POOL}</body></html>\n`);
    fs.writeFileSync(path.join(distDir, "app.js"), "console.log('clean');\n");
  }
  const poolsFile = path.join(dir, ".local-pools.json");
  fs.writeFileSync(
    poolsFile,
    JSON.stringify({
      pools: [
        { id: HISTORICAL_POOL, status: "on_ice" },
        { id: SYNTHETIC_POOL, status: "active" },
      ],
    })
  );
  return { dir, distDir, poolsFile };
}

describe("scripts/check-dist.mjs canary", () => {
  it("passes on clean copy (allowing historical YieldBlox ID)", () => {
    const { dir, distDir, poolsFile } = makeTempFixtures();
    try {
      const res = runCheck(["--dist", distDir, "--local-pools", poolsFile, "--require-local-pools"]);
      assert.equal(res.status, 0, res.stderr || res.stdout);
      assert.match(res.stdout, /checked 1 active pool ID\(s\)/);
      assert.match(res.stdout, /PASS:/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 1 on injected synthetic active pool ID", () => {
    const { dir, distDir, poolsFile } = makeTempFixtures();
    try {
      fs.writeFileSync(path.join(distDir, "canary.js"), `const pool = "${SYNTHETIC_POOL}";\n`);
      const res = runCheck(["--dist", distDir, "--local-pools", poolsFile, "--require-local-pools"]);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /active_pool_id/);
      assert.ok(!res.stderr.includes(SYNTHETIC_POOL), "must not print full active pool ID");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 1 on injected /Users/x path", () => {
    const { dir, distDir, poolsFile } = makeTempFixtures();
    try {
      fs.writeFileSync(path.join(distDir, "canary.js"), `const p = "/Users/x/secret";\n`);
      const res = runCheck(["--dist", distDir, "--local-pools", poolsFile]);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /absolute_local_path/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 1 on injected localhost:3000", () => {
    const { dir, distDir, poolsFile } = makeTempFixtures();
    try {
      fs.writeFileSync(path.join(distDir, "canary.js"), `const u = "http://localhost:3000/api";\n`);
      const res = runCheck(["--dist", distDir, "--local-pools", poolsFile]);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /localhost_reference/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 1 on injected API-key-like string", () => {
    const { dir, distDir, poolsFile } = makeTempFixtures();
    try {
      const fakeKey = "sk-testCanary000000000000000000000000";
      fs.writeFileSync(path.join(distDir, "canary.js"), `const k = "${fakeKey}";\n`);
      const res = runCheck(["--dist", distDir, "--local-pools", poolsFile]);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /api_key_like/);
      assert.ok(!res.stderr.includes(fakeKey), "must not print secret value");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns and continues when .local-pools.json is missing, fails with --require-local-pools", () => {
    const { dir, distDir } = makeTempFixtures();
    try {
      const missing = path.join(dir, "nonexistent.json");
      const warnRes = runCheck(["--dist", distDir, "--local-pools", missing]);
      assert.equal(warnRes.status, 0);
      assert.match(warnRes.stderr, /WARN:/);

      const failRes = runCheck(["--dist", distDir, "--local-pools", missing, "--require-local-pools"]);
      assert.equal(failRes.status, 1);
      assert.match(failRes.stderr, /--require-local-pools/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
