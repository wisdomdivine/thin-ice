import type {
  AssetOracleStats,
  Bucket,
  ReplayResult,
  ReserveRisk,
  TimelineEvent,
} from "../../../contracts/types.js";

export const TARGET_DECIMALS = 14;
export const REFLECTOR_RESOLUTION_SEC = 300;
/**
 * Minimum per-side trade volume (100 stroops = 0.0000100) required by Reflector.
 * Source: reflector-stellar-connector/src/asset-volumes-accumulator.js:3,26-27
 */
export const MIN_VOLUME_STROOPS = 100n;
export const REFLECTOR_DEX_MAINNET = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
/** Historical, on-ice YieldBlox V2 pool (public in Blend deployments and Feb 2026 incident reports). */
export const YIELDBLOX_POOL_HISTORICAL_ON_ICE = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
export const YIELDBLOX_ORACLE_AGG = "CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR";

// Golden incident constants (see docs/method.md for provenance labeling)
export const ATTACK_OFFER_TX = "09e1a9d1197c9bf0af4e87da328c4f2d5eb49b487630aa61991fb5c1c4637cdb";
export const FIRST_BORROW_TX = "01c2ba7553c2e22d64adca8849a30f296c76fcd91f49a2eca383113d7d307b8b";
export const SECOND_BORROW_TX = "ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff";
export const XLM_BORROW_TX = "3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657";
export const FIRST_BORROW_TIME = "2026-02-22T00:20:50Z";
export const REFLECTOR_UPDATE_TX_0015 = "56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51";
export const REFLECTOR_UPDATE_TX_0020 = "a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3";
export const REFLECTOR_UPDATE_TX_0025 = "1a94a8a3f03bdff595caef764404d3d2b6a1e05c1bd276a82d9d6122eedf37ca";
export const ONCHAIN_PRICE_14 = "10673728301028137";
export const ONCHAIN_PRICE_USD = 106.73728301028137;

export type RawTrade = {
  ledger_close_time: string;
  base_amount: string;
  counter_amount: string;
  base_account?: string;
  counter_account?: string;
  base_liquidity_pool_id?: string;
  counter_liquidity_pool_id?: string;
  trade_type: string;
  base_offer_id?: string;
};

/**
 * Exact BigInt replica of reflector-network/reflector-stellar-connector src/utils.js:24-35.
 */
export function getVWAP(
  volume: bigint,
  quoteVolume: bigint,
  decimals: number = TARGET_DECIMALS
): bigint {
  const scaledTotalVolume = volume * 10n ** BigInt(decimals);
  if (quoteVolume === 0n || scaledTotalVolume === 0n) {
    return 0n;
  }
  return scaledTotalVolume / quoteVolume;
}

/**
 * Convert a Horizon decimal string (up to 7 decimal places) into stroops (BigInt).
 */
export function toStroops(amount: string): bigint {
  const [intPart, fracPart = ""] = amount.split(".");
  return BigInt(intPart) * 10_000_000n + BigInt(fracPart.padEnd(7, "0").slice(0, 7));
}

/**
 * Floor a unix timestamp in seconds to the start of its Reflector 300s period.
 * Matches reflector-contract/oracle/src/timestamps.rs:8-14.
 */
export function floorToBucket(unixSec: number, resolutionSec: number = REFLECTOR_RESOLUTION_SEC): number {
  return Math.floor(unixSec / resolutionSec) * resolutionSec;
}

/**
 * Map a trade bucket [t0, t0 + resolutionSec) to the Reflector `set_price` record timestamp.
 * Per reflector-node src/domain/prices/price-manager.js:184-201, getConcensusData sums minutes
 * in (timestamp - timeframe, timestamp], so a record stamped at `timestamp` carries the preceding
 * bucket ending at `timestamp` (e.g. [00:10:00Z, 00:15:00Z) -> 00:15:00Z / 1771719300).
 */
export function bucketToRecordTimestamp(t0: number, resolutionSec: number = REFLECTOR_RESOLUTION_SEC): number {
  return t0 + resolutionSec;
}

/**
 * Probability that a manipulated price record persists for at least `periods` consecutive
 * oracle records given an empty-bucket rate `emptyBucketRate` in [0, 1] and carry-forward on empty ticks:
 *   P(survives >= N records) = emptyBucketRate^(N - 1)
 * For N = 1 (the record itself), probability is 1. For N = 2 (persists through 1 empty period), it equals emptyBucketRate.
 */
export function persistenceProbability(emptyBucketRate: number, consecutivePeriods: number = 2): number {
  if (consecutivePeriods <= 1) return 1;
  const p = Math.min(1, Math.max(0, emptyBucketRate));
  return Math.pow(p, consecutivePeriods - 1);
}

/**
 * Group Horizon trades into 300s buckets stamped by period start t0 (reflector-stellar-connector src/index.js:208).
 */
export function bucketizeTrades(trades: RawTrade[], resolutionSec: number = REFLECTOR_RESOLUTION_SEC): Bucket[] {
  const map = new Map<number, { base: bigint; quote: bigint; usd: number; count: number }>();
  for (const t of trades) {
    const base = toStroops(t.base_amount);
    const quote = toStroops(t.counter_amount);
    if (base < MIN_VOLUME_STROOPS || quote < MIN_VOLUME_STROOPS) continue;
    const tsSec = Math.floor(Date.parse(t.ledger_close_time) / 1000);
    const t0 = floorToBucket(tsSec, resolutionSec);
    const prev = map.get(t0) ?? { base: 0n, quote: 0n, usd: 0, count: 0 };
    prev.base += base;
    prev.quote += quote;
    prev.usd += Number(t.counter_amount);
    prev.count += 1;
    map.set(t0, prev);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t0, v]) => ({
      t0,
      t1: t0 + resolutionSec,
      baseVolume: v.base.toString(),
      quoteVolume: v.quote.toString(),
      usdVolume: v.usd,
      trades: v.count,
    }));
}

/**
 * Minimum wash-print notional (USD) needed to move a 300s VWAP bucket with existing USD volume Q
 * by multiplier k (assuming extreme print price m >> k). When Q === 0, any non-zero print sets the price.
 */
export function printToMove(bucketUsdVolume: number, k: number): number {
  if (bucketUsdVolume <= 0 || k <= 1) return 0;
  return bucketUsdVolume * (k - 1);
}

export function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.floor(sortedValues.length * p));
  return sortedValues[idx];
}

/**
 * Heuristic grading bands from Section 6 of the Build Brief.
 * Grades are a heuristic; replay prices and printToMove USD figures are the facts.
 */
export function gradeExploitability(exploitability: number): "A" | "B" | "C" | "D" | "F" {
  if (exploitability < 1) return "A";
  if (exploitability < 10) return "B";
  if (exploitability < 100) return "C";
  if (exploitability < 1000) return "D";
  return "F";
}

export function computeExploitability(maxDrainUsd: number, p50Print10x: number): number {
  return maxDrainUsd / Math.max(p50Print10x, 1);
}

/**
 * Alert rules (calibrated against 7-day XLM/USDC, EURC/USDC, PYUSD/USDC audit - 5,627 buckets).
 * - EXTREME_OFFER: ask price >= minMultiple (default 10x) * referencePrice.
 *   Tuned up from 5x because healthy EURC/USDC had 8/164 resting asks >= 5x.
 * - WASH_PRINT: trade high >= minMultiple (default 3x) * referencePrice AND notional <= maxUsd (default $100).
 *   0/5,627 false positives on 7d healthy/control pairs; catches the Feb 22 $5.35 (101x) print.
 * - ORACLE_RECORD_JUMP: bucket VWAP >= minMultiple (default 3x) or <= 1/minMultiple of referencePrice.
 *   0/5,627 false positives on 7d healthy/control pairs; catches the Feb 22 101x jump.
 */
export function detectExtremeOffer(
  offerPrice: number,
  referencePrice: number,
  minMultiple: number = 10
): boolean {
  if (referencePrice <= 0 || offerPrice <= 0) return false;
  return offerPrice >= referencePrice * minMultiple;
}

export function detectWashPrint(
  tradePrice: number,
  notionalUsd: number,
  referencePrice: number,
  minMultiple: number = 3,
  maxNotionalUsd: number = 100
): boolean {
  if (referencePrice <= 0 || tradePrice <= 0 || notionalUsd <= 0) return false;
  return tradePrice >= referencePrice * minMultiple && notionalUsd <= maxNotionalUsd;
}

export function detectOracleJump(
  bucketVwap: number,
  referencePrice: number,
  minMultiple: number = 3
): boolean {
  if (referencePrice <= 0 || bucketVwap <= 0) return false;
  return bucketVwap >= referencePrice * minMultiple || bucketVwap <= referencePrice / minMultiple;
}

export function summarizeAssetBuckets(
  asset: string,
  oracle: string,
  bucketUsdVolumes: number[],
  windowStart: number,
  windowEnd: number,
  resolution: number = REFLECTOR_RESOLUTION_SEC
): AssetOracleStats {
  const totalSlots = Math.max(1, Math.round((windowEnd - windowStart) / resolution));
  const nonEmpty = bucketUsdVolumes.filter((v) => v > 0).sort((a, b) => a - b);
  const emptyCount = Math.max(0, totalSlots - nonEmpty.length);
  const p50 = percentile(nonEmpty, 0.5);
  return {
    asset,
    oracle,
    resolution,
    pctEmptyBuckets: (emptyCount / totalSlots) * 100,
    printToMove: {
      k2: printToMove(p50, 2),
      k10: printToMove(p50, 10),
      k100: printToMove(p50, 100),
    },
    windowStart,
    windowEnd,
  };
}

/**
 * Deterministic YieldBlox replay from pinned offline fixtures.
 */
export function replayYieldBlox(
  trades: RawTrade[],
  dailyFixtures: { label: string; totalVolUsd: number; p50Vol: number; pctBucketsUnder1kFor10x: number }[]
): ReplayResult {
  const preBorrowTrades = trades.filter((t) => t.ledger_close_time < FIRST_BORROW_TIME);
  const buckets = bucketizeTrades(preBorrowTrades, REFLECTOR_RESOLUTION_SEC);
  const attackBucketT0 = Math.floor(Date.parse("2026-02-22T00:10:00Z") / 1000);
  const attackBucket = buckets.find((b) => b.t0 === attackBucketT0);
  if (!attackBucket) {
    throw new Error(`Missing golden attack bucket t0=${attackBucketT0} in trades fixture`);
  }

  // Note: Reflector getVWAP(quoteVolume, baseVolume, 14) gives USDC per 1 USTRY scaled by 10^14
  const vwap14 = getVWAP(BigInt(attackBucket.quoteVolume), BigInt(attackBucket.baseVolume), TARGET_DECIMALS);
  const predictedUsd = Number(vwap14) / 1e14;
  const errorPct = vwap14.toString() === ONCHAIN_PRICE_14 ? 0 : ((predictedUsd - ONCHAIN_PRICE_USD) / ONCHAIN_PRICE_USD) * 100;

  const firstBorrowSec = Math.floor(Date.parse(FIRST_BORROW_TIME) / 1000);
  const deltaSec = (iso: string) => firstBorrowSec - Math.floor(Date.parse(iso) / 1000);

  const timeline: TimelineEvent[] = [
    {
      t: "2026-02-21T23:38:51Z",
      kind: "EXTREME_OFFER",
      visibility: "public_trades",
      txHash: ATTACK_OFFER_TX,
      detail: "Sell offer 1.2185312 USTRY at 106.7372828 USDC/USTRY (account listed by BlockSec as attacker-controlled: GCNF5GNR...)",
      secondsBeforeFirstBorrow: deltaSec("2026-02-21T23:38:51Z"),
    },
    {
      t: "2026-02-22T00:10:21Z",
      kind: "WASH_PRINT",
      visibility: "public_trades",
      detail: "Partial fill 0.0501003 USTRY for 5.3475699 USDC at 106.7372830 (GCNF5GNR... -> GDHRCQNC..., both on BlockSec list)",
      secondsBeforeFirstBorrow: deltaSec("2026-02-22T00:10:21Z"),
    },
    {
      t: "2026-02-22T00:15:00Z",
      kind: "PREDICTED_RECORD_JUMP",
      visibility: "public_trades",
      detail: `Bucket [00:10, 00:15) -> record ts 1771719300 (00:15:00Z) predicted VWAP $${predictedUsd.toFixed(6)} (~101x normal ~$1.0574)`,
      secondsBeforeFirstBorrow: deltaSec("2026-02-22T00:15:00Z"),
    },
    {
      t: "2026-02-22T00:15:22Z",
      kind: "ON_CHAIN_RECORD",
      visibility: "on_chain",
      txHash: REFLECTOR_UPDATE_TX_0015,
      detail: "Reflector admin set_price(1771719300000): USTRY[13] = 10673728301028137 ($106.7372830) - ledger 61340315",
      secondsBeforeFirstBorrow: deltaSec("2026-02-22T00:15:22Z"),
    },
    {
      t: "2026-02-22T00:20:27Z",
      kind: "ON_CHAIN_RECORD",
      visibility: "on_chain",
      txHash: REFLECTOR_UPDATE_TX_0020,
      detail: "Reflector admin set_price(1771719600000): USTRY[13] = 10673728301028137 ($106.7372830) - ledger 61340367",
      secondsBeforeFirstBorrow: deltaSec("2026-02-22T00:20:27Z"),
    },
    {
      t: FIRST_BORROW_TIME,
      kind: "BORROW",
      visibility: "on_chain",
      txHash: FIRST_BORROW_TX,
      detail: "GBO7VUL2... borrowed 14,000.0000 USDC from YieldBlox pool",
      secondsBeforeFirstBorrow: 0,
    },
    {
      t: "2026-02-22T00:22:09Z",
      kind: "BORROW",
      visibility: "on_chain",
      txHash: SECOND_BORROW_TX,
      detail: "GBO7VUL2... borrowed 1,000,196.7041 USDC from YieldBlox pool",
    },
    {
      t: "2026-02-22T00:24:27Z",
      kind: "BORROW",
      visibility: "on_chain",
      txHash: XLM_BORROW_TX,
      detail: "GBO7VUL2... borrowed 61,249,278.3065 XLM from YieldBlox pool (~$9.83M at $0.16046 XLM/USDC)",
    },
    {
      t: "2026-02-22T00:25:24Z",
      kind: "ON_CHAIN_RECORD",
      visibility: "on_chain",
      txHash: REFLECTOR_UPDATE_TX_0025,
      detail: "Correction record set_price(1771719900000): USTRY[13] = 106129555648952 ($1.0612956) - ledger 61340418",
    },
  ];

  const daily = dailyFixtures.map((d) => ({
    date: d.label,
    usdVolume: Number(d.totalVolUsd.toFixed(2)),
    p50Print10x: Number(printToMove(d.p50Vol, 10).toFixed(4)),
    pctBucketsUnder1k: Number(d.pctBucketsUnder1kFor10x.toFixed(1)),
  }));

  return {
    predictedPrice: vwap14.toString(),
    onchainPrice: ONCHAIN_PRICE_14,
    errorPct,
    daily,
    timeline,
  };
}

export * from "./oracleWatch.js";
