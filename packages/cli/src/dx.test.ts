import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

describe("developer DX examples", () => {
  it("webhook-receiver validates examples/oracle_alert_example.json and rejects malformed payloads", async () => {
    const modUrl = pathToFileURL(path.resolve(process.cwd(), "examples/webhook-receiver.mjs")).href;
    const { validateAlertPayload, formatNotificationText } = await import(modUrl);
    const example = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "examples/oracle_alert_example.json"), "utf8")
    );
    assert.deepEqual(validateAlertPayload(example), { ok: true });
    const text = formatNotificationText(example);
    assert.ok(text.includes("[Thin Ice |"));
    assert.ok(text.includes(example.asset.code));
    assert.ok(text.includes(example.record.txHash));

    assert.equal(validateAlertPayload({}).ok, false);
    assert.equal(validateAlertPayload({ ...example, record: {} }).ok, false);
  });

  it("examples/metric_xlm_eurc.json exposes printToMove.k10 for the CI collateral gate", () => {
    const rows = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "examples/metric_xlm_eurc.json"), "utf8")
    ) as { asset: string; printToMove?: { k10?: number } }[];
    assert.ok(rows.length >= 2);
    for (const r of rows) {
      assert.equal(typeof r.printToMove?.k10, "number");
      assert.ok((r.printToMove?.k10 ?? 0) > 500, `${r.asset} should exceed $500 sample floor`);
    }
  });
});
