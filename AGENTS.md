# AGENTS.md — How to Run & Verify Thin Ice

Thin Ice is a TypeScript / Node.js (>=22.12) CLI and static dashboard with **zero API keys** and **no write transactions**.

## One-Command Offline Demo (no network required)

```bash
npm ci
npm run demo
```

Expected runtime: under 5 seconds. Replays the Feb 2026 YieldBlox exploit from pinned fixtures (`fixtures/`), prints the Reflector VWAP reproduction table, daily `print_to_move_10x` table (Feb 15–21), and alert timeline.

## Tests

```bash
npm run build
npm test
```

Includes the golden BigInt test verifying:
`53475699n * 10n ** 14n / 501003n === 10673728301028137n`
and full-bucket VWAP accuracy within `0.02%` of the reported on-chain value.

## Live Mainnet Commands (read-only, no keys)

```bash
npm run demo:live                                             # live 24h metrics for XLM, USDC, EURC, USTRY
npm run thinice -- replay yieldblox --json                    # JSON replay output
npm run thinice -- metric XLM USDC EURC USTRY --json          # live asset metrics JSON
npm run thinice -- scan CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS
npm run thinice -- scan <pool-id> --full --json               # include full pool address (keep local!)
```

## Repo Layout
- `contracts/types.ts` — frozen shared TypeScript types
- `packages/engine/` — Reflector `getVWAP` replica, `print_to_move`, alert rules, grading
- `packages/data/` — Horizon trades/aggregations loader, retry/backoff, pinned fixtures
- `packages/blend/` — Blend V2 pool config, oracle aggregator config, exposure calculation
- `packages/cli/` — `thinice` CLI (`replay`, `scan`, `metric`)
- `fixtures/` — pinned Feb 15–22, 2026 trade data and live control snapshots
- `web/` — static offline dashboard reading `web/report.json`
- `docs/` — methodology and demo script
