import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { formatListingReport, oneLineError } from "./report.js";

describe("listing report and error formatting", () => {
  it("formats a one-page markdown listing report with heuristic grade B cap", () => {
    const md = formatListingReport({
      asset: "USTRY/USDC",
      oracle: "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M",
      resolution: 300,
      pctEmptyBuckets: 50,
      printToMove: { k2: 10, k10: 90, k100: 990 },
      windowStart: 1797600000,
      windowEnd: 1797686400,
    });
    assert.ok(md.includes("Listing Report: USTRY/USDC"));
    assert.ok(md.includes("50.0%"));
    assert.ok(md.includes("P(N>=2) = 50.0%"));
    assert.ok(md.includes("$10.00"));
    assert.ok(md.includes("$90.00"));
    assert.ok(md.includes("$990.00"));
    assert.ok(md.includes("$900.00")); // 10 x p50 print_to_move_10x
    assert.ok(md.includes("heuristic, not a safety guarantee"));
  });

  it("formats errors onto a single line without stack traces", () => {
    assert.equal(oneLineError(new Error("fetch failed\n    at foo")), "fetch failed at foo");
  });

  it("exits non-zero with one-line error (no stack trace) on invalid watch asset spec", () => {
    const res = spawnSync(process.execPath, ["dist/packages/cli/src/index.js", "watch", "INVALID", "--once"], {
      encoding: "utf8",
    });
    assert.equal(res.status, 1);
    assert.ok(res.stderr.includes("Error watching INVALID:"));
    assert.ok(!res.stderr.includes("    at "));
  });

  it("exits non-zero with one-line error (no stack trace) on invalid metric asset", () => {
    const res = spawnSync(process.execPath, ["dist/packages/cli/src/index.js", "metric", "NOTREALASSET"], {
      encoding: "utf8",
    });
    assert.equal(res.status, 1);
    assert.ok(res.stderr.includes("Error fetching metric for NOTREALASSET:"));
    assert.ok(!res.stderr.includes("    at "));
  });
});
