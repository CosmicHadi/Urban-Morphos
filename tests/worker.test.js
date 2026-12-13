import test from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { createHandler } from '../worker/handler.js';
class Bucket {
  constructor() {
    this.items = new Map();
  }
  async get(k) {
    let v = this.items.get(k);
    return v === undefined ? null : { json: async () => JSON.parse(v) };
  }
  async put(k, v) {
    this.items.set(k, v);
  }
  async delete(k) {
    this.items.delete(k);
  }
}
function setup() {
  const env = {
    BUCKET: new Bucket(),
    URBAN_PUBLIC_ACCESS: 'false',
    URBAN_PASSWORD_SALT: 'test-salt',
    URBAN_PASSWORD_HASH: pbkdf2Sync('fixture-password', 'test-salt', 100000, 32, 'sha256').toString(
      'hex',
    ),
  };
  const assets = {
    '/index.html': { body: btoa('<h1>Urban Morphos</h1>'), type: 'text/html' },
    '/research.js': { body: btoa('export const ready=true;'), type: 'text/javascript' },
  };
  return {
    env,
    assets,
    call: (path, options = {}) =>
      createHandler(assets).fetch(new Request('https://site.example' + path, options), env),
  };
}
const post = (password, headers = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ password }),
});
test('Worker login protects assets, survives handler recreation and revokes logout', async () => {
  let { call, env } = setup();
  assert.equal((await call('/')).status, 200);
  assert.equal((await call('/research.js')).status, 401);
  let r = await call('/api/login', post('fixture-password'));
  assert.equal(r.status, 200);
  let set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly; Secure; SameSite=Strict/);
  let headers = { Cookie: set.split(';')[0] };
  assert.equal((await call('/research.js', { headers })).status, 200);
  let sessionKey = [...env.BUCKET.items.keys()].find((x) => x.startsWith('sessions/'));
  assert.ok(!sessionKey.includes(headers.Cookie.slice(14)));
  assert.equal((await call('/api/logout', { method: 'POST', headers })).status, 200);
  assert.equal((await call('/research.js', { headers })).status, 401);
});
test('Worker rejects cross-origin and oversized bodies and rate limits failed logins', async () => {
  let { call } = setup();
  assert.equal(
    (await call('/api/login', post('fixture-password', { Origin: 'https://evil.example' }))).status,
    403,
  );
  assert.equal((await call('/api/login', post('x'.repeat(3000)))).status, 413);
  for (let i = 0; i < 8; i++) assert.equal((await call('/api/login', post('wrong'))).status, 401);
  assert.equal((await call('/api/login', post('fixture-password'))).status, 429);
});
test('Worker expires sessions and fails closed if secrets/storage are missing', async () => {
  let { call, env } = setup();
  let r = await call('/api/login', post('fixture-password'));
  let headers = { Cookie: r.headers.get('set-cookie').split(';')[0] };
  for (let [k, v] of env.BUCKET.items)
    if (k.startsWith('sessions/'))
      env.BUCKET.items.set(k, JSON.stringify({ ...JSON.parse(v), expires: 0 }));
  assert.deepEqual(await (await call('/api/session', { headers })).json(), {
    authenticated: false,
  });
  delete env.URBAN_PASSWORD_HASH;
  assert.equal((await call('/api/login', post('fixture-password'))).status, 503);
  delete env.BUCKET;
  assert.equal((await call('/api/login', post('fixture-password'))).status, 503);
});
