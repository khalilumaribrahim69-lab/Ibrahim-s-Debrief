#!/usr/bin/env node
/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || __dirname);
const host = process.env.HOST || '127.0.0.1';
const explicitPort = process.env.PORT || process.argv[3];
const defaultPort = 8765;
const requestedPort = Number(explicitPort || defaultPort);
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

function isValidPort(p) {
  return Number.isInteger(p) && p >= 1 && p <= 65535;
}
if (!isValidPort(requestedPort)) {
  console.error(`invalid port: ${explicitPort || defaultPort}`);
  process.exit(1);
}
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`root not found: ${root}`);
  process.exit(1);
}
const rootReal = fs.realpathSync(root);

function safePath(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p.endsWith('/')) p += 'index.html';
  const file = path.resolve(rootReal, '.' + p);
  if (file !== rootReal && !file.startsWith(rootReal + path.sep)) return null;
  try {
    const real = fs.realpathSync(file);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) return null;
  } catch (err) {
    // let stat() handle not-found; reject other resolution errors
    if (!err || err.code !== 'ENOENT') return null;
  }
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
    const addr = server.address();
    const activePort = addr && typeof addr === 'object' ? addr.port : requestedPort;
    const u = new URL(req.url || '/', `http://127.0.0.1:${activePort}`);
    if (u.pathname === '/__health') {
      const body = 'ok';
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
      if (method === 'HEAD') { res.end(); return; }
      res.end(body);
      return;
    }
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
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-resource-policy': 'same-origin'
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
function lanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net && net.family === 'IPv4' && !net.internal) urls.push(`http://${net.address}:${port}/`);
    }
  }
  return urls;
}

function listen(port, allowFallback) {
  const onError = (err) => {
    server.off('listening', onListening);
    if (allowFallback && err && err.code === 'EADDRINUSE') {
      const fallback = port + 1;
      if (isValidPort(fallback)) {
        console.warn(`[serve] port ${port} in use, trying ${fallback}`);
        listen(fallback, false);
        return;
      }
    }
    if (err && err.code === 'EADDRINUSE') {
      console.error(`port ${port} is already in use. stop it with: lsof -ti tcp:${port} | xargs kill -9`);
      process.exit(1);
    }
    console.error('[serve] fatal:', err && err.message ? err.message : err);
    process.exit(1);
  };
  const onListening = () => {
    server.off('error', onError);
    const addr = server.address();
    const actualPort = addr && typeof addr === 'object' ? addr.port : port;
    const actualHost = addr && typeof addr === 'object' ? addr.address : host;
    console.log(`trade-debrief up at http://127.0.0.1:${actualPort}/`);
    if (actualHost === '0.0.0.0' || actualHost === '::') {
      const urls = lanUrls(actualPort);
      if (urls.length) console.log(`LAN: ${urls.join('  ')}`);
      else console.log('LAN: bound to all interfaces; use this machine IP.');
    }
    console.log(`root: ${root}`);
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, host);
}

function shutdown(signal) {
  console.log(`\n[serve] ${signal} received, shutting down`);
  try { server.closeAllConnections?.(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => { console.error('[serve] uncaught exception:', err); });
process.on('unhandledRejection', (err) => { console.error('[serve] unhandled rejection:', err); });

listen(requestedPort, !explicitPort);
