import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getVWAP,
  printToMove,
  gradeExploitability,
  computeExploitability,
  replayYieldBlox,
  THIRD_PARTY_ONCHAIN_PRICE_14,
  type RawTrade,
} from "./index.js";

const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures");

describe("Reflector VWAP golden vectors", () => {
  it("matches the exact 14-decimal integer division from the $5.35 wash trade", () => {
    const result = getVWAP(53_475_699n, 501_003n, 14);
    assert.equal(result, 10_673_728_301_028_137n);
    assert.equal(result.toString(), THIRD_PARTY_ONCHAIN_PRICE_14);
  });

  it("returns 0n on zero volume or zero quoteVolume", () => {
    assert.equal(getVWAP(0n, 100n, 14), 0n);
    assert.equal(getVWAP(100n, 0n, 14), 0n);
  });

  it("reproduces the YieldBlox attack bucket VWAP within 0.02% offline from pinned fixtures", () => {
    const trades = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "ustry_trades_window.json"), "utf8")) as RawTrade[];
    const t5t6 = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "detectability_t5_t6.json"), "utf8"));
    const replay = replayYieldBlox(trades, t5t6.t5Days);

    assert.ok(Math.abs(replay.errorPct) <= 0.02, `Expected |errorPct| <= 0.02, got ${replay.errorPct}`);
    assert.equal(replay.predictedPrice, "10672040959282194");
    assert.equal(replay.daily.length, 7);
    assert.ok(replay.daily.every((d) => d.pctBucketsUnder1k === 100));
    assert.ok(replay.timeline.length >= 6);
  });
});

describe("printToMove and grading", () => {
  it("computes Q * (k - 1) for k = 2, 10, 100 and 0 when Q = 0", () => {
    assert.equal(printToMove(100, 2), 100);
    assert.equal(printToMove(100, 10), 900);
    assert.equal(printToMove(100, 100), 9900);
    assert.equal(printToMove(0, 10), 0);
  });

  it("grades YieldBlox Feb 21 as F and healthy XLM/USDC ratios cleanly", () => {
    // YieldBlox (~$10.8M exposure vs $0.22 p50 10x print) -> F
    assert.equal(gradeExploitability(computeExploitability(10_800_000, 0.2213)), "F");
    // Healthy ratio checks
    assert.equal(gradeExploitability(0.5), "A");
    assert.equal(gradeExploitability(5), "B");
    assert.equal(gradeExploitability(50), "C");
    assert.equal(gradeExploitability(500), "D");
    assert.equal(gradeExploitability(5000), "F");
  });
});
