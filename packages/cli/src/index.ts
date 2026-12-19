#!/usr/bin/env node
import { loadYieldBloxFixtures, fetchLiveAssetStats } from "../../data/src/index.js";
import { ATTACK_OFFER_TX, FIRST_BORROW_TIME, replayYieldBlox } from "../../engine/src/index.js";
import { scanBlendPool } from "../../blend/src/index.js";
import { emitWatchEvent, evaluateWatchSnapshot, pollHorizonOnce } from "./watch.js";
import { formatListingReport, oneLineError } from "./report.js";
import {
  formatAuditMarkdown,
  runLiveOracleAudit,
  runLiveOracleWatch,
  runOracleWatchReplayYieldBlox,
} from "./oracle.js";

function usage(): void {
  console.log(`Thin Ice - Oracle-manipulation risk radar for Stellar lending pools (read-only)

Usage:
  thinice replay yieldblox [--json]
  thinice metric <ASSET...> [--json | --report]
  thinice scan <POOL_CONTRACT_ID> [--full] [--json]
  thinice watch <CODE:ISSUER> [--webhook <URL>] [--once] [--interval <sec>]
  thinice watch --replay [--webhook <URL>]
  thinice oracle watch [--pool <POOL_ID>] [--full] [--log <FILE>] [--webhook <URL>] [--min-severity info|warning|critical] [--once] [--interval <sec>]
  thinice oracle watch --replay yieldblox [--pool historical] [--full] [--min-severity info|warning|critical]
  thinice oracle audit --days <N>
`);
}

function getFlagValue(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
  return undefined;
}

function redactPool(id: string, full: boolean): string {
  if (full) return id;
  return `${id.slice(0, 6)}...${id.slice(-4)} (use --full to show address locally)`;
}

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const reportFlag = args.includes("--report");
const fullFlag = args.includes("--full");
const replayFlag = args.includes("--replay");
const onceFlag = args.includes("--once");
const webhookUrl = getFlagValue(args, "--webhook");
const logPath = getFlagValue(args, "--log");
const poolArg = getFlagValue(args, "--pool");
const daysArg = getFlagValue(args, "--days");
const intervalSec = Number(getFlagValue(args, "--interval") ?? "60");
const jumpArg = getFlagValue(args, "--jump");
const devArg = getFlagValue(args, "--dev");
const thinArg = getFlagValue(args, "--thin");
const minSeverityArg = getFlagValue(args, "--min-severity");
const skipIdx = new Set<number>();
for (const name of ["--webhook", "--interval", "--log", "--pool", "--days", "--jump", "--dev", "--thin", "--min-severity"]) {
  const i = args.indexOf(name);
  if (i >= 0 && i + 1 < args.length) skipIdx.add(i + 1);
}
const positional = args.filter((a, i) => !a.startsWith("--") && !skipIdx.has(i));

const cmd = positional[0];

if (!cmd || cmd === "help") {
  usage();
  process.exit(0);
}

if (cmd === "replay") {
  const target = positional[1] ?? "yieldblox";
  if (target !== "yieldblox") {
    console.error(`Unknown replay target '${target}'. Supported: yieldblox`);
    process.exit(1);
  }
  const { trades, detectability } = loadYieldBloxFixtures();
  const result = replayYieldBlox(trades, detectability.t5Days);

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const predUsd = (Number(result.predictedPrice) / 1e14).toFixed(6);
    const onchainUsd = (Number(result.onchainPrice) / 1e14).toFixed(6);
    console.log("=== THIN ICE: YIELDBLOX REPLAY (OFFLINE FIXTURES) ===");
    console.log(`Predicted Reflector 300s VWAP [00:10, 00:15): $${predUsd} (raw: ${result.predictedPrice})`);
    console.log(`Verified on-chain set_price (admin tx):       $${onchainUsd} (raw: ${result.onchainPrice})`);
    console.log(`Error: ${result.errorPct.toFixed(4)}% (threshold: <= 0.02%)`);
    console.log("\n=== DAILY USTRY/USDC PRINT-TO-MOVE (FEB 15-21, 2026) ===");
    for (const d of result.daily) {
      console.log(
        `  ${d.date}  vol=$${d.usdVolume.toFixed(2).padStart(6)}  p50_print_10x=$${d.p50Print10x.toFixed(4).padStart(7)}  buckets_under_1k=${d.pctBucketsUnder1k.toFixed(1)}%`
      );
    }
    console.log("\n=== ALERT TIMELINE ===");
    for (const e of result.timeline) {
      const lead = e.secondsBeforeFirstBorrow != null && e.secondsBeforeFirstBorrow > 0
        ? ` [-${Math.round(e.secondsBeforeFirstBorrow / 60)}m before 1st borrow]`
        : "";
      const tx = e.txHash ? ` tx=${e.txHash.slice(0, 12)}...` : "";
      console.log(`  ${e.t}  [${e.visibility.padEnd(13)}] ${e.kind.padEnd(21)}${lead}${tx}\n    ${e.detail}`);
    }
  }
} else if (cmd === "metric") {
  const assets = positional.slice(1);
  if (assets.length === 0) {
    console.error("Specify one or more asset symbols, e.g.: thinice metric XLM USDC EURC USTRY");
    process.exit(1);
  }
  const results = [];
  for (const a of assets) {
    try {
      results.push(await fetchLiveAssetStats(a, 24));
    } catch (err) {
      console.error(`Error fetching metric for ${a}: ${oneLineError(err)}`);
      process.exit(1);
    }
  }
  if (reportFlag) {
    console.log(results.map((r) => formatListingReport(r)).join("\n---\n\n"));
  } else if (asJson) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log("=== THIN ICE: LIVE 24H ASSET ORACLE STATS (SDEX/USDC, 300s) ===");
    for (const r of results) {
      const noTrades = r.pctEmptyBuckets >= 100 && r.printToMove.k10 === 0 ? " (no trades in 24h window)" : "";
      console.log(
        `  ${r.asset.padEnd(7)} empty=${r.pctEmptyBuckets.toFixed(1).padStart(5)}%  2x=$${r.printToMove.k2.toFixed(2).padStart(9)}  10x=$${r.printToMove.k10.toFixed(2).padStart(10)}  100x=$${r.printToMove.k100.toFixed(2).padStart(11)}${noTrades}`
      );
    }
  }
} else if (cmd === "scan") {
  const poolId = positional[1];
  if (!poolId) {
    console.error("Specify a Blend V2 pool contract ID: thinice scan <POOL_ID> [--full] [--json]");
    process.exit(1);
  }
  const result = await scanBlendPool(poolId);
  const display = { ...result, pool: redactPool(result.pool, fullFlag) };
  if (asJson) {
    console.log(JSON.stringify(display, null, 2));
  } else {
    console.log(`=== THIN ICE: BLEND V2 POOL SCAN (READ-ONLY) ===`);
    console.log(`Pool:   ${display.pool}`);
    console.log(`Status: ${display.status} | Worst grade: ${display.worst}`);
    console.log("");
    for (const r of display.reserves) {
      const note = r.reason ? ` (${r.reason})` : "";
      console.log(
        `  ${r.asset.padEnd(7)} cF=${r.cFactor.toFixed(2)} lF=${r.lFactor.toFixed(2)} maxDrain=$${r.maxDrainUsd.toFixed(0).padStart(9)} exploitability=${r.exploitability.toFixed(1).padStart(10)} grade=${r.grade}${note}`
      );
    }
    console.log("\nNote: Grades are a heuristic (A-F). Live scan output stays local; do not publish ranked exploitable pools.");
  }
} else if (cmd === "watch") {
  if (replayFlag) {
    const { trades } = loadYieldBloxFixtures();
    const preBorrow = trades.filter((t) => t.ledger_close_time < FIRST_BORROW_TIME);
    const events = evaluateWatchSnapshot({
      asset: "USTRY/USDC",
      referencePrice: 1.0574,
      offers: [{ id: ATTACK_OFFER_TX, price: 106.7372828, lastModifiedTime: "2026-02-21T23:38:51Z" }],
      trades: preBorrow,
      nowMs: Date.parse("2026-02-22T00:15:00Z"),
    });
    for (const ev of events) {
      await emitWatchEvent(ev, webhookUrl);
    }
  } else {
    const spec = positional[1];
    if (!spec) {
      console.error("Specify <CODE:ISSUER> or --replay");
      process.exit(1);
    }
    const seen = new Set<string>();
    const pollMs = Math.max(5, Number.isFinite(intervalSec) ? intervalSec : 60) * 1000;
    try {
      await pollHorizonOnce(spec, seen, webhookUrl);
    } catch (err) {
      console.error(`Error watching ${spec}: ${oneLineError(err)}`);
      process.exit(1);
    }
    if (!onceFlag) {
      for (;;) {
        await new Promise((r) => setTimeout(r, pollMs));
        await pollHorizonOnce(spec, seen, webhookUrl).catch((err) => {
          process.stderr.write(`watch poll error: ${oneLineError(err)}\n`);
        });
      }
    }
  }
} else if (cmd === "oracle") {
  const sub = positional[1];
  const thresholds = {
    ...(jumpArg ? { jumpMultiple: Number(jumpArg) } : {}),
    ...(devArg ? { deviationTolerancePct: Number(devArg) } : {}),
    ...(thinArg ? { thinBucketUsd: Number(thinArg) } : {}),
  };
  if (sub === "watch") {
    const minSev =
      minSeverityArg === "info" || minSeverityArg === "warning" || minSeverityArg === "critical"
        ? minSeverityArg
        : undefined;
    if (replayFlag) {
      const target = positional[2] ?? "yieldblox";
      if (target !== "yieldblox") {
        console.error(`Unknown oracle replay target '${target}'. Supported: yieldblox`);
        process.exit(1);
      }
      const { alerts } = runOracleWatchReplayYieldBlox({
        poolHistorical: poolArg === "historical",
        fullPoolId: fullFlag,
        thresholds,
      });
      for (const a of alerts) {
        if (minSev && (minSev === "critical" ? a.severity !== "critical" : minSev === "warning" ? a.severity === "info" : false)) {
          continue;
        }
        process.stdout.write(JSON.stringify(a) + "\n");
      }
    } else {
      try {
        await runLiveOracleWatch({
          poolId: poolArg,
          fullPoolId: fullFlag,
          logPath,
          webhookUrl,
          intervalSec: Number(getFlagValue(args, "--interval") ?? "30"),
          once: onceFlag,
          minSeverity: minSev ?? "warning",
          thresholds,
        });
      } catch (err) {
        console.error(`Error in oracle watch: ${oneLineError(err)}`);
        process.exit(1);
      }
    }
  } else if (sub === "audit") {
    const days = Number(daysArg ?? "1");
    try {
      const { jsonPath, mdPath, report } = await runLiveOracleAudit(days);
      if (asJson) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatAuditMarkdown(report));
        console.error(`Saved reports: ${jsonPath}, ${mdPath}`);
      }
    } catch (err) {
      console.error(`Error in oracle audit: ${oneLineError(err)}`);
      process.exit(1);
    }
  } else {
    console.error("Usage: thinice oracle <watch|audit> ...");
    process.exit(1);
  }
} else {
  console.error(`Unknown command '${cmd}'.`);
  usage();
  process.exit(1);
}
