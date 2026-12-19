#!/usr/bin/env node
/**
 * Time-sensitive Soroban RPC event capture for 2026-12-14T00:00:00Z .. 2026-12-19T00:00:00Z.
 * Discovers Aqua pools (via amm-api.aqua.network, matching reflector-stellar-connector)
 * and SushiSwap V3 pools (via SUSHI_FACTORY GetPool ledger keys) for XLM/USDC/EURC/PYUSD/USTRY,
 * then pulls contract events via Soroban RPC getEvents and pins them under fixtures/.
 *
 * Read-only, zero API keys.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Asset, Networks, rpc, xdr, Address, scValToNative } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon.stellar.org";
const RPC_URL = "https://mainnet.sorobanrpc.com";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const SUSHI_FACTORY = "CD3KRKGDRVWPXVB3VXLUMQKMX6XZ6Q2H334IVZD4XXNAMKSRVQL5GLYF";
const FEES = [100, 500, 3000, 10000];
const START_ISO = "2026-12-14T00:00:00Z";
const END_ISO = "2026-12-19T00:00:00Z";
const OUT_FILE = path.resolve("fixtures/amm_events_2026_12_14_19.json");
const MANIFEST_FILE = path.resolve("fixtures/MANIFEST.sha256");

const TARGETS = {
  XLM: Asset.native().contractId(Networks.PUBLIC),
  USDC: new Asset("USDC", USDC_ISSUER).contractId(Networks.PUBLIC),
  EURC: new Asset("EURC", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2").contractId(Networks.PUBLIC),
  PYUSD: new Asset("PYUSD", "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5").contractId(Networks.PUBLIC),
  USTRY: new Asset("USTRY", "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC").contractId(Networks.PUBLIC),
};
const ID_TO_SYM = Object.fromEntries(Object.entries(TARGETS).map(([k, v]) => [v, k]));

const server = new rpc.Server(RPC_URL);

function jsonBigInt(obj) {
  return JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}

async function fetchJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) {
      await new Promise((z) => setTimeout(z, 600 * (i + 1)));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }
  throw new Error(`Failed after retries: ${url}`);
}

async function findLedgerForTime(targetSec, lo, hi) {
  let left = lo;
  let right = hi;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    const l = await fetchJson(`${HORIZON}/ledgers/${mid}`);
    const ts = Math.floor(Date.parse(l.closed_at) / 1000);
    if (ts < targetSec) left = mid + 1;
    else right = mid;
  }
  return left;
}

async function discoverPools() {
  const pools = [];
  // 1. Aqua pools (same API as reflector-stellar-connector src/pools/aqua/aqua-api.js)
  let url = "https://amm-api.aqua.network/pools/?size=500";
  const allAqua = [];
  for (let p = 0; p < 20 && url; p++) {
    const d = await fetchJson(url);
    allAqua.push(...(d.items || []));
    url = d.next || null;
  }
  const targetSet = new Set(Object.values(TARGETS));
  for (const p of allAqua) {
    if (p.swap_killed || !Array.isArray(p.tokens_addresses) || p.tokens_addresses.length !== 2) continue;
    if (!p.tokens_addresses.every((t) => targetSet.has(t))) continue;
    pools.push({
      protocol: "aqua",
      poolType: p.pool_type,
      address: p.address,
      tokens: p.tokens_addresses,
      pair: p.tokens_addresses.map((t) => ID_TO_SYM[t]).join("/"),
    });
  }

  // 2. SushiSwap V3 pools (same GetPool key as reflector-stellar-connector src/pools/sushi/sushi-pool-helper.js)
  const keys = [];
  const syms = Object.keys(TARGETS);
  for (let i = 0; i < syms.length; i++) {
    for (let j = i + 1; j < syms.length; j++) {
      for (const fee of FEES) {
        for (const [a, b] of [
          [TARGETS[syms[i]], TARGETS[syms[j]]],
          [TARGETS[syms[j]], TARGETS[syms[i]]],
        ]) {
          keys.push(
            xdr.LedgerKey.contractData(
              new xdr.LedgerKeyContractData({
                contract: new Address(SUSHI_FACTORY).toScAddress(),
                key: xdr.ScVal.scvVec([
                  xdr.ScVal.scvSymbol("GetPool"),
                  new Address(a).toScVal(),
                  new Address(b).toScVal(),
                  xdr.ScVal.scvU32(fee),
                ]),
                durability: xdr.ContractDataDurability.persistent,
              })
            )
          );
        }
      }
    }
  }
  const resp = await server.getLedgerEntries(...keys);
  const seenSushi = new Set();
  for (const e of resp.entries) {
    const [, t0, t1, fee] = scValToNative(e.key.value.key);
    const pool = Address.fromScVal(e.val.value.val).toString();
    if (seenSushi.has(pool)) continue;
    seenSushi.add(pool);
    pools.push({
      protocol: "sushi",
      poolType: `concentrated_${fee}bp`,
      address: pool,
      tokens: [t0, t1],
      pair: `${ID_TO_SYM[t0]}/${ID_TO_SYM[t1]}`,
    });
  }
  return pools;
}

async function fetchEventsForPool(pool, startLedger, endLedger) {
  const CHUNK = 4000;
  const events = [];
  const topicCounts = {};
  for (let from = startLedger; from <= endLedger; from += CHUNK) {
    const to = Math.min(endLedger, from + CHUNK - 1);
    let cursor = undefined;
    for (let page = 0; page < 50; page++) {
      const req = cursor
        ? {
            cursor,
            filters: [{ type: "contract", contractIds: [pool.address] }],
            limit: 1000,
          }
        : {
            startLedger: from,
            endLedger: to + 1,
            filters: [{ type: "contract", contractIds: [pool.address] }],
            limit: 1000,
          };
      let res;
      for (let retry = 0; retry < 4; retry++) {
        try {
          res = await server.getEvents(req);
          break;
        } catch (err) {
          if (retry === 3) throw err;
          await new Promise((z) => setTimeout(z, 800 * (retry + 1)));
        }
      }
      if (!res || !res.events || res.events.length === 0) break;
      for (const e of res.events) {
        if (e.ledger > endLedger) continue;
        const t0 = e.topic[0] ? String(scValToNative(e.topic[0])) : "?";
        topicCounts[t0] = (topicCounts[t0] || 0) + 1;
        if (t0 !== "trade" && t0 !== "swap" && t0 !== "update_reserves") continue;
        const decodedVal = scValToNative(e.value);
        const rec = {
          l: e.ledger,
          ts: Math.floor(Date.parse(e.ledgerClosedAt) / 1000),
          tx: e.txHash,
          t: t0,
        };
        if (t0 === "trade") {
          const tIn = e.topic[1] ? String(scValToNative(e.topic[1])) : "";
          const tOut = e.topic[2] ? String(scValToNative(e.topic[2])) : "";
          rec.in = ID_TO_SYM[tIn] ?? tIn;
          rec.out = ID_TO_SYM[tOut] ?? tOut;
          rec.aIn = String(decodedVal[0]);
          rec.aOut = String(decodedVal[1]);
          rec.fee = String(decodedVal[2]);
        } else if (t0 === "update_reserves") {
          rec.r = [String(decodedVal[0]), String(decodedVal[1])];
        } else if (t0 === "swap") {
          rec.a0 = String(decodedVal.amount0);
          rec.a1 = String(decodedVal.amount1);
          rec.sq = String(decodedVal.sqrt_price_x96);
          rec.tick = Number(decodedVal.tick);
        }
        events.push(rec);
      }
      if (res.events.length < 1000 || !res.cursor) break;
      cursor = res.cursor;
      const lastL = res.events[res.events.length - 1].ledger;
      if (lastL > to) break;
    }
  }
  return { events, topicCounts };
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function updateManifest(relPath, hash) {
  const lines = fs.existsSync(MANIFEST_FILE)
    ? fs
        .readFileSync(MANIFEST_FILE, "utf8")
        .split("\n")
        .filter((l) => l.trim() && !l.endsWith(`  ${relPath}`))
    : [];
  lines.push(`${hash}  ${relPath}`);
  lines.sort((a, b) => a.split("  ")[1].localeCompare(b.split("  ")[1]));
  fs.writeFileSync(MANIFEST_FILE, lines.join("\n") + "\n");
}

async function main() {
  const health = await server.getHealth();
  const startSec = Math.floor(Date.parse(START_ISO) / 1000);
  const endSec = Math.floor(Date.parse(END_ISO) / 1000);
  console.log(`RPC health: oldest=${health.oldestLedger} latest=${health.latestLedger}`);

  const startLedger = await findLedgerForTime(startSec, health.oldestLedger, health.latestLedger);
  const endLedger = await findLedgerForTime(endSec, startLedger, health.latestLedger);
  console.log(`Window ${START_ISO}..${END_ISO} -> ledgers ${startLedger}..${endLedger} (${endLedger - startLedger + 1} ledgers)`);

  const pools = await discoverPools();
  console.log(`Discovered ${pools.length} pools (${pools.filter((p) => p.protocol === "aqua").length} Aqua, ${pools.filter((p) => p.protocol === "sushi").length} Sushi)`);

  const poolResults = [];
  let totalEvents = 0;
  for (const pool of pools) {
    const t0 = Date.now();
    const { events, topicCounts } = await fetchEventsForPool(pool, startLedger, endLedger);
    totalEvents += events.length;
    console.log(
      `  [${pool.protocol}] ${pool.pair.padEnd(11)} ${pool.address.slice(0, 8)}... ${String(events.length).padStart(5)} events (${((Date.now() - t0) / 1000).toFixed(1)}s) topics=${JSON.stringify(topicCounts)}`
    );
    poolResults.push({
      ...pool,
      topicCounts,
      eventCount: events.length,
      events,
    });
  }

  const out = {
    source: RPC_URL,
    capturedAt: new Date().toISOString(),
    windowStart: START_ISO,
    windowEnd: END_ISO,
    startLedger,
    endLedger,
    rpcOldestLedger: health.oldestLedger,
    rpcLatestLedger: health.latestLedger,
    targets: TARGETS,
    poolCount: poolResults.length,
    totalEvents,
    pools: poolResults,
  };
  const body = jsonBigInt(out);
  fs.writeFileSync(OUT_FILE, body);
  const hash = sha256(Buffer.from(body));
  const rel = "fixtures/amm_events_2026_12_14_19.json";
  updateManifest(rel, hash);
  console.log(`\nWrote ${rel} (${(body.length / 1024 / 1024).toFixed(2)} MB, ${totalEvents} events, sha256=${hash})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
