# Paraglider Hours Tracker

A standalone web dashboard for paraglider pilots who fly with XCTrack / XContest and want a quick view of wing hours, line trim intervals, 2-year checks, and total canopy wear — without needing XContest to build or maintain any integration.

## What It Does

- **One-click XContest Browser Bookmarklet:** Drag the bookmarklet button onto your browser's bookmarks bar once. Whenever you want to sync, open your signed-in XContest **My flights** page (any season) and click the bookmark — it reads your rendered flight rows directly from the page, pulls missing airtime from same-origin flight detail pages, and transfers them straight to this dashboard via a private `#xc-import` URL fragment (never sent to any server). Works for **both public and private flights**.
- **File Import (IGC / JSON / CSV):** Drag and drop raw **`.igc`** tracklogs from XCTrack / FlySkyHy / Oudie / Skytraxx, XContest **JSON** exports, or **`.csv`** logbooks under **Import / Backup** with automatic deduplication.
- **Automatic wing discovery:** Any glider model found in your flights that is not yet in your quiver appears in a one-click banner so you can start tracking it immediately.
- **Wear & maintenance tracking:**
  - Dual-trigger alerts (whichever comes first: hours or calendar months) for **Line Trim Checks** and **Full 2-Year / J-Checks**, with EN-class default intervals (`EN-A` through `CCC` + `Tandem`) that you can customize per wing.
  - Tracks **logged flight hours**, **prior hours** (for used wings), and **ground handling / kiting hours** with a configurable wear weight multiplier.
  - Supports multiple serial numbers of the same glider model using ownership date windows and per-flight reassignment overrides.
- **Zero-account privacy & portable backups:** All fleet, flight, and maintenance data lives in your browser's `localStorage` with one-click JSON Backup & Restore plus a printable Wing Maintenance & Resale Dossier.

## Architecture

- **`public/`** — 100% static, zero-dependency vanilla ES-module dashboard (`index.html`, `styles/app.css`, `src/`).
- **`worker/`** — Minimal Cloudflare Worker (`worker/index.js`) serving `./public` static assets via `[assets]` plus `/api/health`.
- **Cost:** $0/month on **Cloudflare Workers** (free tier, unlimited static asset requests) or **GitHub Pages** (free static hosting directly from `./public`).

## Deploy for Free

### Option A: Cloudflare Workers (Auto-Deploys on Git Push)

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) (free account, no credit card needed).
2. Go to **Workers & Pages** -> **Create** -> **Workers** -> **Import a repository**.
3. Select `d542east/paraglider-hours-tracker`. Cloudflare reads `wrangler.toml` (`main = "worker/index.js"`, `assets.directory = "./public"`) automatically.
4. Click **Deploy**. Your dashboard will be live at `https://paraglider-hours-tracker.<your-subdomain>.workers.dev`.

### Option B: Deploy from Terminal with Wrangler

```bash
npx wrangler login
npm run deploy
```

### Option C: GitHub Pages

Because the dashboard is 100% static under `public/`, you can also publish `public/` on GitHub Pages, Cloudflare Pages, or Netlify with zero backend setup — the bookmarklet automatically targets whichever URL you open the dashboard from.

## Local Development & Tests

Requires Node.js 20+ (zero `npm install` packages required).

```bash
# Run unit tests (bookmarklet codec/parser, wear metrics, wing matcher, file importers)
npm test

# Start local dev server
npm run dev
# -> http://127.0.0.1:4174
```

## License

MIT
