/**
 * Local development server for Paraglider Hours Tracker.
 * Serves ./public static assets and delegates /api/* requests directly
 * to the Cloudflare Worker handler (worker/index.js) backed by a local D1 shim
 * so auth + multi-device cloud sync can be tested identically to Cloudflare Workers + D1.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';
import { createLocalD1 } from '../worker/localD1.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4174);
const HOST = process.env.HOST || '127.0.0.1';
const LOCAL_DB = createLocalD1(path.join(ROOT, '.local-dev-db.json'));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function safeResolvePublic(urlPath) {
  let cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  if (cleanPath === '/' || cleanPath === '') {
    cleanPath = '/index.html';
  }
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    return null;
  }
  return resolved;
}

async function readBodyBuffer(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return undefined;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function handleApi(req, res) {
  const fullUrl = `http://${req.headers.host || `${HOST}:${PORT}`}${req.url}`;
  const body = await readBodyBuffer(req);
  const webReq = new Request(fullUrl, {
    method: req.method,
    headers: req.headers,
    body,
  });

  const webRes = await worker.fetch(webReq, { DB: LOCAL_DB });

  const headersObj = {};
  webRes.headers.forEach((val, key) => {
    headersObj[key] = val;
  });

  res.writeHead(webRes.status, headersObj);
  const resBody = Buffer.from(await webRes.arrayBuffer());
  res.end(resBody);
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = req.url || '/';
    if (reqUrl.startsWith('/api/') || reqUrl.startsWith('/dossier/')) {
      await handleApi(req, res);
      return;
    }

    const filePath = safeResolvePublic(reqUrl);
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let finalPath = filePath;
    try {
      const stat = await fs.stat(finalPath);
      if (stat.isDirectory()) {
        finalPath = path.join(finalPath, 'index.html');
      }
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(finalPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.readFile(finalPath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://tile.openstreetmap.org https://s.xcontest.app https://ad-gliders.com https://phi-air.com https://images.seeklogo.com https://www.google.com https://*.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    res.end(data);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Internal Server Error: ${err?.message || err}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Paraglider Hours Tracker dev server listening on http://${HOST}:${PORT}`);
});
