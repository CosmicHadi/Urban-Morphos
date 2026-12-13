import test from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import worker from '../dist/server/index.js';
test('packaged Worker resolves all modules and serves authenticated research API', async () => {
  const records = new Map(),
    env = {
      URBAN_PASSWORD_SALT: 'bundle-fixture',
      URBAN_PASSWORD_HASH: pbkdf2Sync(
        'fixture-only',
        'bundle-fixture',
        100000,
        32,
        'sha256',
      ).toString('hex'),
      BUCKET: {
        get: async (k) =>
          records.has(k) ? { json: async () => JSON.parse(records.get(k)) } : null,
        put: async (k, v) => records.set(k, v),
        delete: async (k) => records.delete(k),
        list: async () => ({ objects: [] }),
      },
    };
  const call = (path, opts = {}) => worker.fetch(new Request('https://local' + path, opts), env);
  assert.equal((await call('/')).status, 200);
  assert.equal((await call('/api/research-records')).status, 401);
  const login = await call('/api/login', {
    method: 'POST',
    body: JSON.stringify({ password: 'fixture-only' }),
  });
  assert.equal(login.status, 200);
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  assert.equal((await call('/api/research-records', { headers })).status, 200);
  assert.equal((await call('/research-v3.css', { headers })).status, 200);
});
