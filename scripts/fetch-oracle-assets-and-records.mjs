#!/usr/bin/env node
/**
 * Fetches and pins:
 * 1. fixtures/oracle_assets.json: all assets() entries of Reflector CALI2BY... mapped
 *    from SAC contract ID to CODE:ISSUER via contract name()/symbol() (never symbol alone).
 * 2. fixtures/reflector_set_price_2026_12_14_19.json: every v2 set_price record from
 *    admin GC2M2UTZ... for 2026-12-14T00:00:00Z .. 2026-12-19T00:00:00Z.
 * Updates fixtures/MANIFEST.sha256. Read-only, zero API keys.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { rpc, Contract, TransactionBuilder, Account, Networks, BASE_FEE, xdr, scValToNative } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon.stellar.org";
const RPC_URL = "https://mainnet.sorobanrpc.com";
const ORACLE = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
const ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";
const DUMMY = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const START_ISO = "2026-12-14T00:00:00Z";
const END_ISO = "2026-12-19T00:00:00Z";
const START_LEDGER = 65983023;
const MANIFEST_FILE = path.resolve("fixtures/MANIFEST.sha256");

const server = new rpc.Server(RPC_URL);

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

async function trySim(contractId, method) {
  try {
    const tx = new TransactionBuilder(new Account(DUMMY, "0"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.PUBLIC,
    })
      .addOperation(new Contract(contractId).call(method))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) return null;
    return String(scValToNative(sim.result.retval));
  } catch {
    return null;
  }
}

function parseCodeIssuer(nameStr, symStr) {
  if (nameStr === "native" || symStr === "native") return { code: "XLM", issuer: null };
  if (nameStr && nameStr.includes(":")) {
    const [code, issuer] = nameStr.split(":");
    if (code && issuer && issuer.startsWith("G")) return { code, issuer };
  }
  return { code: symStr ?? nameStr ?? "UNKNOWN", issuer: null };
}

function decodeMaskPrices(maskBytes, prices) {
  const byIdx = {};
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

function updateManifest(relPath, content) {
  const hash = crypto.createHash("sha256").update(content).digest("hex");
  const lines = fs
    .readFileSync(MANIFEST_FILE, "utf8")
    .split("\n")
    .filter((l) => l.trim() && !l.endsWith(`  ${relPath}`));
  lines.push(`${hash}  ${relPath}`);
  lines.sort((a, b) => a.split("  ")[1].localeCompare(b.split("  ")[1]));
  fs.writeFileSync(MANIFEST_FILE, lines.join("\n") + "\n");
  return hash;
}

async function main() {
  // 1. Resolve all oracle assets()
  console.log("Reading Reflector CALI2BY... assets()...");
  const tx = new TransactionBuilder(new Account(DUMMY, "0"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(new Contract(ORACLE).call("assets"))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
    throw new Error("Failed to read oracle assets()");
  }
  const rawAssets = scValToNative(sim.result.retval);
  const assets = [];
  for (let i = 0; i < rawAssets.length; i++) {
    const entry = rawAssets[i];
    const kind = Array.isArray(entry) ? String(entry[0]) : "Other";
    const contractId = Array.isArray(entry) ? String(entry[1]) : String(entry);
    const [name, symbol] = await Promise.all([trySim(contractId, "name"), trySim(contractId, "symbol")]);
    const { code, issuer } = parseCodeIssuer(name, symbol);
    assets.push({ index: i, kind, contractId, code, issuer, sacName: name, sacSymbol: symbol });
  }
  const eurcMatches = assets.filter((a) => a.code === "EURC" || a.sacSymbol === "EURC");
  console.log(`Resolved ${assets.length} oracle assets. EURC symbol matches:`, eurcMatches.map((a) => `${a.index}:${a.code}:${a.issuer?.slice(0, 6)}`));

  const assetsOut = {
    oracle: ORACLE,
    capturedAt: new Date().toISOString(),
    count: assets.length,
    assets,
  };
  const assetsBody = JSON.stringify(assetsOut, null, 2) + "\n";
  fs.writeFileSync(path.resolve("fixtures/oracle_assets.json"), assetsBody);
  const assetsHash = updateManifest("fixtures/oracle_assets.json", assetsBody);
  console.log(`Wrote fixtures/oracle_assets.json (sha256=${assetsHash})`);

  // 2. Fetch all set_price operations from ADMIN for 2026-12-14 .. 2026-12-19
  console.log(`Fetching set_price records ${START_ISO} .. ${END_ISO}...`);
  let cursor = String(BigInt(START_LEDGER) * 4294967296n);
  const records = [];
  let done = false;
  let pages = 0;
  while (!done && pages < 30) {
    pages++;
    const j = await fetchJson(`${HORIZON}/accounts/${ADMIN}/operations?cursor=${cursor}&limit=200&order=asc&include_failed=false`);
    const recs = j._embedded?.records ?? [];
    if (!recs.length) break;
    for (const op of recs) {
      if (op.created_at >= END_ISO) {
        done = true;
        break;
      }
      if (op.created_at < START_ISO) continue;
      if (op.type !== "invoke_host_function" || !op.parameters || op.parameters.length < 4) continue;
      try {
        const fn = scValToNative(xdr.ScVal.fromXDR(op.parameters[1].value, "base64"));
        if (fn !== "set_price") continue;
        const args = op.parameters.slice(2).map((q) => scValToNative(xdr.ScVal.fromXDR(q.value, "base64")));
        const tsMs = args.find((x) => typeof x === "bigint");
        const upd = args.find((x) => x && typeof x === "object" && !Array.isArray(x) && x.mask && x.prices);
        const flat = args.find((x) => Array.isArray(x));
        if (tsMs == null) continue;
        const ledger = Number(BigInt(op.paging_token) >> 32n);
        let format = "v2";
        let prices = {};
        if (upd) {
          prices = decodeMaskPrices(upd.mask, upd.prices);
        } else if (flat) {
          format = "v1";
          flat.forEach((v, i) => { prices[String(i)] = String(v); });
        } else {
          continue;
        }
        records.push({
          tsSec: Number(tsMs / 1000n),
          ledger,
          createdAt: op.created_at,
          txHash: op.transaction_hash,
          format,
          prices,
        });
      } catch {
        // ignore unparseable op
      }
    }
    cursor = recs[recs.length - 1].paging_token;
    if (recs.length < 200) break;
  }

  const recsOut = {
    oracle: ORACLE,
    admin: ADMIN,
    windowStart: START_ISO,
    windowEnd: END_ISO,
    capturedAt: new Date().toISOString(),
    recordCount: records.length,
    records,
  };
  const recsBody = JSON.stringify(recsOut);
  fs.writeFileSync(path.resolve("fixtures/reflector_set_price_2026_12_14_19.json"), recsBody);
  const recsHash = updateManifest("fixtures/reflector_set_price_2026_12_14_19.json", recsBody);
  console.log(`Wrote fixtures/reflector_set_price_2026_12_14_19.json (${records.length} records, ${(recsBody.length / 1024).toFixed(1)} KB, sha256=${recsHash})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
