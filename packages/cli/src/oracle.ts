import fs from "node:fs";
import path from "node:path";
import {
  decodeSetPriceOperation,
  loadOracleAssets,
  REFLECTOR_DEX_ADMIN,
  REFLECTOR_DEX_ORACLE,
  type DecodedSetPriceRecord,
  type OracleAssetEntry,
} from "../../data/src/oracle.js";
import {
  bucketizeTrades,
  DEFAULT_POOL_RUNBOOK,
  DEFAULT_WATCH_THRESHOLDS,
  FIRST_BORROW_TIME,
  getVWAP,
  meetsMinSeverity,
  MIN_VOLUME_STROOPS,
  OracleWatchEvaluator,
  percentile,
  redactPoolId,
  REFLECTOR_RESOLUTION_SEC,
  TARGET_DECIMALS,
  YIELDBLOX_POOL_HISTORICAL_ON_ICE,
  type BucketInfo,
  type OracleAlert,
  type OracleAlertSeverity,
  type PoolContext,
  type RawTrade,
  type WatchedOracleAsset,
} from "../../engine/src/index.js";
import { scanBlendPool } from "../../blend/src/index.js";
import { HORIZON_MAINNET, USDC_ISSUER } from "./watch.js";

const USTRY_ISSUER = "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC";
const HIST_EXPOSURE_USD = 10_842_256;

export type FetchJsonFn = (url: string) => Promise<any>;
export type SleepFn = (ms: number) => Promise<void>;

export type StoredCursor = {
  cursor: string;
  updatedAt: string;
  lastLedger: number | null;
  recordsSeen: number;
};

export type HeartbeatEntry = {
  t: string;
  event?: "START";
  cursor?: string | null;
  cursorAgeSec?: number | null;
  lastLedger: number | null;
  recordsSeen: number;
  error?: string;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((z) => setTimeout(z, ms));
}

export async function fetchJsonRetry(
  url: string,
  opts?: { retries?: number; baseBackoffMs?: number; fetchImpl?: typeof fetch; sleep?: SleepFn }
): Promise<any> {
  const retries = opts?.retries ?? 4;
  const baseBackoffMs = opts?.baseBackoffMs ?? 500;
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const sleep = opts?.sleep ?? defaultSleep;
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetchImpl(url);
      if (r.status === 429 || r.status >= 500) {
        lastErr = new Error(`HTTP ${r.status} for ${url}`);
        await sleep(baseBackoffMs * Math.pow(2, i));
        continue;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return await r.json();
    } catch (err) {
      lastErr = err;
      await sleep(baseBackoffMs * Math.pow(2, i));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function readStoredCursor(cursorPath: string): StoredCursor | null {
  if (!fs.existsSync(cursorPath)) return null;
  const raw = fs.readFileSync(cursorPath, "utf8").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCursor>;
    if (typeof parsed.cursor === "string" && parsed.cursor.length > 0) {
      return {
        cursor: parsed.cursor,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
        lastLedger: typeof parsed.lastLedger === "number" ? parsed.lastLedger : null,
        recordsSeen: typeof parsed.recordsSeen === "number" ? parsed.recordsSeen : 0,
      };
    }
  } catch {
    // Support plain paging_token text file fallback
  }
  return { cursor: raw, updatedAt: "", lastLedger: null, recordsSeen: 0 };
}

export function writeStoredCursor(cursorPath: string, data: StoredCursor): void {
  fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
  const tmp = `${cursorPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data) + "\n", "utf8");
  fs.renameSync(tmp, cursorPath);
}

export function appendHeartbeat(heartbeatPath: string, entry: HeartbeatEntry): void {
  fs.mkdirSync(path.dirname(heartbeatPath), { recursive: true });
  fs.appendFileSync(heartbeatPath, JSON.stringify(entry) + "\n", "utf8");
}

function buildBucketMap(trades: RawTrade[]): Map<number, BucketInfo> {
  const buckets = bucketizeTrades(trades, REFLECTOR_RESOLUTION_SEC);
  const map = new Map<number, BucketInfo>();
  for (const b of buckets) {
    const vwap14 = getVWAP(BigInt(b.quoteVolume), BigInt(b.baseVolume), TARGET_DECIMALS);
    map.set(b.t0, {
      trades: b.trades,
      usdVolume: b.usdVolume,
      expectedPrice: vwap14 > 0n ? Number(vwap14) / 1e14 : null,
    });
  }
  return map;
}

export function formatLeadSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m${s}s`;
}

/**
 * Deterministic YieldBlox replay over pinned Feb 2026 fixtures.
 * Returns all alerts generated across the 2026-02-22 00:00Z..00:35Z incident window
 * (or the full week when `fullWeek = true`).
 */
export function runOracleWatchReplayYieldBlox(opts?: {
  poolHistorical?: boolean;
  fullPoolId?: boolean;
  fullWeek?: boolean;
  thresholds?: Partial<typeof DEFAULT_WATCH_THRESHOLDS>;
}): { alerts: OracleAlert[]; leadTimeToFirstBorrowSec: number | null; leadTimeLabel: string | null } {
  const week = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "fixtures/reflector_week_2026_02_15.json"), "utf8")
  ) as {
    records: { setPriceTsSec: number; ledger: number; ledgerCloseTime: string; txHash: string; ustryPrice14: string }[];
  };
  const trades = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "fixtures/ustry_trades_week.json"), "utf8")
  ) as RawTrade[];

  const bucketMap = buildBucketMap(trades);
  const watched: WatchedOracleAsset[] = [
    {
      code: "USTRY",
      issuer: USTRY_ISSUER,
      index: 13,
      ...(opts?.poolHistorical ? { cFactor: 0 } : {}),
    },
  ];
  const poolCtx: PoolContext | undefined = opts?.poolHistorical
    ? {
        poolId: redactPoolId(YIELDBLOX_POOL_HISTORICAL_ON_ICE, Boolean(opts.fullPoolId)),
        poolStatus: "on_ice",
        exposureBasisUsd: HIST_EXPOSURE_USD,
        runbook: DEFAULT_POOL_RUNBOOK,
      }
    : undefined;

  const thresholds = { ...DEFAULT_WATCH_THRESHOLDS, ...(opts?.thresholds ?? {}) };
  const evaluator = new OracleWatchEvaluator(thresholds, poolCtx);
  const startSec = opts?.fullWeek ? 0 : Math.floor(Date.parse("2026-02-22T00:00:00Z") / 1000);
  const endSec = opts?.fullWeek ? Infinity : Math.floor(Date.parse("2026-02-22T00:35:00Z") / 1000);

  const alerts: OracleAlert[] = [];
  for (const r of week.records) {
    if (r.setPriceTsSec < startSec || r.setPriceTsSec > endSec) continue;
    const found = evaluator.evaluateRecord(
      {
        tsSec: r.setPriceTsSec,
        ledger: r.ledger,
        createdAt: r.ledgerCloseTime,
        txHash: r.txHash,
        prices: { "13": r.ustryPrice14 },
      },
      watched,
      (_a, t0) => bucketMap.get(t0) ?? { trades: 0, usdVolume: 0, expectedPrice: null }
    );
    alerts.push(...found);
  }

  const jump = alerts.find((a) => a.kind === "JUMP");
  const firstBorrowSec = Math.floor(Date.parse(FIRST_BORROW_TIME) / 1000);
  const leadSec = jump ? firstBorrowSec - Math.floor(Date.parse(jump.t) / 1000) : null;
  return {
    alerts,
    leadTimeToFirstBorrowSec: leadSec,
    leadTimeLabel: leadSec !== null ? formatLeadSeconds(leadSec) : null,
  };
}

async function emitAlert(alert: OracleAlert, logPath?: string, webhookUrl?: string): Promise<void> {
  const line = JSON.stringify(alert);
  process.stdout.write(line + "\n");
  if (logPath) {
    fs.mkdirSync(path.dirname(path.resolve(logPath)), { recursive: true });
    fs.appendFileSync(path.resolve(logPath), line + "\n");
  }
  if (webhookUrl) {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: line,
    }).catch((err) => {
      process.stderr.write(`webhook error: ${err instanceof Error ? err.message : String(err)}\n`);
    });
  }
}

async function fetchBucketTradesForAsset(
  asset: WatchedOracleAsset,
  bucketStartSec: number
): Promise<BucketInfo> {
  if (asset.code === "USDC" && asset.issuer === USDC_ISSUER) {
    return { trades: 0, usdVolume: 0, expectedPrice: 1 };
  }
  const bType = asset.code === "XLM" && !asset.issuer ? "native" : asset.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  const baseParams =
    bType === "native"
      ? "base_asset_type=native"
      : `base_asset_type=${bType}&base_asset_code=${encodeURIComponent(asset.code)}&base_asset_issuer=${encodeURIComponent(asset.issuer ?? "")}`;
  const startMs = bucketStartSec * 1000;
  const endMs = (bucketStartSec + 300) * 1000;
  const url = `${HORIZON_MAINNET}/trade_aggregations?start_time=${startMs}&end_time=${endMs}&resolution=300000&limit=1&${baseParams}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}`;
  const j = await fetchJsonRetry(url);
  const rec = j._embedded?.records?.[0];
  if (!rec) return { trades: 0, usdVolume: 0, expectedPrice: null };
  const usdVolume = Number(rec.counter_volume);
  const trades = Number(rec.trade_count);
  const expectedPrice = Number(rec.avg) > 0 ? Number(rec.avg) : null;
  if (usdVolume * 1e7 < Number(MIN_VOLUME_STROOPS)) return { trades: 0, usdVolume: 0, expectedPrice: null };
  return { trades, usdVolume, expectedPrice };
}

export type OracleWatchPollerDeps = {
  watched: WatchedOracleAsset[];
  evaluator?: OracleWatchEvaluator;
  minSeverity?: OracleAlertSeverity;
  cursorPath: string;
  heartbeatPath: string;
  fetchJson: FetchJsonFn;
  decodeOp?: (op: any) => DecodedSetPriceRecord | null;
  fetchBucket?: (asset: WatchedOracleAsset, bucketStartSec: number) => Promise<BucketInfo>;
  emit?: (alert: OracleAlert) => Promise<void> | void;
  now?: () => number;
};

export function createOracleWatchPoller(deps: OracleWatchPollerDeps): {
  recordStart: () => HeartbeatEntry;
  pollOnce: () => Promise<{ opsProcessed: number; recordsSeen: number; lastLedger: number | null; cursor: string | null }>;
  getState: () => { cursor: string | null; lastLedger: number | null; recordsSeen: number };
} {
  const evaluator = deps.evaluator ?? new OracleWatchEvaluator();
  const minSev = deps.minSeverity ?? "warning";
  const decodeOp = deps.decodeOp ?? decodeSetPriceOperation;
  const fetchBucket = deps.fetchBucket ?? (async () => ({ trades: 0, usdVolume: 0, expectedPrice: null }));
  const emit = deps.emit ?? (() => {});
  const now = deps.now ?? (() => Date.now());

  const stored = readStoredCursor(deps.cursorPath);
  let cursor: string | null = stored?.cursor ?? null;
  let cursorUpdatedAt = stored?.updatedAt ?? "";
  let lastLedger: number | null = stored?.lastLedger ?? null;
  let recordsSeen = stored?.recordsSeen ?? 0;

  const recordStart = (): HeartbeatEntry => {
    const nowMs = now();
    const updatedMs = cursorUpdatedAt ? Date.parse(cursorUpdatedAt) : NaN;
    const cursorAgeSec = Number.isFinite(updatedMs) ? Math.max(0, Math.round((nowMs - updatedMs) / 1000)) : null;
    const entry: HeartbeatEntry = {
      t: new Date(nowMs).toISOString(),
      event: "START",
      cursor,
      cursorAgeSec,
      lastLedger,
      recordsSeen,
    };
    appendHeartbeat(deps.heartbeatPath, entry);
    return entry;
  };

  const pollOnce = async () => {
    let opsProcessed = 0;
    const hadCursor = cursor !== null;

    if (!hadCursor) {
      const url = `${HORIZON_MAINNET}/accounts/${REFLECTOR_DEX_ADMIN}/operations?limit=10&order=desc&include_failed=false`;
      const j = await deps.fetchJson(url);
      const rawRecs: any[] = j._embedded?.records ?? [];
      const ordered = [...rawRecs].reverse();
      for (const op of ordered) {
        opsProcessed++;
        cursor = op.paging_token;
        const decoded = decodeOp(op);
        if (!decoded) continue;
        recordsSeen++;
        lastLedger = decoded.ledger;
        const bucketMap = new Map<number, BucketInfo>();
        const startSec = decoded.tsSec - 300;
        for (const a of deps.watched) {
          const b = await fetchBucket(a, startSec).catch(() => ({ trades: 0, usdVolume: 0, expectedPrice: null }));
          bucketMap.set(a.index, b);
        }
        const alerts = evaluator.evaluateRecord(
          decoded,
          deps.watched,
          (a) => bucketMap.get(a.index) ?? { trades: 0, usdVolume: 0, expectedPrice: null }
        );
        for (const alert of alerts) {
          if (!meetsMinSeverity(alert.severity, minSev)) continue;
          await emit(alert);
        }
      }
    } else {
      // Paginate forward from stored cursor so downtime catch-up misses zero records
      for (let page = 0; page < 20; page++) {
        const url = `${HORIZON_MAINNET}/accounts/${REFLECTOR_DEX_ADMIN}/operations?cursor=${encodeURIComponent(cursor!)}&limit=50&order=asc&include_failed=false`;
        const j = await deps.fetchJson(url);
        const rawRecs: any[] = j._embedded?.records ?? [];
        if (rawRecs.length === 0) break;
        for (const op of rawRecs) {
          opsProcessed++;
          cursor = op.paging_token;
          const decoded = decodeOp(op);
          if (!decoded) continue;
          recordsSeen++;
          lastLedger = decoded.ledger;
          const bucketMap = new Map<number, BucketInfo>();
          const startSec = decoded.tsSec - 300;
          for (const a of deps.watched) {
            const b = await fetchBucket(a, startSec).catch(() => ({ trades: 0, usdVolume: 0, expectedPrice: null }));
            bucketMap.set(a.index, b);
          }
          const alerts = evaluator.evaluateRecord(
            decoded,
            deps.watched,
            (a) => bucketMap.get(a.index) ?? { trades: 0, usdVolume: 0, expectedPrice: null }
          );
          for (const alert of alerts) {
            if (!meetsMinSeverity(alert.severity, minSev)) continue;
            await emit(alert);
          }
        }
        if (rawRecs.length < 50) break;
      }
    }

    const nowIso = new Date(now()).toISOString();
    if (cursor !== null) {
      cursorUpdatedAt = nowIso;
      writeStoredCursor(deps.cursorPath, {
        cursor,
        updatedAt: cursorUpdatedAt,
        lastLedger,
        recordsSeen,
      });
    }
    appendHeartbeat(deps.heartbeatPath, {
      t: nowIso,
      lastLedger,
      recordsSeen,
    });

    return { opsProcessed, recordsSeen, lastLedger, cursor };
  };

  return {
    recordStart,
    pollOnce,
    getState: () => ({ cursor, lastLedger, recordsSeen }),
  };
}

export async function runLiveOracleWatch(opts: {
  assetsSpec?: string[];
  poolId?: string;
  fullPoolId?: boolean;
  logPath?: string;
  cursorPath?: string;
  heartbeatPath?: string;
  webhookUrl?: string;
  intervalSec?: number;
  once?: boolean;
  minSeverity?: OracleAlertSeverity;
  thresholds?: Partial<typeof DEFAULT_WATCH_THRESHOLDS>;
}): Promise<void> {
  const cache = loadOracleAssets();
  let watched: WatchedOracleAsset[] = [];
  let poolCtx: PoolContext | undefined;

  if (opts.poolId) {
    const scan = await scanBlendPool(opts.poolId);
    const verifiedReserves = scan.reserves.filter(
      (r) => r.cFactor > 0 && r.oracleSource === REFLECTOR_DEX_ORACLE
    );
    for (const r of verifiedReserves) {
      const match = cache.assets.find((a) => a.code === r.asset);
      if (match) {
        watched.push({ code: match.code, issuer: match.issuer, index: match.index, cFactor: r.cFactor });
      }
    }
    const maxExposure = scan.reserves.reduce((m, r) => Math.max(m, r.maxDrainUsd), 0);
    poolCtx = {
      poolId: redactPoolId(opts.poolId, Boolean(opts.fullPoolId)),
      poolStatus: scan.status,
      exposureBasisUsd: Number(maxExposure.toFixed(2)),
      runbook: DEFAULT_POOL_RUNBOOK,
    };
  } else if (opts.assetsSpec && opts.assetsSpec.length > 0) {
    for (const spec of opts.assetsSpec) {
      const [code, issuer = null] = spec.split(":");
      const found = cache.assets.find((a) =>
        code.toUpperCase() === "XLM" && !issuer
          ? a.code === "XLM" && a.issuer === null
          : a.code.toUpperCase() === code.toUpperCase() && (issuer ? a.issuer === issuer : true)
      );
      if (!found) {
        throw new Error(`Asset '${spec}' not found in fixtures/oracle_assets.json`);
      }
      watched.push({ code: found.code, issuer: found.issuer, index: found.index });
    }
  } else {
    // Default core watched set (verified indices in fixtures/oracle_assets.json: yUSDC, XLM, EURC, USTRY, PYUSD)
    const defaultIdxs = [2, 7, 9, 13, 50];
    watched = cache.assets
      .filter((a: OracleAssetEntry) => defaultIdxs.includes(a.index))
      .map((a: OracleAssetEntry) => ({ code: a.code, issuer: a.issuer, index: a.index }));
  }

  const thresholds = { ...DEFAULT_WATCH_THRESHOLDS, ...(opts.thresholds ?? {}) };
  const evaluator = new OracleWatchEvaluator(thresholds, poolCtx);
  const pollMs = Math.max(10, opts.intervalSec ?? 30) * 1000;
  const cursorPath = path.resolve(opts.cursorPath ?? "logs/oracle-watch.cursor");
  const heartbeatPath = path.resolve(opts.heartbeatPath ?? "logs/oracle-watch.heartbeat.jsonl");

  const poller = createOracleWatchPoller({
    watched,
    evaluator,
    minSeverity: opts.minSeverity ?? "warning",
    cursorPath,
    heartbeatPath,
    fetchJson: (url) => fetchJsonRetry(url),
    fetchBucket: fetchBucketTradesForAsset,
    emit: (alert) => emitAlert(alert, opts.logPath, opts.webhookUrl),
  });

  if (!opts.once) {
    poller.recordStart();
  }
  await poller.pollOnce();
  if (opts.once) return;
  for (;;) {
    await new Promise((r) => setTimeout(r, pollMs));
    await poller.pollOnce().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`oracle watch poll error: ${msg}\n`);
      const st = poller.getState();
      appendHeartbeat(heartbeatPath, {
        t: new Date().toISOString(),
        lastLedger: st.lastLedger,
        recordsSeen: st.recordsSeen,
        error: msg,
      });
    });
  }
}

export type AuditAssetSummary = {
  code: string;
  issuer: string | null;
  index: number;
  records: number;
  comparableBuckets: number;
  deviationP50Pct: number;
  deviationP95Pct: number;
  deviationMaxPct: number;
  beyondToleranceCount: number;
  carryForwardRepeats: number;
  longestStaleRun: number;
};

export type AuditReport = {
  generatedAt: string;
  oracle: string;
  windowStart: string;
  windowEnd: string;
  tolerancePct: number;
  totalRecords: number;
  livenessGapsOver10m: number;
  note: string;
  assets: AuditAssetSummary[];
};

export function runOracleAuditFromRecords(params: {
  records: DecodedSetPriceRecord[];
  watched: WatchedOracleAsset[];
  expectedByAssetAndBucket: (asset: WatchedOracleAsset, bucketStartSec: number) => number | null;
  tolerancePct?: number;
  windowStart?: string;
  windowEnd?: string;
}): AuditReport {
  const { records, watched, expectedByAssetAndBucket, tolerancePct = 2 } = params;
  const sorted = [...records].sort((a, b) => a.tsSec - b.tsSec);
  let gaps = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].tsSec - sorted[i - 1].tsSec > 600) gaps++;
  }

  const assets: AuditAssetSummary[] = watched.map((asset) => {
    let recCount = 0;
    let comparable = 0;
    let beyond = 0;
    let repeats = 0;
    let curRun = 1;
    let longestRun = 0;
    let prevPrice: string | null = null;
    const devs: number[] = [];

    for (const r of sorted) {
      const raw = r.prices[String(asset.index)];
      if (!raw || raw === "0") continue;
      recCount++;
      if (prevPrice !== null && raw === prevPrice) {
        repeats++;
        curRun++;
      } else {
        curRun = 1;
      }
      if (curRun > longestRun) longestRun = curRun;
      prevPrice = raw;

      const exp = expectedByAssetAndBucket(asset, r.tsSec - 300);
      if (exp !== null && exp > 0) {
        comparable++;
        const pUsd = Number(raw) / 1e14;
        const dev = (Math.abs(pUsd - exp) / exp) * 100;
        devs.push(dev);
        if (dev > tolerancePct) beyond++;
      }
    }
    devs.sort((a, b) => a - b);
    return {
      code: asset.code,
      issuer: asset.issuer,
      index: asset.index,
      records: recCount,
      comparableBuckets: comparable,
      deviationP50Pct: Number(percentile(devs, 0.5).toFixed(4)),
      deviationP95Pct: Number(percentile(devs, 0.95).toFixed(4)),
      deviationMaxPct: Number((devs[devs.length - 1] ?? 0).toFixed(4)),
      beyondToleranceCount: beyond,
      carryForwardRepeats: repeats,
      longestStaleRun: longestRun,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    oracle: REFLECTOR_DEX_ORACLE,
    windowStart: params.windowStart ?? (sorted[0] ? new Date(sorted[0].tsSec * 1000).toISOString() : ""),
    windowEnd: params.windowEnd ?? (sorted[sorted.length - 1] ? new Date(sorted[sorted.length - 1].tsSec * 1000).toISOString() : ""),
    tolerancePct,
    totalRecords: sorted.length,
    livenessGapsOver10m: gaps,
    note: "Deviations are upper bounds because live AMM volume (Aqua/Sushi concentrated/stableswap) is not modeled.",
    assets,
  };
}

export function formatAuditMarkdown(report: AuditReport): string {
  const rows = report.assets
    .map(
      (a) =>
        `| \`${a.code}\` (\`${a.index}\`) | ${a.records} | ${a.comparableBuckets} | ${a.deviationP50Pct.toFixed(4)}% | ${a.deviationP95Pct.toFixed(4)}% | ${a.deviationMaxPct.toFixed(4)}% | ${a.beyondToleranceCount} | ${a.carryForwardRepeats} | ${a.longestStaleRun} |`
    )
    .join("\n");
  return `# Oracle Audit Report

- **Oracle:** \`${report.oracle}\`
- **Window:** \`${report.windowStart}\` to \`${report.windowEnd}\`
- **Total records:** ${report.totalRecords}
- **Liveness gaps (>10m):** ${report.livenessGapsOver10m}
- **Tolerance:** ${report.tolerancePct}%

> ${report.note}

| Asset (idx) | Records | Comparable | p50 dev | p95 dev | max dev | >Tol | Repeats | Longest run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows}
`;
}

export async function runLiveOracleAudit(days: number): Promise<{ jsonPath: string; mdPath: string; report: AuditReport }> {
  const cache = loadOracleAssets();
  const watched = cache.assets
    .filter((a) => [7, 9, 13, 50].includes(a.index))
    .map((a) => ({ code: a.code, issuer: a.issuer, index: a.index }));
  const endMs = Date.now();
  const startMs = endMs - Math.max(1, days) * 86_400_000;
  const startIso = new Date(startMs).toISOString();

  // Fetch recent set_price records backwards until startIso
  const records: DecodedSetPriceRecord[] = [];
  let cursor = "";
  for (let p = 0; p < 15; p++) {
    const url = `${HORIZON_MAINNET}/accounts/${REFLECTOR_DEX_ADMIN}/operations?limit=200&order=desc&include_failed=false${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const j = await fetchJsonRetry(url);
    const recs: any[] = j._embedded?.records ?? [];
    if (!recs.length) break;
    let reachedStart = false;
    for (const op of recs) {
      if (op.created_at < startIso) {
        reachedStart = true;
        break;
      }
      const d = decodeSetPriceOperation(op);
      if (d) records.push(d);
    }
    cursor = recs[recs.length - 1].paging_token;
    if (reachedStart || recs.length < 200) break;
  }

  // Fetch Horizon 300s trade aggregations per watched asset
  const aggByIdx = new Map<number, Map<number, number>>();
  for (const a of watched) {
    const map = new Map<number, number>();
    const bType = a.code === "XLM" && !a.issuer ? "native" : a.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
    const baseParams =
      bType === "native"
        ? "base_asset_type=native"
        : `base_asset_type=${bType}&base_asset_code=${encodeURIComponent(a.code)}&base_asset_issuer=${encodeURIComponent(a.issuer ?? "")}`;
    let cur = startMs;
    while (cur < endMs) {
      const url = `${HORIZON_MAINNET}/trade_aggregations?start_time=${cur}&end_time=${endMs}&resolution=300000&limit=200&order=asc&${baseParams}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}`;
      const j = await fetchJsonRetry(url);
      const recs: any[] = j._embedded?.records ?? [];
      if (!recs.length) break;
      for (const r of recs) {
        const tsSec = Math.floor(Number(r.timestamp) / 1000);
        if (Number(r.avg) > 0) map.set(tsSec, Number(r.avg));
      }
      const lastTs = Number(recs[recs.length - 1].timestamp);
      if (recs.length < 200 || lastTs <= cur) break;
      cur = lastTs + 300_000;
    }
    aggByIdx.set(a.index, map);
  }

  const report = runOracleAuditFromRecords({
    records,
    watched,
    expectedByAssetAndBucket: (a, t0) => aggByIdx.get(a.index)?.get(t0) ?? null,
    windowStart: startIso,
    windowEnd: new Date(endMs).toISOString(),
  });

  const stamp = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(path.resolve(process.cwd(), "reports"), { recursive: true });
  const jsonPath = path.resolve(process.cwd(), `reports/oracle_audit_${stamp}.json`);
  const mdPath = path.resolve(process.cwd(), `reports/oracle_audit_${stamp}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
  fs.writeFileSync(mdPath, formatAuditMarkdown(report));
  return { jsonPath, mdPath, report };
}
