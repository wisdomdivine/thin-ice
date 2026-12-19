#!/usr/bin/env node
/**
 * Append-only SDEX order-book snapshot recorder (read-only, no secrets).
 * Snapshots top asks and bids for XLM, USDC (via XLM/USDC), EURC, PYUSD, and USTRY
 * to fixtures/orderbook-log/snapshots.jsonl.
 */
import fs from "node:fs";
import path from "node:path";

const HORIZON = "https://horizon.stellar.org";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const PAIRS = [
  { asset: "XLM", code: "XLM", issuer: null },
  { asset: "USDC", code: "XLM", issuer: null, note: "measured via XLM/USDC" },
  { asset: "EURC", code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2" },
  { asset: "PYUSD", code: "PYUSD", issuer: "GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5" },
  { asset: "USTRY", code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" },
];

const OUT_DIR = path.resolve(process.cwd(), "fixtures/orderbook-log");
const OUT_FILE = path.join(OUT_DIR, "snapshots.jsonl");
fs.mkdirSync(OUT_DIR, { recursive: true });

const ts = new Date().toISOString();
const rows = [];

for (const p of PAIRS) {
  const q = new URLSearchParams({
    selling_asset_type: p.code === "XLM" ? "native" : p.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
    buying_asset_type: "credit_alphanum4",
    buying_asset_code: "USDC",
    buying_asset_issuer: USDC_ISSUER,
    limit: "50",
  });
  if (p.code !== "XLM" && p.issuer) {
    q.set("selling_asset_code", p.code);
    q.set("selling_asset_issuer", p.issuer);
  }
  const r = await fetch(`${HORIZON}/order_book?${q}`);
  if (!r.ok) {
    rows.push({ ts, asset: p.asset, error: `HTTP ${r.status}` });
    continue;
  }
  const ob = await r.json();
  const asks = (ob.asks ?? []).map((a) => ({ price: Number(a.price), amount: Number(a.amount) }));
  const bids = (ob.bids ?? []).map((b) => ({ price: Number(b.price), amount: Number(b.amount) }));
  const bestAsk = asks[0]?.price ?? null;
  const bestBid = bids[0]?.price ?? null;
  const mid = bestAsk != null && bestBid != null ? (bestAsk + bestBid) / 2 : bestAsk ?? bestBid ?? null;
  const extreme10x = mid != null ? asks.filter((a) => a.price >= 10 * mid).length : 0;
  const extreme5x = mid != null ? asks.filter((a) => a.price >= 5 * mid).length : 0;
  rows.push({
    ts,
    asset: p.asset,
    ...(p.note ? { note: p.note } : {}),
    bestBid,
    bestAsk,
    mid,
    askCount: asks.length,
    bidCount: bids.length,
    extreme5xAsks: extreme5x,
    extreme10xAsks: extreme10x,
    topAsks: asks.slice(0, 5),
    topBids: bids.slice(0, 5),
  });
}

fs.appendFileSync(OUT_FILE, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
console.log(`Appended ${rows.length} orderbook snapshots at ${ts} -> fixtures/orderbook-log/snapshots.jsonl`);
