# Methodology & Evidence Provenance

## 1. Reflector Stellar-DEX Oracle Mechanics (Primary Sources)
- **Contract:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (14 decimals, 300s resolution, admin `GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA`).
- **Volume sources:** `reflector-network/reflector-stellar-connector` (`src/index.js:55-82`) aggregates SDEX order-book trades (`getDexVolumes`), AMM pools (`getPoolVolumes` — Stellar Classic, Aqua, Sushi), and cross pairs (`normalizeCrossVolumes`).
- **Aggregation formula:** `src/utils.js:24-35` computes period **VWAP** in BigInt:
  ```ts
  volume * 10n ** 14n / quoteVolume
  ```
  When a period has zero volume, `getVWAP` returns `0n` (`reflector-contract/oracle/src/prices.rs:45-71` checks the history bitmask for updated periods; see carry-forward note below for live `CALI2BY...` behavior).
- **Timestamp mapping (reconciled with live on-chain `set_price` txs):**
  - `reflector-network/reflector-node` (`src/domain/prices/price-manager.js:184-201`): `getConcensusData` starts at `currentTimestamp = timestamp - timeframe`, increments by `minute`, and loops `while (currentTimestamp < timestamp)` — so a **`set_price(timestamp)` record carries the preceding window `(timestamp - timeframe, timestamp]`** (stamped at bucket **END**, `t1 = t0 + 300`).
  - `reflector-stellar-connector` (`src/dex/index.js:24-25`, `src/index.js:208`): stamps internal per-period debug objects with `ts = from + period * i`, which `reflector-node` (`src/domain/prices/trades-cache.js:70`) strips before gossip sync.
  - **Carry-forward on empty buckets:** In `reflector-node` (`src/domain/runners/oracle-runner.js:180-182`), heartbeat updates on `ORACLE_BEAM` explicitly carry forward the previous on-chain price (`prices[assetIndex] = prices[assetIndex] || lastPrices[assetIndex]?.price || 0n`), while `ContractTypes.ORACLE` (`oracle-runner.js:158-159`) returns `prices` directly in the current `master` branch. On-chain, during the Feb 22, 2026 YieldBlox incident, Reflector's `CALI2BY...` admin account **did** repeat the previous price on empty periods: `set_price(1771719600000)` (`00:20:00Z`) repeated `10673728301028137` from `00:15:00Z`, and `set_price(1771720200000)` (`00:30:00Z`) repeated `106129555648952` from `00:25:00Z`. (Whether the Feb 2026 deployment ran an earlier node branch or `CALI2BY...` carries forward on empty ticks is not determinable from `master` alone; we report both the source line and the verified on-chain behavior.)
  - `reflector-contract` (`oracle/src/timestamps.rs:8-14`): floors any record timestamp to `(value / timeframe) * timeframe` (ms).
- **Persistence metric (derived from empty-bucket rate + carry-forward):**
  If an asset's empty-bucket rate is `p = empty_buckets / total_buckets`, the probability that a manipulated record survives at least `N` consecutive 300s oracle updates under carry-forward is:
  ```
  P(survives >= N periods) = p^(N - 1)   for N >= 2
  ```
  - **USTRY/USDC Feb 15–21, 2026 (7d, `545/2,016` active buckets, `p_empty = 0.7297`):** `P(N>=2) = 73.0%`, `P(N>=3) = 53.2%`. On Feb 21 alone (`62/288` active, `p_empty = 0.7847`): **`P(N>=2) = 78.5%`**, **`P(N>=3) = 61.6%`**. This matches the real Feb 22 attack: the `$106.74` record persisted across **2 consecutive updates** (`00:15:00Z` and `00:20:00Z`, until `00:25:00Z`).
  - **Live controls (24h ending `2026-12-19`, with cross-pair + Aqua AMM):** `XLM` (`p_empty = 0%`): `P(N>=2) = 0%`; `USDC` (`p_empty = 0%`): `0%`; `EURC` (`p_empty = 0%`): `0%`; `PYUSD` (`p_empty = 2.43%`): `P(N>=2) = 2.4%`, `P(N>=3) = 0.06%`.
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
2. The single `$5.35` wash trade at `00:10:21Z` (`53475699n * 10n**14n / 501003n === 10673728301028137n`) matches to all 14 decimal digits. Including the `$0.0000084` trade at `00:10:57Z` gives `$106.720410` (`-0.0158%`).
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
- **Aqua AMM** (`amm-api.aqua.network/pools/`, `volume_usd / 1e7`) is a **24h average spread uniformly across 300s buckets** (approximation — does not capture intraday bursts).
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
- Because `factoryV2` does not expose `get_all_pools()` and `reward_zone()` is currently empty, `thinice scan <POOL_ID>` is **address-based**.
