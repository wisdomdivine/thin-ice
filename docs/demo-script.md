# Thin Ice: 2-Minute Screen-Recording Script

Target runtime: **2:00** (120 seconds). All commands are read-only and require zero API keys.

---

### 0:00 - 0:25 | Offline replay (`npm run demo`)
```bash
npm run demo
```
- Show the exact 14-decimal match (`$106.737283`, raw `10673728301028137`, `0.0000%` error) and the Feb 15-21 daily `print_to_move_10x` table (`$0.2213` on Feb 21).

### 0:25 - 0:50 | Scrubber to `00:15:22 UTC`
Open the dashboard (`npm run web:setup && npm run web`), **Timeline** tab:
- Click **`Record 00:15`** so the cursor lands on **`00:15:22 UTC`**.
- Say plainly: *"The manipulated oracle record lands **5m28s before the first borrow** (`00:20:50 UTC`)."*
- Scroll to show the **Oracle Watch Alerts** (`JUMP`, `STALE_PRICE_PERSISTS`, `RECORD_CORRECTED`) generated from `oracle watch --replay`.

### 0:50 - 1:10 | Simulator preset exact match
Click the **Simulator** tab and press **`Preset: YieldBlox 00:10 bucket`**:
- Point out the dust trade filtered by `MIN_VOLUME = 100` stroops and the resulting **`10673728301028137`** (**Exact 14-decimal match**).

### 1:10 - 1:35 | Pool-aware `oracle watch --replay`
```bash
npm run thinice -- oracle watch --replay yieldblox --pool historical
```
- Show the `JUMP` alert enriched with redacted pool ID (`CCCCIQ...GYFS`), `$10,842,256` historical drain, and `set_status(2)` (`Admin_On_Ice`) runbook guidance.

### 1:35 - 1:50 | Oracle audit sample or live `oracle watch`
- Open `examples/oracle_audit_sample_2026_12_19.md` (or run `npm run thinice -- oracle watch --once`).
- Note `UNEXPLAINED_CHANGE` and `THIN_BUCKET` are `info`-level and excluded by default `--min-severity warning`.

### 1:50 - 2:00 | One-sentence limit
- Say plainly: *"Exact 14-decimal matching holds for Feb 15-22 SDEX-only `USTRY/USDC`; live checks exclude AMM volume (approximate), thresholds were tuned in-sample on the Dec 14 distribution, and Thin Ice is strictly read-only with no automated on-chain action."*
