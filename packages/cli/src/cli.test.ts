import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

describe("CLI --json schema", () => {
  it("replay yieldblox --json matches ReplayResult contract", () => {
    const out = execFileSync(process.execPath, ["dist/packages/cli/src/index.js", "replay", "yieldblox", "--json"], {
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    assert.equal(typeof parsed.predictedPrice, "string");
    assert.equal(typeof parsed.onchainPrice, "string");
    assert.equal(typeof parsed.errorPct, "number");
    assert.ok(Array.isArray(parsed.daily) && parsed.daily.length === 7);
    assert.ok(Array.isArray(parsed.timeline) && parsed.timeline.length >= 6);
    for (const d of parsed.daily) {
      assert.equal(typeof d.date, "string");
      assert.equal(typeof d.usdVolume, "number");
      assert.equal(typeof d.p50Print10x, "number");
      assert.equal(typeof d.pctBucketsUnder1k, "number");
    }
    for (const e of parsed.timeline) {
      assert.equal(typeof e.t, "string");
      assert.ok(["EXTREME_OFFER", "WASH_PRINT", "PREDICTED_RECORD_JUMP", "ON_CHAIN_RECORD", "BORROW"].includes(e.kind));
      assert.ok(["public_trades", "on_chain"].includes(e.visibility));
      assert.equal(typeof e.detail, "string");
    }
  });

  it("web/public/report.json replay and dual grades match CLI engine output", async () => {
    const { computeExploitability, gradeExploitability } = await import("../../engine/src/index.js");
    const cliOut = execFileSync(process.execPath, ["dist/packages/cli/src/index.js", "replay", "yieldblox", "--json"], {
      encoding: "utf8",
    });
    const report = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "web/public/report.json"), "utf8"));
    assert.deepEqual(report.replay, JSON.parse(cliOut));
    assert.equal(report.meta.mode, "snapshot");
    assert.ok(report.chartPoints.length >= 12);
    assert.equal(report.dualGrades.length, 4);
    for (const g of report.dualGrades) {
      assert.equal(g.sdexOnly.realExposure.grade, gradeExploitability(computeExploitability(report.gradesMeta.refExposureUsd, g.sdexOnly.p50Print10x)));
      assert.equal(g.withCrossAndAqua.hypothetical10m.grade, gradeExploitability(computeExploitability(report.gradesMeta.hypotheticalExposureUsd, g.withCrossAndAqua.p50Print10x)));
    }
    assert.ok(!JSON.stringify(report.gradesMeta.notAssessedExample).includes("CAJJ"));
    assert.ok(Array.isArray(report.dailyControls) && report.dailyControls.length === 7);
    const febCtrl = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "fixtures/feb_2026_controls.json"), "utf8"));
    for (const row of report.dailyControls) {
      const xlmFixture = febCtrl.assets.XLM.find((r: { date: string }) => r.date === row.date);
      assert.equal(row.xlm.p50Print10x, xlmFixture.p50Print10x);
      assert.equal(row.xlm.activeBuckets, xlmFixture.activeBuckets);
    }
  });
});

describe("fixture integrity (SHA-256)", () => {
  it("all pinned fixtures match fixtures/MANIFEST.sha256", () => {
    const manifest = fs.readFileSync(path.resolve(process.cwd(), "fixtures/MANIFEST.sha256"), "utf8").trim().split("\n");
    assert.ok(manifest.length >= 4);
    for (const line of manifest) {
      const [expectedHash, relPath] = line.trim().split(/\s+/);
      const buf = fs.readFileSync(path.resolve(process.cwd(), relPath));
      const actualHash = crypto.createHash("sha256").update(buf).digest("hex");
      assert.equal(actualHash, expectedHash, `SHA-256 mismatch for ${relPath}`);
    }
  });
});
