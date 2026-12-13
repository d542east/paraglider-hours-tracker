# Paraglider Hours Tracker

A standalone web dashboard and Android companion app for paraglider pilots who want automatic wing hours, line trim intervals, 2-year check alerts, and total canopy wear tracking — with optional $0/month multi-device sync via Cloudflare Workers + D1 (no Google Drive required).

## Components

1. **Android Companion App (`android/`) — Sideload APK Prototype**
   - Uses Android's standard Storage Access Framework (`ACTION_OPEN_DOCUMENT_TREE`) to connect directly to XCTrack's `Tracklogs` folder via XCTrack's `DocumentsProvider` (Play-Store-compliant, no root, works on Android 8–16).
   - Scans `.igc` files locally (`HFDTE`, `HFGTY` glider model, `HFSIT` site, exact flight duration from `B`-records) with metadata caching so repeat scans take milliseconds.
   - Captures **every** flight — including local sled rides and private flights never uploaded to XContest.
   - Periodic background sync (`JobScheduler`) pushes new flights to your Cloudflare D1 account so your web dashboard stays up to date automatically.

2. **Web Portal (`public/`) — Any Device (Desktop, Android, iOS)**
   - Works standalone in the browser with local storage, or syncs live with the Android app via email/password **Cloud Sync**.
   - Includes drag-and-drop **`.igc` / XContest JSON / `.csv`** import (works with FlySkyHy, Oudie, Skytraxx, and XCTrack exports), the **One-Click XContest Browser Bookmarklet**, manual flight & ground-handling logging, dual-trigger trim/inspection alerts, and a printable Wing Maintenance & Resale Dossier.

3. **Cloudflare Workers + D1 Backend (`worker/` + `migrations/`)**
   - Serves `./public` static assets and the `/api/auth/*` + `/api/cloud/*` sync endpoints from a single free-tier Cloudflare Workers deployment ($0/month; D1 free tier includes 5 GB storage, 5M row reads/day, 100k writes/day).
   - Zero third-party auth or database dependencies (uses built-in Web Crypto `PBKDF2-SHA256` + hashed bearer tokens).

---

## Setup & Deployment ($0/month)

### 1. Deploy Web Portal + API to Cloudflare Workers

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) (free account, no credit card needed).
2. Go to **Workers & Pages** -> **Create** -> **Workers** -> **Import a repository** and select `d542east/paraglider-hours-tracker`.
3. Click **Deploy** — your portal is now live at `https://paraglider-hours-tracker.<your-subdomain>.workers.dev`.

### 2. Enable Multi-Device Cloud Sync (Cloudflare D1 — 60 seconds, no CLI needed)

1. In the Cloudflare Dashboard, go to **Storage & Databases** -> **D1 SQL Database** -> **Create** and name it `paraglider-hours-db`.
2. Open your Worker (`paraglider-hours-tracker`) -> **Settings** -> **Bindings** -> **Add** -> **D1 database**:
   - **Variable name:** `DB`
   - **D1 database:** `paraglider-hours-db`
   - Save and deploy.
3. Done — the Worker automatically creates its tables (`users`, `sessions`, `pilot_snapshots`) on the first sign-up request (or you can apply `migrations/0001_init.sql` via Wrangler).

### 3. Sideload the Android App (Prototype Testing)

- **From GitHub Actions (no local Android SDK needed):** Open the **Actions** tab on GitHub -> latest **Build Android Sideload APK** run -> download `paraglider-hours-tracker-android-apk` -> transfer `paraglider-hours-tracker-debug.apk` to your Android phone and install it (allow "Install unknown apps" once).
- **Or build locally:**
  ```bash
  npm run build:android
  # Output: dist/paraglider-hours-tracker-debug.apk
  ```
- **In the Android app:**
  1. Tap **Connect XCTrack Tracklogs Folder** -> open the left drawer -> pick **XCTrack -> Tracklogs** -> **Use this folder**.
  2. Tap **Cloud Sync** in the top bar -> enter your Cloudflare Worker URL (`https://paraglider-hours-tracker.<your-subdomain>.workers.dev`) and create/sign into your account.
  3. Open the same URL on your laptop and sign in with the same email/password to view and manage your synced fleet.

---

## Local Development & Tests

Requires Node.js 20+ (and Android SDK + JDK 17+ only if building the `.apk` locally).

```bash
# Run all unit tests (Cloud Sync API, bookmarklet, wear metrics, wing matcher, file importers)
npm test

# Start local dev server (includes local D1 shim so Cloud Sync works locally)
npm run dev
# -> http://127.0.0.1:4174

# Build sideloadable Android APK
npm run build:android
```

## License

MIT
