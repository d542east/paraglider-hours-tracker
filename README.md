# Paraglider Hours Tracker

A standalone web dashboard for paraglider pilots who fly with XCTrack / XContest and want a quick view of wing hours, line trim intervals, 2-year checks, and total canopy wear — without needing XContest to build or maintain any integration.

## What It Does

- **One-step XContest sync:** Enter your public XContest username and select which seasons to pull. A lightweight Cloudflare Worker fetches your public XContest flight log (`/api/sync`), extracts glider models and airtime, and caches responses at the edge.
- **Automatic wing discovery:** Any glider model found in your flights that is not yet in your quiver appears in a one-click banner so you can start tracking it immediately.
- **Wear & maintenance tracking:**
  - Dual-trigger alerts (whichever comes first: hours or calendar months) for **Line Trim Checks** and **Full 2-Year / J-Checks**, with EN-class default intervals (`EN-A` through `CCC` + `Tandem`) that you can customize per wing.
  - Tracks **logged flight hours**, **prior hours** (for used wings), and **ground handling / kiting hours** with a configurable wear weight multiplier.
  - Supports multiple serial numbers of the same glider model using ownership date windows and per-flight reassignment overrides.
- **Quick manual logging & private flight fallback:**
  - Log unlisted local flights or ground-handling sessions directly in the dashboard.
  - Drag and drop **XContest JSON exports**, raw **`.igc`** tracklogs (XCTrack, FlySkyHy, Oudie, Skytraxx), or **`.csv`** logbooks to include private/unclaimed flights with automatic deduplication.
- **Zero-account privacy & portable backups:** All fleet, flight, and maintenance data lives in your browser's `localStorage` with one-click JSON Backup & Restore plus a printable Wing Maintenance & Resale Dossier.

## Architecture

- **`public/`** — Zero-dependency vanilla ES-module dashboard (`index.html`, `styles/app.css`, `src/`).
- **`worker/`** — Cloudflare Worker (`worker/index.js`, `worker/xcontestParser.js`) serving both the static dashboard via `[assets]` and the `/api/sync` proxy endpoint from a single deployment.
- **Cost:** Runs on the **Cloudflare Workers Free Tier** ($0/month, no credit card required; unlimited static asset requests and 100,000 Worker API requests/day with a hard daily cap and no overage billing).

## Deploy for Free on Cloudflare Workers

### Option A: Connect GitHub in the Cloudflare Dashboard (Auto-Deploys on Push)

1. Push or fork this repository on GitHub (`d542east/paraglider-hours-tracker`).
2. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) (free account, no credit card needed).
3. Go to **Workers & Pages** -> **Create** -> **Workers** -> **Import a repository**.
4. Select `paraglider-hours-tracker`. Cloudflare automatically reads `wrangler.toml` (`main = "worker/index.js"`, `assets.directory = "./public"`).
5. Click **Deploy**. Your dashboard will be live at `https://paraglider-hours-tracker.<your-subdomain>.workers.dev` (or on a custom domain you attach).

### Option B: Deploy from Your Terminal with Wrangler

```bash
npx wrangler login
npm run deploy
```

## Local Development & Tests

Requires Node.js 20+ (zero `npm install` packages required).

```bash
# Run unit tests (Worker HTML parser, metrics, wing matcher, file importers)
npm test

# Start local dev server (static assets + /api/sync via worker/index.js)
npm run dev
# -> http://127.0.0.1:4174
```

## API Reference

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Returns `{ ok: true, service, currentSeason }`. |
| `GET /api/sync?pilot=<username>&seasons=2027,2026,2025` | Fetches and parses public XContest flight pages for the requested seasons. Pass `&refresh=1` to bypass the 15-minute edge cache. |

### Security & Politeness Notes

- The Worker validates `pilot` against `/^[a-zA-Z0-9._-]{1,64}$/` and restricts season years to `2007..currentSeason` (max 6 seasons per request). It only ever issues outbound requests to `https://www.xcontest.org/`.
- Edge caching (`CACHE_TTL_SECONDS = 900`, 15 minutes) minimizes load on XContest servers.
- If a flight row on the XContest summary table does not include inline airtime, the Worker fetches up to 20 public flight detail pages per sync to fill in exact durations. For large historical backfills or private flights, use XContest's **My Flights -> Export: JSON** and drop the file into **Import / Backup**.

## License

MIT
