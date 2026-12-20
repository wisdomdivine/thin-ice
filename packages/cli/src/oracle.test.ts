import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeMaskPrices, loadOracleAssets, findOracleAsset } from "../../data/src/oracle.js";
import {
  DEFAULT_POOL_RUNBOOK,
  meetsMinSeverity,
  OracleWatchEvaluator,
  REFLECTOR_UPDATE_TX_0015,
  REFLECTOR_UPDATE_TX_0020,
  REFLECTOR_UPDATE_TX_0025,
  YIELDBLOX_POOL_HISTORICAL_ON_ICE,
} from "../../engine/src/index.js";
import { formatAuditMarkdown, runOracleAuditFromRecords, runOracleWatchReplayYieldBlox } from "./oracle.js";

describe("oracle assets & v2 mask decoding", () => {
  it("resolves EURC symbol collision by CODE:ISSUER (index 9 Circle vs index 6 other)", () => {
    const cache = loadOracleAssets();
    assert.equal(cache.count, 52);
    const circle = findOracleAsset(cache, "EURC", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2");
    assert.equal(circle?.index, 9);
    const xlm = findOracleAsset(cache, "XLM", null);
    assert.equal(xlm?.index, 7);
    const ustry = findOracleAsset(cache, "USTRY", "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC");
    assert.equal(ustry?.index, 13);
    const pyusd = findOracleAsset(cache, "PYUSD", "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5");
    assert.equal(pyusd?.index, 50);
  });

  it("decodes LSB-first v2 PriceUpdate bitmask into ascending asset indices", () => {
    const mask = new Uint8Array([0b10000001, 0b00000010]); // bits 0, 7, 9
    const prices = [100n, 200n, 300n];
    assert.deepEqual(decodeMaskPrices(mask, prices), {
      "0": "100",
      "7": "200",
      "9": "300",
    });
  });
});

describe("thinice oracle watch replay (YieldBlox Feb 22, 2026)", () => {
  it("fires JUMP at 00:15:22Z (5m28s lead), STALE_PRICE_PERSISTS at 00:20:27Z (no 2nd JUMP), and RECORD_CORRECTED at 00:25:24Z", () => {
    const { alerts, leadTimeToFirstBorrowSec, leadTimeLabel } = runOracleWatchReplayYieldBlox();
    const jumps = alerts.filter((a) => a.kind === "JUMP");
    assert.equal(jumps.length, 1, "expected exactly 1 JUMP");
    assert.equal(jumps[0].record.txHash, REFLECTOR_UPDATE_TX_0015);
    assert.equal(jumps[0].t, "2026-02-22T00:15:22Z");
    assert.equal(leadTimeToFirstBorrowSec, 328);
    assert.equal(leadTimeLabel, "5m28s");

    const stale = alerts.filter((a) => a.kind === "STALE_PRICE_PERSISTS");
    assert.equal(stale.length, 1);
    assert.equal(stale[0].record.txHash, REFLECTOR_UPDATE_TX_0020);
    assert.equal(stale[0].severity, "info");

    const corrected = alerts.filter((a) => a.kind === "RECORD_CORRECTED");
    assert.equal(corrected.length, 1);
    assert.equal(corrected[0].record.txHash, REFLECTOR_UPDATE_TX_0025);
  });

  it("enriches pool-aware replay alerts and redacts pool ID unless --full is set", () => {
    const redacted = runOracleWatchReplayYieldBlox({ poolHistorical: true, fullPoolId: false });
    const jumpRedacted = redacted.alerts.find((a) => a.kind === "JUMP");
    assert.ok(jumpRedacted?.pool);
    assert.equal(jumpRedacted.pool.poolId, "CCCCIQ...GYFS");
    assert.equal(jumpRedacted.pool.poolStatus, "on_ice");
    assert.equal(jumpRedacted.pool.exposureBasisUsd, 10842256);
    assert.equal(jumpRedacted.pool.runbook, DEFAULT_POOL_RUNBOOK);

    const full = runOracleWatchReplayYieldBlox({ poolHistorical: true, fullPoolId: true });
    const jumpFull = full.alerts.find((a) => a.kind === "JUMP");
    assert.equal(jumpFull?.pool?.poolId, YIELDBLOX_POOL_HISTORICAL_ON_ICE);
  });

  it("deduplicates alerts on (asset.index, record.ts) and detects liveness gaps > 15m", () => {
    const ev = new OracleWatchEvaluator();
    const asset = [{ code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", index: 13 }];
    const r1 = { tsSec: 1771719000, ledger: 1, createdAt: "2026-02-22T00:10:00Z", txHash: "a", prices: { "13": "100000000000000" } };
    const dup = ev.evaluateRecord(r1, asset, () => ({ trades: 1, usdVolume: 10, expectedPrice: 1 }));
    assert.equal(dup.length, 1); // THIN_BUCKET
    const dup2 = ev.evaluateRecord(r1, asset, () => ({ trades: 1, usdVolume: 10, expectedPrice: 1 }));
    assert.equal(dup2.length, 0); // deduped

    const gap = ev.evaluateRecord(
      { tsSec: 1771719000 + 1200, ledger: 2, createdAt: "2026-02-22T00:30:00Z", txHash: "b", prices: { "13": "100000000000000" } },
      asset,
      () => ({ trades: 1, usdVolume: 500, expectedPrice: 1 })
    );
    assert.ok(gap.some((a) => a.kind === "ORACLE_LIVENESS"));
  });

  it("fires DEVIATION on synthetic divergence (>2%) and marks UNEXPLAINED_CHANGE/THIN_BUCKET as info", () => {
    const ev = new OracleWatchEvaluator();
    const asset = [{ code: "XLM", issuer: null, index: 7 }];
    // Record says $1.05, expected public VWAP is $1.00 -> 5% divergence (>2%)
    const alerts1 = ev.evaluateRecord(
      { tsSec: 1771719000, ledger: 1, createdAt: "2026-02-22T00:10:00Z", txHash: "dev1", prices: { "7": "105000000000000" } },
      asset,
      () => ({ trades: 10, usdVolume: 5000, expectedPrice: 1.0 })
    );
    const dev = alerts1.find((a) => a.kind === "DEVIATION");
    assert.ok(dev, "expected DEVIATION alert");
    assert.equal(dev.severity, "warning");
    assert.equal(dev.deviationPct, 5);

    // Record changes to $1.06 with 0 public trades -> UNEXPLAINED_CHANGE (info)
    const alerts2 = ev.evaluateRecord(
      { tsSec: 1771719300, ledger: 2, createdAt: "2026-02-22T00:15:00Z", txHash: "dev2", prices: { "7": "106000000000000" } },
      asset,
      () => ({ trades: 0, usdVolume: 0, expectedPrice: null })
    );
    const unexp = alerts2.find((a) => a.kind === "UNEXPLAINED_CHANGE");
    assert.ok(unexp, "expected UNEXPLAINED_CHANGE");
    assert.equal(unexp.severity, "info");
    assert.equal(meetsMinSeverity("info", "warning"), false);
    assert.equal(meetsMinSeverity("warning", "warning"), true);
    assert.equal(meetsMinSeverity("critical", "warning"), true);
  });
});

describe("thinice oracle audit", () => {
  it("audits a pinned one-day slice of Dec 14, 2026 records and formats markdown with upper-bound note", () => {
    const fixture = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "fixtures/reflector_set_price_2026_12_14_19.json"), "utf8")
    );
    const day1 = fixture.records.slice(0, 288);
    assert.equal(day1.length, 288);
    const report = runOracleAuditFromRecords({
      records: day1,
      watched: [
        { code: "XLM", issuer: null, index: 7 },
        { code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", index: 13 },
      ],
      expectedByAssetAndBucket: () => null,
    });
    assert.equal(report.totalRecords, 288);
    assert.equal(report.assets[0].records, 288);
    assert.ok(report.note.includes("upper bounds"));
    const md = formatAuditMarkdown(report);
    assert.ok(md.includes("# Oracle Audit Report"));
    assert.ok(md.includes("XLM"));
    assert.ok(md.includes("USTRY"));
  });
});
