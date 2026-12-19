import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapPoolStatus, parseAggregatorAssetConfigs, classifyReserveGrade, KNOWN_BLEND_MAINNET_POOLS } from "./index.js";

describe("Blend config parser", () => {
  it("maps pool status codes to active, on_ice, and frozen", () => {
    assert.equal(mapPoolStatus(0), "active");
    assert.equal(mapPoolStatus(1), "active");
    assert.equal(mapPoolStatus(2), "on_ice");
    assert.equal(mapPoolStatus(3), "on_ice");
    assert.equal(mapPoolStatus(4), "frozen");
    assert.equal(mapPoolStatus(5), "frozen");
  });

  it("parses aggregator asset_configs from Map, plain object, or null/undefined", () => {
    const m = new Map<string, { oracle_index: number }>([["USTRY", { oracle_index: 0 }]]);
    assert.deepEqual(parseAggregatorAssetConfigs(m), [["USTRY", { oracle_index: 0 }]]);
    assert.deepEqual(parseAggregatorAssetConfigs({ XLM: { oracle_index: 1 } }), [["XLM", { oracle_index: 1 }]]);
    assert.deepEqual(parseAggregatorAssetConfigs(null), []);
    assert.deepEqual(parseAggregatorAssetConfigs(undefined), []);
  });

  it("includes both Blend V2 mainnet pools in discovery list", () => {
    const ids = KNOWN_BLEND_MAINNET_POOLS.map((p) => p.id);
    assert.ok(ids.includes("CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS"));
    assert.ok(ids.includes("CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD"));
  });

  it("grades only verified Reflector DEX-only reserves and marks others NOT_ASSESSED", () => {
    const dex = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
    const cexDex = "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN";
    const ok = classifyReserveGrade(dex, 0.9, 10_000_000, 1);
    assert.equal(ok.grade, "F");
    const na = classifyReserveGrade(cexDex, 0.95, 11_800_000, 1000);
    assert.equal(na.grade, "NOT_ASSESSED");
    assert.ok(na.reason && na.reason.includes("not verified Reflector Stellar-DEX-only"));
    const zeroCf = classifyReserveGrade(cexDex, 0, 11_800_000, 1);
    assert.equal(zeroCf.grade, "A");
  });
});
