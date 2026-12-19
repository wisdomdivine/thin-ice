# Thin Ice

[![CI](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml/badge.svg)](https://github.com/wisdomdivine/thin-ice/actions/workflows/ci.yml)

> **A $5.35 trade set the price of a $10.8M pool. Thin Ice reproduces it to the 14th digit and shows the weakness was visible for a week.**

Thin Ice is a **read-only, zero-API-key oracle-manipulation risk radar** for Stellar lending pools (Blend V2), built for **Stellar Hacks: Full Orbit**.

Price guards like CrossCheck and Parallax refuse a bad price at read time. **Thin Ice tells pool operators, curators, and auditors which assets should not be collateral in the first place — and warns when a manipulation print lands.** It complements guards; it does not replace them.

---

## One-Command Offline Demo (no network, no keys)

```bash
npm ci && npm run demo
```

Replays the Feb 22, 2026 YieldBlox exploit from pinned fixtures in `fixtures/`, prints the Reflector 300s VWAP reproduction, the Feb 15–21 daily `print_to_move_10x` table, and the alert timeline.

### Other Commands

```bash
npm test                                    # golden BigInt & VWAP accuracy tests
npm run demo:live                           # live 24h metrics for XLM, USDC, EURC, USTRY
npm run thinice -- replay yieldblox --json  # JSON replay report
npm run thinice -- scan <POOL_ID>           # address-based read-only Blend V2 scan (redacted locally)
npm run thinice -- scan <POOL_ID> --full    # show full pool address locally (do not publish)
```

---

## Judging Rubric Mapping

| Criterion | Evidence in this repo |
|---|---|
| **Working Product (30)** | `npm ci && npm run demo` runs offline from pinned fixtures in under 5s; `npm run demo:live` and `thinice scan <pool-id>` run read-only against Stellar Mainnet (Protocol 30, `@stellar/stellar-sdk@17.4.0`). |
| **Innovation (25)** | First Stellar tool modeling Reflector's exact 300s `getVWAP` formula to compute `print_to_move(k) = Q * (k - 1)` against pool exposure (`max_drain_usd`), **replayed** on the real YieldBlox incident. |
| **Market Fit (25)** | Built for Blend V2 pool operators, risk curators, and auditors deciding which assets can safely serve as collateral before listing. |
| **Code Quality (20)** | Strict TypeScript, frozen `contracts/types.ts`, zero API keys, golden tests (`packages/engine/src/engine.test.ts`), GitHub Actions CI (`.github/workflows/ci.yml`), responsible disclosure policy (`SECURITY.md`). |

---

## Verified On-Chain References (YieldBlox, Feb 2026)

- **Pool:** `CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS` (Blend V2)
- **Oracle:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (Reflector Stellar DEX, 14 decimals, 300s) via aggregator `CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR` (7 decimals)
- **Offer tx:** `09e1a9d1197c9bf0af4e87da328c4f2d5eb49b487630aa61991fb5c1c4637cdb` (ledger `61339940`, `2026-02-21T23:38:51Z`)
- **Reflector `set_price` update txs (directly verified on Horizon):** `56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51` (`00:15:22Z`, ledger `61340315`, `ts=1771719300000`, `USTRY[13] = 10673728301028137` — carries bucket `[00:10, 00:15)`), `a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3` (`00:20:27Z`, ledger `61340367`, `ts=1771719600000`, repeats `10673728301028137` across empty `[00:15, 00:20)`).
- **Borrow txs:** `01c2ba7553c2e22d64adca8849a30f296c76fcd91f49a2eca383113d7d307b8b` (`14,000 USDC`), `ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff` (`1,000,196.7041 USDC`), `3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657` (`61,249,278.3065 XLM`).

See [docs/method.md](docs/method.md) for exact provenance labels (verified on-chain vs reproduced vs third-party vs heuristic).

---

## Limits & What Is a Heuristic

- **Heuristic:** Letter grades (`A–F`) on `exploitability = max_drain_usd / max(p50_print_10x, 1)` and alert labels (`EXTREME_OFFER`, `WASH_PRINT`, `PREDICTED_RECORD_JUMP`). Reserves not backed by a verified Reflector Stellar-DEX-only oracle (`CALI2BY...`) are marked **`NOT_ASSESSED`**.
- **Pool scan is address-based:** `backstopV2.reward_zone()` currently returns `[]` and `factoryV2` exposes `is_pool(addr)` rather than `get_all_pools()`.
- **Live data scope:** `metric` and `scan` aggregate **SDEX + Classic AMM LPs** (Horizon), **cross-pair `asset/XLM`** 300s volume, and **Aqua AMM** 24h average per-bucket volume (`amm-api.aqua.network/pools/`, uniform approximation). Sushi Soroban swap events are not yet indexed.
- **Claim precision:** This repo shows the Feb 2026 YieldBlox exploit **replayed** from public data — it does not claim what an undeployed tool "would have prevented."
- **Retention:** Public Horizon omits `result_meta_xdr` and public Soroban RPC prunes after ~7 days; the Feb 2026 replay uses SHA-256-verified pinned fixtures in `fixtures/MANIFEST.sha256`.
- **Disclosure:** Per [SECURITY.md](SECURITY.md), this repo never publishes a ranked list of exploitable live pools.

## License

[MIT](LICENSE)
