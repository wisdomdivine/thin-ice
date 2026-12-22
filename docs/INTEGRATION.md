# Developer Integration Guide

Thin Ice is structured so you can reuse its pure risk math and monitoring alerts directly in TypeScript, CI pipelines, or webhook services without API keys or on-chain writes.

## 1. Programmatic TypeScript Usage

After `npm run build`, import pure, zero-I/O functions directly from `dist/packages/engine/src/index.js` (or `packages/engine/src/index.ts` inside a TypeScript workspace):

```ts
import {
  getVWAP,
  toStroops,
  printToMove,
  persistenceProbability,
  OracleWatchEvaluator,
  TARGET_DECIMALS,
} from "./dist/packages/engine/src/index.js";

// 1. Exact 14-decimal Reflector VWAP replica
const base = toStroops("0.0501003");
const quote = toStroops("5.3475699");
const price14 = getVWAP(quote, base, TARGET_DECIMALS); // 10673728301028137n

// 2. Minimum wash-print notional to bend a 300s bucket by 10x
const cost10x = printToMove(100, 10); // $900

// 3. Probability a manipulated record repeats across >=2 periods
const pPersist = persistenceProbability(0.785, 2); // 0.785

// 4. Evaluate any incoming Reflector set_price record
const evaluator = new OracleWatchEvaluator();
const alerts = evaluator.evaluateRecord(
  {
    tsSec: 1771719300,
    ledger: 61340315,
    createdAt: "2026-02-22T00:15:22Z",
    txHash: "56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51",
    prices: { "13": price14.toString() },
  },
  [{ code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC", index: 13 }],
  () => ({ trades: 1, usdVolume: 5.35, expectedPrice: Number(price14) / 1e14 })
);
```

See [docs/alert.schema.json](alert.schema.json) for the full JSON schema emitted by `OracleWatchEvaluator` and `thinice oracle watch`.

## 2. Automated CI Collateral Gate

Drop [examples/github-action-collateral-gate.yml](../examples/github-action-collateral-gate.yml) into `.github/workflows/` to run `thinice metric <CODE:ISSUER> --json` on a weekly schedule or on PRs. It fails the job if `printToMove.k10` falls below your configured USD threshold (default `$500`).

## 3. Webhook Receiver (Slack / Discord / PagerDuty)

Run [examples/webhook-receiver.mjs](../examples/webhook-receiver.mjs) as a starting point for receiving alerts from:

```bash
npm run thinice -- oracle watch --min-severity warning --webhook http://127.0.0.1:8787/alert
```

It validates incoming alert payloads, formats a concise notification message, and includes a commented stub where a pool admin's own responder service could wire in `set_status(On_Ice)` (not implemented or tested by Thin Ice).

## 4. Machine-Readable CLI Outputs

```bash
npm run thinice -- replay yieldblox --json
npm run thinice -- metric XLM EURC --json
npm run thinice -- oracle watch --replay yieldblox --pool historical
npm run thinice -- oracle audit --days 1
```

All outputs are read-only, deterministic for pinned fixtures, and require zero API keys.
