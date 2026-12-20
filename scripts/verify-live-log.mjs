#!/usr/bin/env node
/**
 * Randomly samples up to 50 alert records (or all if fewer) from logs/oracle-watch.jsonl,
 * re-fetches each txHash from Horizon (/transactions/{hash}/operations), decodes set_price
 * with our shared v1/v2 decoder, and verifies ts, asset index, and price match the log.
 */
import fs from "node:fs";
import path from "node:path";
import { decodeSetPriceOperation } from "../dist/packages/data/src/oracle.js";

const HORIZON = "https://horizon.stellar.org";
const file = process.argv[2] ?? path.resolve("logs/oracle-watch.jsonl");
if (!fs.existsSync(file)) {
  console.error(`Log file not found: ${file}`);
  process.exit(1);
}

const lines = fs
  .readFileSync(file, "utf8")
  .split("\n")
  .filter((l) => l.trim());

// Dedupe by (txHash, asset.index)
const unique = new Map();
for (const line of lines) {
  try {
    const a = JSON.parse(line);
    if (a.record?.txHash && a.asset?.index !== undefined && a.record?.price > 0) {
      unique.set(`${a.record.txHash}:${a.asset.index}`, a);
    }
  } catch {
    // skip malformed line
  }
}

const pool = [...unique.values()];
for (let i = pool.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const sample = pool.slice(0, 50);

let pass = 0;
let fail = 0;
const results = [];

for (const a of sample) {
  const txHash = a.record.txHash;
  const idx = a.asset.index;
  try {
    const j = await fetch(`${HORIZON}/transactions/${txHash}/operations`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    const op = (j._embedded?.records ?? []).find((r) => r.type === "invoke_host_function");
    const decoded = op ? decodeSetPriceOperation(op) : null;
    if (!decoded) {
      fail++;
      results.push({ status: "FAIL", txHash, idx, reason: "could not decode set_price" });
      console.log(`FAIL ${txHash.slice(0, 10)}... idx=${idx} (could not decode set_price)`);
      continue;
    }
    const rawOnChain = decoded.prices[String(idx)];
    const onChainUsd = rawOnChain ? Number(rawOnChain) / 1e14 : NaN;
    const tsOk = decoded.tsSec === a.record.ts;
    const priceDiff = Number.isFinite(onChainUsd) ? Math.abs(onChainUsd - a.record.price) : Infinity;
    const priceOk = priceDiff <= Math.max(1e-10, a.record.price * 1e-9);
    if (tsOk && priceOk) {
      pass++;
      results.push({ status: "PASS", txHash, idx, ts: decoded.tsSec, price: onChainUsd });
      console.log(`PASS ${txHash.slice(0, 10)}... ${a.asset.code}[${idx}] ts=${decoded.tsSec} price=$${onChainUsd.toFixed(6)}`);
    } else {
      fail++;
      results.push({ status: "FAIL", txHash, idx, reason: `tsOk=${tsOk} priceDiff=${priceDiff}` });
      console.log(`FAIL ${txHash.slice(0, 10)}... ${a.asset.code}[${idx}] tsOk=${tsOk} priceDiff=${priceDiff}`);
    }
  } catch (err) {
    fail++;
    results.push({ status: "FAIL", txHash, idx, reason: String(err) });
    console.log(`FAIL ${txHash.slice(0, 10)}... idx=${idx} (${String(err)})`);
  }
}

console.log(JSON.stringify({ sampled: sample.length, pass, fail }, null, 2));
if (fail > 0) process.exit(1);
