# Thin Ice

[![CI](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml/badge.svg)](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml)

**A $5.35 trade set the price of a $10.8M pool. Thin Ice is a read-only oracle-manipulation risk radar for Stellar Blend V2 pools that reproduces it to the 14th digit and shows the weakness was visible for a week.**

---

## 30-Second Quickstart (offline, zero keys)

```bash
npm ci && npm run demo
```

Replays the Feb 22, 2026 YieldBlox exploit from SHA-256-verified pinned fixtures in `fixtures/`, prints the Reflector 300s VWAP reproduction (`$106.737283`, `0.0000%` error), the Feb 15-21 daily `print_to_move_10x` table, and the timeline split between `[public_trades]` and `[on_chain]`.

### Other Commands

```bash
npm test                                    # 20/20 tests across 7 suites
npm run demo:live                           # live 24h metrics for XLM, USDC, EURC, USTRY
npm run thinice -- replay yieldblox --json  # JSON replay report
npm run thinice -- metric XLM EURC          # live 24h print_to_move (k=2, 10, 100)
npm run thinice -- scan <POOL_ID>           # address-based read-only Blend V2 scan (redacted locally)
npm run thinice -- watch --replay           # emit JSONL alerts against YieldBlox fixtures
node scripts/generate-web-report.mjs        # regenerate web/public/report.json from CLI + fixtures
npm run web                                 # run static dashboard locally (zero CDN dependencies)
```

---

## Screenshots

![Thin Ice Timeline](docs/screenshots/timeline.png)
![Thin Ice Daily Print-to-Move](docs/screenshots/daily.png)
![Thin Ice Grades](docs/screenshots/grades.png)

---

## Judging Rubric Mapping

| Criterion | Evidence in this repo |
|---|---|
| **Working Product (30)** | `npm ci && npm run demo` runs offline in `~1s`; `.github/workflows/ci.yml` runs typecheck (root + `web/`), tests, demo, and clean-checkout verification; `thinice scan` and `thinice watch` run read-only against mainnet (Protocol 30, `@stellar/stellar-sdk@17.4.0`). |
| **Innovation (25)** | Full-week reproduction of Reflector `CALI2BY...` (`fixtures/reflector_week_2026_02_15.json`): **`553/553` (`100%`) exact 14-decimal integer matches**, `0` misses, using Reflector's `MIN_VOLUME = 100` stroops filter (`asset-volumes-accumulator.js:3,26-27`). Empty buckets repeat previous price **`1,452/1,452` (`100%`, 0 exceptions)**. |
| **Market Fit (25)** | Built for Blend V2 pool operators, risk curators, and auditors. `NOT_ASSESSED` guard prevents mis-grading CEX+DEX oracles (`classifyReserveGrade()` in `packages/blend/src/index.ts`). See [docs/VALIDATION.md](docs/VALIDATION.md). |
| **Code Quality (20)** | Strict TypeScript, frozen `contracts/types.ts`, zero API keys, zero live pool IDs in tracked files, `20/20` tests across `7` suites (`engine.test.ts`, `blend.test.ts`, `cli.test.ts`, `watch.test.ts`), SHA-256 fixture manifest, [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md). |

---

## Method & Verified On-Chain References

Price guards like CrossCheck and Parallax refuse a bad price at read time. Thin Ice tells pool operators, curators, and auditors which assets should not be collateral in the first place, and warns when a manipulation print lands. See [docs/method.md](docs/method.md) and [docs/demo-script.md](docs/demo-script.md).

- **Pool:** Blend V2 pool (address withheld; pass via local gitignored `.local-pools.json` or CLI arg)
- **Oracle:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (Reflector Stellar DEX, 14 decimals, 300s, admin `GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA`) via aggregator `CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR` (7 decimals)
- **Offer tx:** `09e1a9d1197c9bf0af4e87da328c4f2d5eb49b487630aa61991fb5c1c4637cdb` (ledger `61339940`, `2026-02-21T23:38:51Z`)
- **Reflector `set_price` txs:** `56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51` (`00:15:22Z`, ledger `61340315`, `ts=1771719300000`, `USTRY[13] = 10673728301028137`), `a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3` (`00:20:27Z`, ledger `61340367`, repeats `10673728301028137`), `1a94a8a3f03bdff595caef764404d3d2b6a1e05c1bd276a82d9d6122eedf37ca` (`00:25:24Z`, ledger `61340418`, corrects to `106129555648952`)
- **Borrow txs:** `01c2ba7553c2e22d64adca8849a30f296c76fcd91f49a2eca383113d7d307b8b` (`14,000 USDC`), `ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff` (`1,000,196.7041 USDC`), `3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657` (`61,249,278.3065 XLM`).

### Dashboard Data Provenance

All three tabs (`Timeline`, `Daily Print-to-Move`, `Grades`) read `web/public/report.json`, generated strictly by `node scripts/generate-web-report.mjs`. `cli.test.ts` asserts `web/public/report.json` replay and dual grades match CLI engine output (`computeExploitability` / `gradeExploitability`). The dashboard uses zero CDN fonts, zero API keys, and zero live pool addresses.

---

## Limits

- **Large-move detector threshold:** Detectors (`WASH_PRINT`, `PREDICTED_RECORD_JUMP`) catch large manipulations only (`>= 3x` reference price); smaller moves can still extract value on high-collateral-factor pools.
- **`watch` holdout interpretation:** Zero false positives across `6,612` active 300s buckets on Dec 14-19 (`docs/watch_holdout_dec14_19.json`) is an expected result for healthy markets (`XLM`, `USDC`, `EURC`, `PYUSD`); the informative check is thin `USTRY/USDC` staying quiet over **`1,168` active buckets**.
- **Pool discovery coverage:** Only **three** Blend V2 pools were visible to public discovery (`1` active, `2` on ice). DefiLlama reports **`$99.1M` TVL** on `Blend Pools V2`, while `backstopV2.reward_zone()` returns `[]` and `factoryV2` lacks `get_all_pools()`. `thinice scan <POOL_ID>` is **address-based**.
- **`EXTREME_OFFER_NEW` holdout & recorder duration:** `EXTREME_OFFER_NEW` has no historical holdout (Horizon does not retain historical order-book snapshots). The `orderbook-log` recorder (`.github/workflows/record-orderbook.yml`, stop date `2026-12-28`) has run for **`< 1 day`** so far (`2` snapshot commits on `2026-12-19`: `8c80c2a` at `09:42Z` and `2b3f06d` at `15:11Z`). To run locally via `launchd`:
  ```bash
  cp scripts/com.thinice.orderbook.plist ~/Library/LaunchAgents/
  # edit WorkingDirectory in ~/Library/LaunchAgents/com.thinice.orderbook.plist if needed
  launchctl load ~/Library/LaunchAgents/com.thinice.orderbook.plist
  ```
- **Exact vs approximate reproduction:** Exact 14-decimal reproduction (**`553/553`**, `0` misses) holds **only** for **SDEX-only `USTRY/USDC` (Feb 15-22, 2026)**. In the **Dec 14, 2026 decisive test** (`288/288` `v2 PriceUpdate { mask, prices }` records, no Horizon page cap, plus `41,447` pinned Aqua/SushiSwap V3 events in `fixtures/amm_events_2026_12_14_19.json` [7.1 MB, pinned because public Soroban RPC prunes events after ~7 days], see `docs/decisive_test_dec14_results.json`), all 4 assets had **`0` exact 14-decimal matches**:

  | Asset (idx) | Trades (pages) | Model A: SDEX+Classic (`p50` / `p95` / `max`) | Model B: +Aqua/Sushi trades (`p50` / `p95` / `max`) | Model C: +Aqua const-prod reserves (`p50` / `p95` / `max`) | Exact |
  | --- | --- | --- | --- | --- | --- |
  | `XLM` (`7`) | `40,061` (`201`) | `287/288` (`0.0624%` / `0.1704%` / `0.2461%`) | `287/288` (`0.0740%` / `0.1640%` / `0.2453%`) | `287/288` (`0.0514%` / `0.1470%` / `0.5378%`) | `0/287` |
  | `EURC` (`9`) | `4,882` (`25`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1200%` / `0.3663%` / `0.4791%`) | `0/283` |
  | `PYUSD` (`50`) | `2,232` (`12`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `195/288` (`0.0106%` / `0.0890%` / `0.1108%`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `0/190` |
  | `USTRY` (`13`) | `894` (`5`) | `178/288` (`0.1736%` / `0.2360%` / `0.2719%`) | `192/288` (`0.1738%` / `0.3007%` / `0.3010%`) | `192/288` (`0.1730%` / `0.2261%` / `0.2719%`) | `0/178` |

  **Unconfirmed hypothesis for the remaining gap:** Based on `reflector-stellar-connector/src/pools/index.js:18-22` and `pools-data-aggregator.js`, we hypothesize the residual comes from (1) concentrated/stableswap pool instance reserve snapshots every 300s (we only have event deltas, not baseline ledger snapshots), (2) standing reserves weighted in quiet buckets, and (3) cross-asset routing (`asset/XLM` converted via `XLM/USDC`). See [docs/QUESTIONS_FOR_REFLECTOR.md](docs/QUESTIONS_FOR_REFLECTOR.md). Live grades are volume-based estimates, not oracle replicas.
- **Carry-forward mechanism:** Empty-bucket price repetition is **observed on-chain** (`1,452/1,452` empty buckets repeated, `0` exceptions); the exact mechanism was **not found in `reflector-node` `master` source** for `ContractTypes.ORACLE`.
- **Replayed, not claimed prevented:** This repo shows the Feb 2026 YieldBlox exploit **replayed** from public data; it does not claim what an undeployed tool "would have prevented."
- **AMM scope:** Live `metric` and `scan` combine Horizon SDEX + Classic LPs, cross-pair `asset/XLM` 300s volume, and Aqua AMM **24h average** volume spread uniformly across buckets. Sushi Soroban swaps are not yet indexed.
- **Heuristic labels:** Letter grades (`A-F`) depend on the exposure basis shown on each row; non-DEX-only oracles return `NOT_ASSESSED`. `k=10` is a fixed stress multiple; the multiple an attacker really needs depends on collateral factor and capital, and grades are relative to the exposure basis and are not safety ratings.
- **Disclosure:** Per [SECURITY.md](SECURITY.md), this repo never publishes a ranked list of exploitable live pools.

## License

[MIT](LICENSE)
