/**
 * Shared contract for Thin Ice (frozen before building packages).
 * Matches Section 8 of the Thin Ice Build Brief.
 */

export type Bucket = {
  t0: number;
  t1: number;
  baseVolume: string;
  quoteVolume: string;
  usdVolume: number;
  trades: number;
};

export type AssetOracleStats = {
  asset: string;
  oracle: string;
  resolution: number;
  pctEmptyBuckets: number;
  printToMove: { k2: number; k10: number; k100: number }; // p50 USD
  windowStart: number;
  windowEnd: number;
};

export type ReserveRisk = {
  asset: string;
  cFactor: number;
  lFactor: number;
  oracleSource: string;
  maxAge?: number;
  maxDev?: number;
  maxDrainUsd: number;
  exploitability: number;
  grade: "A" | "B" | "C" | "D" | "F" | "NOT_ASSESSED";
  reason?: string;
};

export type PoolRisk = {
  pool: string;
  status: "active" | "on_ice" | "frozen";
  reserves: ReserveRisk[];
  worst: string;
};

export type TimelineEvent = {
  t: string;
  kind: "EXTREME_OFFER" | "WASH_PRINT" | "PREDICTED_RECORD_JUMP" | "ON_CHAIN_RECORD" | "BORROW";
  visibility: "public_trades" | "on_chain";
  txHash?: string;
  detail: string;
  secondsBeforeFirstBorrow?: number;
};

export type ReplayResult = {
  predictedPrice: string;
  onchainPrice: string;
  errorPct: number;
  daily: {
    date: string;
    usdVolume: number;
    p50Print10x: number;
    pctBucketsUnder1k: number;
  }[];
  timeline: TimelineEvent[];
};
