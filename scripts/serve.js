#!/usr/bin/env node
// Tiny static file server for the web simulator: `npm run web` (or `node scripts/serve.js [port]`).
//
// The page lives in web/ and imports the rules engine from sim/, so both folders are served
// from the repository root. Nothing else is: src/ (our private bot) and the rest of the repo
// stay unreachable. Zero dependencies, development use only.

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIRS = ['web', 'sim'];
const DEFAULT_PORT = 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

/** Maps a URL path to a file inside a public folder, or null when it is not allowed. */
function resolvePublic(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const file = path.resolve(ROOT, `.${path.posix.normalize(decoded)}`);
  const allowed = PUBLIC_DIRS.some((dir) => file === path.join(ROOT, dir) || file.startsWith(path.join(ROOT, dir) + path.sep));
  return allowed ? file : null;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/' || pathname === '/web') return send(res, 302, '', { Location: '/web/' });

  let file = resolvePublic(pathname);
  if (!file) return send(res, 404, 'Not found');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store', // always serve the files as they are on disk while developing
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function main() {
  const port = Number(process.argv[2] || process.env.PORT || DEFAULT_PORT);
  const server = http.createServer(handle);
  server.listen(port, () => console.log(`Midnight Kitchen simulator: http://localhost:${port}/web/`));
}

if (require.main === module) main();

module.exports = { resolvePublic, handle };
