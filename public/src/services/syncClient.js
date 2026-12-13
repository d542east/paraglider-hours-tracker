/**
 * Client for the Cloudflare Worker `/api/sync` proxy endpoint.
 */

export async function syncPublicXContestFlights({
  username,
  seasons = [2027, 2026, 2025, 2024],
  refresh = false,
  apiBase = '/api/sync',
}) {
  const cleanUser = String(username || '').trim();
  if (!cleanUser) {
    throw new Error('Enter your XContest username first.');
  }

  const params = new URLSearchParams({
    pilot: cleanUser,
    seasons: seasons.join(','),
  });
  if (refresh) params.set('refresh', '1');

  let res;
  try {
    res = await fetch(`${apiBase}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new Error('Could not reach the sync service. Check your connection or import an XContest JSON export.');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || `Sync failed with HTTP ${res.status}.`);
  }

  return data;
}
