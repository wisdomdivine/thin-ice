# Collateral Listing Guide (DEX-VWAP Oracles)

A practical guide for Blend V2 pool curators, risk teams, and auditors using Thin Ice to evaluate and monitor collateral assets priced by a Reflector Stellar DEX-VWAP oracle.

## 1. Pre-Listing Evaluation

Run the one-page listing report for any candidate asset (`CODE:ISSUER`):

```bash
npm run thinice -- metric <CODE:ISSUER> --report
```

Check four numbers (see sample in [`examples/listing_report_ustry.md`](../examples/listing_report_ustry.md)):
1. **Oracle source:** Confirm whether the feed is DEX-only (`CALI2BY...`) or multi-source CEX+DEX. Thin Ice only grades verified DEX-only feeds; others return `NOT_ASSESSED`.
2. **Empty-bucket rate (24h):** High empty-bucket rates mean the carry-forward rule keeps stale or manipulated prints alive longer.
3. **`print_to_move` at `k=2`, `10`, `100`:** `print_to_move(Q, k) = Q * (k - 1)` USD notional needed to move a median 300s VWAP bucket by `k`x.
4. **Heuristic grade (`A-F`):** `exploitability = exposure / p50_print_to_move_10x`.
   - `A` `< 1` | `B` `< 10` | `C` `< 100` | `D` `< 1,000` | `F` `>= 1,000`

> **Caveat (`heuristic`):** `k=10` is a fixed stress multiple, not a safety rating. The actual multiple an attacker needs depends on collateral factor, available capital, and borrowable liquidity.

## 2. Mitigations When a Grade Is Poor (`D` or `F`)

- **Lower collateral factor (`cF`):** Reduces maximum borrowable value against a manipulated tick (setting `cF = 0` disables borrowing against the asset).
- **Cap exposure:** Keep total unborrowed borrowable liquidity or asset supply caps at or below the heuristic grade B cap (`10 * p50_print_to_move_10x`).
- **Require a multi-source oracle with `max_dev`:** Avoid single-venue DEX-VWAP feeds for thin assets; prefer feeds backed by deep CEX + DEX liquidity and deviation bounds.

## 3. Continuous Monitoring (`oracle watch --webhook`)

Run `thinice oracle watch` continuously to poll Reflector admin `set_price` transactions every 30s and emit JSONL alerts (schema: [`docs/alert.schema.json`](alert.schema.json)):

```bash
npm run thinice -- oracle watch --pool <POOL_ID> --log logs/oracle-watch.jsonl --webhook https://your-alerts-endpoint
```

Or install the provided `launchd` plist (`scripts/com.thinice.oraclewatch.plist`) locally and inspect summaries with:

```bash
node scripts/summarize-live-log.mjs logs/oracle-watch.jsonl
```

## 4. Incident Response Runbook

When a `JUMP` (critical) or sustained `DEVIATION` alert fires for a reserve with `cF > 0`:
1. Verify the `record.txHash` and `bucket.usdVolume` against Horizon/Stellar Lab.
2. **Pool admin option:** consider calling **`set_status(2)` (`Admin_On_Ice`)** on the Blend V2 pool (requires `< 75%` of backstop deposits queued for withdrawal; see [`docs/SPIKE_D_REPORT.md`](SPIKE_D_REPORT.md)). Per [Blend Pool Management docs](https://docs.blend.capital/pool-creators/pool-management), borrowing is disabled while a pool is `On-Ice`.
3. Investigate whether the print reflects an external market move or a wash trade before re-enabling normal operations.

## Limits

- **Permissioned admin:** `set_status(On_Ice)` requires the pool admin; permissionless `update_status` reacts only to backstop state.
- **One-way transitions:** Less restrictive status changes can be blocked by backstop state.
- **No automated on-chain action:** Thin Ice is strictly read-only. It emits alerts and runbook guidance; it never signs or submits transactions.
- **Live AMM gap:** Expected VWAP during live monitoring uses SDEX + Classic LP volume only; AMM volume is not modeled live, so `DEVIATION` alerts represent upper bounds.
- **Feed outage risk (separate from manipulation):** Per `oracle-aggregator/src/price_data.rs:9-59` and `blend-contracts-v2/pool/src/pool/pool.rs:119-131` (`reproduced from source; not tested on-chain`), if no record exists within `max_age`, `lastprice` returns `None` and Blend's `unwrap_optimized()` reverts, which can block borrows and liquidations until updates resume. Monitor `ORACLE_LIVENESS` separately from `JUMP`.
