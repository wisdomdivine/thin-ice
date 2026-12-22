#!/usr/bin/env node
/**
 * Minimal, zero-dependency webhook receiver for `thinice oracle watch --webhook`.
 * Validates incoming alert payloads, formats a Slack/Discord-ready message, and
 * provides a stub hook where a pool admin can attach their own response logic.
 *
 * Usage:
 *   node examples/webhook-receiver.mjs
 *   # optional: PORT=8787 SLACK_WEBHOOK_URL=https://... node examples/webhook-receiver.mjs
 */
import http from "node:http";

const PORT = Number(process.env.PORT ?? 8787);
const REQUIRED_FIELDS = ["t", "kind", "severity", "asset", "record", "evidence"];

export function validateAlertPayload(body) {
  if (!body || typeof body !== "object") return { ok: false, reason: "Body must be a JSON object" };
  for (const field of REQUIRED_FIELDS) {
    if (!(field in body)) return { ok: false, reason: `Missing required field: ${field}` };
  }
  if (!body.asset?.code || body.asset?.index === undefined) {
    return { ok: false, reason: "asset.code and asset.index are required" };
  }
  if (!body.record?.txHash || typeof body.record?.ts !== "number") {
    return { ok: false, reason: "record.txHash and numeric record.ts are required" };
  }
  return { ok: true };
}

export function formatNotificationText(alert) {
  const poolLine = alert.pool
    ? `\nPool status: ${alert.pool.poolStatus} | Exposure basis: $${Number(alert.pool.exposureBasisUsd ?? 0).toLocaleString("en-US")}\nRunbook: ${alert.pool.runbook}`
    : "";
  return (
    `[Thin Ice | ${String(alert.severity).toUpperCase()}] ${alert.kind} on ${alert.asset.code} (idx ${alert.asset.index})\n` +
    `Time: ${alert.t} | Tx: https://horizon.stellar.org/transactions/${alert.record.txHash}\n` +
    `Evidence: ${alert.evidence}${poolLine}`
  );
}

export function createWebhookServer() {
  return http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/alert") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "POST /alert only" }));
      return;
    }
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 64_000) req.destroy();
    });
    req.on("end", () => {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON" }));
        return;
      }
      const check = validateAlertPayload(parsed);
      if (!check.ok) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: check.reason }));
        return;
      }
      const text = formatNotificationText(parsed);
      console.log("\n" + text + "\n");

      // Optional forward hook (uncomment when deploying your own responder):
      // if (parsed.severity === "critical" && parsed.kind === "JUMP") {
      //   // Pool admin action: review and call Blend set_status(On_Ice).
      //   // Not implemented or executed by Thin Ice.
      // }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: true, kind: parsed.kind, asset: parsed.asset.code }));
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createWebhookServer();
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Thin Ice webhook receiver listening on http://127.0.0.1:${PORT}/alert`);
  });
}
