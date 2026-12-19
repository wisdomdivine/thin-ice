import fs from "node:fs";
import path from "node:path";
import {
  rpc,
  Contract,
  TransactionBuilder,
  Account,
  Networks,
  BASE_FEE,
  Address,
  xdr,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { PoolRisk, ReserveRisk } from "../../../contracts/types.js";
import { computeExploitability, gradeExploitability, REFLECTOR_DEX_MAINNET } from "../../engine/src/index.js";
import { fetchLiveAssetStats, KNOWN_ASSETS } from "../../data/src/index.js";

export const RPC_MAINNET = "https://mainnet.sorobanrpc.com";
export const BLEND_FACTORY_V2 = "CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU";
export const BLEND_FACTORY_V21 = "CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL";
/**
 * No live pool identifiers are committed to source control.
 * Provide local pool IDs via gitignored `.local-pools.json` or pass an explicit list.
 */
export type LocalPoolEntry = { name?: string; id: string; version?: "v1" | "v2" };
export const KNOWN_BLEND_MAINNET_POOLS: LocalPoolEntry[] = [];

export function parseLocalPoolsJson(raw: string): LocalPoolEntry[] {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((x) => x && typeof x.id === "string" && x.id.length > 0)
    .map((x) => ({
      name: typeof x.name === "string" ? x.name : x.id.slice(0, 6),
      id: x.id,
      version: x.version === "v1" ? "v1" : "v2",
    }));
}

export function loadLocalPools(filePath: string = path.resolve(process.cwd(), ".local-pools.json")): LocalPoolEntry[] {
  if (!fs.existsSync(filePath)) return [];
  return parseLocalPoolsJson(fs.readFileSync(filePath, "utf8"));
}
const DUMMY_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

export function mapPoolStatus(code: number): PoolRisk["status"] {
  if (code === 0 || code === 1) return "active";
  if (code === 2 || code === 3) return "on_ice";
  return "frozen";
}

export function parseAggregatorAssetConfigs(assetConfigs: unknown): [string, any][] {
  if (assetConfigs instanceof Map) {
    return [...assetConfigs.entries()].map(([k, v]) => [String(k), v]);
  }
  if (assetConfigs && typeof assetConfigs === "object") {
    return Object.entries(assetConfigs as Record<string, any>);
  }
  return [];
}

export function classifyReserveGrade(
  oracleSource: string,
  cFactor: number,
  maxDrainUsd: number,
  p50Print10x: number
): { exploitability: number; grade: ReserveRisk["grade"]; reason?: string } {
  if (cFactor <= 0) {
    return { exploitability: 0, grade: "A", reason: "Collateral factor is 0 (cannot be borrowed against)" };
  }
  if (oracleSource !== REFLECTOR_DEX_MAINNET) {
    return {
      exploitability: 0,
      grade: "NOT_ASSESSED",
      reason: `Oracle ${oracleSource.slice(0, 6)}...${oracleSource.slice(-4)} is not verified Reflector Stellar-DEX-only (${REFLECTOR_DEX_MAINNET.slice(0, 6)}...); Stellar-on-chain volume does not model this feed.`,
    };
  }
  const exploitability = computeExploitability(maxDrainUsd, p50Print10x);
  return { exploitability, grade: gradeExploitability(exploitability) };
}

export type DiscoveredPool = {
  name: string;
  id: string;
  version: "v1" | "v2";
  verifiedInFactoryV2: boolean;
  verifiedInFactoryV21: boolean;
  status: PoolRisk["status"] | "unreachable";
};

/**
 * Verify known Blend mainnet pools against the v2 and v2.1 factory contracts (`is_pool`).
 * Note: Blend's factory contract exposes `is_pool(address)` and deploy events (pruned after ~7d
 * on public RPC), not an enumerable `get_all_pools()` getter.
 */
export async function discoverBlendPools(
  rpcUrl: string = RPC_MAINNET,
  pools: LocalPoolEntry[] = loadLocalPools()
): Promise<DiscoveredPool[]> {
  const server = new rpc.Server(rpcUrl);
  const out: DiscoveredPool[] = [];
  for (const p of pools) {
    const [inV2, inV21, cfg] = await Promise.all([
      tryRead(server, BLEND_FACTORY_V2, "is_pool", [new Address(p.id).toScVal()]),
      tryRead(server, BLEND_FACTORY_V21, "is_pool", [new Address(p.id).toScVal()]),
      tryRead(server, p.id, "get_config"),
    ]);
    out.push({
      name: p.name ?? p.id.slice(0, 6),
      id: p.id,
      version: p.version ?? "v2",
      verifiedInFactoryV2: inV2 === true,
      verifiedInFactoryV21: inV21 === true,
      status: cfg && cfg.status != null ? mapPoolStatus(Number(cfg.status)) : "unreachable",
    });
  }
  return out;
}

function stellarAssetKey(addr: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), new Address(addr).toScVal()]);
}

async function readContract(server: rpc.Server, contractId: string, method: string, args: xdr.ScVal[] = []): Promise<any> {
  const c = new Contract(contractId);
  const acc = new Account(DUMMY_SOURCE, "0");
  const tx = new TransactionBuilder(acc, {
    fee: BASE_FEE,
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(c.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation error ${contractId}.${method}: ${sim.error}`);
  }
  return sim.result?.retval ? scValToNative(sim.result.retval) : null;
}

async function tryRead(server: rpc.Server, contractId: string, method: string, args: xdr.ScVal[] = []): Promise<any> {
  try {
    return await readContract(server, contractId, method, args);
  } catch {
    return null;
  }
}

/**
 * Scan a Blend V2 pool on Stellar mainnet (read-only, no keys) and grade every collateral reserve.
 */
export async function scanBlendPool(poolId: string, rpcUrl: string = RPC_MAINNET): Promise<PoolRisk> {
  const server = new rpc.Server(rpcUrl);
  const cfg = await readContract(server, poolId, "get_config");
  const reserveList: string[] = await readContract(server, poolId, "get_reserve_list");
  const oracleAddr: string = cfg.oracle;
  const oracleDecimals = Number((await tryRead(server, oracleAddr, "decimals")) ?? 7);
  const maxAgeRaw = await tryRead(server, oracleAddr, "max_age");
  const maxAge = maxAgeRaw != null ? Number(maxAgeRaw) : undefined;
  const underlyingOracles = (await tryRead(server, oracleAddr, "oracles")) as { address: string; index: number }[] | null;
  const assetConfigs = await tryRead(server, oracleAddr, "asset_configs");

  const cfgEntries = parseAggregatorAssetConfigs(assetConfigs);

  type RawReserve = {
    symbol: string;
    address: string;
    cFactor: number;
    lFactor: number;
    suppliedUsd: number;
    borrowedUsd: number;
    oracleSource: string;
    maxDev?: number;
  };

  const rows: RawReserve[] = [];
  for (const addr of reserveList) {
    const [symbolRaw, res] = await Promise.all([
      tryRead(server, addr, "symbol"),
      readContract(server, poolId, "get_reserve", [new Address(addr).toScVal()]),
    ]);
    const symbol = symbolRaw === "native" ? "XLM" : String(symbolRaw ?? addr.slice(0, 6));
    const priceRaw = await tryRead(server, oracleAddr, "lastprice", [stellarAssetKey(addr)]);
    const price = priceRaw ? Number(priceRaw.price) / 10 ** oracleDecimals : 0;
    const dec = Number(res.config.decimals);
    const bRate = Number(res.data.b_rate) / 1e12;
    const dRate = Number(res.data.d_rate) / 1e12;
    const supplied = (Number(res.data.b_supply) * bRate) / 10 ** dec;
    const borrowed = (Number(res.data.d_supply) * dRate) / 10 ** dec;

    const ac = cfgEntries.find(([k]) => k.includes(addr))?.[1];
    const oracleSource = underlyingOracles
      ? underlyingOracles.find((o) => o.index === (ac?.oracle_index ?? 0))?.address ?? oracleAddr
      : oracleAddr;
    const maxDev = ac?.max_dev != null ? Number(ac.max_dev) : undefined;

    rows.push({
      symbol,
      address: addr,
      cFactor: Number(res.config.c_factor) / 1e7,
      lFactor: Number(res.config.l_factor) / 1e7,
      suppliedUsd: supplied * price,
      borrowedUsd: borrowed * price,
      oracleSource,
      maxDev,
    });
  }

  const gradeRank: Record<ReserveRisk["grade"], number> = { NOT_ASSESSED: 0, A: 1, B: 2, C: 3, D: 4, F: 5 };
  const reserves: ReserveRisk[] = [];

  for (const r of rows) {
    const maxDrainUsd = rows
      .filter((other) => other.address !== r.address)
      .reduce((s, other) => s + Math.max(0, other.suppliedUsd - other.borrowedUsd), 0);

    let p50Print10x = 0;
    if (r.cFactor > 0 && r.oracleSource === REFLECTOR_DEX_MAINNET && KNOWN_ASSETS[r.symbol.toUpperCase()]) {
      try {
        const stats = await fetchLiveAssetStats(r.symbol.toUpperCase(), 24);
        p50Print10x = stats.printToMove.k10;
      } catch {
        p50Print10x = 0;
      }
    }

    const { exploitability, grade, reason } = classifyReserveGrade(r.oracleSource, r.cFactor, maxDrainUsd, p50Print10x);

    reserves.push({
      asset: r.symbol,
      cFactor: r.cFactor,
      lFactor: r.lFactor,
      oracleSource: r.oracleSource,
      maxAge,
      maxDev: r.maxDev,
      maxDrainUsd: Number(maxDrainUsd.toFixed(2)),
      exploitability: Number(exploitability.toFixed(2)),
      grade,
      ...(reason ? { reason } : {}),
    });
  }

  const assessed = reserves.filter((r) => r.grade !== "NOT_ASSESSED");
  const worst = assessed.length === 0
    ? "NOT_ASSESSED"
    : assessed.reduce<ReserveRisk["grade"]>(
        (acc, r) => (gradeRank[r.grade] > gradeRank[acc] ? r.grade : acc),
        "A"
      );

  return {
    pool: poolId,
    status: mapPoolStatus(Number(cfg.status)),
    reserves,
    worst,
  };
}
