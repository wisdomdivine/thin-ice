#!/usr/bin/env node
/**
 * Append-only SDEX order-book snapshot recorder (read-only, no secrets).
 * Snapshots top asks and bids (including last_modified_time when available) for
 * XLM, USDC (via XLM/USDC), EURC, PYUSD, and USTRY to fixtures/orderbook-log/snapshots.jsonl.
 *
 * Rule: EXTREME_OFFER_NEW = ask >= 10x mid AND (created/modified in last 60 minutes OR new since previous snapshot).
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

// Load previous snapshot keys per asset for EXTREME_OFFER_NEW detection
const prevExtremeKeys = new Map();
if (fs.existsSync(OUT_FILE)) {
  const lines = fs.readFileSync(OUT_FILE, "utf8").trim().split("\n").filter(Boolean);
  for (const l of lines) {
    try {
      const r = JSON.parse(l);
      if (r.asset && Array.isArray(r.extreme10xOffers)) {
        prevExtremeKeys.set(r.asset, new Set(r.extreme10xOffers.map((o) => `${o.price}:${o.amount}`)));
      }
    } catch {
      // ignore malformed historical row
    }
  }
}

const nowMs = Date.now();
const ts = new Date(nowMs).toISOString();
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
  const asks = (ob.asks ?? []).map((a) => ({
    price: Number(a.price),
    amount: Number(a.amount),
  }));
  const bids = (ob.bids ?? []).map((b) => ({
    price: Number(b.price),
    amount: Number(b.amount),
  }));
  const bestAsk = asks[0]?.price ?? null;
  const bestBid = bids[0]?.price ?? null;
  const mid = bestAsk != null && bestBid != null ? (bestAsk + bestBid) / 2 : bestAsk ?? bestBid ?? null;

  // Horizon /order_book omits last_modified_time; fetch /offers for asks to get last_modified_time on extreme offers
  const extreme10xOffers = [];
  if (mid != null) {
    const ext = asks.filter((a) => a.price >= 10 * mid);
    if (ext.length > 0) {
      const oq = new URLSearchParams({
        selling: p.code === "XLM" ? "native" : `${p.code}:${p.issuer}`,
        buying: `USDC:${USDC_ISSUER}`,
        limit: "200",
        order: "desc",
      });
      let offerMeta = [];
      try {
        const oj = await (await fetch(`${HORIZON}/offers?${oq}`)).json();
        offerMeta = oj._embedded?.records ?? [];
      } catch {
        offerMeta = [];
      }
      const prevSet = prevExtremeKeys.get(p.asset) ?? new Set();
      for (const a of ext) {
        const match = offerMeta.find((o) => Math.abs(Number(o.price) - a.price) / a.price < 1e-6);
        const lastMod = match?.last_modified_time ?? null;
        const recent = lastMod != null && nowMs - Date.parse(lastMod) <= 60 * 60 * 1000;
        const isNew = !prevSet.has(`${a.price}:${a.amount}`);
        extreme10xOffers.push({
          price: a.price,
          amount: a.amount,
          last_modified_time: lastMod,
          isNew,
          isRecent60m: recent,
          isExtremeOfferNew: isNew || recent,
        });
      }
    }
  }

  rows.push({
    ts,
    asset: p.asset,
    ...(p.note ? { note: p.note } : {}),
    bestBid,
    bestAsk,
    mid,
    askCount: asks.length,
    bidCount: bids.length,
    extreme10xAsks: extreme10xOffers.length,
    extremeOfferNewCount: extreme10xOffers.filter((o) => o.isExtremeOfferNew).length,
    extreme10xOffers: extreme10xOffers.slice(0, 10),
    topAsks: asks.slice(0, 5),
    topBids: bids.slice(0, 5),
  });
}

fs.appendFileSync(OUT_FILE, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
console.log(`Appended ${rows.length} orderbook snapshots at ${ts} -> fixtures/orderbook-log/snapshots.jsonl`);
