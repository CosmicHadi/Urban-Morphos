import { projectsResponse } from '../backend/projects.js';
import { researchRecordsResponse } from '../backend/research-records.js';
import { publicAccess, publicShell } from '../backend/public-access.js';
import { dayWindResponse } from '../backend/day-wind.js';
import { buildingDataResponse } from '../backend/building-data.js';
import { publicDataResponse } from '../backend/public-data.js';
import { feedbackResponse } from '../backend/feedback.js';
// Cloudflare Worker adapter for the hosted website.
const publicPaths = new Set([
  '/',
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
const ttl = 12 * 60 * 60 * 1000;
const encoder = new TextEncoder();
const decodedAssets = new WeakMap(),
  ASSET_CACHE_LIMIT = 12 * 1024 * 1024;
function assetBytes(assets, path, asset) {
  let cache = decodedAssets.get(assets);
  if (!cache) {
    cache = { entries: new Map(), bytes: 0 };
    decodedAssets.set(assets, cache);
  }
  const hit = cache.entries.get(path);
  if (hit) return hit;
  const raw = atob(asset.body),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  if (bytes.length <= ASSET_CACHE_LIMIT) {
    while (cache.bytes + bytes.length > ASSET_CACHE_LIMIT && cache.entries.size) {
      const key = cache.entries.keys().next().value;
      cache.bytes -= cache.entries.get(key).length;
      cache.entries.delete(key);
    }
    cache.entries.set(path, bytes);
    cache.bytes += bytes.length;
  }
  return bytes;
}

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const digest = async (text) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
const equal = (a, b) => {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
};
function cookie(req) {
  return /(?:^|;\s*)urban_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('cookie') || '')?.[1];
}
function sameOrigin(req) {
  const origin = req.headers.get('origin');
  return (
    req.headers.get('sec-fetch-site') !== 'cross-site' &&
    (!origin || origin === new URL(req.url).origin)
  );
}
const json = (status, data, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
async function readJSON(req) {
  if (Number(req.headers.get('content-length')) > 2048) throw { status: 413 };
  let reader = req.body?.getReader(),
    chunks = [],
    size = 0;
  if (!reader) throw { status: 400 };
  for (;;) {
    let { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 2048) {
      await reader.cancel();
      throw { status: 413 };
    }
    chunks.push(value);
  }
  let bytes = new Uint8Array(size),
    offset = 0;
  for (let v of chunks) {
    bytes.set(v, offset);
    offset += v.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw { status: 400 };
  }
}
async function authenticated(req, env, requirePassword = false) {
  if (publicAccess(env) && !requirePassword) return true;
  let token = cookie(req);
  if (!token || !env.BUCKET) return false;
  let key = 'sessions/' + (await digest(token)),
    entry = await env.BUCKET.get(key);
  if (!entry) return false;
  let s = await entry.json();
  if (s.expires <= Date.now()) {
    await env.BUCKET.delete(key);
    return false;
  }
  return s.owner === 'owner';
}
async function verify(password, env) {
  if (!env.URBAN_PASSWORD_HASH || !env.URBAN_PASSWORD_SALT) throw { status: 503 };
  let key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  let bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(env.URBAN_PASSWORD_SALT),
      iterations: 100000,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return equal(hex(bits), env.URBAN_PASSWORD_HASH);
}
async function route(req, env, assets) {
  const url = new URL(req.url),
    path = url.pathname === '/map' ? '/' : url.pathname;
  if (path === '/api/session' && req.method === 'GET')
    return json(200, { authenticated: await authenticated(req, env) });
  if (path === '/api/login' || path === '/api/logout') {
    if (req.method !== 'POST') return json(405, { error: 'Use POST.' }, { Allow: 'POST' });
    if (!sameOrigin(req)) return json(403, { error: 'Use this website to sign in.' });
    if (!env.BUCKET) return json(503, { error: 'Secure session storage is unavailable.' });
    if (path === '/api/logout') {
      let token = cookie(req);
      if (token) await env.BUCKET.delete('sessions/' + (await digest(token)));
      return json(
        200,
        { authenticated: false },
        { 'Set-Cookie': 'urban_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' },
      );
    }
    let body;
    try {
      body = await readJSON(req);
    } catch (e) {
      return json(e.status, {
        error: e.status === 413 ? 'Request too large.' : 'Enter your password.',
      });
    }
    if (typeof body.password !== 'string' || body.password.length > 120)
      return json(400, { error: 'Enter a valid password.' });
    let owner = 'owner',
      attemptKey =
        'attempts/' +
        (await digest(owner + ':' + (req.headers.get('cf-connecting-ip') || 'unknown')));
    let old = await env.BUCKET.get(attemptKey),
      attempt = old ? await old.json() : null,
      now = Date.now();
    if (!attempt || attempt.expires <= now) attempt = { count: 0, expires: now + 60000 };
    if (attempt.count >= 8)
      return json(
        429,
        { error: 'Too many attempts. Please wait a minute.' },
        { 'Retry-After': String(Math.ceil((attempt.expires - now) / 1000)) },
      );
    attempt.count++;
    await env.BUCKET.put(attemptKey, JSON.stringify(attempt));
    if (!(await verify(body.password, env)))
      return json(401, { error: 'That password is not correct. Try again.' });
    await env.BUCKET.delete(attemptKey);
    let token = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.BUCKET.put(
      'sessions/' + (await digest(token)),
      JSON.stringify({ owner, expires: now + ttl }),
    );
    return json(
      200,
      { authenticated: true },
      {
        'Set-Cookie': `urban_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ttl / 1000}`,
      },
    );
  }
  if (path === '/api/feedback') {
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return feedbackResponse(req, env.FEEDBACK_DB, {
      ip: req.headers.get('cf-connecting-ip') || '',
    });
  }
  if (path === '/api/projects/project-1') {
    // Reading the example project is open; saving changes still needs the password session.
    if (!(await authenticated(req, env, req.method !== 'GET')))
      return json(401, { error: 'Please sign in.' });
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return projectsResponse(req, env.BUCKET);
  }
  if (path === '/api/research-records') {
    if (!(await authenticated(req, env, true))) return json(401, { error: 'Please sign in.' });
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return researchRecordsResponse(req, env.BUCKET);
  }
  if (!['GET', 'HEAD'].includes(req.method)) return json(405, { error: 'Method unavailable.' });
  if (path === '/api/basemap-status') {
    if (new URL(req.url).searchParams.get('group') === 'storage') {
      let storage = false;
      try {
        if (env.BUCKET) {
          await env.BUCKET.get('health/connectivity-read-probe');
          storage = true;
        }
      } catch {}
      return json(200, {
        group: 'storage',
        checks: [
          { name: 'session-and-evidence-storage', status: storage ? 200 : 503 },
          {
            name: 'login-configuration',
            status: env.URBAN_PASSWORD_HASH && env.URBAN_PASSWORD_SALT ? 200 : 503,
          },
        ],
      });
    }
    return publicDataResponse(req);
  }
  if (!publicPaths.has(path) && !(await authenticated(req, env)))
    return json(401, { error: 'Please sign in.' });
  if (path === '/api/day-wind') {
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return dayWindResponse(req);
  }
  if (path === '/api/building-tile' || path === '/api/nyc-buildings') {
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return buildingDataResponse(req);
  }
  if (
    path === '/api/basemap' ||
    path === '/api/terrain-tile' ||
    path === '/api/elevation-grid' ||
    path === '/api/landcover' ||
    path === '/api/population' ||
    path === '/api/surface-temperature'
  ) {
    if (!sameOrigin(req)) return json(403, { error: 'Same-origin requests only.' });
    return publicDataResponse(req);
  }
  if (path.startsWith('/api/')) return json(404, { error: 'Endpoint unavailable.' });
  let asset = assets[path === '/' ? '/index.html' : path];
  // Cloudflare deployment: web files are served from the static-asset binding.
  if (!asset && env.ASSETS) return staticAsset(req, env, path);
  if (!asset) return new Response('Not found', { status: 404 });
  let bytes = assetBytes(assets, path === '/' ? '/index.html' : path, asset);
  if (publicAccess(env) && (path === '/' || path === '/index.html'))
    bytes = encoder.encode(publicShell(new TextDecoder().decode(bytes)));
  return new Response(req.method === 'HEAD' ? null : bytes, {
    headers: { 'Content-Type': asset.type },
  });
}
async function staticAsset(req, env, path) {
  const shell = path === '/' || path === '/index.html',
    target = new URL(shell ? '/index.html' : path, req.url);
  let res = await env.ASSETS.fetch(new Request(target, { method: req.method }));
  // Cloudflare Pages serves index.html at "/" and redirects "/index.html" there.
  if (shell && res.status >= 300 && res.status < 400)
    res = await env.ASSETS.fetch(new Request(new URL('/', req.url), { method: req.method }));
  if (!res.ok || !shell || !publicAccess(env)) return res;
  const html = publicShell(await res.text());
  return new Response(req.method === 'HEAD' ? null : html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
export function createHandler(assets) {
  return {
    async fetch(req, env) {
      let res;
      try {
        res = await route(req, env, assets);
      } catch {
        res = json(503, { error: 'Secure service temporarily unavailable. Please retry.' });
      }
      let headers = new Headers(res.headers);
      for (let [k, v] of Object.entries({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'X-Frame-Options': 'DENY',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'Content-Security-Policy':
          "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
        'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=()',
        'Cross-Origin-Opener-Policy': 'same-origin',
      }))
        headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    },
  };
}
