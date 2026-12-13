/**
 * Cloudflare Worker — Paraglider Hours Tracker API & Static Asset Host
 *
 * Serves:
 *   - GET /api/health
 *   - GET /api/sync?pilot=<username>&seasons=2027,2026,2025
 *   - Static dashboard files from ./public via env.ASSETS
 *
 * Security & Politeness:
 *   - Strictly validates username & season years and only ever fetches https://www.xcontest.org/
 *   - Edge-caches sync responses via Cloudflare Cache API (default 15 minutes)
 *   - Enriches missing airtime durations from public flight detail pages (bounded per sync)
 */

import {
  getCurrentXContestSeason,
  parseFlightDetailDuration,
  parsePilotHeader,
  parseXContestFlightsHtml,
} from './xcontestParser.js';

const USERNAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const FETCH_HEADERS = {
  'User-Agent': 'ParagliderHoursTracker/1.0 (+https://github.com/d542east/paraglider-hours-tracker)',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      ...extraHeaders,
    },
  });
}

function buildPilotSeasonUrl(username, season, currentSeason, startOffset = 0) {
  const encodedUser = encodeURIComponent(username);
  const seasonPrefix = season === currentSeason ? '' : `/${season}`;
  const base = `https://www.xcontest.org${seasonPrefix}/world/en/pilots/detail:${encodedUser}`;
  if (startOffset > 0) {
    return `${base}?flights[start]=${startOffset}`;
  }
  return base;
}

async function fetchTextWithTimeout(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: FETCH_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

async function syncSeason(username, season, currentSeason, maxPages) {
  const flights = [];
  let pilotMeta = null;
  let offset = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const url = buildPilotSeasonUrl(username, season, currentSeason, offset);
    let res;
    try {
      res = await fetchTextWithTimeout(url);
    } catch (err) {
      return {
        season,
        status: 'error',
        error: err?.name === 'AbortError' ? 'Request timed out' : String(err?.message || err),
        flights,
        pilotMeta,
      };
    }

    if (res.status === 404) {
      return { season, status: 'not_found', flights, pilotMeta };
    }
    if (!res.ok) {
      return {
        season,
        status: 'upstream_error',
        httpStatus: res.status,
        flights,
        pilotMeta,
      };
    }

    if (page === 0) {
      pilotMeta = parsePilotHeader(res.text, username);
    }

    const parsed = parseXContestFlightsHtml(res.text, { username, season });
    flights.push(...parsed.flights);

    if (!parsed.hasNextPage || parsed.flights.length < 100) {
      break;
    }
    offset += 100;
  }

  return {
    season,
    status: flights.length > 0 ? 'ok' : 'empty',
    flights,
    pilotMeta,
  };
}

/**
 * If summary rows lacked inline airtime, fetch up to `maxDetails` public flight pages
 * concurrently in small batches to fill in exact airtime seconds.
 */
async function enrichMissingDurations(flights, maxDetails = 20) {
  const missing = flights.filter((f) => f.durationMissing && f.url).slice(0, maxDetails);
  if (missing.length === 0) return 0;

  let enriched = 0;
  const batchSize = 5;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (flight) => {
        try {
          const res = await fetchTextWithTimeout(flight.url, 6000);
          if (!res.ok) return;
          const dur = parseFlightDetailDuration(res.text);
          if (dur > 0) {
            flight.durationSec = dur;
            flight.durationMissing = false;
            enriched += 1;
          }
        } catch {
          // Leave durationMissing true if individual detail fetch fails
        }
      })
    );
  }
  return enriched;
}

export async function handleSyncRequest(request, env = {}) {
  const url = new URL(request.url);
  const username = (url.searchParams.get('pilot') || '').trim();
  const bypassCache = url.searchParams.get('refresh') === '1';

  if (!USERNAME_RE.test(username)) {
    return jsonResponse(
      {
        error: 'Invalid XContest username. Use letters, numbers, dots, underscores, or hyphens.',
      },
      400
    );
  }

  const currentSeason = getCurrentXContestSeason();
  const rawSeasons = (url.searchParams.get('seasons') || `${currentSeason},${currentSeason - 1},${currentSeason - 2}`)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((y) => Number.isInteger(y) && y >= 2007 && y <= currentSeason);

  const seasons = Array.from(new Set(rawSeasons)).sort((a, b) => b - a).slice(0, 6);
  if (seasons.length === 0) {
    return jsonResponse({ error: 'Select at least one valid XContest season year.' }, 400);
  }

  const cacheTtl = Math.max(60, Number(env.CACHE_TTL_SECONDS || 900));
  const maxPages = Math.max(1, Math.min(10, Number(env.MAX_PAGES_PER_SEASON || 5)));

  // Edge cache check (only in Cloudflare Workers runtime where caches.default exists)
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.searchParams.delete('refresh');
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache && !bypassCache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  // Fetch requested seasons concurrently
  const seasonResults = await Promise.all(
    seasons.map((season) => syncSeason(username, season, currentSeason, maxPages))
  );

  const seenIds = new Set();
  const allFlights = [];
  let pilot = { username, displayName: username, country: '' };

  for (const sr of seasonResults) {
    if (sr.pilotMeta && sr.pilotMeta.displayName && sr.pilotMeta.displayName !== username) {
      pilot = sr.pilotMeta;
    }
    for (const f of sr.flights) {
      if (!seenIds.has(f.id)) {
        seenIds.add(f.id);
        allFlights.push(f);
      }
    }
  }

  // Sort newest first & enrich missing durations if needed
  allFlights.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const enrichedDurations = await enrichMissingDurations(allFlights, 20);
  const missingDurationCount = allFlights.filter((f) => f.durationMissing).length;

  const payload = {
    pilot,
    syncedAt: new Date().toISOString(),
    seasons: seasonResults.map((r) => ({
      season: r.season,
      status: r.status,
      flightCount: r.flights.length,
      httpStatus: r.httpStatus || null,
      error: r.error || null,
    })),
    flightCount: allFlights.length,
    enrichedDurations,
    missingDurationCount,
    flights: allFlights,
  };

  const response = jsonResponse(payload, 200, {
    'Cache-Control': `public, max-age=${cacheTtl}`,
  });

  if (cache && allFlights.length > 0) {
    await cache.put(cacheKey, response.clone());
  }

  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        service: 'paraglider-hours-tracker',
        currentSeason: getCurrentXContestSeason(),
      });
    }

    if (url.pathname === '/api/sync') {
      return handleSyncRequest(request, env);
    }

    // Serve static dashboard assets via Cloudflare Workers Static Assets binding
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
};
