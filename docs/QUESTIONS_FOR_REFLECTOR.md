# Questions for Reflector

This document summarizes what Thin Ice reproduced exactly on the Stellar DEX oracle (`CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M`), where our Dec 2026 live reproduction diverges, and the specific questions we would like the Reflector team to confirm.

## Background & Evidence

- **Exact historical match (SDEX-only, Feb 15-22, 2026):** Across `2,006` `set_price` records for `USTRY` (`idx=13`), our engine matched **`553/553` (100.00%)** active 300s buckets to all 14 decimal digits using `MIN_VOLUME = 100` stroops (`reflector-stellar-connector/src/asset-volumes-accumulator.js:3,26-27`) and bucket-end timestamps (`fixtures/reflector_week_2026_02_15.json`, `fixtures/ustry_trades_week.json`). Empty buckets repeated the previous price in **`1,452/1,452`** cases.
- **Approximate Dec 14, 2026 match (`288/288` `v2 PriceUpdate { mask, prices }` records, no Horizon page cap):**
  - Pinned RPC events: `fixtures/amm_events_2026_12_14_19.json` (`41,447` events across `13` Aqua pools and `3` SushiSwap V3 pools, ledgers `65983023..66069408`).
  - Comparison script: `scripts/decisive-test-dec14.mjs`.
  - Raw results: `docs/decisive_test_dec14_results.json`.

| Asset (idx) | Trades (pages) | Model A: SDEX+Classic (`p50` / `p95` / `max`) | Model B: +Aqua/Sushi trades (`p50` / `p95` / `max`) | Model C: +Aqua const-prod reserves (`p50` / `p95` / `max`) | Exact |
| --- | --- | --- | --- | --- | --- |
| `XLM` (`7`) | `40,061` (`201`) | `287/288` (`0.0624%` / `0.1704%` / `0.2461%`) | `287/288` (`0.0740%` / `0.1640%` / `0.2453%`) | `287/288` (`0.0514%` / `0.1470%` / `0.5378%`) | `0/287` |
| `EURC` (`9`) | `4,882` (`25`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1240%` / `0.3663%` / `0.4791%`) | `283/288` (`0.1200%` / `0.3663%` / `0.4791%`) | `0/283` |
| `PYUSD` (`50`) | `2,232` (`12`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `195/288` (`0.0106%` / `0.0890%` / `0.1108%`) | `190/288` (`0.0098%` / `0.0889%` / `0.0935%`) | `0/190` |
| `USTRY` (`13`) | `894` (`5`) | `178/288` (`0.1736%` / `0.2360%` / `0.2719%`) | `192/288` (`0.1738%` / `0.3007%` / `0.3010%`) | `192/288` (`0.1730%` / `0.2261%` / `0.2719%`) | `0/178` |

## Questions

1. **Pool reserve weighting (`pools-data-aggregator.js`):** On mainnet `CALI2BY...`, which pool providers (`aqua`, `stellar`, `sushi`) are enabled in the cluster's `providers` config, and what `minBaseVolume` guard value is active? Are standing pool reserves included in every 300s period even when no swap occurred in that period?
2. **Concentrated and stableswap pools (`aqua-pool-provider.js`, `sushi-pool-provider.js`):** Are `calculateConcentratedPrice` / `calculatePrice` and `calculatePoolVolumes` applied to live `PYUSD/USDC`, `EURC/USDC`, and `XLM/USDC` pools at each ledger close, and is there a deterministic way to archive or replay those 300s snapshots without running a full node?
3. **Cross-asset routing (`crossAssets`):** Which cross assets are currently enabled for `CALI2BY...` (for example `XLM`), and how are cross-pair volumes converted and summed with direct `*/USDC` volumes in the final VWAP numerator/denominator?
4. **Minimum volume and carry-forward rules:** Has `MIN_VOLUME = 100` stroops changed since Feb 2026? Also, where in `reflector-node` is the empty-bucket carry-forward behavior implemented (we observed `1,452/1,452` repeats on-chain for `USTRY`, but did not locate the mechanism in `reflector-node` `master`)?
5. **Feb 2026 price sources for `EURC` and `PYUSD`:** Which exact price sources (direct `*/USDC` SDEX, cross-pair `*/XLM`, Classic LP, Aqua, or SushiSwap pools) fed the `EURC` and `PYUSD` records on `CALI2BY...` during Feb 15-22, 2026?

## How to Reproduce

```bash
npm ci
npm run build
npm test
node scripts/decisive-test-dec14.mjs
```

Note: `scripts/fetch-amm-events.mjs` captured `fixtures/amm_events_2026_12_14_19.json` while ledgers `65983023..66069408` were inside public Soroban RPC retention (~7 days). After retention expires, the pinned fixture remains verifiable against `fixtures/MANIFEST.sha256`.
