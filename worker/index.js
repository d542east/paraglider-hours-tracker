/**
 * Cloudflare Worker — Static Asset Host for Paraglider Hours Tracker.
 *
 * Serves the static dashboard from ./public via env.ASSETS and exposes
 * GET /api/health for uptime checks. All flight syncing runs privately
 * inside the pilot's browser via the XContest Bookmarklet or file import.
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'paraglider-hours-tracker',
          mode: 'static-bookmarklet',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }

    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
