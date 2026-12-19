import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  bucketizeTrades,
  computeExploitability,
  getVWAP,
  gradeExploitability,
  MIN_VOLUME_STROOPS,
  ONCHAIN_PRICE_14,
  printToMove,
  replayYieldBlox,
  TARGET_DECIMALS,
  toStroops,
} from "../../dist/packages/engine/src/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("web shared engine math (golden parity with CLI)", () => {
  it("reproduces YieldBlox 00:10 bucket VWAP (10673728301028137) under MIN_VOLUME=100 stroops", () => {
    const trades = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/ustry_trades_week.json"), "utf8"));
    const detect = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/detectability_t5_t6.json"), "utf8"));
    const cliReplay = replayYieldBlox(trades, detect.t5Days);
    const buckets = bucketizeTrades(trades.filter((t) => t.ledger_close_time < "2026-02-22T00:20:50Z"));
    const attack = buckets.find((b) => b.t0 === Date.parse("2026-02-22T00:10:00Z") / 1000);
    assert.ok(attack);
    const vwap14 = getVWAP(BigInt(attack.quoteVolume), BigInt(attack.baseVolume), TARGET_DECIMALS);
    assert.equal(vwap14.toString(), ONCHAIN_PRICE_14);
    assert.equal(vwap14.toString(), cliReplay.predictedPrice);
    assert.equal(MIN_VOLUME_STROOPS, 100n);
  });

  it("matches printToMove k=2/10/100 for Feb 21 and grade bands", () => {
    const detect = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures/detectability_t5_t6.json"), "utf8"));
    const feb21 = detect.t5Days[detect.t5Days.length - 1];
    assert.equal(Number(printToMove(feb21.p50Vol, 2).toFixed(4)), 0.0246);
    assert.equal(Number(printToMove(feb21.p50Vol, 10).toFixed(4)), 0.2213);
    assert.equal(Number(printToMove(feb21.p50Vol, 100).toFixed(4)), 2.4342);
    assert.equal(gradeExploitability(computeExploitability(10_842_256, printToMove(feb21.p50Vol, 10))), "F");
    assert.equal(toStroops("0.0501003"), 501003n);
    assert.equal(toStroops("5.3475699"), 53475699n);
  });
});
