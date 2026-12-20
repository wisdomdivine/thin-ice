/**
 * Shared pure evaluation engine for `thinice oracle watch` and `thinice oracle audit`.
 * Zero network I/O; fully deterministic and unit-testable.
 */
export type OracleAlertKind =
  | "JUMP"
  | "DEVIATION"
  | "UNEXPLAINED_CHANGE"
  | "THIN_BUCKET"
  | "ORACLE_LIVENESS"
  | "RECORD_CORRECTED"
  | "STALE_PRICE_PERSISTS";

export type OracleAlertSeverity = "critical" | "warning" | "info";

export type WatchedOracleAsset = {
  code: string;
  issuer: string | null;
  index: number;
  cFactor?: number;
  deviationTolerancePct?: number;
};

export type PoolContext = {
  poolId: string;
  poolStatus: string;
  exposureBasisUsd: number;
  runbook: string;
};

export type OracleAlert = {
  t: string;
  kind: OracleAlertKind;
  severity: OracleAlertSeverity;
  asset: { code: string; issuer: string | null; index: number };
  record: { ts: number; price: number; ledger: number; txHash: string };
  previous: number | null;
  expected: number | null;
  deviationPct: number | null;
  bucket: { trades: number; usdVolume: number };
  evidence: string;
  pool?: {
    poolId: string;
    poolStatus: string;
    cFactor?: number;
    exposureBasisUsd: number;
    runbook: string;
  };
};

export type WatchThresholds = {
  jumpMultiple: number;
  deviationTolerancePct: number;
  thinBucketUsd: number;
  livenessGapSec: number;
};

export const DEFAULT_WATCH_THRESHOLDS: WatchThresholds = {
  jumpMultiple: 3,
  deviationTolerancePct: 2,
  thinBucketUsd: 100,
  livenessGapSec: 900, // 15 minutes
};

export const DEFAULT_POOL_RUNBOOK =
  "Pool admin: consider set_status(On_Ice); borrowing is disabled while On-Ice (Blend docs). Not tested by this tool.";

export type BucketInfo = {
  trades: number;
  usdVolume: number;
  expectedPrice: number | null;
};

export type WatchRecordInput = {
  tsSec: number;
  ledger: number;
  createdAt: string;
  txHash: string;
  prices: Record<string, string>;
};

export type AssetWatchState = {
  lastPrice14: string | null;
  lastPriceUsd: number | null;
  anomalousJumpActive: boolean;
  preJumpPriceUsd: number | null;
};

export class OracleWatchEvaluator {
  private readonly seenKeys = new Set<string>();
  private readonly assetStates = new Map<number, AssetWatchState>();
  private lastRecordTsSec: number | null = null;

  constructor(
    private readonly thresholds: WatchThresholds = DEFAULT_WATCH_THRESHOLDS,
    private readonly pool?: PoolContext
  ) {}

  private formatPool(cFactor?: number) {
    if (!this.pool) return undefined;
    return {
      poolId: this.pool.poolId,
      poolStatus: this.pool.poolStatus,
      ...(cFactor !== undefined ? { cFactor } : {}),
      exposureBasisUsd: this.pool.exposureBasisUsd,
      runbook: this.pool.runbook,
    };
  }

  evaluateRecord(
    rec: WatchRecordInput,
    watched: WatchedOracleAsset[],
    bucketByAssetAndStart: (asset: WatchedOracleAsset, bucketStartSec: number) => BucketInfo
  ): OracleAlert[] {
    const alerts: OracleAlert[] = [];
    const pool = this.pool;

    // Liveness gap check across consecutive set_price records
    if (this.lastRecordTsSec !== null && rec.tsSec - this.lastRecordTsSec > this.thresholds.livenessGapSec) {
      const gapSec = rec.tsSec - this.lastRecordTsSec;
      const first = watched[0];
      if (first) {
        const key = `liveness:${rec.tsSec}`;
        if (!this.seenKeys.has(key)) {
          this.seenKeys.add(key);
          alerts.push({
            t: rec.createdAt || new Date(rec.tsSec * 1000).toISOString(),
            kind: "ORACLE_LIVENESS",
            severity: "warning",
            asset: { code: first.code, issuer: first.issuer, index: first.index },
            record: { ts: rec.tsSec, price: 0, ledger: rec.ledger, txHash: rec.txHash },
            previous: null,
            expected: null,
            deviationPct: null,
            bucket: { trades: 0, usdVolume: 0 },
            evidence: `No set_price update for ${gapSec}s (>${this.thresholds.livenessGapSec}s threshold)`,
            ...(pool ? { pool: this.formatPool(first.cFactor) } : {}),
          });
        }
      }
    }
    if (this.lastRecordTsSec === null || rec.tsSec > this.lastRecordTsSec) {
      this.lastRecordTsSec = rec.tsSec;
    }

    const bucketStartSec = rec.tsSec - 300;
    for (const asset of watched) {
      const dedupeKey = `${asset.index}:${rec.tsSec}`;
      if (this.seenKeys.has(dedupeKey)) continue;
      this.seenKeys.add(dedupeKey);

      const rawPrice = rec.prices[String(asset.index)];
      if (!rawPrice || rawPrice === "0") continue;
      const priceUsd = Number(rawPrice) / 1e14;
      const prevState = this.assetStates.get(asset.index) ?? {
        lastPrice14: null,
        lastPriceUsd: null,
        anomalousJumpActive: false,
        preJumpPriceUsd: null,
      };
      const prevUsd = prevState.lastPriceUsd;
      const b = bucketByAssetAndStart(asset, bucketStartSec);
      const expected = b.expectedPrice;
      const deviationPct =
        expected !== null && expected > 0
          ? Number((((Math.abs(priceUsd - expected) / expected) * 100)).toFixed(4))
          : null;
      const tolPct = asset.deviationTolerancePct ?? this.thresholds.deviationTolerancePct;
      const base = {
        t: rec.createdAt || new Date(rec.tsSec * 1000).toISOString(),
        asset: { code: asset.code, issuer: asset.issuer, index: asset.index },
        record: { ts: rec.tsSec, price: priceUsd, ledger: rec.ledger, txHash: rec.txHash },
        previous: prevUsd,
        expected,
        deviationPct,
        bucket: { trades: b.trades, usdVolume: Number(b.usdVolume.toFixed(6)) },
        ...(pool ? { pool: this.formatPool(asset.cFactor) } : {}),
      };

      const changed = prevState.lastPrice14 !== null && prevState.lastPrice14 !== rawPrice;
      const ratio = prevUsd !== null && prevUsd > 0 ? priceUsd / prevUsd : 1;
      const isJumpRatio =
        prevUsd !== null &&
        prevUsd > 0 &&
        (ratio >= this.thresholds.jumpMultiple || ratio <= 1 / this.thresholds.jumpMultiple);

      if (prevState.anomalousJumpActive && !changed) {
        // Anomalous price repeated unchanged -> STALE_PRICE_PERSISTS (do NOT emit second JUMP)
        alerts.push({
          ...base,
          kind: "STALE_PRICE_PERSISTS",
          severity: "info",
          evidence: `Anomalous price $${priceUsd.toFixed(6)} repeated unchanged (carry-forward)`,
        });
      } else if (prevState.anomalousJumpActive && changed) {
        const pre = prevState.preJumpPriceUsd;
        const backNearPre =
          pre !== null && pre > 0 && priceUsd / pre < this.thresholds.jumpMultiple && pre / priceUsd < this.thresholds.jumpMultiple;
        if (backNearPre || isJumpRatio) {
          alerts.push({
            ...base,
            kind: "RECORD_CORRECTED",
            severity: "info",
            evidence: `Anomalous price $${prevUsd?.toFixed(6)} reversed to $${priceUsd.toFixed(6)}`,
          });
          prevState.anomalousJumpActive = false;
          prevState.preJumpPriceUsd = null;
        }
      } else if (isJumpRatio) {
        alerts.push({
          ...base,
          kind: "JUMP",
          severity: "critical",
          evidence: `Record price $${priceUsd.toFixed(6)} is ${ratio.toFixed(2)}x previous $${prevUsd?.toFixed(6)} (threshold >=${this.thresholds.jumpMultiple}x or <=${(1 / this.thresholds.jumpMultiple).toFixed(2)}x)`,
        });
        prevState.anomalousJumpActive = true;
        prevState.preJumpPriceUsd = prevUsd;
      }

      if (deviationPct !== null && deviationPct > tolPct) {
        alerts.push({
          ...base,
          kind: "DEVIATION",
          severity: "warning",
          evidence: `Record $${priceUsd.toFixed(6)} differs from SDEX/Classic VWAP $${expected?.toFixed(6)} by ${deviationPct.toFixed(4)}% (>${tolPct}%; AMM volume not modeled live)`,
        });
      }

      if (changed && b.trades === 0) {
        alerts.push({
          ...base,
          kind: "UNEXPLAINED_CHANGE",
          severity: "info",
          evidence: `Record changed $${prevUsd?.toFixed(6)} -> $${priceUsd.toFixed(6)} with 0 public SDEX/Classic trades in bucket`,
        });
      }

      if (b.trades > 0 && b.usdVolume < this.thresholds.thinBucketUsd) {
        alerts.push({
          ...base,
          kind: "THIN_BUCKET",
          severity: "info",
          evidence: `Bucket USD volume $${b.usdVolume.toFixed(2)} below $${this.thresholds.thinBucketUsd} floor`,
        });
      }

      prevState.lastPrice14 = rawPrice;
      prevState.lastPriceUsd = priceUsd;
      this.assetStates.set(asset.index, prevState);
    }

    return alerts;
  }
}

export function redactPoolId(id: string, full: boolean): string {
  if (full) return id;
  return `${id.slice(0, 6)}...${id.slice(-4)}`;
}

const SEVERITY_RANK: Record<OracleAlertSeverity, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

export function meetsMinSeverity(
  severity: OracleAlertSeverity,
  minSeverity: OracleAlertSeverity = "warning"
): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[minSeverity];
}
