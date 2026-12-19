import {
  bucketizeTrades,
  bucketToRecordTimestamp,
  detectExtremeOffer,
  detectOracleJump,
  detectWashPrint,
  getVWAP,
  REFLECTOR_RESOLUTION_SEC,
  TARGET_DECIMALS,
  type RawTrade,
} from "../../engine/src/index.js";

export const HORIZON_MAINNET = "https://horizon.stellar.org";
export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

export type WatchOffer = {
  id?: string;
  price: number;
  lastModifiedTime: string;
};

export type WatchEvent = {
  t: string;
  kind: "EXTREME_OFFER_NEW" | "WASH_PRINT" | "PREDICTED_RECORD_JUMP";
  asset: string;
  referencePrice: number;
  observedPrice: number;
  detail: string;
  notionalUsd?: number;
  recordTsSec?: number;
};

/**
 * Pure detector runner shared by live `thinice watch` and `--replay` mode.
 * Reuses detectExtremeOffer, detectWashPrint, and detectOracleJump from the engine.
 */
export function evaluateWatchSnapshot(params: {
  asset: string;
  referencePrice: number;
  offers: WatchOffer[];
  trades: RawTrade[];
  seenOfferIds?: Set<string>;
  nowMs?: number;
  maxOfferAgeSec?: number;
}): WatchEvent[] {
  const {
    asset,
    referencePrice,
    offers,
    trades,
    seenOfferIds = new Set<string>(),
    maxOfferAgeSec = 3600,
  } = params;
  const nowMs = params.nowMs ?? Date.now();
  const events: WatchEvent[] = [];

  for (const o of offers) {
    if (!detectExtremeOffer(o.price, referencePrice, 10)) continue;
    const modMs = Date.parse(o.lastModifiedTime);
    const isRecent = Number.isFinite(modMs) && nowMs - modMs <= maxOfferAgeSec * 1000;
    const isNew = o.id ? !seenOfferIds.has(o.id) : true;
    if (!isRecent && !isNew) continue;
    if (o.id) seenOfferIds.add(o.id);
    events.push({
      t: o.lastModifiedTime,
      kind: "EXTREME_OFFER_NEW",
      asset,
      referencePrice,
      observedPrice: o.price,
      detail: `Ask $${o.price.toFixed(6)} >= 10x ref $${referencePrice.toFixed(4)}`,
    });
  }

  for (const tr of trades) {
    const base = Number(tr.base_amount);
    const quote = Number(tr.counter_amount);
    if (base <= 0 || quote <= 0) continue;
    const price = quote / base;
    if (!detectWashPrint(price, quote, referencePrice, 3, 100)) continue;
    events.push({
      t: tr.ledger_close_time,
      kind: "WASH_PRINT",
      asset,
      referencePrice,
      observedPrice: price,
      notionalUsd: quote,
      detail: `Trade $${price.toFixed(6)} for $${quote.toFixed(4)} (>=3x ref, <=$100)`,
    });
  }

  const buckets = bucketizeTrades(trades, REFLECTOR_RESOLUTION_SEC);
  for (const b of buckets) {
    const vwap14 = getVWAP(BigInt(b.quoteVolume), BigInt(b.baseVolume), TARGET_DECIMALS);
    const vwapUsd = Number(vwap14) / 1e14;
    if (!detectOracleJump(vwapUsd, referencePrice, 3)) continue;
    const recordTsSec = bucketToRecordTimestamp(b.t0, REFLECTOR_RESOLUTION_SEC);
    events.push({
      t: new Date(recordTsSec * 1000).toISOString().replace(".000Z", "Z"),
      kind: "PREDICTED_RECORD_JUMP",
      asset,
      referencePrice,
      observedPrice: vwapUsd,
      recordTsSec,
      detail: `Bucket [${new Date(b.t0 * 1000).toISOString().slice(11, 16)}, ${new Date(b.t1 * 1000).toISOString().slice(11, 16)}) -> record ts ${recordTsSec} VWAP $${vwapUsd.toFixed(6)}`,
    });
  }

  return events.sort((a, b) => a.t.localeCompare(b.t));
}

export async function emitWatchEvent(ev: WatchEvent, webhookUrl?: string): Promise<void> {
  const line = JSON.stringify(ev);
  process.stdout.write(line + "\n");
  if (webhookUrl) {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: line,
    }).catch((err) => {
      process.stderr.write(`webhook error: ${String(err)}\n`);
    });
  }
}

export function parseCodeIssuer(spec: string): { code: string; issuer: string } {
  const [code, issuer] = spec.split(":");
  if (!code || !issuer || !issuer.startsWith("G")) {
    throw new Error(`Expected CODE:ISSUER, got '${spec}'`);
  }
  return { code, issuer };
}

export async function pollHorizonOnce(
  spec: string,
  seenOfferIds: Set<string>,
  webhookUrl?: string
): Promise<WatchEvent[]> {
  const { code, issuer } = parseCodeIssuer(spec);
  const bType = code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  const baseParams = `selling_asset_type=${bType}&selling_asset_code=${encodeURIComponent(code)}&selling_asset_issuer=${encodeURIComponent(issuer)}&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=${USDC_ISSUER}`;
  const tradeParams = `base_asset_type=${bType}&base_asset_code=${encodeURIComponent(code)}&base_asset_issuer=${encodeURIComponent(issuer)}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}`;

  const [tradesRes, offersRes] = await Promise.all([
    fetch(`${HORIZON_MAINNET}/trades?trade_type=all&${tradeParams}&order=desc&limit=50`).then((r) => r.json()),
    fetch(`${HORIZON_MAINNET}/offers?${baseParams}&order=desc&limit=50`).then((r) => r.json()),
  ]);

  const trades: RawTrade[] = (tradesRes._embedded?.records ?? []) as RawTrade[];
  const prices = trades
    .map((t) => (Number(t.base_amount) > 0 ? Number(t.counter_amount) / Number(t.base_amount) : 0))
    .filter((p) => p > 0)
    .sort((a, b) => a - b);
  const referencePrice = prices.length > 0 ? prices[Math.floor(prices.length / 2)] : 0;
  if (referencePrice <= 0) {
    process.stderr.write(`No trades found for ${code}/USDC\n`);
    return [];
  }

  const offers: WatchOffer[] = ((offersRes._embedded?.records ?? []) as any[]).map((o) => ({
    id: String(o.id),
    price: Number(o.price),
    lastModifiedTime: String(o.last_modified_time ?? new Date().toISOString()),
  }));

  const events = evaluateWatchSnapshot({
    asset: `${code}/USDC`,
    referencePrice,
    offers,
    trades,
    seenOfferIds,
  });
  for (const ev of events) {
    await emitWatchEvent(ev, webhookUrl);
  }
  return events;
}
