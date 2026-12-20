# Deploying the Thin Ice Dashboard (Cloudflare Pages)

The dashboard in `web/` is a static Vite build (`base: "./"`) that runs entirely in the browser from pinned snapshots in `web/dist/report.json` and `web/dist/data/`. It works at both the site root (`/`) and under a subpath (`/thin-ice/`). An optional, read-only Live Mode calls Horizon (`horizon.stellar.org`) directly from the browser when toggled on.

## Pre-Deploy Checklist

1. Confirm you have regenerated report data after any fixture or engine change:
   ```bash
   node scripts/generate-web-report.mjs
   ```
2. Build and scan `web/dist` for forbidden strings (active pool IDs from `.local-pools.json`, `/Users/`, `localhost`, API-key-like strings):
   ```bash
   npm run web:setup && npm run web:build && npm run web:check-dist
   ```
3. Confirm the **footer commit** in the built dashboard equals `git rev-parse --short HEAD` (no stale report build).
4. **Redeploy after the final commit** so the hosted dashboard matches the exact commit submitted at the deadline.

## Option A: Git-Connected Cloudflare Pages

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

## Option B: Direct Upload (`wrangler pages deploy`)

```bash
npm run web:setup && npm run web:build && npm run web:check-dist
npx wrangler pages deploy web/dist --project-name=thin-ice
```

After deploying, verify:
- All tabs load (`Timeline`, `Daily`, `Grades`, `Simulator`, `Load output`, `Threshold lab`).
- `report.json`, `data/inspector.json`, and `data/threshold_lab.json` return HTTP `200`.
- Footer commit hash matches `HEAD`.
- Update the **Live dashboard** URL placeholder at the top of `README.md`.

**Important:** Redeploy after the final commit before the **Tue Dec 29, 2026, 20:00 UTC** submission deadline.
