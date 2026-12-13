import test from 'node:test';
import { pbkdf2Sync } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServer } from '../scripts/server.mjs';
async function withServer(run) {
  const server = createServer({
    URBAN_PUBLIC_ACCESS: 'false',
    URBAN_PASSWORD_SALT: 'test-salt',
    URBAN_PASSWORD_HASH: pbkdf2Sync('fixture-password', 'test-salt', 100000, 32, 'sha256').toString(
      'hex',
    ),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    await run(base);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const post = (base, path, body, headers = {}) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
test('password gate protects source data and legacy pages; login grants an HttpOnly session; logout revokes it', () =>
  withServer(async (base) => {
    assert.equal((await fetch(base + '/')).status, 200);
    for (const path of [
      '/research.js',
      '/al-jaddaf-osm.json',
      '/legacy-workspace.html',
      '/vendor/maplibre-gl.js',
    ])
      assert.equal((await fetch(base + path)).status, 401, path);
    assert.deepEqual(await (await fetch(base + '/api/session')).json(), { authenticated: false });
    assert.equal((await post(base, '/api/login', { password: 'wrong-password' })).status, 401);
    const r = await post(base, '/api/login', { password: 'fixture-password' });
    assert.equal(r.status, 200);
    const setCookie = r.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(setCookie, /fixture-password/);
    const cookie = setCookie.split(';')[0],
      headers = { Cookie: cookie };
    assert.deepEqual(await (await fetch(base + '/api/session', { headers })).json(), {
      authenticated: true,
    });
    assert.equal((await fetch(base + '/al-jaddaf-osm.json', { headers })).status, 200);
    assert.equal((await fetch(base + '/research.js', { headers })).status, 200);
    assert.equal((await post(base, '/api/logout', {}, headers)).status, 200);
    assert.equal((await fetch(base + '/al-jaddaf-osm.json', { headers })).status, 401);
  }));
test('cross-origin login is rejected; malformed and oversized requests cannot authenticate', () =>
  withServer(async (base) => {
    assert.equal(
      (
        await post(
          base,
          '/api/login',
          { password: 'fixture-password' },
          { Origin: 'https://foreign.example' },
        )
      ).status,
      403,
    );
    assert.equal(
      (await fetch(base + '/api/login', { method: 'POST', body: 'not json' })).status,
      400,
    );
    assert.equal((await post(base, '/api/login', { password: 'x'.repeat(3000) })).status, 413);
    assert.equal((await fetch(base + '/api/login')).status, 405);
    assert.deepEqual(await (await fetch(base + '/api/session')).json(), { authenticated: false });
  }));
test('repeated failed password attempts are rate limited', () =>
  withServer(async (base) => {
    for (let i = 0; i < 8; i++)
      assert.equal((await post(base, '/api/login', { password: 'wrong' })).status, 401);
    const r = await post(base, '/api/login', { password: 'wrong' });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '60');
  }));
