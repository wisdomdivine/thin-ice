# Spike D: Live Testnet Blend V2 Pool Feasibility (Report Only)

## Verdict: **NO-GO on shared testnet `poolFactoryV2` (stopped at backstop threshold blocker)**

- **Single biggest blocker:** Meeting the shared testnet `backstopV2` threshold (`bal_blnd^4 * bal_usdc >= 100,000^5 = 1e25`, `blend-contracts-v2/backstop/src/backstop/pool.rs:105-122`) requires **Comet LP tokens (`BLND` + `USDC`)**, and neither testnet token has a public faucet or Friendbot mint:
  - Testnet `USDC` (`CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`) `admin()` = `GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56` (private key)
  - Testnet `BLND` (`CB22KRA3YZVCNCQI64JQ5WE7UY2VAV7WFLK6A2JN3HEX56T2EDAFO7QF`) `admin()` = `CC3WJVJINN4E3LPMNTWKK7LQZLYDQMZHZA7EZGXATPHHBPKNZRIO3KZ6` (`emitter` contract)
- **Live testnet RPC verification (`https://soroban-testnet.stellar.org`, ledger `6338576`, `2026-12-19`):**
  - `TestnetV2` (`CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`) `get_config()` -> `status: 0`, `oracle: CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI`, `bstop_rate: 1000000`, `max_positions: 8`, `min_collateral: 0n`.
  - `backstopV2` (`CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA`) `backstop_token()` -> `CA5UTUUPHYL5K22UBRUVC37EARZUGYOSGK3IKIXG2JLCC5ZZLI4BDWDM` (`comet`).
  - `comet` `get_tokens()` -> `[BLND, USDC]`, `get_total_supply()` -> `14952731032693n`.
  - `oraclemock` (`CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI`) `resolution()` -> `300`.
- **Source-verified reserve & status rules:**
  - `blend-contracts-v2/pool/src/pool/config.rs:78-82`: in **`Setup` status (`6`)**, reserves configure **immediately** (no 7-day timelock).
  - `blend-contracts-v2/pool/src/contract.rs:184-187`:
    - `set_status(0)` (`Admin_Active`): requires backstop threshold met and `< 50%` of backstop deposits queued for withdrawal.
    - `set_status(2)` (`Admin_On_Ice`): requires `< 75%` of backstop deposits queued for withdrawal.
    - `set_status(4)` (`Admin_Frozen`): can always be set.
- **No testnet write transactions submitted:** stopped at the backstop threshold blocker per spike rules (`tx hashes: none`).
- **Path if a live testnet drill is still desired:** deploy an **isolated** Blend V2 stack on testnet using the WASMs shipped in `blend-utils/src/external/` (`token.wasm`, `oracle.wasm`) and `blend-utils/wasm_v2/` so our Friendbot key owns both mock token mints (`BLND`, `USDC`), `comet`, `backstopV2`, `poolFactoryV2`, and `oracle`.
- **Elapsed time:** ~15 minutes (live testnet RPC reads + source verification).
