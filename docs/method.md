# Methodology & Evidence Provenance

## 1. Reflector Stellar-DEX Oracle Mechanics (Primary Sources)
- **Contract:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (14 decimals, 300s resolution).
- **Volume sources:** `reflector-network/reflector-stellar-connector` (`src/index.js:55-82`) aggregates SDEX order-book trades (`getDexVolumes`), AMM pools (`getPoolVolumes` — Stellar Classic, Aqua, Sushi), and cross pairs (`normalizeCrossVolumes`).
- **Aggregation formula:** `src/utils.js:24-35` computes period **VWAP** in BigInt:
  ```ts
  volume * 10n ** 14n / quoteVolume
  ```
  When a period has zero volume, `getVWAP` returns `0n` and no record is written (`reflector-contract/oracle/src/prices.rs:45-71`).
- **Timestamp mapping (primary sources):**
  - `reflector-network/reflector-stellar-connector` (`src/dex/index.js:24-25`): aggregates each period over the half-open window `[periodFrom, periodTo)` where `periodFrom = from + period * i` and `periodTo = periodFrom + period`.
  - `reflector-stellar-connector` (`src/index.js:208`): stamps each aggregated period with `ts = from + period * i` (start of period `t0`).
  - `reflector-stellar-connector` (`src/cache.js:87`): *"the state at the period's last ledger belongs to the period that the boundary closes, beside its DEX trades"*.
  - `reflector-network/reflector-node` (`src/domain/prices/trades-manager.js:178-186`): passes `from` (start of window in seconds), `period`, and `count` to `getPriceData`.
  - `reflector-node` (`src/domain/prices/trades-cache.js:70`): strips the connector's `ts` before gossip sync (*"we need ts only for debugging purposes"*).
  - `reflector-network/reflector-contract` (`oracle/src/timestamps.rs:8-14`): floors any record timestamp to `(value / timeframe) * timeframe` (ms).
  - **YieldBlox mapping (`1771719600` vs `[00:10:00Z, 00:15:00Z)`):** The `$5.35` partial fill at `2026-02-22T00:10:21Z` belongs to bucket `t0 = 1771719000` (`00:10:00Z`), `t1 = 1771719300` (`00:15:00Z`). During the borrows (`00:20:50Z`–`00:24:27Z`), the Blend aggregator (`blend-capital/oracle-aggregator`, `src/price_data.rs:14-21`) called `oracle_client.last_timestamp()` (`1771719600`, `00:20:00Z`) and walked backward in 300s steps to the first `Some(price)`. Because Reflector's **live node deployment config** (`period` / `count` / lookback offset) is not in the public repo, Thin Ice models the exact connector-verified bucket `[t0, t0+300)` stamped at `t0` and explicitly notes the 2-period lag between `1771719000` and `1771719600`.
- **Aggregator walk-back:** `blend-capital/oracle-aggregator` (`src/price_data.rs:9-59`) starts at `last_timestamp()`, walks backward in 300s steps to the first `Some(price)` within `max_age`, optionally checks `max_dev`, and scales decimals (14 → 7). It performs **no TWAP** and **no liquidity check**.

## 2. Print-to-Move Metric
For a 300s VWAP bucket with existing USD volume `Q`, a single extreme-price wash print (`m ≫ k`) needs minimum notional:
```
print_to_move(k) = Q * (k - 1)   for k in {2, 10, 100}
```
When `Q = 0`, any non-zero print sets the bucket price. `print_to_move` is a **notional**, not a net cost: a wash trade between two controlled accounts recovers nearly all notional.

## 3. Evidence Classification
- **Verified on-chain (Horizon Mainnet):**
  - Offer tx `09e1a9d1197c9bf0af4e87da328c4f2d5eb49b487630aa61991fb5c1c4637cdb` (ledger `61339940`, `2026-02-21T23:38:51Z`): sell `1.2185312 USTRY` at `106.7372828`.
  - Partial fill at `2026-02-22T00:10:21Z`: `0.0501003 USTRY` for `5.3475699 USDC` (`GCNF5GNR...` → `GDHRCQNC...`).
  - Borrows by `GBO7VUL2...`: `01c2ba75...` (`14,000 USDC`), `ae721cac...` (`1,000,196.7041 USDC`), `3e81a3f7...` (`61,249,278.3065 XLM`, `~$10.84M` total at `$0.16046` XLM/USDC).
- **Reproduced from public data:**
  - Single-trade BigInt VWAP: `53475699n * 10n**14n / 501003n === 10673728301028137n`.
  - Full `[00:10, 00:15)` bucket VWAP (including `00:10:57Z` `$0.0000084` trade): `$106.720410` (`-0.0158%` error vs third-party decoded `$106.737283`).
- **Third-party attribution (not independently asserted as legal identity):**
  - Attacker account list attributed to BlockSec (`GCNF5GNR...`, `GDHRCQNC...`, `GBO7VUL2...`, `GATDQL7...`).
  - Raw Soroban diagnostic event value `10673728301028137` attributed to `saariuslystoned/blnd-huntr` (public Horizon omits `result_meta_xdr`, public Soroban RPC retains ~7 days).
- **Heuristic:**
  - Grades `A` (`<1`), `B` (`1–10`), `C` (`10–100`), `D` (`100–1,000`), `F` (`>=1,000`) on `exploitability = max_drain_usd / max(p50_print_10x, 1)`.
  - Alert event labels (`EXTREME_OFFER`, `WASH_PRINT`, `ORACLE_RECORD_JUMP`).

## 4. Alert Rules & 7-Day False-Positive Audit
Audited on `2026-12-19` across 7 days of Horizon Mainnet 300s `trade_aggregations` (`5,627` active buckets total) and live top-200 `/order_book` asks:

| Pair | Active Buckets (7d) | Median Price | `ORACLE_RECORD_JUMP` (`>=3x`) | `WASH_PRINT` (`hi>=3x, vol<=$100`) | Live `EXTREME_OFFER` (`>=5x`) |
|---|---:|---:|---:|---:|---:|
| `XLM/USDC` | `2016/2016` | `$0.1191` | `0` | `0` | `0/200` |
| `EURC/USDC` | `2008/2016` | `$1.0710` | `0` | `0` | `8/164` |
| `PYUSD/USDC` | `1603/2016` | `$0.9996` | `0` | `0` | `1/18` |

Because resting dust asks at `>=5x` appear even on healthy `EURC/USDC` (`8/164`), `EXTREME_OFFER` is tuned to **`>= 10x` reference price** (treated as an early warning alongside `print_to_move_10x`). Both `WASH_PRINT` and `ORACLE_RECORD_JUMP` recorded **0 false positives** across all 5,627 buckets while flagging the Feb 22 `$5.35` (`101x`) incident.

## 5. Grading Calibration (Heuristic Bands)
Bands on `exploitability = max_drain_usd / max(p50_print_10x, 1)`:

| Grade | Range | Meaning (heuristic) |
|---|---|---|
| `A` | `< 1` | Exposure smaller than a median 10× wash-print notional |
| `B` | `1 – 10` | Moderate ratio; healthy major on small/medium pools |
| `C` | `10 – 100` | Elevated ratio; monitor oracle feed diversity & caps |
| `D` | `100 – 1,000` | Thin relative to exposure; consider `max_dev` or lower `c_factor` |
| `F` | `>= 1,000` | Severe imbalance on DEX-only oracle (`YieldBlox` Feb 21 was `~4.88e7`) |

**Empirical calibration data (`2026-12-19`, with cross-pair `XLM` + Aqua AMM volume in `Q`):**
- **YieldBlox Feb 21, 2026 (historical):** `~$10.8M` exposure vs `$0.2213` `p50_print_10x` → `exploitability ≈ 48,800,000` → **`F`**.
- **Live YieldBloxV2 (`on_ice`, `$82.9K` unborrowed, DEX-only oracle `CALI2BY...`):** `XLM` = `0.4` (**`A`**), `USDC` = `1.3` (**`B`**), `PYUSD` = `361.7` (**`D`**, down from `F` / `6,035.2` without cross-pair + Aqua volume).
- **Live FixedV2 (`on_ice`, `$11.8M` unborrowed, CEX+DEX oracle `CAFJZQW...`):** `USDC` = `2.2` (**`B`**), `XLM` = `205.5` (**`D`**), `EURC` = `10,025.4` (**`F`**). *Important caveat:* `FixedV2` reads **Reflector's external CEX+DEX feed**, not the Stellar-DEX-only feed, so computing `Q` from Stellar-on-chain volume alone is a conservative lower bound that intentionally undercounts global CEX liquidity.

*(Grades are a heuristic. The reproduced VWAP price and `print_to_move` USD figures are facts from public data.)*

## 6. Pool Discovery (Blend Mainnet Deployments + Factory Check)
Verified on `2026-12-19` via `blend-utils/mainnet.contracts.json` and `is_pool()` calls on Blend factory contracts (`v2`: `CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU`, `v2.1`: `CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL`):

| Pool | Contract ID | `factoryV2.is_pool` | `factoryV21.is_pool` | Live Status |
|---|---|---:|---:|---|
| `FixedV2` | `CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD` | `true` | `false` | `on_ice` (`3`) |
| `YieldBloxV2` | `CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS` | `true` | `false` | `on_ice` (`3`) |
| `Fixed (V1)` | `CDVQVKOY2YSXS2IC7KN6MNASSHPAO7UN2UR2ON4OI2SKMFJNVAMDX6DP` | `false` | `false` | `unreachable` |
| `YieldBlox (V1)` | `CBP7NO6F7FRDHSOFQBT2L2UWYIZ2PU76JKVRYAQTG3KZSQLYAOKIF2WB` | `false` | `false` | `unreachable` |

*(Blend's factory exposes `is_pool(address)` and deploy events rather than `get_all_pools()`; public Soroban RPC prunes events after ~7 days.)*

## 7. Known Limits
- Live `metric` and `scan` aggregate **SDEX + Classic AMM LPs** (via Horizon `/trade_aggregations?resolution=300000`), **cross-pair `asset/XLM`** 300s volume, and **Aqua AMM** 24h average per-bucket volume (`amm-api.aqua.network/pools/`, `volume_usd / 1e7 / slots`). **Sushi Soroban swap events** are not yet indexed (no free archival API).
- Horizon retains history back to ledger `59763601` (`2025-11-09`); Feb 2026 trades are pinned in `fixtures/` so the offline replay remains permanently reproducible.
