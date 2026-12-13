import { projectsResponse } from '../backend/projects.js';
import { createProjectStore } from './project-store.mjs';
import { researchRecordsResponse } from '../backend/research-records.js';
import { createResearchStore } from './research-store.mjs';
import { publicAccess, publicShell } from '../backend/public-access.js';
import { dayWindResponse } from '../backend/day-wind.js';
import { buildingDataResponse } from '../backend/building-data.js';
import { publicDataResponse } from '../backend/public-data.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccess } from './access.mjs';
const root = fileURLToPath(new URL('../web/', import.meta.url)).replace(/[\\/]$/, '');
const publicFiles = new Set([
  '/',
  '/map',
  '/index.html',
  '/entrance.js',
  '/login-city.js',
  '/theme.js',
  '/urban.css',
  '/reference-fidelity.css',
  '/design-system.css',
  '/urban-backdrop.svg',
  '/feedback.js',
  '/feedback.css',
  '/vendor/Geist-Variable.ttf',
  '/vendor/OFL-Geist.txt',
  '/vendor/SUIT-Variable.woff2',
  '/vendor/symbols.woff2',
  '/vendor/symbols-math.woff2',
  '/vendor/symbols-latin.woff2',
]);
export function createServer(config = process.env) {
  const access = createAccess(config),
    researchStore =
      config.researchStore ||
      createResearchStore(fileURLToPath(new URL('../.local/research-records/', import.meta.url)));
  const projectStore =
    config.projectStore ||
    createProjectStore(
      fileURLToPath(
        new URL(
          existsSync(fileURLToPath(new URL('../.local/projects/manifest.json', import.meta.url)))
            ? '../.local/projects/'
            : '../desktop/seed/',
          import.meta.url,
        ),
      ),
    );
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
    );
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (await access.route(req, res, path)) return;
      if (!publicFiles.has(path) && !access.authenticated(req)) {
        res
          .writeHead(401, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: 'Please sign in.' }));
        return;
      }
      if (path.startsWith('/api/')) {
        res.setHeader('Content-Type', 'application/json');
        if (!access.sameOrigin(req)) {
          res.writeHead(403).end(JSON.stringify({ error: 'Same-origin requests only.' }));
          return;
        }
        if (path === '/api/feedback') {
          // The desktop app and local copies pass feedback on to the public website's store.
          if (req.method !== 'POST') {
            res.writeHead(405).end(JSON.stringify({ error: 'Use POST.' }));
            return;
          }
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 12000) {
              res.writeHead(413).end(JSON.stringify({ error: 'That message is too long.' }));
              return;
            }
            chunks.push(chunk);
          }
          try {
            const site = config.URBAN_FEEDBACK_URL || 'https://urban-morphos.pages.dev';
            const r = await fetch(site + '/api/feedback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Origin: new URL(site).origin },
              body: Buffer.concat(chunks),
              signal: AbortSignal.timeout(15000),
            });
            res.writeHead(r.status).end(await r.text());
          } catch {
            res
              .writeHead(503)
              .end(
                JSON.stringify({
                  error: "You're offline. Connect to the internet to send feedback.",
                }),
              );
          }
          return;
        }
        if (
          config.URBAN_OFFLINE &&
          !['/api/projects/project-1', '/api/research-records'].includes(path)
        ) {
          res.writeHead(503).end(
            JSON.stringify({
              error:
                'Offline workspace: reopen saved data/results or turn off Work offline to request internet data.',
            }),
          );
          return;
        }
        if (path === '/api/projects/project-1') {
          // Reading the example project is open; saving changes still needs the password session.
          if (!access.authenticated(req, req.method !== 'GET')) {
            res.writeHead(401).end(JSON.stringify({ error: 'Please sign in.' }));
            return;
          }
          let size = 0,
            chunks = [];
          if (req.method === 'POST')
            for await (const chunk of req) {
              size += chunk.length;
              if (size > 48 * 1024 * 1024) {
                res.writeHead(413).end(JSON.stringify({ error: 'Saved case exceeds 16 MB.' }));
                return;
              }
              chunks.push(chunk);
            }
          const response = await projectsResponse(
            new Request('http://localhost' + req.url, {
              method: req.method,
              headers: req.headers,
              ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}),
            }),
            projectStore,
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
          return;
        }
        if (path === '/api/research-records') {
          if (!access.authenticated(req, true)) {
            res
              .writeHead(401)
              .end(
                JSON.stringify({ error: 'Private research archive requires a password session.' }),
              );
            return;
          }
          let size = 0,
            chunks = [];
          if (req.method === 'POST') {
            for await (const chunk of req) {
              size += chunk.length;
              if (size > 8 * 1024 * 1024) {
                res.writeHead(413).end(JSON.stringify({ error: 'Evidence exceeds8MB.' }));
                return;
              }
              chunks.push(chunk);
            }
          }
          const response = await researchRecordsResponse(
            new Request('http://localhost' + req.url, {
              method: req.method,
              headers: req.headers,
              ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}),
            }),
            researchStore,
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
          return;
        }
        if (path === '/api/day-wind') {
          const controller = new AbortController();
          res.once('close', () => controller.abort());
          const response = await dayWindResponse(
            new Request('http://localhost' + req.url, {
              headers: req.headers,
              signal: controller.signal,
            }),
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
          return;
        }
        if (path === '/api/building-tile' || path === '/api/nyc-buildings') {
          const controller = new AbortController();
          res.once('close', () => controller.abort());
          const response = await buildingDataResponse(
            new Request('http://localhost' + req.url, {
              headers: req.headers,
              signal: controller.signal,
            }),
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
          return;
        }
        if (
          path === '/api/basemap' ||
          path === '/api/terrain-tile' ||
          path === '/api/elevation-grid' ||
          path === '/api/landcover' ||
          path === '/api/population' ||
          path === '/api/surface-temperature'
        ) {
          const controller = new AbortController();
          res.once('close', () => controller.abort());
          const response = await publicDataResponse(
            new Request('http://localhost' + req.url, {
              headers: req.headers,
              signal: controller.signal,
            }),
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
          return;
        }
        res.writeHead(404).end(JSON.stringify({ error: 'Endpoint unavailable' }));
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405).end();
        return;
      }
      const file = resolve(root, '.' + (path === '/' || path === '/map' ? '/index.html' : path));
      if (!file.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      let bytes = await readFile(file);
      if (publicAccess(config) && file.endsWith('index.html'))
        bytes = Buffer.from(publicShell(bytes.toString('utf8')));
      res.setHeader(
        'Content-Type',
        {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css',
          '.js': 'text/javascript',
          '.json': 'application/json',
          '.svg': 'image/svg+xml',
          '.woff2': 'font/woff2',
          '.ttf': 'font/ttf',
          '.wasm': 'application/wasm',
          '.geojson': 'application/geo+json',
        }[extname(file)] || 'application/octet-stream',
      );
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}
