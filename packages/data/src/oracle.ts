import { scValToNative, xdr } from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";

export const REFLECTOR_DEX_ORACLE = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
export const REFLECTOR_DEX_ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";

export type OracleAssetEntry = {
  index: number;
  kind: string;
  contractId: string;
  code: string;
  issuer: string | null;
  sacName?: string | null;
  sacSymbol?: string | null;
};

export type OracleAssetsCache = {
  oracle: string;
  capturedAt: string;
  count: number;
  assets: OracleAssetEntry[];
};

export type DecodedSetPriceRecord = {
  tsSec: number;
  ledger: number;
  createdAt: string;
  txHash: string;
  format: "v1" | "v2";
  /** Map of oracle asset index (string) to raw 14-decimal integer price string */
  prices: Record<string, string>;
};

/**
 * Decode Reflector v2 PriceUpdate LSB-first bitmask over assets() into index -> price14 string.
 */
export function decodeMaskPrices(maskBytes: Uint8Array, prices: unknown[]): Record<string, string> {
  const byIdx: Record<string, string> = {};
  let pIdx = 0;
  for (let byteIdx = 0; byteIdx < maskBytes.length; byteIdx++) {
    const byte = maskBytes[byteIdx];
    for (let bit = 0; bit < 8; bit++) {
      if ((byte & (1 << bit)) !== 0) {
        const assetIdx = byteIdx * 8 + bit;
        if (pIdx < prices.length) {
          byIdx[String(assetIdx)] = String(prices[pIdx]);
        }
        pIdx++;
      }
    }
  }
  return byIdx;
}

/**
 * Decode a Horizon `invoke_host_function` operation record for Reflector `set_price`.
 * Supports both:
 * - v1 (Feb 2026): flat array of i128 prices
 * - v2 (Dec 2026): PriceUpdate { mask: Bytes(32), prices: Vec<i128> }
 * Returns null if the operation is not a valid `set_price` call.
 */
export function decodeSetPriceOperation(op: {
  type?: string;
  parameters?: { value: string }[];
  created_at?: string;
  transaction_hash?: string;
  paging_token?: string;
}): DecodedSetPriceRecord | null {
  if (op.type !== "invoke_host_function" || !op.parameters || op.parameters.length < 4) {
    return null;
  }
  try {
    const fn = scValToNative(xdr.ScVal.fromXDR(op.parameters[1].value, "base64"));
    if (fn !== "set_price") return null;
    const args = op.parameters.slice(2).map((q) => scValToNative(xdr.ScVal.fromXDR(q.value, "base64")));
    const tsMs = args.find((x) => typeof x === "bigint");
    if (tsMs == null) return null;

    const upd = args.find(
      (x) => x && typeof x === "object" && !Array.isArray(x) && "mask" in x && "prices" in x
    ) as { mask: Uint8Array; prices: unknown[] } | undefined;
    const flat = args.find((x) => Array.isArray(x)) as unknown[] | undefined;

    let format: "v1" | "v2";
    let prices: Record<string, string> = {};
    if (upd) {
      format = "v2";
      prices = decodeMaskPrices(upd.mask, upd.prices);
    } else if (flat) {
      format = "v1";
      flat.forEach((v, i) => {
        prices[String(i)] = String(v);
      });
    } else {
      return null;
    }

    const ledger = op.paging_token ? Number(BigInt(op.paging_token) >> 32n) : 0;
    return {
      tsSec: Number(tsMs / 1000n),
      ledger,
      createdAt: String(op.created_at ?? ""),
      txHash: String(op.transaction_hash ?? ""),
      format,
      prices,
    };
  } catch {
    return null;
  }
}

export function loadOracleAssets(
  filePath: string = path.resolve(process.cwd(), "fixtures/oracle_assets.json")
): OracleAssetsCache {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as OracleAssetsCache;
}

/**
 * Look up an oracle asset strictly by CODE:ISSUER (or XLM/native), never by symbol alone.
 */
export function findOracleAsset(
  cache: OracleAssetsCache,
  code: string,
  issuer: string | null
): OracleAssetEntry | undefined {
  const normCode = code.toUpperCase();
  return cache.assets.find((a) => {
    if (normCode === "XLM" && issuer === null) return a.code === "XLM" && a.issuer === null;
    return a.code.toUpperCase() === normCode && a.issuer === issuer;
  });
}
