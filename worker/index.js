/**
 * Cloudflare Worker — Static Asset Host + Cloudflare D1 Cloud Sync API
 * for Paraglider Hours Tracker (Web Dashboard + Android Companion App).
 */

import { corsHeaders, handleCloudApiRequest } from './cloudSync.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (url.pathname.startsWith('/api/')) {
      return handleCloudApiRequest(request, env);
    }

    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
