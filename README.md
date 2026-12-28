# Thin Ice

[![CI](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml/badge.svg)](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml)

**A $5.35 trade set the oracle price that let about $10.8M be borrowed out of a lending pool. Thin Ice reproduces that price to the 14th digit from public trades and shows the weakness was visible for a week.**

**Live dashboard:** https://eac13a0b-755c-4572-bf4a-8a07f17fa7ab.pages.dev (runs in the browser from pinned snapshots; optional read-only Live Mode calls Horizon directly).

**Demo video (52s):** https://youtu.be/v-2_SAtlKmM ([captions `.srt`](docs/assets/thin-ice-launch-v2.srt))

---

## How to run (one command)

```bash
npm ci && npm run demo
```

Runs on Stellar mainnet, read-only. Contract IDs and transaction hashes: see [On-chain references](#method--on-chain-references) below.

Replays the Feb 22, 2026 YieldBlox exploit from SHA-256-verified pinned fixtures in `fixtures/`, prints the Reflector 300s VWAP reproduction (`$106.737283`, `0.0000%` error), the Feb 15-21 daily `print_to_move_10x` table, and the timeline split between `[public_trades]` and `[on_chain]`.

### Other Commands

```bash
npm test                                    # builds via pretest, runs 41/41 root tests (14 suites)
npm --prefix web test                       # runs 2/2 web shared-math parity tests
npm run demo:live                           # live 24h metrics for XLM, USDC, EURC, USTRY
npm run thinice -- replay yieldblox --json  # JSON replay report
npm run thinice -- metric XLM EURC          # live 24h print_to_move (k=2, 10, 100)
npm run thinice -- metric USTRY --report    # one-page markdown listing report (heuristic grade B cap)
npm run thinice -- scan <POOL_ID>           # address-based read-only Blend V2 scan (redacted locally)
npm run thinice -- watch USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC --once
npm run thinice -- watch --replay           # emit JSONL alerts against YieldBlox fixtures
npm run thinice -- oracle watch --replay yieldblox --pool historical
npm run thinice -- oracle watch --pool <POOL_ID> --log logs/oracle-watch.jsonl
npm run thinice -- oracle audit --days 1    # writes JSON + markdown audit to reports/
node scripts/generate-web-report.mjs        # regenerate web/public/report.json from CLI + fixtures
npm run web:setup && npm run web            # install web deps and start local dashboard
```

Sample outputs in [examples/](examples/): [`replay.json`](examples/replay.json), [`metric_xlm_eurc.json`](examples/metric_xlm_eurc.json), [`scan_historical_pool.json`](examples/scan_historical_pool.json), [`listing_report_ustry.md`](examples/listing_report_ustry.md), [`oracle_alert_example.json`](examples/oracle_alert_example.json), [`oracle_audit_sample_2026_12_19.md`](examples/oracle_audit_sample_2026_12_19.md), [`webhook-receiver.mjs`](examples/webhook-receiver.mjs), [`github-action-collateral-gate.yml`](examples/github-action-collateral-gate.yml).

Developer integration (programmatic TypeScript usage, CI gate, webhook receiver): see [`docs/INTEGRATION.md`](docs/INTEGRATION.md).

---

## What It Is, Who It Is For, How It Works

Thin Ice is a **read-only, zero-API-key oracle-manipulation risk radar** for Stellar Blend V2 pools.
- **`print_to_move`:** Minimum wash-print notional (`Q * (k - 1)`) to move a 300s VWAP bucket with volume `Q` by multiplier `k` (`2x`, `10x`, `100x`).
- **Exposure basis:** The max borrowable/drainable USD tested against `p50 print_to_move_10x` (`ratio = exposure / p50_10x`).
- **Grade bands (heuristic, not safety ratings):** `A` `< 1`, `B` `< 10`, `C` `< 100`, `D` `< 1,000`, `F` `>= 1,000`; non-DEX-only oracles return `NOT_ASSESSED`.
- **Workflow 1 (Curator before listing):** Run `thinice metric <CODE:ISSUER> --json` to check empty-bucket rates and `2x/10x/100x` print costs before enabling collateral.
- **Workflow 2 (Risk team monitoring):** Run `thinice watch <CODE:ISSUER> --webhook <URL>` to emit `EXTREME_OFFER_NEW`, `WASH_PRINT`, and `PREDICTED_RECORD_JUMP` JSONL alerts.
- **Workflow 3 (Auditor reporting):** Run `thinice replay yieldblox --json` or `thinice scan <POOL_ID> --json` and attach the deterministic JSON output.

### Try It (Live Read-Only Scan on the Historical On-Ice Pool)

```bash
npm run thinice -- scan CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS
```

Actual output (run `2026-12-19`, read-only mainnet, zero API keys):

```text
=== THIN ICE: BLEND V2 POOL SCAN (READ-ONLY) ===
Pool:   CCCCIQ...GYFS (use --full to show address locally)
Status: on_ice | Worst grade: D

  XLM     cF=0.75 lF=0.75 maxDrain=$    20714 exploitability=       0.4 grade=A
  USDC    cF=0.95 lF=0.95 maxDrain=$    64833 exploitability=       1.5 grade=B
  EURC    cF=0.00 lF=0.90 maxDrain=$    81898 exploitability=       0.0 grade=A (Collateral factor is 0 (cannot be borrowed against))
  USTRY   cF=0.00 lF=0.90 maxDrain=$    82138 exploitability=       0.0 grade=A (Collateral factor is 0 (cannot be borrowed against))
  PYUSD   cF=0.90 lF=0.90 maxDrain=$    81911 exploitability=     363.7 grade=D

Note: Grades are a heuristic (A-F). Live scan output stays local; do not publish ranked exploitable pools.
```

USTRY's collateral factor was set to `0` after the incident; its Feb 21 grade in the replay is **`F`**.

---

## Screenshots

![Thin Ice Timeline](docs/screenshots/timeline.png)
![Thin Ice Daily Print-to-Move](docs/screenshots/daily.png)
![Thin Ice Grades](docs/screenshots/grades.png)

---

## Judging Rubric Mapping

| Criterion | Evidence in this repo |
|---|---|
| **Working Product (30)** | `npm ci && npm run demo` runs offline in **`~4s`** (measured `3.45s` in a fresh clone); `.github/workflows/ci.yml` runs typecheck (root + `web/`), tests, demo, and clean-checkout verification; `thinice scan` and `thinice watch` run read-only against mainnet (Protocol 30, `@stellar/stellar-sdk@17.4.0`). |
| **Innovation (25)** | Distinct from **read-time price guards** (which reject bad ticks at borrow time), **static contract scanners** (which check Soroban code), and **post-incident forensics** (which explain past attacks), Thin Ice scores *pre-attack* listing fragility via `print_to_move` and reproduces Reflector `CALI2BY...` (`fixtures/reflector_week_2026_02_15.json`): **`553/553` (`100%`) exact 14-decimal integer matches** using `MIN_VOLUME = 100` stroops, and **`1,452/1,452`** empty-bucket repeats. |
| **Market Fit (25)** | Built around three workflows: curators screening collateral (`metric`), risk teams alerting live (`watch`), and auditors attaching deterministic JSON (`replay`/`scan`), with `NOT_ASSESSED` guards for non-DEX-only feeds. **External validation:** none recorded yet. To validate on your own assets, follow [docs/VALIDATION.md](docs/VALIDATION.md). |
| **Code Quality (20)** | Strict TypeScript, frozen `contracts/types.ts`, zero API keys, **no active pool IDs in tracked files**, **`41/41` root tests (`14` suites) + `2/2` web math tests** (`engine.test.ts`, `blend.test.ts`, `cli.test.ts`, `watch.test.ts`, `report.test.ts`, `oracle.test.ts`, `checkDist.test.ts`, `dx.test.ts`, `web/tests/math.test.mjs`), SHA-256 fixture manifest, [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md). |

---

## Oracle Watch vs Trade Watch

- **`thinice watch <CODE:ISSUER>`** monitors **public SDEX trades and offers** (early signals before the 300s oracle record is written: `EXTREME_OFFER_NEW`, `WASH_PRINT`, `PREDICTED_RECORD_JUMP`).
- **`thinice oracle watch`** monitors **published Reflector admin `set_price` records** (record-based alerts after the oracle commits: `JUMP`, `DEVIATION`, `ORACLE_LIVENESS`, `RECORD_CORRECTED`, `STALE_PRICE_PERSISTS`, plus `info`-level `UNEXPLAINED_CHANGE` and `THIN_BUCKET`). Default `--min-severity` is **`warning`**.

`thinice oracle watch` polls Reflector admin `GC2M2UTZ...` every 30s for new `set_price` transactions (supports both `v1` flat arrays and `v2` `PriceUpdate { mask, prices }`, optional SSE mode noted in docs), deduplicates on `(asset, record ts)`, and emits JSONL alerts matching [docs/alert.schema.json](docs/alert.schema.json). See [docs/ORACLE_FACTS.md](docs/ORACLE_FACTS.md) and [docs/LISTING_GUIDE.md](docs/LISTING_GUIDE.md).

- **YieldBlox replay (`oracle watch --replay yieldblox --pool historical`):**
  - `2026-02-22T00:15:22Z` **`JUMP`** (`critical`, `100.94x`, tx `56466ad...`, **`5m28s`** before first borrow `00:20:50Z`, redacted `CCCCIQ...GYFS`)
  - `2026-02-22T00:20:27Z` **`STALE_PRICE_PERSISTS`** (`info`, tx `a374925...`, no second `JUMP`)
  - `2026-02-22T00:25:24Z` **`RECORD_CORRECTED`** (`info`, tx `1a94a8a...`, reversed to `$1.061296`)
- **Dec 14-19 holdout (`1,440` pinned `v2` records, [docs/oracle_watch_holdout.json](docs/oracle_watch_holdout.json)):** **`0` `JUMP`, `0` `DEVIATION`, `0` `ORACLE_LIVENESS`** across `XLM[7]`, `EURC[9]`, `USTRY[13]`, `PYUSD[50]`, `yUSDC[2]`. `UNEXPLAINED_CHANGE`: `XLM=0`, `EURC=7`, `yUSDC=7`, `USTRY=272`, `PYUSD=309` (reflects AMM/cross-pair updates in quiet SDEX buckets).
- **Feb 15-22 `USTRY` full week (`2,006` records):** `1` `JUMP`, `1` `STALE_PRICE_PERSISTS`, `1` `RECORD_CORRECTED`, `1` real 90m `ORACLE_LIVENESS` gap (`2026-02-20T21:25:25Z`, tx `923962d...`), `0` `DEVIATION`, `0` `UNEXPLAINED_CHANGE`.
- **Live log evidence ([`evidence/oracle_watch_live_summary_2026_12_20.md`](evidence/oracle_watch_live_summary_2026_12_20.md)):** Latest run covers **`45` minutes** (`2026-12-20T14:10Z` to `14:55Z`, `10` distinct records across `XLM`, `EURC`, `PYUSD`, `USTRY`, `yUSDC`, **`0` warning/critical**, `29` `THIN_BUCKET`, `1` `UNEXPLAINED_CHANGE`, deviation `p50=0.1295%` / `p95=0.1830%` / `max=0.1831%`, longest gap `300s`, **`20/20 PASS`** re-verified against Horizon via `verify-live-log.mjs`). Continuous `launchd` agents are installed (`npm run jobs:install` / `jobs:status` / `jobs:uninstall`, daily summary via `npm run evidence`). Multi-day evidence is still accumulating.

---

## Validation log

*External validation: none recorded yet. To validate on your own assets, follow [docs/VALIDATION.md](docs/VALIDATION.md).*

| Date | Tester | Asset / workflow | Result link |
| --- | --- | --- | --- |
| *(pending)* | | | |

---

## Method & On-chain references

Price guards like CrossCheck and Parallax refuse a bad price at read time. Thin Ice tells pool operators, curators, and auditors which assets should not be collateral in the first place, and warns when a manipulation print lands. See [docs/method.md](docs/method.md) and [docs/demo-script.md](docs/demo-script.md).

- **Pool:** `CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS` (historical, **on-ice** YieldBlox V2 pool; public in Blend deployments and incident reports; every other live pool ID is withheld)
- **Oracle:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (Reflector Stellar DEX, 14 decimals, 300s, admin `GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA`) via aggregator `CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR` (7 decimals)
- **Offer tx:** `09e1a9d1197c9bf0af4e87da328c4f2d5eb49b487630aa61991fb5c1c4637cdb` (ledger `61339940`, `2026-02-21T23:38:51Z`)
- **Reflector `set_price` txs:** `56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51` (`00:15:22Z`, ledger `61340315`, `ts=1771719300000`, `USTRY[13] = 10673728301028137`), `a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3` (`00:20:27Z`, ledger `61340367`, repeats `10673728301028137`), `1a94a8a3f03bdff595caef764404d3d2b6a1e05c1bd276a82d9d6122eedf37ca` (`00:25:24Z`, ledger `61340418`, corrects to `106129555648952`)
- **Borrow txs:** `01c2ba7553c2e22d64adca8849a30f296c76fcd91f49a2eca383113d7d307b8b` (`14,000 USDC`), `ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff` (`1,000,196.7041 USDC`), `3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657` (`61,249,278.3065 XLM`).

### Dashboard Data Provenance

The core tabs (`Timeline`, `Daily`, `Grades`, `Simulator`, `Load output`, `Threshold lab`) read `web/public/report.json` and lazy-loaded `web/public/data/*.json`, generated strictly by `node scripts/generate-web-report.mjs`. `cli.test.ts` asserts `web/public/report.json` replay and dual grades match CLI engine output (`computeExploitability` / `gradeExploitability`). The dashboard uses zero CDN fonts, zero API keys, and **no active pool addresses**.

### Interactive Dashboard

- **Offline (default):**
  - **Replay Scrubber (`Timeline`):** slider + play/pause (`ArrowLeft`/`ArrowRight`/`Space`), jump buttons to each event, live cursor on the step-after chart, active alerts, time to first borrow, and hedged `On-Ice` note.
  - **Move-the-Price Simulator (`Simulator`):** preset loads real `00:10` bucket trades (filtering dust by `MIN_VOLUME = 100` stroops) and reproduces `10673728301028137` via `@engine`; includes `print_to_move` calculator (`k=2/10/100`).
  - **Metric Inspector Drawer:** click any headline number (VWAP, on-chain record, persistence, Feb 21 empty rate, `USTRY` grade) to see formula, inputs, underlying rows, Horizon tx links, and fixture SHA-256.
  - **Import Viewer (`Load output`):** client-side drag-drop for `thinice` JSON/JSONL with filters and one-click `examples/` samples.
  - **Threshold Lab (`Threshold lab`):** interactive sliders over pinned data, prominently labeled **in-sample**.
  - **Share & Export:** URL hash state (`#tab=...&t=...&asset=...`), `JSON`/`CSV`/`MD` exports, and `Copy CLI`.
- **Optional Live Mode (default off):** toggle inside `Grades` to query Horizon `trade_aggregations` (`7d`, `300s`, request-capped, cached, direct pair only / approximate).

![Thin Ice Scrubber](docs/screenshots/scrubber.png)
![Thin Ice Simulator](docs/screenshots/simulator.png)

---

## Limits

- **Large-move detector threshold:** Detectors (`WASH_PRINT`, `PREDICTED_RECORD_JUMP`) catch large manipulations only (`>= 3x` reference price); smaller moves can still extract value on high-collateral-factor pools.
- **`watch` holdout interpretation:** Zero false positives across `6,612` active 300s buckets on Dec 14-19 (`docs/watch_holdout_dec14_19.json`) is an expected result for healthy markets (`XLM`, `USDC`, `EURC`, `PYUSD`); the informative check is thin `USTRY/USDC` staying quiet over **`1,168` active buckets**.
- **Pool discovery coverage:** Only **three** Blend V2 pools were visible to public discovery (`1` active, `2` on ice). DefiLlama reports **`$99.1M` TVL** on `Blend Pools V2`, while `backstopV2.reward_zone()` returns `[]` and `factoryV2` lacks `get_all_pools()`. `thinice scan <POOL_ID>` is **address-based**.
- **`EXTREME_OFFER_NEW` holdout & recorder duration:** `EXTREME_OFFER_NEW` has no historical holdout (Horizon does not retain historical order-book snapshots). The `orderbook-log` recorder (`.github/workflows/record-orderbook.yml`, stop date `2026-12-28`) has **`2` snapshot commits over `5.48` hours** (`2026-12-19`: `8c80c2a` at `09:42Z` and `2b3f06d` at `15:11Z`) = **`0.37` commits/hour** vs expected `4.00`/hour. Because that is below half the target cadence, run locally via `launchd`:
  ```bash
  cp scripts/com.thinice.orderbook.plist ~/Library/LaunchAgents/
  # edit WorkingDirectory in ~/Library/LaunchAgents/com.thinice.orderbook.plist if needed
  launchctl load ~/Library/LaunchAgents/com.thinice.orderbook.plist
  ```
- **Exact vs approximate reproduction:** Exact 14-decimal reproduction (**`553/553`**, `0` misses) holds **only** for **SDEX-only `USTRY/USDC` (Feb 15-22, 2026)**.
  In the Dec 14, 2026 decisive test (`288/288` `v2` records, no Horizon page cap, plus `41,447` pinned Aqua/Sushi events in `fixtures/amm_events_2026_12_14_19.json`), all 4 assets had **`0` exact matches**.
  Median errors (`Model C`, `+Aqua const-prod reserves`): `XLM` `0.0514%`, `EURC` `0.1200%`, `PYUSD` `0.0098%`, `USTRY` `0.1730%`.
  Full table (`p50`/`p95`/`max`), unconfirmed Reflector-reserves hypothesis, and questions are in [docs/method.md](docs/method.md) and [docs/QUESTIONS_FOR_REFLECTOR.md](docs/QUESTIONS_FOR_REFLECTOR.md). Live grades are volume-based estimates, not oracle replicas.
- **Carry-forward mechanism:** Empty-bucket price repetition is **observed on-chain** (`1,452/1,452` empty buckets repeated, `0` exceptions); the exact mechanism was **not found in `reflector-node` `master` source** for `ContractTypes.ORACLE`.
- **Replayed, not claimed prevented:** This repo shows the Feb 2026 YieldBlox exploit **replayed** from public data; it does not claim what an undeployed tool "would have prevented."
- **AMM scope & Feb controls:** Live `metric` and `scan` combine Horizon SDEX + Classic LPs, cross-pair `asset/XLM` 300s volume, and Aqua AMM **24h average** volume spread uniformly across buckets. Sushi Soroban swaps are not yet indexed. On the Feb 15-21 Daily tab, **XLM is the healthy control** (the clearest contrast in February is `USTRY` vs `XLM`); `EURC` and `PYUSD` rows are *direct USDC pair only; excludes cross-pair and AMM volume that Reflector counts; upper bound on fragility*.
- **Heuristic labels:** Letter grades (`A-F`) depend on the exposure basis shown on each row; non-DEX-only oracles return `NOT_ASSESSED`. `k=10` is a fixed stress multiple; the multiple an attacker really needs depends on collateral factor and capital, and grades are relative to the exposure basis and are not safety ratings.
- **Oracle watch limits:** AMM volume is **not modeled live** (so `DEVIATION` and `UNEXPLAINED_CHANGE` use SDEX/Classic LP only); thresholds (`DEVIATION=2%`, `JUMP=3x`) were **tuned after observing the Dec 14 error distribution**; live-log duration is short (`45m` `--once` snapshot in [`evidence/`](evidence/oracle_watch_live_summary_2026_12_20.json); use `scripts/com.thinice.oraclewatch.plist` for continuous collection); and the tool performs **no automated on-chain action**. See [docs/FUTURE_WORK.md](docs/FUTURE_WORK.md) (*NOT BUILT*) and [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md).
- **Disclosure:** Per [SECURITY.md](SECURITY.md), this repo never publishes a ranked list of exploitable live pools.

## License

[MIT](LICENSE)
