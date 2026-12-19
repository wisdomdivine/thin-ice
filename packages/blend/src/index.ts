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
import { computeExploitability, gradeExploitability } from "../../engine/src/index.js";
import { fetchLiveAssetStats, KNOWN_ASSETS } from "../../data/src/index.js";

export const RPC_MAINNET = "https://mainnet.sorobanrpc.com";
const DUMMY_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

function mapPoolStatus(code: number): PoolRisk["status"] {
  if (code === 0 || code === 1) return "active";
  if (code === 2 || code === 3) return "on_ice";
  return "frozen";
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

  const cfgEntries: [string, any][] = assetConfigs instanceof Map
    ? [...assetConfigs.entries()].map(([k, v]) => [String(k), v])
    : assetConfigs && typeof assetConfigs === "object"
      ? Object.entries(assetConfigs)
      : [];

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

  const gradeRank: Record<ReserveRisk["grade"], number> = { A: 1, B: 2, C: 3, D: 4, F: 5 };
  const reserves: ReserveRisk[] = [];

  for (const r of rows) {
    const maxDrainUsd = rows
      .filter((other) => other.address !== r.address)
      .reduce((s, other) => s + Math.max(0, other.suppliedUsd - other.borrowedUsd), 0);

    let p50Print10x = 0;
    if (KNOWN_ASSETS[r.symbol.toUpperCase()]) {
      try {
        const stats = await fetchLiveAssetStats(r.symbol.toUpperCase(), 24);
        p50Print10x = stats.printToMove.k10;
      } catch {
        p50Print10x = 0;
      }
    }

    const exploitability = r.cFactor > 0 ? computeExploitability(maxDrainUsd, p50Print10x) : 0;
    const grade: ReserveRisk["grade"] = r.cFactor > 0 ? gradeExploitability(exploitability) : "A";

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
    });
  }

  const worst = reserves.reduce<ReserveRisk["grade"]>(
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
