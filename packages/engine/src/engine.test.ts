import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getVWAP,
  floorToBucket,
  bucketToRecordTimestamp,
  persistenceProbability,
  bucketizeTrades,
  printToMove,
  gradeExploitability,
  computeExploitability,
  detectExtremeOffer,
  detectWashPrint,
  detectOracleJump,
  replayYieldBlox,
  ONCHAIN_PRICE_14,
  type RawTrade,
} from "./index.js";

const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures");

describe("Reflector VWAP golden vectors", () => {
  it("matches the exact 14-decimal integer division from the $5.35 wash trade", () => {
    const result = getVWAP(53_475_699n, 501_003n, 14);
    assert.equal(result, 10_673_728_301_028_137n);
    assert.equal(result.toString(), ONCHAIN_PRICE_14);
  });

  it("returns 0n on zero volume or zero quoteVolume", () => {
    assert.equal(getVWAP(0n, 100n, 14), 0n);
    assert.equal(getVWAP(100n, 0n, 14), 0n);
  });

  it("reproduces the YieldBlox attack bucket VWAP identically (0% error) offline with MIN_VOLUME=100 stroops", () => {
    const trades = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "ustry_trades_window.json"), "utf8")) as RawTrade[];
    const t5t6 = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "detectability_t5_t6.json"), "utf8"));
    const replay = replayYieldBlox(trades, t5t6.t5Days);

    assert.equal(replay.errorPct, 0);
    assert.equal(replay.predictedPrice, "10673728301028137");
    assert.equal(replay.daily.length, 7);
    assert.ok(replay.daily.every((d) => d.pctBucketsUnder1k === 100));
    assert.ok(replay.timeline.length >= 8);
    assert.ok(replay.timeline.some((e) => e.kind === "PREDICTED_RECORD_JUMP" && e.visibility === "public_trades"));
    assert.ok(replay.timeline.some((e) => e.kind === "ON_CHAIN_RECORD" && e.visibility === "on_chain"));
  });

  it("matches 553/553 (100%) active Reflector set_price records across the full week to all 14 decimal digits", () => {
    const week = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "reflector_week_2026_02_15.json"), "utf8"));
    const trades = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, "ustry_trades_week.json"), "utf8")) as RawTrade[];
    const buckets = new Map(bucketizeTrades(trades, 300).map((b) => [b.t0, b]));
    let compared = 0;
    let exact = 0;
    for (const r of week.records) {
      const b = buckets.get(r.setPriceTsSec - 300);
      if (!b || BigInt(b.baseVolume) === 0n) continue;
      compared++;
      if (getVWAP(BigInt(b.quoteVolume), BigInt(b.baseVolume), 14).toString() === r.ustryPrice14) exact++;
    }
    assert.equal(compared, 553);
    assert.equal(exact, 553);
  });
  it("floors timestamps to 300s period start and maps the 00:10:21Z wash trade into [1771719000, 1771719300)", () => {
    const washSec = Math.floor(Date.parse("2026-02-22T00:10:21Z") / 1000);
    assert.equal(floorToBucket(washSec, 300), 1771719000);
    const edgeStart = Math.floor(Date.parse("2026-02-22T00:10:00Z") / 1000);
    assert.equal(floorToBucket(edgeStart, 300), 1771719000);
    const nextBucket = Math.floor(Date.parse("2026-02-22T00:15:00Z") / 1000);
    assert.equal(floorToBucket(nextBucket, 300), 1771719300);
    const buckets = bucketizeTrades([
      {
        ledger_close_time: "2026-02-22T00:10:21Z",
        base_amount: "0.0501003",
        counter_amount: "5.3475699",
        trade_type: "orderbook",
      },
    ]);
    assert.equal(buckets.length, 1);
    assert.equal(buckets[0].t0, 1771719000);
    assert.equal(buckets[0].t1, 1771719300);
    assert.equal(bucketToRecordTimestamp(buckets[0].t0, 300), 1771719300);
  });

  it("computes persistence probability P(survives >= N periods) = emptyRate^(N - 1)", () => {
    assert.equal(persistenceProbability(0.785, 1), 1);
    assert.ok(Math.abs(persistenceProbability(0.785, 2) - 0.785) < 1e-9);
    assert.ok(Math.abs(persistenceProbability(0.785, 3) - 0.785 ** 2) < 1e-9);
    assert.equal(persistenceProbability(0, 2), 0);
    assert.equal(persistenceProbability(1, 5), 1);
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

describe("alert rules (positive and negative cases)", () => {
  it("EXTREME_OFFER fires on $106.74 vs $1.06 and stays quiet on normal/5x dust asks", () => {
    assert.equal(detectExtremeOffer(106.737, 1.0574), true);
    assert.equal(detectExtremeOffer(5.5, 1.071), false); // below tuned 10x threshold
    assert.equal(detectExtremeOffer(1.08, 1.0574), false);
    assert.equal(detectExtremeOffer(10, 0), false);
  });

  it("WASH_PRINT fires on the $5.35 Feb 22 fill and stays quiet on normal or large trades", () => {
    assert.equal(detectWashPrint(106.737, 5.35, 1.0574), true);
    assert.equal(detectWashPrint(1.059, 13_768, 1.0574), false);
    assert.equal(detectWashPrint(5.0, 500, 1.0574), false); // above $100 notional cap
    assert.equal(detectWashPrint(1.05, 5.35, 1.0574), false);
  });

  it("ORACLE_RECORD_JUMP fires on 101x jump or 1/5x crash and stays quiet on 2% moves", () => {
    assert.equal(detectOracleJump(106.72, 1.0574), true);
    assert.equal(detectOracleJump(0.2, 1.0574), true);
    assert.equal(detectOracleJump(1.08, 1.0574), false);
    assert.equal(detectOracleJump(0, 1.0574), false);
  });
});
