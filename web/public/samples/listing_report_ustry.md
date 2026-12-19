# Listing Report: USTRY

- **Oracle source:** `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` (300s resolution, SDEX/USDC)
- **Window:** `2026-12-18T15:30:00.000Z` to `2026-12-19T15:30:00.000Z`
- **Empty-bucket rate (24h):** `10.8%`
- **Carry-forward persistence (i.i.d. estimate):** `P(N>=2) = 10.8%`, `P(N>=3) = 1.2%`

## `print_to_move` (p50 USD notional)

| Multiplier | Print notional (USD) |
| --- | --- |
| `k=2` (2x move) | $1.52 |
| `k=10` (10x move) | $13.71 |
| `k=100` (100x move) | $150.81 |

## Heuristic Exposure Cap (Grade B)

- **Suggested cap (10 x p50 `print_to_move_10x`):** **$137.10**

> **Disclaimer:** This exposure cap is a **heuristic, not a safety guarantee**. `k=10` is a fixed stress multiple; the actual multiple an attacker needs depends on collateral factor, capital, and live pool depth. Re-run regularly as liquidity changes.

