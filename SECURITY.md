# Security & Responsible Disclosure Policy

Thin Ice is a **defensive, read-only** oracle-manipulation risk radar for Stellar lending pools.

## Safety Guarantees
- **Read-only against mainnet.** No private keys, no transaction signing, no on-chain write operations anywhere in this repository.
- **No secrets or API keys required.** All data comes from public Horizon and Soroban RPC endpoints (or pinned offline fixtures).
- **No public ranking of exploitable live pools.** The README, dashboard, and default CLI output focus on the historical Feb 2026 YieldBlox replay and aggregate asset-level metrics. Live `thinice scan <pool-id>` output stays local by default; the explicit `--full` flag prints full pool contract addresses.

## Disclosure Policy
If running `thinice scan` against a live Blend V2 pool identifies a collateral reserve with an **F** grade:
1. Notify the pool operator privately first with the raw JSON report and reproduction steps.
2. Give the operator reasonable time to mitigate (e.g., adjust collateral factors, add caps, or migrate oracle feeds) before any public mention.
3. Do not publish step-by-step exploit instructions or rank live vulnerable pools publicly.

## Contact (Private Disclosure First)
Do **not** open a public issue with live pool contract IDs, exploit steps, or reserve-by-reserve grade outputs.

To report a live oracle weakness or a security issue in Thin Ice:
1. Use GitHub **Private Vulnerability Reporting** on this repository (`Security` tab -> `Report a vulnerability`; *enable this in repository Settings when switching the repo from private to public*), or contact the maintainer privately with the raw JSON report and reproduction steps.
2. Include only the minimum facts needed to verify (asset pair, oracle feed, window, and reproduced metric).
3. Wait for acknowledgement and reasonable remediation time before any public discussion.

## Evidence Labeling
All claims in reports and documentation are labeled as one of:
- **Verified on-chain** (with transaction hash, ledger number, or contract ID),
- **Reproduced from public data** (deterministic computation over public Horizon/RPC data), or
- **Heuristic** (calibrated risk bands and alert thresholds).

When referencing third-party incident attributions, use neutral factual language (e.g., "accounts listed by BlockSec as attacker-controlled").
