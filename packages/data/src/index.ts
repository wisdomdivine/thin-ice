import fs from "node:fs";
import path from "node:path";
import type { AssetOracleStats } from "../../../contracts/types.js";
import { REFLECTOR_DEX_MAINNET, summarizeAssetBuckets, type RawTrade } from "../../engine/src/index.js";

export const HORIZON_MAINNET = "https://horizon.stellar.org";
export const AQUA_POOLS_API = "https://amm-api.aqua.network/pools/?size=500";
export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

export const KNOWN_ASSETS: Record<string, { code: string; issuer: string | null }> = {
  XLM: { code: "XLM", issuer: null },
  USDC: { code: "USDC", issuer: USDC_ISSUER },
  EURC: { code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2" },
  PYUSD: { code: "PYUSD", issuer: "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5" },
  USDGLO: { code: "USDGLO", issuer: "GBBS25EGYQPGEZCGCFBKG4OAGFXU6DSOQBGTHELLJT3HZXZJ34HWS6XV" },
  CETES: { code: "CETES", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" },
  USTRY: { code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" },
};

export type DetectabilityFixture = {
  t5Days: {
    label: string;
    nonEmptyBuckets: number;
    totalVolUsd: number;
    p50Vol: number;
    p90Vol: number;
    pctBucketsUnder1kFor10x: number;
  }[];
  t6Results: {
    label: string;
    nonEmptyBuckets: number;
    totalVolUsd: number;
    p50Vol: number;
    print2x_p50: number;
    print10x_p50: number;
    print100x_p50: number;
    pctBucketsUnder1kFor10x: number;
  }[];
};

export function loadYieldBloxFixtures(fixturesDir: string = path.resolve(process.cwd(), "fixtures")): {
  trades: RawTrade[];
  detectability: DetectabilityFixture;
} {
  const trades = JSON.parse(fs.readFileSync(path.join(fixturesDir, "ustry_trades_window.json"), "utf8")) as RawTrade[];
  const detectability = JSON.parse(fs.readFileSync(path.join(fixturesDir, "detectability_t5_t6.json"), "utf8")) as DetectabilityFixture;
  return { trades, detectability };
}

async function fetchJsonWithRetry(url: string, retries: number = 3): Promise<any> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

/**
 * Fetch per-asset 24h volume (in USD) from Aqua AMM pools via the public keyless API
 * (same discovery source as reflector-stellar-connector/src/pools/aqua/aqua-api.js).
 * Note: Aqua returns `volume_usd` scaled by 1e7. Returns 0 if API is unreachable.
 */
let aquaCache: { fetchedAt: number; items: any[] } | null = null;
export async function fetchAqua24hVolumeUsd(symbol: string, issuer: string | null): Promise<{ volume24hUsd: number; poolCount: number }> {
  try {
    if (!aquaCache || Date.now() - aquaCache.fetchedAt > 5 * 60 * 1000) {
      const j = await fetchJsonWithRetry(AQUA_POOLS_API, 2);
      aquaCache = { fetchedAt: Date.now(), items: j.items ?? [] };
    }
    const target = symbol === "XLM" ? "native" : issuer ? `${symbol}:${issuer}` : symbol;
    const matching = aquaCache.items.filter((p: any) =>
      (p.tokens_str ?? []).some((t: string) => t === target || (symbol === "XLM" && t === "native"))
    );
    const total = matching.reduce((s: number, p: any) => s + Number(p.volume_usd ?? 0) / 1e7, 0);
    return { volume24hUsd: total, poolCount: matching.length };
  } catch {
    return { volume24hUsd: 0, poolCount: 0 };
  }
}

async function fetch300sAggs(
  horizonUrl: string,
  baseCode: string,
  baseIssuer: string | null,
  counterCode: string,
  counterIssuer: string | null,
  startMs: number,
  endMs: number
): Promise<any[]> {
  const out: any[] = [];
  let cursorStart = startMs;
  for (let page = 0; page < 10 && cursorStart < endMs; page++) {
    const p = new URLSearchParams({
      base_asset_type: baseCode === "XLM" ? "native" : baseCode.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
      counter_asset_type: counterCode === "XLM" ? "native" : counterCode.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
      start_time: String(cursorStart),
      end_time: String(endMs),
      resolution: "300000",
      limit: "200",
      order: "asc",
    });
    if (baseCode !== "XLM" && baseIssuer) {
      p.set("base_asset_code", baseCode);
      p.set("base_asset_issuer", baseIssuer);
    }
    if (counterCode !== "XLM" && counterIssuer) {
      p.set("counter_asset_code", counterCode);
      p.set("counter_asset_issuer", counterIssuer);
    }
    const j = await fetchJsonWithRetry(`${horizonUrl}/trade_aggregations?${p}`);
    const recs: any[] = j._embedded?.records ?? [];
    if (recs.length === 0) break;
    out.push(...recs);
    if (recs.length < 200) break;
    cursorStart = Number(recs[recs.length - 1].timestamp) + 300_000;
  }
  return out;
}

/**
 * Fetch 300s trade aggregations from Horizon Mainnet (SDEX + Classic AMM LPs),
 * augmented with cross-pair (asset/XLM) 300s volume and Aqua AMM 24h average per-bucket volume.
 * For USDC, measures via the liquid XLM/USDC pair.
 * Note: Sushi Soroban swap events are not indexed here (no free archival API).
 */
export async function fetchLiveAssetStats(
  symbol: string,
  hours: number = 24,
  horizonUrl: string = HORIZON_MAINNET,
  opts: { includeCrossAndAmm?: boolean } = { includeCrossAndAmm: true }
): Promise<AssetOracleStats & { breakdown?: { directUsdcUsd: number; crossXlmUsd: number; aqua24hUsd: number; aquaPools: number } }> {
  let upper: string;
  let entry: { code: string; issuer: string | null };
  if (symbol.includes(":")) {
    const [code, issuer] = symbol.split(":");
    if (!code || !issuer || !issuer.startsWith("G") || issuer.length !== 56) {
      throw new Error(`Invalid CODE:ISSUER asset '${symbol}'. Expected e.g. USTRY:GCRYUGD...LATMYWC`);
    }
    upper = symbol;
    entry = { code, issuer };
  } else {
    upper = symbol.toUpperCase();
    const known = KNOWN_ASSETS[upper];
    if (!known) {
      throw new Error(`Unknown asset symbol '${symbol}'. Pass CODE:ISSUER or one of: ${Object.keys(KNOWN_ASSETS).join(", ")}`);
    }
    entry = known;
  }

  const endMs = Math.floor(Date.now() / 300_000) * 300_000;
  const startMs = endMs - hours * 3600 * 1000;
  const slots = Math.max(1, Math.round((endMs - startMs) / 300_000));

  const baseCode = upper === "USDC" ? "XLM" : entry.code;
  const baseIssuer = upper === "USDC" ? null : entry.issuer;

  const directAggs = await fetch300sAggs(horizonUrl, baseCode, baseIssuer, "USDC", USDC_ISSUER, startMs, endMs);
  const bucketMap = new Map<number, number>();
  let directUsdcUsd = 0;
  for (const r of directAggs) {
    const v = Number(r.counter_volume);
    directUsdcUsd += v;
    const ts = Number(r.timestamp);
    bucketMap.set(ts, (bucketMap.get(ts) ?? 0) + v);
  }

  let crossXlmUsd = 0;
  let aqua24hUsd = 0;
  let aquaPools = 0;

  if (opts.includeCrossAndAmm) {
    // Cross-pair (asset/XLM) translated into USD via latest XLM/USDC close
    if (upper !== "XLM" && upper !== "USDC") {
      const [xlmRefAggs, crossAggs] = await Promise.all([
        fetch300sAggs(horizonUrl, "XLM", null, "USDC", USDC_ISSUER, endMs - 3600 * 1000, endMs),
        fetch300sAggs(horizonUrl, baseCode, baseIssuer, "XLM", null, startMs, endMs),
      ]);
      const xlmUsd = xlmRefAggs.length ? Number(xlmRefAggs[xlmRefAggs.length - 1].close) : 0;
      if (xlmUsd > 0) {
        for (const r of crossAggs) {
          const v = Number(r.counter_volume) * xlmUsd;
          crossXlmUsd += v;
          const ts = Number(r.timestamp);
          bucketMap.set(ts, (bucketMap.get(ts) ?? 0) + v);
        }
      }
    }

    // Aqua AMM 24h volume prorated uniformly across 300s buckets as conservative baseline
    const aqua = await fetchAqua24hVolumeUsd(upper, entry.issuer);
    aqua24hUsd = aqua.volume24hUsd;
    aquaPools = aqua.poolCount;
    if (aqua24hUsd > 0) {
      const perBucket = aqua24hUsd / slots;
      for (const [ts, val] of bucketMap.entries()) {
        bucketMap.set(ts, val + perBucket);
      }
    }
  }

  const stats = summarizeAssetBuckets(
    upper,
    REFLECTOR_DEX_MAINNET,
    [...bucketMap.values()],
    Math.floor(startMs / 1000),
    Math.floor(endMs / 1000),
    300
  );

  return {
    ...stats,
    breakdown: { directUsdcUsd, crossXlmUsd, aqua24hUsd, aquaPools },
  };
}
