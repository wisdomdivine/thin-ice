# AGENTS.md - How to Run & Verify Thin Ice

Thin Ice is a TypeScript / Node.js (>=22.12) CLI and static dashboard with **zero API keys** and **no on-chain write transactions**.

## One-Command Offline Demo (no network required)

```bash
npm ci && npm run demo
```

Expected runtime: **`~4s`** (measured `3.45s` in a fresh clone). Replays the Feb 22, 2026 YieldBlox exploit from pinned fixtures (`fixtures/`), prints the Reflector 300s VWAP reproduction (`$106.737283`, raw `10673728301028137`, `0.0000%` error), the Feb 15-21 daily `print_to_move_10x` table, and the alert timeline.

## Tests

```bash
npm test
```

`pretest` runs `npm run build` automatically. Runs **`31/31` root tests across `11` suites** (plus `npm --prefix web test`: **`2/2`** shared-math parity tests), including:
- Exact 14-decimal integer match: `53475699n * 10n ** 14n / 501003n === 10673728301028137n`
- Full-week reproduction: **`553/553` (100.00%)** active Reflector `set_price` records matched to all 14 decimal digits (`MIN_VOLUME = 100` stroops)
- `cli.test.ts` verifying `web/public/report.json` replay and dual grades match CLI engine output
- `watch.test.ts` verifying `EXTREME_OFFER_NEW`, `WASH_PRINT`, and `PREDICTED_RECORD_JUMP` fire at exact YieldBlox timestamps
- SHA-256 fixture integrity against `fixtures/MANIFEST.sha256`

## Live Mainnet & Watch Commands (read-only, no keys)

```bash
npm run demo:live                                    # live 24h metrics for XLM, USDC, EURC, USTRY
npm run thinice -- replay yieldblox --json           # JSON replay output
npm run thinice -- metric XLM EURC --json            # live 24h print_to_move (k=2, 10, 100)
npm run thinice -- scan <POOL_CONTRACT_ID>           # address-based read-only Blend V2 scan
npm run thinice -- scan <POOL_CONTRACT_ID> --full    # show full pool address locally (do not publish)
npm run thinice -- watch <CODE:ISSUER>               # poll Horizon every 60s, emit JSONL alerts
npm run thinice -- watch --replay                    # replay YieldBlox fixtures as JSONL alerts
```

## Web Dashboard

```bash
npm run web:setup    # runs npm --prefix web ci
npm run web          # starts local Vite dev server
npm run web:build    # builds static bundle to web/dist/
node scripts/generate-web-report.mjs  # regenerates web/public/report.json
```

## Key Scripts (`scripts/`)
- `generate-web-report.mjs` - builds `web/public/report.json` from CLI + pinned fixtures
- `capture-screenshots.mjs` - headless `puppeteer-core` screenshot capture (`docs/screenshots/`)
- `decisive-test-dec14.mjs` - Dec 14, 2026 comparison (no Horizon page cap + pinned AMM events)
- `fetch-amm-events.mjs` - captures Aqua/SushiSwap V3 Soroban RPC events (`fixtures/amm_events_2026_12_14_19.json`)
- `watch-holdout-dec14-19.mjs` - 5-day holdout audit for `WASH_PRINT` and `PREDICTED_RECORD_JUMP`
- `record-orderbook.mjs` - 15-minute SDEX order-book snapshot recorder (`orderbook-log` branch)
- `list-blend-pools.mjs` - local read-only pool discovery (outputs to gitignored `.local-pools.json`)

## Repo Layout
- `contracts/types.ts` - frozen shared TypeScript types
- `packages/engine/` - Reflector `getVWAP` replica, `print_to_move`, alert rules, grading
- `packages/data/` - Horizon trades/aggregations loader, retry/backoff, pinned fixtures
- `packages/blend/` - Blend V2 pool config, oracle aggregator config, exposure calculation
- `packages/cli/` - `thinice` CLI (`replay`, `scan`, `metric`, `watch`)
- `fixtures/` - pinned Feb 15-22, 2026 trade data, Dec 14-19 AMM events, and SHA-256 manifest
- `web/` - static offline dashboard reading `web/public/report.json`
- `docs/` - methodology, validation guide, Reflector questions, demo script, screenshots
