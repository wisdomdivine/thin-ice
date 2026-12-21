# Deploying the Thin Ice Dashboard (Cloudflare Pages)

The dashboard in `web/` is a static Vite build (`base: "./"`) that runs entirely in the browser from pinned snapshots in `web/dist/report.json` and `web/dist/data/`. It works at both the site root (`/`) and under a subpath (`/thin-ice/`). An optional, read-only Live Mode calls Horizon (`horizon.stellar.org`) directly from the browser when toggled on.

## Pre-Deploy Checklist (Local)

1. Confirm report data is up to date after any fixture or engine change:
   ```bash
   node scripts/generate-web-report.mjs
   ```
2. Build and run the real local `check-dist` check (with `--require-local-pools` so a missing `.local-pools.json` fails instead of warning):
   ```bash
   npm run web:setup && npm run web:build && npm run web:check-dist -- --require-local-pools
   ```
3. Confirm the **footer commit** in the built dashboard equals `git rev-parse --short HEAD` (no stale report build).
4. **Redeploy after the final commit** so the hosted dashboard matches the exact commit submitted at the deadline.

> Note: In Cloudflare's build environment, `.local-pools.json` does not exist, so `npm run web:check-dist` prints a `WARN:` and still runs the other checks (`/Users/`, `localhost`, API-key-like strings). The full active-pool check runs **locally** before direct upload.

## Option A (Default): Direct Upload (`wrangler pages deploy`)

Use direct upload while the repository is private (and before submission) so there is **one** URL and no public preview URLs created for branches or PRs. Pick an obscure project name with a random suffix:

```bash
git checkout main && git pull
npm ci && npm run web:setup && npm run web:build && npm run web:check-dist -- --require-local-pools
npx wrangler login
npx wrangler pages deploy web/dist --project-name thin-ice-<random-suffix>
```

After deploying, verify:
- All 6 tabs load (`Timeline`, `Daily`, `Grades`, `Simulator`, `Load output`, `Threshold lab`).
- `report.json`, `data/inspector.json`, and `data/threshold_lab.json` return HTTP `200`.
- Toggle **Live mode** on, run `XLM` and `USTRY`, and check the browser console for errors/CORS issues.
- Footer commit hash matches `HEAD`.
- Update the **Live dashboard** URL in `README.md` (do not leave any placeholder URL before going public).

## Option B (After Repo Is Public): Git-Connected Cloudflare Pages

> Warning: Git-connected Cloudflare Pages builds create **public preview URLs for every branch and PR**. Only enable this **after** the repository is switched to public.

In the Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git**:

- **Repository:** `wisdomdivine/thin-ice`
- **Production branch:** `main`
- **Framework preset:** `None` (or `Vite`)
- **Build command:**
  ```bash
  npm run web:setup && npm run web:build && npm run web:check-dist
  ```
- **Build output directory:** `web/dist`
- **Environment variable:**
  - `NODE_VERSION` = `22.12.0`

No secrets, API keys, or RPC credentials are required.

**Important:** Redeploy after the final commit before the **Tue Dec 29, 2026, 20:00 UTC** submission deadline.
