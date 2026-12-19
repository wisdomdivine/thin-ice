#!/usr/bin/env node
/**
 * Local, read-only Blend V2 / V2.1 pool discovery (inspired by DefiLlama's adapter).
 * Writes discovered pool IDs, status, and oracle addresses to untracked `.local-pools.json`.
 * Prints ONLY aggregate counts to stdout - never logs live pool addresses.
 */
import fs from "node:fs";
import path from "node:path";
import { rpc, Contract, TransactionBuilder, Account, Networks, BASE_FEE, scValToNative } from "@stellar/stellar-sdk";

const RPC_URL = "https://mainnet.sorobanrpc.com";
const DUMMY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const REFLECTOR_DEX = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
const DEPLOYMENTS = [
  { version: "v2", backstop: "CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7", factory: "CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU" },
  { version: "v2.1", backstop: "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ", factory: "CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL" },
];
const LOCAL_POOLS_PATH = path.resolve(process.cwd(), ".local-pools.json");
const SEED_POOLS = (process.env.SEED_POOL_IDS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (fs.existsSync(LOCAL_POOLS_PATH)) {
  try {
    const existing = JSON.parse(fs.readFileSync(LOCAL_POOLS_PATH, "utf8"));
    if (Array.isArray(existing)) {
      for (const e of existing) {
        if (e && typeof e.id === "string" && e.id.startsWith("C")) SEED_POOLS.push(e.id);
      }
    }
  } catch {
    // ignore malformed local file
  }
}

const server = new rpc.Server(RPC_URL);
async function tryRead(cid, fn, args = []) {
  try {
    const tx = new TransactionBuilder(new Account(DUMMY, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
      .addOperation(new Contract(cid).call(fn, ...args)).setTimeout(30).build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) return null;
    return scValToNative(sim.result.retval);
  } catch {
    return null;
  }
}

const poolIds = new Set(SEED_POOLS);
for (const d of DEPLOYMENTS) {
  const rz = await tryRead(d.backstop, "reward_zone");
  if (Array.isArray(rz)) rz.forEach((p) => poolIds.add(String(p)));
  try {
    const latest = await server.getLatestLedger();
    const startLedger = Math.max(1, latest.sequence - 100000);
    const ev = await server.getEvents({
      startLedger,
      filters: [{ type: "contract", contractIds: [d.factory] }],
      limit: 50,
    });
    for (const e of ev.events ?? []) {
      try {
        const val = scValToNative(e.value);
        if (typeof val === "string" && val.startsWith("C") && val.length === 56) poolIds.add(val);
      } catch {
        // skip
      }
    }
  } catch {
    // RPC retention/filter error ignored
  }
}

const details = [];
let dexOnlyCount = 0;
let activeCount = 0;
for (const id of poolIds) {
  const cfg = await tryRead(id, "get_config");
  const status = cfg ? (cfg.status <= 1 ? "active" : cfg.status <= 3 ? "on_ice" : "frozen") : "unreachable";
  const oracle = cfg?.oracle ?? null;
  const underlying = oracle ? await tryRead(oracle, "oracles") : null;
  const usesDexOnly =
    oracle === REFLECTOR_DEX ||
    (Array.isArray(underlying) && underlying.length === 1 && underlying[0]?.address === REFLECTOR_DEX);
  if (status === "active") activeCount++;
  if (usesDexOnly) dexOnlyCount++;
  details.push({ id, status, oracle, usesDexOnly });
}

fs.writeFileSync(path.resolve(process.cwd(), ".local-pools.json"), JSON.stringify(details, null, 2) + "\n");
console.log(JSON.stringify({
  poolsFound: details.length,
  activePools: activeCount,
  onIcePools: details.filter((d) => d.status === "on_ice").length,
  dexOnlyOraclePools: dexOnlyCount,
  output: ".local-pools.json (gitignored, kept local)",
}, null, 2));
