# Release Checklist (Dec 27, 2026)

Submission deadline: **Tue Dec 29, 2026, 20:00 UTC**. Complete all steps before submitting on DoraHacks.

## 1. Security & Privacy
- [ ] Run active-pool grep against local `.local-pools.json` and confirm `0` tracked hits on `main`.
- [ ] Confirm `.gitignore` covers `.local-pools.json`, `.local-*.md`, `scan-*.json`, `logs/`, and `reports/`.
- [ ] Enable **GitHub Private Vulnerability Reporting** (`Settings` -> `Code security and analysis` -> `Private vulnerability reporting` -> **Enable**) before flipping the repo public.
- [ ] Decide whether to rewrite early history (`a0f172d`..`0c88e60`) with the `git filter-repo` plan before switching to public.

## 2. Repository Visibility
- [ ] Switch `wisdomdivine/thin-ice` from **Private** to **Public** (`Settings` -> `Danger Zone` -> `Change visibility`).
- [ ] Confirm repository description, topics, and `MIT` license display correctly.

## 3. Clean-Clone Verification
Run in a fresh temporary directory:
```bash
git clone --depth 1 https://github.com/wisdomdivine/thin-ice.git /tmp/thin-ice-final
cd /tmp/thin-ice-final
npm ci
npx tsc --noEmit
npm test
npm run demo
npm run web:setup
npm --prefix web exec tsc -- --noEmit
npm run web:build
npm --prefix web test
```
- [ ] Confirm `npm test` reports **`41/41` pass** (`14` suites) and `npm --prefix web test` reports **`2/2` pass**.
- [ ] Confirm `npm run demo` prints `$106.737283` and `0.0000%` error.
- [ ] Confirm GitHub Actions **CI badge** at the top of `README.md` is green on `main`.

## 4. Dashboard Deploy (Cloudflare Pages)
See [`docs/DEPLOY.md`](DEPLOY.md) for direct upload (default) and post-public git-connected steps (`NODE_VERSION=22.12.0`, output dir `web/dist`).
- [ ] Run `npm run web:build && npm run web:check-dist -- --require-local-pools` and confirm `PASS` (0 hits).
- [ ] Deploy via direct upload: `npx wrangler pages deploy web/dist --project-name thin-ice-<random-suffix>`.
- [ ] Confirm the dashboard footer commit matches `HEAD` and Live mode works on `XLM` and `USTRY`.
- [ ] Replace the temporary live dashboard URL in `README.md` with the deployed Cloudflare Pages URL.
- [ ] **Redeploy after the final commit** so the hosted dashboard matches the submitted repo state.

## 5. Final Release Gate (Before Switching Public)
- [ ] Run `npm run web:check-dist -- --require-local-pools` and confirm `PASS`.
- [ ] Run `npm run release:check` on `main` (clean working tree) and confirm **every check prints `PASS`**.

## 6. Submission Steps (DoraHacks)
- [ ] Record the 2-minute demo video following [`docs/demo-script.md`](demo-script.md).
- [ ] Fill the **Validation log** table in `README.md` with any external tester feedback links collected before deadline.
- [ ] Submit the public GitHub repo URL, demo video link, and verified on-chain references (`CALI2BY...`, `CCCCIQ...GYFS`, Feb 22 tx hashes) on DoraHacks before **Tue Dec 29, 2026, 20:00 UTC**.
