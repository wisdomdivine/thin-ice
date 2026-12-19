#!/usr/bin/env node
/**
 * Out-of-sample reproduction (2026-12-05T00:00Z to 2026-12-06T00:00Z, 24h sample = 288 300s periods)
 * with NO rule changes (MIN_VOLUME = 100 stroops, SDEX/USDC only, bucket-end timestamp)
 * across USTRY, XLM, EURC, and PYUSD against Reflector CALI2BY... set_price records.
 * (USDC is the quote asset of CALI2BY..., so it is reported as base=1.0.)
 */
import { rpc, Contract, TransactionBuilder, Account, Networks, BASE_FEE, xdr, scValToNative } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon.stellar.org";
const RPC_URL = "https://mainnet.sorobanrpc.com";
const ORACLE = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
const ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const MIN_VOLUME = 100n;
const START = "2026-12-05T00:00:00Z";
const END = "2026-12-06T00:00:00Z";

const ASSETS = [
  { sym: "XLM", code: "XLM", issuer: null, match: "native" },
  { sym: "EURC", code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2", match: "CC2GB" },
  { sym: "PYUSD", code: "PYUSD", issuer: "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5", match: "PYUSD" },
  { sym: "USTRY", code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", match: "CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR" },
];

async function fetchJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) { await new Promise(z => setTimeout(z, 500*(i+1))); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }
  throw new Error(`Failed: ${url}`);
}

const server = new rpc.Server(RPC_URL);
const DUMMY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const sim = await server.simulateTransaction(
  new TransactionBuilder(new Account(DUMMY, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
    .addOperation(new Contract(ORACLE).call("assets")).setTimeout(30).build()
);
const oracleAssets = scValToNative(sim.result.retval);
const indices = {};
for (const a of ASSETS) {
  const idx = oracleAssets.findIndex((x) => JSON.stringify(x).includes(a.match));
  if (idx >= 0) indices[a.sym] = idx;
}
// Also try resolving SAC symbol for EURC/PYUSD/XLM if not matched
for (let i = 0; i < oracleAssets.length; i++) {
  const item = oracleAssets[i];
  const cid = Array.isArray(item) ? item[1] : null;
  if (!cid || typeof cid !== "string" || !cid.startsWith("C")) continue;
  if (Object.values(indices).includes(i)) continue;
  if (indices.XLM !== undefined && indices.EURC !== undefined && indices.PYUSD !== undefined && indices.USTRY !== undefined) break;
  try {
    const s = await server.simulateTransaction(
      new TransactionBuilder(new Account(DUMMY, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
        .addOperation(new Contract(cid).call("symbol")).setTimeout(30).build()
    );
    if (!rpc.Api.isSimulationError(s) && s.result?.retval) {
      const sym = String(scValToNative(s.result.retval));
      if (sym === "native" && indices.XLM === undefined) indices.XLM = i;
      if (ASSETS.some(a => a.sym === sym) && indices[sym] === undefined) indices[sym] = i;
    }
  } catch { /* skip */ }
}
console.log("Resolved Reflector asset indices:", indices, "(total oracle assets:", oracleAssets.length + ")");

// Binary search start ledger for 2026-12-05T00:00:00Z
let lo = 65650000, hi = 66080000;
const targetMs = Date.parse(START);
while (lo < hi) {
  const mid = Math.floor((lo + hi) / 2);
  const l = await fetchJson(`${HORIZON}/ledgers/${mid}`);
  if (Date.parse(l.closed_at) < targetMs) lo = mid + 1;
  else hi = mid;
}
const startCursor = String(BigInt(lo) * 4294967296n);
console.log("Start ledger:", lo);

// Fetch set_price records for 24h
const records = [];
let cursor = startCursor;
let done = false;
for (let p = 0; p < 5 && !done; p++) {
  const j = await fetchJson(`${HORIZON}/accounts/${ADMIN}/operations?cursor=${cursor}&limit=200&order=asc`);
  const recs = j._embedded?.records ?? [];
  if (!recs.length) break;
  for (const op of recs) {
    if (op.created_at > END) { done = true; break; }
    if (op.created_at < START) continue;
    if (op.type !== "invoke_host_function" || !op.parameters || op.parameters.length < 4) continue;
    try {
      const fn = scValToNative(xdr.ScVal.fromXDR(op.parameters[1].value, "base64"));
      if (fn !== "set_price") continue;
      const args = op.parameters.slice(2).map(q => scValToNative(xdr.ScVal.fromXDR(q.value, "base64")));
      const ts = args.find(x => typeof x === "bigint");
      const prices = args.find(x => Array.isArray(x));
      if (ts != null && Array.isArray(prices)) {
        records.push({ tsSec: Number(ts / 1000n), prices: prices.map(String) });
      }
    } catch { /* skip */ }
  }
  cursor = recs[recs.length - 1].paging_token;
  if (recs.length < 200) break;
}
console.log(`Fetched ${records.length} Reflector set_price records for ${START} to ${END}`);

const toStroops = s => { const [i,f=""] = s.split("."); return BigInt(i)*10000000n + BigInt(f.padEnd(7,"0").slice(0,7)); };

for (const a of ASSETS) {
  const idx = indices[a.sym];
  if (idx === undefined) { console.log(`${a.sym}: index not found`); continue; }
  // Fetch trades for 24h via Horizon /trades (orderbook+LP)
  const bm = new Map();
  let tc = `${startCursor}-0`, tdone = false, pages = 0, totalTrades = 0;
  const maxPages = a.sym === "XLM" ? 12 : 8;
  while (!tdone && pages < maxPages) {
    pages++;
    const bType = a.code === "XLM" ? "native" : a.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
    let url = `${HORIZON}/trades?trade_type=all&base_asset_type=${bType}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&limit=200&order=asc&cursor=${encodeURIComponent(tc)}`;
    if (a.code !== "XLM") url += `&base_asset_code=${a.code}&base_asset_issuer=${a.issuer}`;
    const j = await fetchJson(url);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    for (const t of recs) {
      if (t.ledger_close_time > END) { tdone = true; break; }
      if (t.ledger_close_time < START) continue;
      totalTrades++;
      const b = toStroops(t.base_amount), q = toStroops(t.counter_amount);
      if (b < MIN_VOLUME || q < MIN_VOLUME) continue;
      const t0 = Math.floor(Date.parse(t.ledger_close_time)/1000/300)*300;
      const prev = bm.get(t0) ?? { b: 0n, q: 0n };
      prev.b += b; prev.q += q;
      bm.set(t0, prev);
    }
    tc = recs[recs.length - 1].paging_token;
    if (recs.length < 200) break;
  }

  let compared = 0, exact = 0;
  const errs = [];
  for (const r of records) {
    const b = bm.get(r.tsSec - 300);
    if (!b || b.b === 0n) continue;
    const on = r.prices[idx];
    if (!on || on === "0") continue;
    compared++;
    const pred = ((b.q * 10n ** 14n) / b.b).toString();
    if (pred === on) exact++;
    else {
      const onU = Number(on)/1e14, prU = Number(pred)/1e14;
      errs.push(Math.abs(prU - onU) / onU * 100);
    }
  }
  errs.sort((x, y) => x - y);
  const p50 = errs.length ? errs[Math.floor(errs.length * 0.5)] : 0;
  const p95 = errs.length ? errs[Math.floor(errs.length * 0.95)] : 0;
  const max = errs.length ? errs[errs.length - 1] : 0;
  console.log(`${a.sym.padEnd(6)} idx=${String(idx).padStart(2)} trades=${String(totalTrades).padStart(4)}${tdone ? " " : "+"} active=${String(compared).padStart(3)} exact=${String(exact).padStart(3)}/${String(compared).padStart(3)} (${compared ? ((exact/compared)*100).toFixed(1) : "0"}%) | miss_err% p50=${p50.toFixed(4)} p95=${p95.toFixed(4)} max=${max.toFixed(4)}`);
}
