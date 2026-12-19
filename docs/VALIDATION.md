# Outside Validation Guide (`thinice metric`)

Thin Ice supports arbitrary Stellar classic assets via `CODE:ISSUER` (read-only, zero API keys).

## 1. Run on Your Own Asset

```bash
npm ci && npm run build
npm run thinice -- metric USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC --json
```

You can also pass multiple assets or known shorthand symbols (`XLM`, `USDC`, `EURC`, `PYUSD`, `USDGLO`, `CETES`, `USTRY`):

```bash
npm run thinice -- metric XLM EURC MYASSET:G... --json
```

## 2. Expected JSON Output Shape

```json
[
  {
    "asset": "USTRY:GCRYUGD...",
    "oracle": "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M",
    "resolution": 300,
    "pctEmptyBuckets": 12.5,
    "printToMove": { "k2": 0.12, "k10": 1.08, "k100": 11.88 },
    "windowStart": 1797580000,
    "windowEnd": 1797666400,
    "breakdown": {
      "directUsdcUsd": 670.0,
      "crossXlmUsd": 20.6,
      "aqua24hUsd": 485.0,
      "aquaPools": 6
    }
  }
]
```

## 3. Sharing Results

Open a GitHub issue on `wisdomdivine/thin-ice` with:
- The exact command you ran
- The JSON output (redact any private pool contract IDs per `SECURITY.md`)
- Whether the `printToMove` and `pctEmptyBuckets` numbers match your own view of the asset's liquidity
