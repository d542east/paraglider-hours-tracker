/**
 * Cloudflare Worker — Static Asset Host + Cloudflare D1 Cloud Sync API
 * for Paraglider Hours Tracker (Web Dashboard + Android Companion App).
 */

import { corsHeaders, handleCloudApiRequest } from './cloudSync.js';
import { handleDossierApiRequest, handlePublicDossierPage } from './dossiers.js';

const STATIC_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://tile.openstreetmap.org https://s.xcontest.app https://ad-gliders.com https://phi-air.com https://images.seeklogo.com https://www.google.com https://*.gstatic.com",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (url.pathname === '/api/dossiers') {
      return handleDossierApiRequest(request, env);
    }

    if (url.pathname.startsWith('/api/')) {
      return handleCloudApiRequest(request, env);
    }

    const dossierMatch = /^\/dossier\/([A-Za-z0-9_-]{12,64})\/?$/.exec(url.pathname);
    if (dossierMatch) {
      return handlePublicDossierPage(request, env, dossierMatch[1], STATIC_SECURITY_HEADERS);
    }

    if (env && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes);
    }

    return new Response('Not found', { status: 404, headers: STATIC_SECURITY_HEADERS });
  },
};
