#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || __dirname);
const port = Number(process.env.PORT || process.argv[3] || 8765);
const host = '127.0.0.1';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`invalid port: ${process.env.PORT || process.argv[3] || 8765}`);
  process.exit(1);
}
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`root not found: ${root}`);
  process.exit(1);
}

function safePath(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p.endsWith('/')) p += 'index.html';
  const file = path.resolve(root, '.' + p);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return file;
}

const server = http.createServer((req, res) => {
  try {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', 'allow': 'GET, HEAD' });
      res.end('method not allowed');
      return;
    }
    const u = new URL(req.url || '/', `http://${host}:${port}`);
    const file = safePath(u.pathname);
    if (!file) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        if (!res.headersSent) res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('not found');
        return;
      }
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'content-type': type,
        'content-length': st.size,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff'
      });
      if (method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(file);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        if (!res.destroyed) res.end('read error');
      });
      res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
      stream.pipe(res);
    });
  } catch (err) {
    console.error('[serve] request error:', err && err.message ? err.message : err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    if (!res.destroyed) res.end('server error');
  }
});

server.on('clientError', (_err, socket) => {
  try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch { try { socket.destroy(); } catch {} }
});
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`port ${port} is already in use. stop it with: lsof -ti tcp:${port} | xargs kill -9`);
    process.exit(1);
  }
  console.error('[serve] fatal:', err && err.message ? err.message : err);
  process.exit(1);
});

function shutdown(signal) {
  console.log(`\n[serve] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => { console.error('[serve] uncaught exception:', err); });
process.on('unhandledRejection', (err) => { console.error('[serve] unhandled rejection:', err); });

server.listen(port, host, () => {
  console.log(`trade-debrief up at http://${host}:${port}/`);
  console.log(`root: ${root}`);
});
