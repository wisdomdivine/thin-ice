import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadYieldBloxFixtures } from "../../data/src/index.js";
import { ATTACK_OFFER_TX, FIRST_BORROW_TIME } from "../../engine/src/index.js";
import { evaluateWatchSnapshot } from "./watch.js";

describe("thinice watch", () => {
  it("fires EXTREME_OFFER_NEW, WASH_PRINT, and PREDICTED_RECORD_JUMP at the exact YieldBlox timestamps", () => {
    const { trades } = loadYieldBloxFixtures();
    const preBorrow = trades.filter((t) => t.ledger_close_time < FIRST_BORROW_TIME);
    const events = evaluateWatchSnapshot({
      asset: "USTRY/USDC",
      referencePrice: 1.0574,
      offers: [
        {
          id: ATTACK_OFFER_TX,
          price: 106.7372828,
          lastModifiedTime: "2026-02-21T23:38:51Z",
        },
      ],
      trades: preBorrow,
      nowMs: Date.parse("2026-02-22T00:15:00Z"),
    });

    const offerEv = events.find((e) => e.kind === "EXTREME_OFFER_NEW");
    const washEv = events.find((e) => e.kind === "WASH_PRINT");
    const jumpEv = events.find((e) => e.kind === "PREDICTED_RECORD_JUMP");

    assert.ok(offerEv, "expected EXTREME_OFFER_NEW");
    assert.equal(offerEv.t, "2026-02-21T23:38:51Z");
    assert.ok(washEv, "expected WASH_PRINT");
    assert.equal(washEv.t, "2026-02-22T00:10:21Z");
    assert.ok(jumpEv, "expected PREDICTED_RECORD_JUMP");
    assert.equal(jumpEv.t, "2026-02-22T00:15:00Z");
    assert.equal(jumpEv.recordTsSec, 1771719300);
  });

  it("stays quiet on normal offers and trades near reference price", () => {
    const events = evaluateWatchSnapshot({
      asset: "XLM/USDC",
      referencePrice: 0.123,
      offers: [{ id: "1", price: 0.125, lastModifiedTime: "2026-12-19T14:00:00Z" }],
      trades: [
        {
          ledger_close_time: "2026-12-19T14:00:05Z",
          base_amount: "1000.0000000",
          counter_amount: "123.0000000",
          trade_type: "orderbook",
        },
      ],
      nowMs: Date.parse("2026-12-19T14:01:00Z"),
    });
    assert.equal(events.length, 0);
  });
});
