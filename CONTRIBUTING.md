# Contributing to Thin Ice

Contributions are welcome, especially detector improvements, fixture validations, and documentation corrections.

## Ground Rules
- **Read-only mainnet only.** Never add transaction signing, secret keys, or API key requirements.
- **No live pool IDs in commits.** Keep local pool lists in gitignored `.local-pools.json` and use synthetic IDs in tests.
- **Private disclosure first.** See [SECURITY.md](SECURITY.md) before discussing live pool risk findings.
- **Verify every claim.** Any numerical change must cite a test, fixture in `fixtures/MANIFEST.sha256`, or script output.

## Checks Before Opening a PR
```bash
npm ci
npx tsc --noEmit
npm run build
npm test
npm run demo
npm --prefix web ci && npm --prefix web exec tsc -- --noEmit && npm --prefix web run build
```
