import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHandler } from '../worker/handler.js';
import { createServer } from '../scripts/server.mjs';
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
test('explicit public audit mode serves the workspace without login markup; disabling it restores the gate', async () => {
  const handler = createHandler({
      '/index.html': { body: Buffer.from(html).toString('base64'), type: 'text/html' },
      '/research.js': { body: btoa('export {}'), type: 'text/javascript' },
    }),
    env = { URBAN_PUBLIC_ACCESS: 'true' },
    call = (path) => handler.fetch(new Request('https://site.example' + path), env);
  for (const path of ['/', '/index.html', '/map']) {
    const body = await (await call(path)).text();
    assert.match(body, /data-access="public"/);
    assert.doesNotMatch(body, /id="login-form"|id="password"/);
    assert.match(body, /id="enter-open"/);
    assert.match(body, /id="workspace"/);
  }
  assert.equal((await call('/research.js')).status, 200);
  assert.deepEqual(await (await call('/api/session')).json(), { authenticated: true });
  env.URBAN_PUBLIC_ACCESS = 'false';
  assert.equal((await call('/research.js')).status, 401);
  assert.match(await (await call('/')).text(), /id="login-view"/);
});
test('Node preview has the same explicitly enabled public shell and asset access', async () => {
  const server = createServer({ URBAN_PUBLIC_ACCESS: 'true' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    assert.doesNotMatch(await (await fetch(base)).text(), /id="login-form"/);
    assert.equal((await fetch(base + '/research.js')).status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('temporary public mode never opens the private evidence archive', async () => {
  const handler = createHandler({});
  const response = await handler.fetch(new Request('https://site.example/api/research-records'), {
    URBAN_PUBLIC_ACCESS: 'true',
  });
  assert.equal(response.status, 401);
});
test('static decode cache avoids repeated conversion while authentication is checked for every request', async () => {
  let reads = 0;
  const asset = {
      type: 'text/javascript',
      get body() {
        reads++;
        return btoa('export const cached=true;');
      },
    },
    handler = createHandler({ '/cached.js': asset }),
    request = () => new Request('https://site.example/cached.js');
  for (let i = 0; i < 3; i++)
    assert.match(
      await (await handler.fetch(request(), { URBAN_PUBLIC_ACCESS: 'true' })).text(),
      /cached=true/,
    );
  assert.equal(reads, 1);
  assert.equal((await handler.fetch(request(), { URBAN_PUBLIC_ACCESS: 'false' })).status, 401);
  assert.equal(reads, 1);
});

test('open access is the default and private mode must be requested explicitly', async () => {
  const { publicAccess } = await import('../backend/public-access.js');
  assert.equal(publicAccess({}), true);
  assert.equal(publicAccess({ URBAN_PUBLIC_ACCESS: 'false' }), false);
});
