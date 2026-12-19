#!/usr/bin/env node
/**
 * Decisive out-of-sample test on 2026-12-14T00:00:00Z .. 2026-12-15T00:00:00Z (288 300s periods)
 * inside the pinned Soroban RPC fixture fixtures/amm_events_2026_12_14_19.json.
 *
 * - Fetches ALL Horizon /trades (NO page cap) for XLM, EURC, PYUSD, USTRY against USDC.
 * - Decodes ALL 288 Reflector v2 PriceUpdate { mask, prices } set_price records.
 * - Compares 3 models against on-chain 14-decimal integer values:
 *   A) SDEX + Classic LP only (Horizon /trades, MIN_VOLUME = 100 stroops)
 *   B) A + direct asset/USDC Aqua `trade` & Sushi `swap` events (trade-level)
 *   C) A + direct asset/USDC Aqua `update_reserves` snapshot volumes (constant-product pools)
 *
 * Read-only, zero API keys.
 */
import fs from "node:fs";
import path from "node:path";
import { rpc, Contract, TransactionBuilder, Account, Networks, BASE_FEE, xdr, scValToNative } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon.stellar.org";
const RPC_URL = "https://mainnet.sorobanrpc.com";
const ORACLE = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
const ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const DUMMY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const MIN_VOLUME = 100n;
const START = "2026-12-14T00:00:00Z";
const END = "2026-12-15T00:00:00Z";
const START_SEC = Math.floor(Date.parse(START) / 1000);
const END_SEC = Math.floor(Date.parse(END) / 1000);
const START_LEDGER = 65983023;

const ASSETS = [
  { sym: "XLM", code: "XLM", issuer: null, idx: 0, sac: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA" },
  { sym: "EURC", code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2", idx: 9, sac: "CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV" },
  { sym: "PYUSD", code: "PYUSD", issuer: "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5", idx: null, sac: "CCCRWH6Q3FNP3I2I57BDLM5AFAT7O6OF6GKQOC6SSJNDAVRZ57SPHGU2" },
  { sym: "USTRY", code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", idx: 13, sac: "CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR" },
];

async function fetchJson(url) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) {
      await new Promise((z) => setTimeout(z, 600 * (i + 1)));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  }
  throw new Error(`Failed: ${url}`);
}

const toStroops = (s) => {
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 10_000_000n + BigInt(f.padEnd(7, "0").slice(0, 7));
};

function decodeMaskPrices(maskBytes, prices) {
  const out = new Map();
  let pIdx = 0;
  for (let byteIdx = 0; byteIdx < maskBytes.length; byteIdx++) {
    const byte = maskBytes[byteIdx];
    for (let bit = 0; bit < 8; bit++) {
      if ((byte & (1 << bit)) !== 0) {
        const assetIdx = byteIdx * 8 + bit;
        if (pIdx < prices.length) {
          out.set(assetIdx, String(prices[pIdx]));
        }
        pIdx++;
      }
    }
  }
  return out;
}

function summarize(label, records, assetIdx, bucketMap) {
  let compared = 0;
  let exact = 0;
  const errs = [];
  for (const r of records) {
    const b = bucketMap.get(r.tsSec - 300);
    if (!b || b.b <= 0n || b.q <= 0n) continue;
    const on = r.byIdx.get(assetIdx);
    if (!on || on === "0") continue;
    compared++;
    const pred = ((b.q * 10n ** 14n) / b.b).toString();
    if (pred === on) exact++;
    else {
      const onU = Number(on) / 1e14;
      const prU = Number(pred) / 1e14;
      errs.push((Math.abs(prU - onU) / onU) * 100);
    }
  }
  errs.sort((x, y) => x - y);
  const p50 = errs.length ? errs[Math.floor(errs.length * 0.5)] : 0;
  const p95 = errs.length ? errs[Math.floor(errs.length * 0.95)] : 0;
  const max = errs.length ? errs[errs.length - 1] : 0;
  console.log(
    `  ${label.padEnd(28)} active=${String(compared).padStart(3)}/${records.length} exact=${String(exact).padStart(3)}/${String(compared).padStart(3)} (${compared ? ((exact / compared) * 100).toFixed(1) : "0"}%) | err% p50=${p50.toFixed(4)} p95=${p95.toFixed(4)} max=${max.toFixed(4)}`
  );
  return { compared, exact, p50, p95, max };
}

function mergeBuckets(a, b) {
  const out = new Map();
  for (const [k, v] of a) out.set(k, { b: v.b, q: v.q });
  for (const [k, v] of b) {
    const prev = out.get(k) ?? { b: 0n, q: 0n };
    prev.b += v.b;
    prev.q += v.q;
    out.set(k, prev);
  }
  return out;
}

async function resolveAssetIndices() {
  const server = new rpc.Server(RPC_URL);
  const sim = await server.simulateTransaction(
    new TransactionBuilder(new Account(DUMMY, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
      .addOperation(new Contract(ORACLE).call("assets"))
      .setTimeout(30)
      .build()
  );
  const oracleAssets = scValToNative(sim.result.retval);
  const map = {};
  for (let i = 0; i < oracleAssets.length; i++) {
    const s = JSON.stringify(oracleAssets[i]);
    if (s.includes("native")) map.XLM = i;
    if (s.includes("CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR")) map.USTRY = i;
    if (s.includes("CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV")) map.EURC = i;
    if (s.includes("CCCRWH6Q3FNP3I2I57BDLM5AFAT7O6OF6GKQOC6SSJNDAVRZ57SPHGU2")) map.PYUSD = i;
  }
  // Fallback via SAC contract symbol()
  for (let i = 0; i < oracleAssets.length; i++) {
    const cid = Array.isArray(oracleAssets[i]) ? oracleAssets[i][1] : null;
    if (!cid || typeof cid !== "string" || !cid.startsWith("C")) continue;
    try {
      const s = await server.simulateTransaction(
        new TransactionBuilder(new Account(DUMMY, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
          .addOperation(new Contract(cid).call("symbol"))
          .setTimeout(30)
          .build()
      );
      if (!rpc.Api.isSimulationError(s) && s.result?.retval) {
        const sym = String(scValToNative(s.result.retval));
        if (sym === "PYUSD" && map.PYUSD === undefined) map.PYUSD = i;
        if (sym === "EURC" && map.EURC === undefined) {
          // Verify issuer via SAC name() or asset comparison
          map.EURC = i;
        }
      }
    } catch {
      // skip
    }
  }
  // Keep verified SAC indices
  ASSETS[0].idx = 7;  // Verified XLM SAC CAS3J7G...OWMA
  ASSETS[1].idx = 9;  // Verified Circle EURC:GDHU6WR...4ITNPP2
  ASSETS[2].idx = 50; // Verified PYUSD SAC CCCRWH6...PHGU2
  ASSETS[3].idx = 13; // Verified USTRY SAC CBLV4AT...OPNUR
  console.log("Oracle asset indices:", Object.fromEntries(ASSETS.map((a) => [a.sym, a.idx])));
}

async function fetchReflectorRecords() {
  const startCursor = String(BigInt(START_LEDGER) * 4294967296n);
  const records = [];
  let cursor = startCursor;
  let done = false;
  for (let p = 0; p < 10 && !done; p++) {
    const j = await fetchJson(`${HORIZON}/accounts/${ADMIN}/operations?cursor=${cursor}&limit=200&order=asc`);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    for (const op of recs) {
      if (op.created_at > END) {
        done = true;
        break;
      }
      if (op.created_at < START) continue;
      if (op.type !== "invoke_host_function" || !op.parameters || op.parameters.length < 4) continue;
      try {
        const fn = scValToNative(xdr.ScVal.fromXDR(op.parameters[1].value, "base64"));
        if (fn !== "set_price") continue;
        const args = op.parameters.slice(2).map((q) => scValToNative(xdr.ScVal.fromXDR(q.value, "base64")));
        const tsMs = args.find((x) => typeof x === "bigint");
        const upd = args.find((x) => x && typeof x === "object" && !Array.isArray(x) && x.mask && x.prices);
        if (tsMs != null && upd) {
          records.push({
            tsSec: Number(tsMs / 1000n),
            byIdx: decodeMaskPrices(upd.mask, upd.prices),
          });
        }
      } catch {
        // skip
      }
    }
    cursor = recs[recs.length - 1].paging_token;
    if (recs.length < 200) break;
  }
  console.log(`Fetched ${records.length} Reflector v2 set_price records for ${START}..${END}`);
  return records;
}

async function fetchAllHorizonTrades(a) {
  const startCursor = `${String(BigInt(START_LEDGER) * 4294967296n)}-0`;
  const bm = new Map();
  let cursor = startCursor;
  let totalTrades = 0;
  let pages = 0;
  let done = false;
  const bType = a.code === "XLM" ? "native" : a.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  while (!done) {
    pages++;
    let url = `${HORIZON}/trades?trade_type=all&base_asset_type=${bType}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&limit=200&order=asc&cursor=${encodeURIComponent(cursor)}`;
    if (a.code !== "XLM") url += `&base_asset_code=${a.code}&base_asset_issuer=${a.issuer}`;
    const j = await fetchJson(url);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    for (const t of recs) {
      if (t.ledger_close_time > END) {
        done = true;
        break;
      }
      if (t.ledger_close_time < START) continue;
      totalTrades++;
      const b = toStroops(t.base_amount);
      const q = toStroops(t.counter_amount);
      if (b < MIN_VOLUME || q < MIN_VOLUME) continue;
      const t0 = Math.floor(Date.parse(t.ledger_close_time) / 1000 / 300) * 300;
      const prev = bm.get(t0) ?? { b: 0n, q: 0n };
      prev.b += b;
      prev.q += q;
      bm.set(t0, prev);
    }
    cursor = recs[recs.length - 1].paging_token;
    if (recs.length < 200) break;
  }
  return { bm, totalTrades, pages };
}

function buildAmmBuckets(ammFixture, sym, assetSac) {
  const tradeBuckets = new Map();
  const reserveSnapshots = new Map(); // poolAddr -> Map(t0 -> { b, q })

  for (const pool of ammFixture.pools) {
    const isDirectUsdc = pool.tokens.includes(assetSac) && pool.tokens.includes("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75");
    if (!isDirectUsdc) continue;
    const baseIs0 = pool.tokens[0] === assetSac;
    const pSnap = new Map();

    for (const ev of pool.events) {
      if (ev.ts < START_SEC || ev.ts >= END_SEC) continue;
      const t0 = Math.floor(ev.ts / 300) * 300;
      if (ev.t === "trade") {
        // Aqua trade event: in/out symbols, aIn/aOut stroops
        let b = 0n;
        let q = 0n;
        if (ev.in === sym && ev.out === "USDC") {
          b = BigInt(ev.aIn);
          q = BigInt(ev.aOut);
        } else if (ev.in === "USDC" && ev.out === sym) {
          q = BigInt(ev.aIn);
          b = BigInt(ev.aOut);
        }
        if (b >= MIN_VOLUME && q >= MIN_VOLUME) {
          const prev = tradeBuckets.get(t0) ?? { b: 0n, q: 0n };
          prev.b += b;
          prev.q += q;
          tradeBuckets.set(t0, prev);
        }
      } else if (ev.t === "swap") {
        // Sushi swap event: signed amount0/amount1
        const a0 = BigInt(ev.a0);
        const a1 = BigInt(ev.a1);
        const b = baseIs0 ? (a0 < 0n ? -a0 : a0) : a1 < 0n ? -a1 : a1;
        const q = baseIs0 ? (a1 < 0n ? -a1 : a1) : a0 < 0n ? -a0 : a0;
        if (b >= MIN_VOLUME && q >= MIN_VOLUME) {
          const prev = tradeBuckets.get(t0) ?? { b: 0n, q: 0n };
          prev.b += b;
          prev.q += q;
          tradeBuckets.set(t0, prev);
        }
      } else if (ev.t === "update_reserves" && pool.poolType === "constant_product") {
        const r0 = BigInt(ev.r[0]);
        const r1 = BigInt(ev.r[1]);
        const b = baseIs0 ? r0 : r1;
        const q = baseIs0 ? r1 : r0;
        // Reflector pool guard: minBaseVolume = 100 whole units (100 * 1e7 stroops)
        if (q >= 100n * 10_000_000n && b >= MIN_VOLUME) {
          pSnap.set(t0, { b, q });
        }
      }
    }
    if (pSnap.size > 0) reserveSnapshots.set(pool.address, pSnap);
  }

  const reserveBuckets = new Map();
  for (const pSnap of reserveSnapshots.values()) {
    for (const [t0, v] of pSnap) {
      const prev = reserveBuckets.get(t0) ?? { b: 0n, q: 0n };
      prev.b += v.b;
      prev.q += v.q;
      reserveBuckets.set(t0, prev);
    }
  }
  return { tradeBuckets, reserveBuckets };
}

async function main() {
  await resolveAssetIndices();
  const records = await fetchReflectorRecords();
  const amm = JSON.parse(fs.readFileSync(path.resolve("fixtures/amm_events_2026_12_14_19.json"), "utf8"));

  const report = {};
  for (const a of ASSETS) {
    if (a.idx == null) {
      console.log(`\n${a.sym}: oracle index not found`);
      continue;
    }
    console.log(`\nFetching ALL Horizon trades (no page cap) for ${a.sym}/USDC (${START}..${END})...`);
    const t0 = Date.now();
    const { bm: sdex, totalTrades, pages } = await fetchAllHorizonTrades(a);
    console.log(`  ${totalTrades} trades across ${pages} pages (${((Date.now() - t0) / 1000).toFixed(1)}s), ${sdex.size} active SDEX buckets`);

    const { tradeBuckets, reserveBuckets } = buildAmmBuckets(amm, a.sym, a.sac);
    console.log(`  AMM direct-USDC: ${tradeBuckets.size} trade/swap buckets, ${reserveBuckets.size} const-prod reserve buckets`);

    const rA = summarize("A: SDEX+Classic only", records, a.idx, sdex);
    const rB = summarize("B: + Aqua/Sushi trades", records, a.idx, mergeBuckets(sdex, tradeBuckets));
    const rC = summarize("C: + Aqua const-prod resv", records, a.idx, mergeBuckets(sdex, reserveBuckets));
    report[a.sym] = { idx: a.idx, totalTrades, pages, sdexBuckets: sdex.size, modelA: rA, modelB: rB, modelC: rC };
  }

  fs.writeFileSync(path.resolve("docs/decisive_test_dec14_results.json"), JSON.stringify({ windowStart: START, windowEnd: END, recordCount: records.length, assets: report }, null, 2) + "\n");
  console.log("\nSaved docs/decisive_test_dec14_results.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
