# Thin Ice: 2-Minute Screen-Recording Script

Target runtime: **2:00** (120 seconds). All commands are read-only and require zero API keys.

---

### 0:00 - 0:25 | Replay command (YieldBlox Feb 2026)
Run:
```bash
npm run demo
```
What to say:
- "Thin Ice is a read-only oracle-manipulation risk radar for Stellar Blend V2 pools. Here it replays the Feb 22, 2026 YieldBlox exploit from pinned public Horizon trades with zero API keys."
- Point out: predicted 300s VWAP **`$106.737283`** matches the verified on-chain Reflector `set_price` record (`10673728301028137`, **`0.0000%` error**), and **`553/553`** active buckets match across the full week Feb 15-22.

### 0:25 - 0:55 | Dashboard: Timeline tab
Open `web/` (`npm --prefix web run preview` or local static server). Show the **Timeline** tab:
- Point to the `step-after` log-scale price chart starting at `23:30 UTC` with the shaded `00:15:22-00:25:24` bad-record-live window.
- Hover over the vertical markers: `Extreme offer` (`-42m`), `Wash print` (`-10m`), `1st borrow` (`00:20:50`), `Last borrow` (`00:24:27`), `Correction` (`00:25:24`).
- Emphasize the legend: indigo = visible from public trades; teal = visible on-chain.

### 0:55 - 1:20 | Dashboard: Grades tab (with caveats)
Click the **Grades** tab:
- Show the historical YieldBlox `USTRY` replay row (`F`, `k=2 / k=10 / k=100` `print_to_move`).
- Show the dual live-control columns (`SDEX + Classic only` vs `with cross-pair + Aqua, approximate`) at real basis (`$82,915`) and `$10M HYPOTHETICAL`.
- Read the caveats plainly:
  - `k=10` is a fixed stress multiple; the multiple an attacker really needs depends on collateral factor and capital.
  - Grades are relative to the exposure basis and are **not** safety ratings.
  - Non-DEX-only pools show `NOT_ASSESSED` (address withheld).

### 1:20 - 1:40 | Live asset metric
Run:
```bash
npm run thinice -- metric XLM EURC
```
What to say:
- "Anyone can measure live 24-hour `print_to_move` (`2x`, `10x`, `100x`) and empty-bucket rates directly from public Horizon data for any asset."

### 1:40 - 2:00 | Live watch detector (`--replay`)
Run:
```bash
npm run thinice -- watch --replay
```
What to say:
- "`thinice watch` polls Horizon every 60 seconds for any `CODE:ISSUER` pair, emits `EXTREME_OFFER_NEW`, `WASH_PRINT`, and `PREDICTED_RECORD_JUMP` as JSON lines, and accepts an optional `--webhook` URL."
- Show the three JSON lines firing at `23:38:51Z`, `00:10:21Z`, and `00:15:00Z`.
- Close on the repo URL and note the exact scope: 14-decimal exact match on SDEX-only `USTRY/USDC` (Feb 15-22), approximate elsewhere.
