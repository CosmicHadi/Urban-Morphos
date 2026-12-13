import test from 'node:test';
import assert from 'node:assert/strict';
import { basemapURL } from '../web/basemap-url.js';
import { publicDataResponse } from '../backend/public-data.js';
test('all basemap provider resources use the authenticated application origin', () => {
  for (const value of [
    'https://tiles.openfreemap.org/styles/positron',
    'https://tiles.openfreemap.org/planet',
    'https://tiles.openfreemap.org/planet/20261101_080013_pt/12/2675/1752.pbf',
    'https://tile.openstreetmap.org/12/2675/1752.png',
  ]) {
    const url = new URL(basemapURL(value, 'https://app.example/'));
    assert.equal(url.origin, 'https://app.example');
    assert.equal(url.pathname, '/api/basemap');
  }
  assert.equal(
    basemapURL('https://other.example/a', 'https://app.example/'),
    'https://other.example/a',
  );
});
test('basemap adapter permits fixed providers/coordinates and rejects arbitrary URLs', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    assert.equal(url, 'https://tile.openstreetmap.org/12/2675/1752.png');
    return new Response(new Uint8Array([137, 80, 78, 71]));
  };
  const result = await publicDataResponse(
    new Request('https://app/api/basemap?provider=osm&path=/12/2675/1752.png'),
    { fetcher },
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'image/png');
  for (const query of [
    'provider=evil&path=/planet',
    'provider=openfree&path=//evil.example/a',
    'provider=osm&path=/2/4/0.png',
    'provider=openfree&path=/styles/other',
  ])
    assert.equal(
      (await publicDataResponse(new Request('https://app/api/basemap?' + query), { fetcher }))
        .status,
      400,
    );
  assert.equal(calls, 1);
});

test('production fetch adapters use only edge-supported redirect modes', async () => {
  const fs = await import('node:fs/promises');
  for (const path of [
    '../backend/building-data.js',
    '../backend/day-wind.js',
    '../backend/public-data.js',
  ]) {
    const source = await fs.readFile(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /redirect:\s*['"]error['"]/);
  }
});
