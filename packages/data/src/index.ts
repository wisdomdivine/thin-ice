import fs from "node:fs";
import path from "node:path";
import type { AssetOracleStats } from "../../../contracts/types.js";
import { REFLECTOR_DEX_MAINNET, summarizeAssetBuckets, type RawTrade } from "../../engine/src/index.js";

export const HORIZON_MAINNET = "https://horizon.stellar.org";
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
 * Fetch 300s trade aggregations from Horizon Mainnet (read-only, no API key).
 * For USDC, measures via the liquid XLM/USDC pair.
 */
export async function fetchLiveAssetStats(
  symbol: string,
  hours: number = 24,
  horizonUrl: string = HORIZON_MAINNET
): Promise<AssetOracleStats> {
  const upper = symbol.toUpperCase();
  const entry = KNOWN_ASSETS[upper];
  if (!entry) {
    throw new Error(`Unknown asset symbol '${symbol}'. Supported: ${Object.keys(KNOWN_ASSETS).join(", ")}`);
  }

  const endMs = Math.floor(Date.now() / 300_000) * 300_000;
  const startMs = endMs - hours * 3600 * 1000;

  const baseCode = upper === "USDC" ? "XLM" : entry.code;
  const baseIssuer = upper === "USDC" ? null : entry.issuer;

  const bucketUsdVols: number[] = [];
  let cursorStart = startMs;
  for (let page = 0; page < 10 && cursorStart < endMs; page++) {
    const p = new URLSearchParams({
      base_asset_type: baseCode === "XLM" ? "native" : baseCode.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
      counter_asset_type: "credit_alphanum4",
      counter_asset_code: "USDC",
      counter_asset_issuer: USDC_ISSUER,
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
    const j = await fetchJsonWithRetry(`${horizonUrl}/trade_aggregations?${p}`);
    const recs: any[] = j._embedded?.records ?? [];
    if (recs.length === 0) break;
    for (const r of recs) {
      bucketUsdVols.push(Number(r.counter_volume));
    }
    if (recs.length < 200) break;
    cursorStart = Number(recs[recs.length - 1].timestamp) + 300_000;
  }

  return summarizeAssetBuckets(
    upper,
    REFLECTOR_DEX_MAINNET,
    bucketUsdVols,
    Math.floor(startMs / 1000),
    Math.floor(endMs / 1000),
    300
  );
}
