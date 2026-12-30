#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
});

function safePath(root, requestPath) {
  const clean = decodeURIComponent(requestPath.split('?')[0]);
  const target = resolve(root, `.${clean.startsWith('/') ? clean : `/${clean}`}`);
  if (target !== root && !target.startsWith(`${root}${sep}`)) return null;
  return target;
}

export function createStaticServer({ root = REPO_ROOT } = {}) {
  const base = resolve(root);
  return createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      let target = safePath(base, url.pathname);
      if (!target) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      let info = await stat(target).catch(() => null);
      if (info?.isDirectory()) {
        const withSlash = url.pathname.endsWith('/');
        if (!withSlash) {
          res.writeHead(302, { location: `${url.pathname}/${url.search}` });
          res.end();
          return;
        }
        target = resolve(target, 'index.html');
        info = await stat(target).catch(() => null);
      }
      if (!info?.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const body = req.method === 'HEAD' ? Buffer.alloc(0) : await readFile(target);
      res.writeHead(200, {
        'content-type': MIME_TYPES[extname(target).toLowerCase()] || 'application/octet-stream',
        'content-length': info.size,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      });
      res.end(body);
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Server error: ${error.message}`);
    }
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.argv[2] || process.env.PORT || 4173);
  const server = createStaticServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`TraceMind UI Harness demo: http://127.0.0.1:${port}/demo/`);
    console.log('Static assets only; no backend, no network calls from the demo page.');
  });
}