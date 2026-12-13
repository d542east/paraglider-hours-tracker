/**
 * Local development server for Paraglider Hours Tracker.
 * Serves ./public static assets and delegates /api/* requests directly
 * to the Cloudflare Worker handler (worker/index.js) so local development
 * behaves identically to production Workers deployment.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4174);
const HOST = process.env.HOST || '127.0.0.1';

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

async function handleApi(req, res) {
  const fullUrl = `http://${req.headers.host || `${HOST}:${PORT}`}${req.url}`;
  const webReq = new Request(fullUrl, {
    method: req.method,
    headers: req.headers,
  });

  const webRes = await worker.fetch(webReq, {
    CACHE_TTL_SECONDS: process.env.CACHE_TTL_SECONDS || '900',
    MAX_PAGES_PER_SEASON: process.env.MAX_PAGES_PER_SEASON || '5',
  });

  const headersObj = {};
  webRes.headers.forEach((val, key) => {
    headersObj[key] = val;
  });

  res.writeHead(webRes.status, headersObj);
  const body = Buffer.from(await webRes.arrayBuffer());
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = req.url || '/';
    if (reqUrl.startsWith('/api/')) {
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
