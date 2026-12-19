# Thin Ice - 2-Minute Demo Script

1. **Hook (10s):** "On Feb 22, 2026, a **$5.35** wash trade set the oracle price of a **$10.8M** Stellar lending pool to `$106.74`."
2. **One-command offline replay (45s):** Run `npm run demo` in the terminal. Point out:
   - Predicted Reflector 300s VWAP: `$106.737283` (`0.0000%` error, exact 14-decimal match; `553/553` exact across Feb 15-22 USTRY/USDC SDEX).
   - Daily `print_to_move_10x` table Feb 15–21: `$0.22` median on Feb 21, `100%` of buckets under `$1k`.
   - Timeline: `[public_trades]` `EXTREME_OFFER` `-42m`, `WASH_PRINT` `-10m`, `PREDICTED_RECORD_JUMP` `-6m`; `[on_chain]` `ON_CHAIN_RECORD` `-5m` (`56466ad6...`, ledger `61340315`) and `-0m` (`a3749255...`, ledger `61340367`) before first borrow (`00:20:50Z`).
3. **Positioning (20s):** "Price guards like CrossCheck and Parallax refuse a bad price at read time. Thin Ice tells pool operators which assets shouldn't be collateral in the first place - and warns when a print lands."
4. **Live read-only check (30s):** Run `npm run demo:live` showing `XLM` / `USDC` / `EURC` vs thin pairs.
5. **Who uses it (15s):** "Blend pool operators, risk curators, and auditors - read-only, zero API keys, verifiable from a fresh clone."
