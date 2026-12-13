# Paraglider Hours Tracker

A standalone web dashboard for paraglider pilots who want wing hours, line trim intervals, 2-year check alerts, and total canopy wear tracking — with one-click XContest browser bookmarklet sync, `.igc` / JSON / CSV import, and optional $0/month multi-device sync via Cloudflare Workers + D1.

## Features

1. **Web Portal (`public/`) — Any Device (Desktop, Mobile)**
   - Works locally in your browser with zero account required, or optionally syncs across devices via email/password **Cloud Sync**.
   - **One-Click XContest Browser Bookmarklet:** Reads your XContest `My flights` season directly from your signed-in browser session (using XContest's native Export JSON link for exact airtime to the second) and opens the dashboard locally via a client-side `#xc-import=...` URL fragment.
   - **File Import & Backups:** Drag-and-drop **`.igc` / XContest JSON / `.csv`** flight imports (works with XCTrack, FlySkyHy, Oudie, Skytraxx) plus full JSON backup/restore.
   - **Maintenance & Wear Tracking:** Tracks prior hours, logged airtime, weighted ground-handling (kiting) wear, dual-trigger hours/months line trim & 2-year check alerts, and generates a printable Wing Maintenance & Resale Dossier.

2. **Cloudflare Workers + D1 Backend (`worker/` + `migrations/`)**
   - Serves `./public` static assets with strict CSP/security headers and the `/api/auth/*` + `/api/cloud/*` sync endpoints from a single free-tier Cloudflare Workers deployment ($0/month; D1 free tier includes 5 GB storage, 5M row reads/day, 100k writes/day).
   - Built-in Web Crypto `PBKDF2-SHA256` password hashing, hashed bearer tokens, D1-backed IP/account rate limiting, payload/user caps, and self-service Cloud Account deletion.

---

## Setup & Deployment ($0/month)

### 1. Deploy Web Portal + API to Cloudflare Workers

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) (free account, no credit card needed).
2. Go to **Workers & Pages** -> **Create** -> **Workers** -> **Import a repository** and select `d542east/paraglider-hours-tracker`.
3. Click **Deploy** — your portal is now live at `https://paraglider-hours-tracker.<your-subdomain>.workers.dev`.

### 2. Enable Optional Multi-Device Cloud Sync (Cloudflare D1)

1. In the Cloudflare Dashboard, go to **Storage & Databases** -> **D1 SQL Database** -> **Create** and name it `paraglider-hours-db`.
2. Open your Worker (`paraglider-hours-tracker`) -> **Settings** -> **Bindings** -> **Add** -> **D1 database**:
   - **Variable name:** `DB`
   - **D1 database:** `paraglider-hours-db`
   - Save and deploy.
3. Done — the Worker automatically creates its tables (`users`, `sessions`, `pilot_snapshots`, `rate_limits`) on the first sign-up request (or you can apply `migrations/0001_init.sql` via Wrangler).

---

## Local Development & Tests

Requires Node.js 20+.

```bash
# Run all unit tests (Cloud Sync API, guardrails, bookmarklet, wear metrics, wing matcher, file importers)
npm test

# Start local dev server (includes local D1 shim so Cloud Sync works locally)
npm run dev
# -> http://127.0.0.1:4174
```

## License

MIT
