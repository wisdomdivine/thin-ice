# Methodology & Evidence Provenance

## 1. Reflector Stellar-DEX Oracle Mechanics (Primary Sources)
- **Contract:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (14 decimals, 300s resolution, admin `GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA`).
- **Volume sources:** `reflector-network/reflector-stellar-connector` (`src/index.js:55-82`) aggregates SDEX order-book trades (`getDexVolumes`), AMM pools (`getPoolVolumes` - Stellar Classic, Aqua, Sushi), and cross pairs (`normalizeCrossVolumes`).
- **Aggregation formula:** `src/utils.js:24-35` computes period **VWAP** in BigInt (`quoteVolume * 10n ** 14n / baseVolume` for price of base in quote terms).
  **Worked example (YieldBlox `00:10` bucket):** `5.3475699 USDC` (`53475699n` stroops) / `0.0501003 USTRY` (`501003n` stroops) → `53475699n * 10n ** 14n / 501003n = 10673728301028137n` (`$106.73728301028137`).
  When a period has zero volume, `getVWAP` returns `0n` (`reflector-contract/oracle/src/prices.rs:45-71` checks the history bitmask for updated periods; see carry-forward note below for live `CALI2BY...` behavior).
- **Timestamp mapping (reconciled with live on-chain `set_price` txs):**
  - `reflector-network/reflector-node` (`src/domain/prices/price-manager.js:184-201`): `getConcensusData` starts at `currentTimestamp = timestamp - timeframe`, increments by `minute`, and loops `while (currentTimestamp < timestamp)` - so a **`set_price(timestamp)` record carries the preceding window `(timestamp - timeframe, timestamp]`** (stamped at bucket **END**, `t1 = t0 + 300`).
  - `reflector-stellar-connector` (`src/dex/index.js:24-25`, `src/index.js:208`): stamps internal per-period debug objects with `ts = from + period * i`, which `reflector-node` (`src/domain/prices/trades-cache.js:70`) strips before gossip sync.
  - **Carry-forward on empty buckets (observed on-chain; mechanism not found in `master` source):** In `reflector-node` (`src/domain/runners/oracle-runner.js:180-182`), heartbeat updates on `ORACLE_BEAM` explicitly carry forward the previous on-chain price (`prices[assetIndex] = prices[assetIndex] || lastPrices[assetIndex]?.price || 0n`), while `ContractTypes.ORACLE` (`oracle-runner.js:158-159`) returns `prices` directly in the current `master` branch. On-chain, across Feb 15–22, 2026 (`2,005` consecutive pairs), **`1,452 / 1,452` (`100.00%`, 0 exceptions)** empty buckets repeated the exact previous `USTRY[13]` value (plus `1` active bucket whose VWAP matched the previous price = `1,453` total repeats). Carry-forward is therefore **observed on-chain; mechanism not found in `master` source**.
  - **Dust filter (`MIN_VOLUME`):** `reflector-stellar-connector` (`src/asset-volumes-accumulator.js:3,26-27`) sets `MIN_VOLUME = adjustPrecision(100n, 7)` (`100 stroops` = `0.0000100`) and drops any trade where either side is `< MIN_VOLUME`. That single line explains **all 3** previously non-exact buckets, including the `2026-02-22T00:10:57Z` dust trade (`0.0000080 USTRY` = `80` stroops, `0.0000084 USDC` = `84` stroops).
  - `reflector-contract` (`oracle/src/timestamps.rs:8-14`): floors any record timestamp to `(value / timeframe) * timeframe` (ms).
- **Full-week oracle reproduction (`2026-02-15T00:00Z` to `2026-02-22T01:00Z`, `fixtures/reflector_week_2026_02_15.json`):**
  - Records decoded: **`2,006`** | USTRY/USDC trades: **`1,035`** (`3` filtered by `MIN_VOLUME = 100` stroops) | Active buckets compared: **`553`**
  - **Exact 14-decimal integer matches:** **`553 / 553` (`100.00%`)** | **Misses:** **`0`** | **Mean absolute error:** **`0%`**.
- **Out-of-sample check:** Superseded by the **Dec 14, 2026 decisive test** below (`288/288` `v2` records, no Horizon page cap, pinned AMM events; exact figures in `docs/decisive_test_dec14_results.json`).
- **Oracle watch rule severities & `DEVIATION` scope:**
  - `UNEXPLAINED_CHANGE` and `THIN_BUCKET` have severity **`info`** because quiet SDEX buckets move via AMM/cross-pair volume (`Dec 14-19` holdout: `USTRY` `UNEXPLAINED_CHANGE=272`, `PYUSD` `309`, `EURC` `7`, `yUSDC` `7`, `XLM` `0`). `--min-severity` defaults to **`warning`**, so webhooks and default output exclude `info`.
  - **`DEVIATION`** detects divergence between a published record and public SDEX/Classic trades (e.g., operator or data-pipeline error), **not** manipulation visible in trades (that is `JUMP`). `DEVIATION` has **no historical positive**; it is covered by a synthetic unit test in `packages/cli/src/oracle.test.ts`.
- **Empirical persistence metric (replaces independence assumption):**
  From the measured repeat-run-length distribution across all `2,006` records (`1`: 239 runs, `2`: 96, `3`: 54, `4`: 36, `5`: 32, `6`: 20, `7`: 12, `8`: 14, `9`: 6, `10+`: 44; longest run: **`35` consecutive 300s periods** = 2h 55m):
  - **Empirical `P(survives >= 2 periods)` = `56.78%`** *(lower than naive i.i.d. `72.97%` because trades cluster).*
  - **Empirical `P(survives >= 3 periods)` = `39.42%`**.
  - On Feb 22, the `$106.74` record persisted across **2 consecutive updates** (`00:15:00Z` and `00:20:00Z`, corrected at `00:25:24Z`).
  - **Live controls (24h ending `2026-12-19`, with cross-pair + Aqua AMM, heuristic i.i.d. estimate):** `XLM` `0%`, `USDC` `0%`, `EURC` `0%`, `PYUSD` `2.4%`.
- **Aggregator walk-back:** `blend-capital/oracle-aggregator` (`src/price_data.rs:9-59`) starts at `last_timestamp()`, walks backward in 300s steps to the first `Some(price)` within `max_age`, optionally checks `max_dev`, and scales decimals (14 → 7). It performs **no TWAP** and **no liquidity check**.

## 2. Independent On-Chain Ground Truth (Reflector Admin `set_price` Txs)
Verified directly on Horizon Mainnet by reading `CALI2BY...` instance storage (`admin() => GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA`) and decoding `set_price` invoke parameters from `/transactions/{hash}/operations` (saved in `fixtures/reflector_set_price_updates.json`, `USTRY` index `13`):

| Ledger Close Time (UTC) | Ledger | Tx Hash | `set_price` ts (ms / UTC) | `USTRY[13]` (14 dec) | USD |
|---|---:|---|---|---:|---:|
| `2026-02-22T00:10:26Z` | `61340264` | `088fa7ebdb8a452a6d8d8e34f3f6f968e4a92062498d5276bbedc69feae63fb4` | `1771719000000` (`00:10:00Z`) | `105742379403813` | `$1.0574238` |
| **`2026-02-22T00:15:22Z`** | **`61340315`** | **`56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51`** | **`1771719300000` (`00:15:00Z`)** | **`10673728301028137`** | **`$106.7372830`** |
| **`2026-02-22T00:20:27Z`** | **`61340367`** | **`a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3`** | **`1771719600000` (`00:20:00Z`)** | **`10673728301028137`** | **`$106.7372830`** |
| `2026-02-22T00:25:24Z` | `61340418` | `1a94a8a3f03bdff595caef764404d3d2b6a1e05c1bd276a82d9d6122eedf37ca` | `1771719900000` (`00:25:00Z`) | `106129555648952` | `$1.0612956` |
| `2026-02-22T00:30:23Z` | `61340469` | `9c619e93c4d10e045e2bbc37dcc794db67b594129846857191be50ce8dc99310` | `1771720200000` (`00:30:00Z`) | `106129555648952` | `$1.0612956` |

This independently proves:
1. The exact raw value `10673728301028137` was written on-chain at **`2026-02-22T00:15:22Z`** (5m 28s before the first borrow at `00:20:50Z`) and repeated at **`00:20:27Z`** (23s before the first borrow).
2. Filtering trades below Reflector's `MIN_VOLUME = 100` stroops (`asset-volumes-accumulator.js:3,26-27`) drops the `$0.0000084` dust trade at `00:10:57Z` and gives **`553/553` (100%) exact 14-decimal matches** across Feb 15-22 (`USTRY/USDC`, SDEX only), including `53475699n * 10n**14n / 501003n === 10673728301028137n`.
3. Reflector's `00:25:24Z` update (`$1.0612956`) matches the `[00:20, 00:25)` bucket VWAP (`$1.061296`) to 6 decimal places.

## 3. Print-to-Move Metric & AMM Approximation
For a 300s VWAP bucket with existing USD volume `Q`, a single extreme-price wash print (`m ≫ k`) needs minimum notional:
```
print_to_move(k) = Q * (k - 1)   for k in {2, 10, 100}
```
When `Q = 0`, any non-zero print sets the bucket price. `print_to_move` is a **notional**, not a net cost.

**AMM approximation & live comparison (`2026-12-19`, YieldBloxV2 `maxDrainUsd`):**
- Horizon `/trade_aggregations` includes **SDEX + Classic AMM LPs**.
- Cross-pair `asset/XLM` is exact 300s volume converted at the latest `XLM/USDC` close.
- **Aqua AMM** (`amm-api.aqua.network/pools/`, `volume_usd / 1e7`) is a **24h average spread uniformly across 300s buckets** (approximation - does not capture intraday bursts).
- **Sushi Soroban AMM pools are not indexed** (no free archival API).

| Asset | Without AMM/XLM (`p50_10x`) | Ratio (Grade) | With AMM/XLM (`p50_10x`) | Ratio (Grade) |
|---|---:|---|---:|---|
| `XLM` | `$19,459.44` | `1.1` (`B`) | `$57,225.27` | `0.4` (`A`) |
| `USDC` | `$19,459.44` | `3.4` (`B`) | `$50,943.79` | `1.3` (`B`) |
| `EURC` | `$854.42` | `97.0` (`C`) | `$1,162.91` | `71.3` (`C`) |
| `PYUSD` | `$13.74` | `6,035.3` (`F`) | `$220.98` | `375.2` (`D`) |

## 4. Alert Rules, Sample Sizes & Holdout Audit
- **Caveats:** The positive incident count is **one** (YieldBlox, Feb 2026). `EXTREME_OFFER` was tuned from `>=5x` to `>=10x` **after** seeing resting dust asks in the primary 7-day sample, and has **no historical holdout** until enough 5-minute snapshots accumulate in `fixtures/orderbook-log/snapshots.jsonl` (collected by `scripts/record-orderbook.mjs` and scored by `scripts/orderbook-fp-rate.mjs`).
- **Primary window (7d ending `2026-12-19`, `5,627` active 300s buckets):**
  - `XLM/USDC` (`2,016/2,016` buckets, med `$0.1191`): `PREDICTED_RECORD_JUMP>=3x`: `0`, `WASH_PRINT`: `0`, live `EXTREME_OFFER>=5x`: `0/200`.
  - `EURC/USDC` (`2,008/2,016` buckets, med `$1.0710`): `JUMP>=3x`: `0`, `WASH_PRINT`: `0`, live `EXTREME_OFFER>=5x`: `8/164`.
  - `PYUSD/USDC` (`1,603/2,016` buckets, med `$0.9996`): `JUMP>=3x`: `0`, `WASH_PRINT`: `0`, live `EXTREME_OFFER>=5x`: `1/18`.
- **Holdout window (`2026-12-05T09:10Z` to `2026-12-12T09:10Z`, `5,636` active 300s buckets):**
  - `XLM/USDC` (`2,016/2,016`, med `$0.1214`): `JUMP>=3x`: **`0`**, `WASH_PRINT`: **`0`**, `HIGH>=10x`: **`0`**.
  - `EURC/USDC` (`1,985/2,016`, med `$1.0753`): `JUMP>=3x`: **`0`**, `WASH_PRINT`: **`0`**, `HIGH>=10x`: **`0`**.
  - `PYUSD/USDC` (`1,635/2,016`, med `$0.9996`): `JUMP>=3x`: **`0`**, `WASH_PRINT`: **`0`**, `HIGH>=10x`: **`0`**.

## 5. Grading Validity & Heuristic Bands
Grades apply **only** to reserves with `cFactor > 0` whose oracle is verified **Reflector Stellar-DEX-only** (`CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M`). All other active collateral reserves return **`NOT_ASSESSED`** with an explicit `reason` (e.g., `FixedV2` reads Reflector's external CEX+DEX feed `CAFJZQW...`, so it is **not graded** by Thin Ice).

Bands on `exploitability = max_drain_usd / max(p50_print_10x, 1)` (heuristic): `A` (`<1`), `B` (`1–10`), `C` (`10–100`), `D` (`100–1,000`), `F` (`>=1,000`).
- **Historical YieldBlox (Feb 21, 2026, DEX-only):** `~$10.8M` exposure vs `$0.2213` `p50_10x` → `~4.88e7` → **`F`**.
- **Live YieldBloxV2 (`on_ice`, `$82.9K` unborrowed, DEX-only):** `XLM` `A` (`0.4`), `USDC` `B` (`1.3`), `PYUSD` `D` (`375.2` with AMM/XLM).

## 6. Pool Discovery & Backstop Check
Verified on `2026-12-19`:
- `backstopV2.reward_zone()` (`CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7`) exists and currently returns `[]`.
- `factoryV2.is_pool()` (`CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU`) confirms `FixedV2` (`on_ice`) and `YieldBloxV2` (`on_ice`); V1 pools return `false` / `unreachable`.
- **DefiLlama check (`https://api.llama.fi/protocols`):** `Blend Pools V2` reports **`$99,128,201.49`** TVL on Stellar, confirming active Blend V2 pools exist outside `blend-utils/mainnet.contracts.json`.
- **Horizon check:** `GET /accounts/{factoryV2}/operations` returns `HTTP 400` because Horizon `/accounts/` only accepts `G...` accounts, not `C...` contract IDs.
- Because `factoryV2` does not expose `get_all_pools()` and `reward_zone()` is currently empty, `thinice scan <POOL_ID>` is **address-based**.

## Dec 14, 2026 Decisive Test (288 v2 Records, No Horizon Page Cap)

Using `scripts/decisive-test-dec14.mjs` and the pinned Soroban RPC event fixture `fixtures/amm_events_2026_12_14_19.json` (`41,447` events across `13` Aqua and `3` SushiSwap V3 pools, ledgers `65983023..66069408`), raw output saved in `docs/decisive_test_dec14_results.json`:

| Asset (idx) | Trades (pages) | Model A: SDEX+Classic (`p50` / `p95` / `max`) | Model B: +Aqua/Sushi trades (`p50` / `p95` / `max`) | Model C: +Aqua const-prod reserves (`p50` / `p95` / `max`) | Exact |
| --- | --- | --- | --- | --- | --- |
| `XLM` (`7`) | `40,061` (`201`) | `287/288` (`0.0624%` / `0.1704%` / `0.2461%`) | `287/288` (`0.0740%` / `0.1640%` / `0.2453%`) | `287/288` (`0.0514%` / `0.1470%` / `0.5378%`) | `0/287` |
| `EURC` (`9`) | `4,882` (`25`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1200%` / `0.3663%` / `0.4791%`) | `0/283` |
| `PYUSD` (`50`) | `2,232` (`12`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `195/288` (`0.0106%` / `0.0890%` / `0.1108%`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `0/190` |
| `USTRY` (`13`) | `894` (`5`) | `178/288` (`0.1736%` / `0.2360%` / `0.2719%`) | `192/288` (`0.1738%` / `0.3007%` / `0.3010%`) | `192/288` (`0.1730%` / `0.2261%` / `0.2719%`) | `0/178` |

**Unconfirmed hypothesis for the remaining gap:** Based on `reflector-stellar-connector/src/pools/index.js:18-22` and `pools-data-aggregator.js`, we hypothesize the residual comes from (1) concentrated/stableswap pool instance reserve snapshots every 300s (we only have event deltas, not baseline ledger snapshots), (2) standing reserves weighted in quiet buckets, and (3) cross-asset routing (`asset/XLM` converted via `XLM/USDC`). See [QUESTIONS_FOR_REFLECTOR.md](QUESTIONS_FOR_REFLECTOR.md).
