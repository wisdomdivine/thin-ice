# Spike D: Blend V2 Testnet Pool + Mock Oracle Feasibility (Report Only)

## Verdict: **GO (design verified from primary sources; live testnet tx execution NOT run)**

- **Single biggest blocker to live execution here:** `stellar` CLI is not installed in this environment (`which stellar` -> `not found`), so no testnet deploy/borrow/freeze transactions were submitted during this spike.
- **Elapsed time:** ~10 minutes (source inspection + testnet contract lookup).

## Verified Contract Addresses (`blend-utils/testnet.contracts.json`)

| Contract | Testnet ID |
| --- | --- |
| `poolFactoryV2` | `CDV6RX4CGPCOKGTBFS52V3LMWQGZN3LCQTXF5RVPOOCG4XVMHXQ4NTF6` |
| `backstopV2` | `CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA` |
| `oraclemock` (SEP-40) | `CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI` |
| `XLM` (SAC) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| `USDC` (SAC) | `CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU` |
| `comet` (backstop LP) | `CA5UTUUPHYL5K22UBRUVC37EARZUGYOSGK3IKIXG2JLCC5ZZLI4BDWDM` |

## Findings (Primary-Source Verified)

1. **Immediate reserve setup in `Setup` status (`status == 6`):**
   - `blend-contracts-v2/pool/src/pool/config.rs:78-82`:
     ```rust
     let mut unlock_time = e.ledger().timestamp();
     // require a timelock if pool status is not setup
     if storage::get_pool_config(e).status != 6 {
         unlock_time += SECONDS_PER_WEEK;
     }
     ```
   - Reserves **do NOT require the 7-day queue** while the pool is in `Setup` status (`6`). Both `queue_set_reserve` and `set_reserve` can execute immediately.
2. **Transitioning to `Active` (`status == 0`):**
   - `blend-contracts-v2/pool/src/contract.rs:184-185`: admin-only `set_status(0)` requires that the **backstop threshold is met** and `< 50%` of backstop deposits are queued for withdrawal.
3. **Freezing borrowing with `set_status(On_Ice)` (`status == 2`):**
   - `blend-contracts-v2/pool/src/contract.rs:186`: admin-only `set_status(2)` requires `< 75%` of backstop deposits queued for withdrawal.
   - `set_status(4)` (`frozen`) can always be set (`contract.rs:187`).
4. **Live deploy / borrow / `On_Ice` revert sequence:**
   - **Not executed in this environment** (`tx hashes: none`).
   - Planned steps once `stellar` CLI or `@blend-capital/blend-sdk` keypair is configured on testnet:
     1. Fund deployer keypair via Friendbot.
     2. Call `poolFactoryV2.deploy(admin, name, salt, oraclemock, backstop_take_rate, max_positions, min_collateral)`.
     3. While `status == 6`, call `queue_set_reserve` + `set_reserve` for `USDC` (borrowable) and `XLM` (collateral).
     4. Deposit Comet LP tokens into `backstopV2` to meet the backstop threshold, then call `set_status(0)` (`Active`).
     5. Submit a borrow (expected to succeed), call `set_status(2)` (`On_Ice`), and re-submit the borrow (expected to revert).

## Recommended Next Step
If proceeding with a testnet drill after Dec 25, run the 5 steps above using `@stellar/stellar-sdk` + a Friendbot testnet keypair in a standalone script under `scripts/` (never mainnet, no keeper yet).
