# Future Work: Isolated Testnet Drill & Keeper

> **Status: NOT BUILT.** This document records the design for a post-hackathon isolated testnet drill based on findings from [`docs/SPIKE_D_REPORT.md`](SPIKE_D_REPORT.md).

## Why Not Shared Testnet `poolFactoryV2` (Spike D Blocker)

In Spike D (`2026-12-19`, testnet ledger `6338576`), we verified that:
- `backstopV2` (`CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA`) enforces `bal_blnd^4 * bal_usdc >= 100,000^5` (`1e25`) in Comet LP tokens (`blend-contracts-v2/backstop/src/backstop/pool.rs:105-122`) before a pool admin can call `set_status(0)` (`Admin_Active`).
- Neither shared testnet `USDC` (`admin = GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56`) nor testnet `BLND` (`admin = emitter CC3WJVJINN4E3LPMNTWKK7LQZLYDQMZHZA7EZGXATPHHBPKNZRIO3KZ6`) exposes a public faucet.

## Isolated Testnet Stack Design (NOT BUILT)

Using WASMs already shipped in `blend-utils/src/external/` (`token.wasm`, `oracle.wasm`) and `blend-utils/wasm_v2/`:
1. **Friendbot-funded deployer key** on Stellar Testnet.
2. **Deploy mock tokens:** `mockBLND` and `mockUSDC` (our key is admin, so we can mint freely).
3. **Deploy Comet pool (`BLND`/`USDC`)** and seed liquidity to mint Comet LP tokens.
4. **Deploy `emitter`, `backstopV2`, and `poolFactoryV2`** pointing to our Comet LP token.
5. **Deploy mock SEP-40 oracle (`oracle.wasm`)** with `set_price` controlled by our key.
6. **Deploy a test Blend V2 pool** via our factory with `admin` = our key, configure a borrowable reserve and collateral reserve immediately in `Setup` status (`status == 6`, no 7-day timelock per `config.rs:78-82`).
7. **Meet the backstop threshold** using our minted Comet LP tokens and call `set_status(0)` (`Admin_Active`).
8. **Webhook keeper consumer:** listens for `JUMP` (`critical`) alerts from `thinice oracle watch --webhook <URL>` and submits `set_status(2)` (`Admin_On_Ice`) on testnet using a dedicated testnet keeper key.

## What This Drill Would Prove

- End-to-end verification that a `borrow()` succeeds while `status == 0` (`Admin_Active`), that a simulated 100x oracle tick triggers `JUMP` within one polling interval (~30s), that the keeper calls `set_status(2)` (`Admin_On_Ice`), and that a subsequent `borrow()` reverts.
- Exact measured latency from `set_price` ledger close to `set_status(2)` ledger close.
- Verification of `oracle-aggregator` `max_age` outage behavior (`lastprice` returning `None` -> `Pool::load_price` revert) on-chain rather than only from source inspection.
