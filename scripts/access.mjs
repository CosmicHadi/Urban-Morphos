import { publicAccess } from '../backend/public-access.js';
import { randomBytes, pbkdf2Sync, timingSafeEqual } from 'node:crypto';
const lifetime = 12 * 60 * 60 * 1000;
export function createAccess(config = process.env) {
  const sessions = new Map(),
    attempts = new Map();
  function authenticated(req, requirePassword = false) {
    if (publicAccess(config) && !requirePassword) return true;
    const token = (req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith('urban_session='))
      ?.slice(14);
    const expires = sessions.get(token);
    if (!expires || expires < Date.now()) {
      sessions.delete(token);
      return false;
    }
    return true;
  }
  function sameOrigin(req) {
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    try {
      return !req.headers.origin || new URL(req.headers.origin).host === req.headers.host;
    } catch {
      return false;
    }
  }
  async function route(req, res, path) {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (path === '/api/session' && req.method === 'GET') {
      json(200, { authenticated: authenticated(req) });
      return true;
    }
    if (path !== '/api/login' && path !== '/api/logout') return false;
    if (req.method !== 'POST') {
      json(405, { error: 'Use POST.' });
      return true;
    }
    if (!sameOrigin(req)) {
      json(403, { error: 'Use this website to sign in.' });
      return true;
    }
    if (path === '/api/logout') {
      const token = (req.headers.cookie || '')
        .split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith('urban_session='))
        ?.slice(14);
      sessions.delete(token);
      res.setHeader('Set-Cookie', 'urban_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      json(200, { authenticated: false });
      return true;
    }
    const now = Date.now(),
      key = req.socket.remoteAddress;
    for (const [k, a] of attempts) if (a.expires < now) attempts.delete(k);
    for (const [k, expires] of sessions) if (expires < now) sessions.delete(k);
    let attempt = attempts.get(key) || { count: 0, expires: now + 60000 };
    if (attempt.count >= 8) {
      res.setHeader('Retry-After', '60');
      json(429, { error: 'Too many attempts. Please wait a minute.' });
      return true;
    }
    let chunks = [],
      size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2048) {
        json(413, { error: 'Request too large.' });
        return true;
      }
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      json(400, { error: 'Enter your password.' });
      return true;
    }
    attempt.count++;
    attempts.set(key, attempt);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!config.URBAN_PASSWORD_HASH || !config.URBAN_PASSWORD_SALT) {
      json(503, { error: 'Password access is not configured.' });
      return true;
    }
    const expected = Buffer.from(config.URBAN_PASSWORD_HASH, 'hex');
    const actual = pbkdf2Sync(password, config.URBAN_PASSWORD_SALT, 100000, 32, 'sha256');
    const match = actual.length === expected.length && timingSafeEqual(actual, expected);
    if (!match) {
      json(401, { error: 'That password is not correct. Try again.' });
      return true;
    }
    attempts.delete(key);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, now + lifetime);
    const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `urban_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${lifetime / 1000}${secure ? '; Secure' : ''}`,
    );
    json(200, { authenticated: true });
    return true;
  }
  return { authenticated, route, sameOrigin };
}
