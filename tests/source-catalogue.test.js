import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceCatalogue, applicableSources, sourceState } from '../web/source-catalogue.js';
import { usableCache, SITE_CACHE_MAX_AGE, acquireSite, fetchOSMTiles } from '../web/site-data.js';
import { fromGeoJSON } from '../web/osm.js';
const now = Date.parse('2026-10-28T12:00:00Z');
test('source catalogue keeps loaded data separate from reference and imported providers', () => {
  for (const source of sourceCatalogue) {
    assert.ok(
      source.title && source.coverage && source.dataDate && source.licence && source.verification,
      source.id,
    );
    assert.ok(source.categories.length);
    assert.ok(sourceState(source).code !== 'loaded', source.id);
  }
  assert.equal(new Set(sourceCatalogue.map((s) => s.id)).size, sourceCatalogue.length);
  const osm = sourceCatalogue.find((s) => s.id === 'osm'),
    overture = sourceCatalogue.find((s) => s.id === 'overture');
  assert.equal(
    sourceState(osm, { metadata: { sourceId: 'osm', acquisitionMode: 'live-osm' } }).code,
    'loaded',
  );
  assert.equal(sourceState(overture, { metadata: { sourceId: 'osm' } }).code, 'import');
  assert.equal(sourceState(osm, { metadata: { sourceId: 'user-import' } }).code, 'reference');
});
test('Gulf catalogue excludes country-only sources unless explicitly requested', () => {
  for (const city of ['dubai', 'abu-dhabi', 'doha', 'lusail-city', 'riyadh'])
    for (const category of ['buildings', 'geography', 'environment']) {
      const selected = applicableSources(category, city);
      assert.ok(selected.length > 0);
      assert.ok(selected.every((s) => s.integration !== 'out-of-coverage'));
    }
  const all = applicableSources('geography', 'dubai', { includeOutside: true });
  for (const id of ['ngi-topography', 'ngi-road', 'gsi-dem', 'usgs3dep', 'naip'])
    assert.ok(
      all.some((s) => s.id === id),
      id,
    );
  assert.equal(
    sourceCatalogue.find((s) => s.id === 'chmv2').url,
    'https://registry.opendata.aws/dataforgood-fb-forestsv2/',
  );
  assert.match(sourceCatalogue.find((s) => s.id === 'gedtm30').url, /codeberg/);
});
test('seven-day cache policy rejects expired, malformed, future and undated responses', () => {
  assert.equal(usableCache({ acquiredAt: new Date(now - 1000).toISOString() }, now), true);
  assert.equal(
    usableCache({ acquiredAt: new Date(now - SITE_CACHE_MAX_AGE).toISOString() }, now),
    false,
  );
  for (const acquiredAt of [undefined, 'invalid', new Date(now + 1).toISOString()])
    assert.equal(usableCache({ acquiredAt }, now), false);
});
test('fresh cache avoids network while live refresh bypasses it and preserves prior data on failure', async (t) => {
  const study = { id: 'dubai', center: [55.33, 25.22], bbox: [25.215, 55.325, 25.225, 55.335] };
  const cached = {
    acquiredAt: new Date().toISOString(),
    elements: [],
    osm3s: { timestamp_osm_base: '2026-10-27T00:00:00Z' },
  };
  const storage = new Map([
    ['site-v3-osm-' + study.bbox.map((x) => x.toFixed(6)).join(','), JSON.stringify(cached)],
  ]);
  t.mock.method(globalThis, 'fetch', async () => new Response('Unavailable', { status: 503 }));
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => storage.get(k) || null,
    setItem: (k, v) => storage.set(k, v),
  };
  try {
    const data = await acquireSite(study);
    assert.equal(data.metadata.acquisitionMode, 'cache');
    assert.equal(globalThis.fetch.mock.callCount(), 0);
    await assert.rejects(
      acquireSite(study, undefined, { refresh: true }),
      /OSM download failed \(503\)/,
    );
    assert.equal(globalThis.fetch.mock.callCount(), 1);
    assert.match(globalThis.fetch.mock.calls[0].arguments[0], /^https:\/\/api.openstreetmap.org/);
    assert.equal(storage.size, 1);
    assert.equal(JSON.parse([...storage.values()][0]).acquiredAt, cached.acquiredAt);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
test('a refused large OSM area is split into tiles and merged without duplicates', async () => {
  const b = [25.0, 55.0, 25.04, 55.04], calls = [];
  // Fake API: boxes wider than 0.02° are "too many nodes"; every tile returns one shared way.
  const fetchImpl = async (url) => {
    calls.push(url);
    const [w, s, e, n] = url.split('bbox=')[1].split(',').map(Number);
    if (e - w > 0.0201) return new Response('You requested too many nodes', { status: 400 });
    return new Response(JSON.stringify({ tile: [s, w], ok: true }), { status: 200 });
  };
  const stamps = [];
  const parse = (text) => {
    const t = JSON.parse(text);
    stamps.push('2026-11-22T00:00:0' + (9 - stamps.length) + 'Z');
    return { acquiredAt: stamps.at(-1), elements: [
      { type: 'way', id: 1 }, { type: 'node', id: t.tile.map((v) => v.toFixed(3)).join('/') },
    ] };
  };
  const pauses = [], wait = async (ms) => pauses.push(ms);
  const raw = await fetchOSMTiles(b, { parse, fetchImpl, wait });
  assert.equal(calls.length, 5); // 1 refused + 4 quadrants
  assert.deepEqual(pauses, [1100, 1100, 1100, 1100]); // one tile at a time, polite pause
  assert.equal(raw.tiles, 5);
  assert.equal(raw.elements.filter((e) => e.type === 'way').length, 1); // shared way kept once
  assert.equal(raw.elements.filter((e) => e.type === 'node').length, 4);
  assert.equal(raw.acquiredAt, [...stamps].sort()[0]); // earliest tile
  // Other failures are not retried and keep the existing message.
  const failing = async () => new Response('Unavailable', { status: 503 });
  await assert.rejects(fetchOSMTiles(b, { parse, fetchImpl: failing }), /OSM download failed \(503\)/);
  // A box still refused at the depth limit reports the 400.
  const always400 = async () => new Response('too many nodes', { status: 400 });
  await assert.rejects(fetchOSMTiles(b, { parse, fetchImpl: always400, maxDepth: 1, wait }), /\(400\)/);
});
test('a rate-limited OSM request waits and retries, then gives up after the retry limit', async () => {
  const b = [25.0, 55.0, 25.01, 55.01], waits = [];
  let n = 0;
  const flaky = async () =>
    ++n < 3
      ? new Response('Too many requests', { status: 429, headers: { 'Retry-After': '4' } })
      : new Response('{}', { status: 200 });
  const parse = () => ({ acquiredAt: '2026-11-22T00:00:00Z', elements: [{ type: 'node', id: 1 }] });
  const raw = await fetchOSMTiles(b, { parse, fetchImpl: flaky, wait: async (ms) => waits.push(ms) });
  assert.equal(raw.elements.length, 1);
  assert.deepEqual(waits, [4000, 4000]); // Retry-After honoured
  const always429 = async () => new Response('busy', { status: 429 });
  waits.length = 0;
  await assert.rejects(
    fetchOSMTiles(b, { parse, fetchImpl: always429, retries: 2, wait: async (ms) => waits.push(ms) }),
    /OSM download failed \(429\)/,
  );
  assert.deepEqual(waits, [2000, 4000]); // backoff without Retry-After
  // A long block is reported at once with the waiting time, not retried.
  let blocked = 0;
  const longBlock = async () => (blocked++, new Response('blocked', { status: 429, headers: { 'Retry-After': '3600' } }));
  await assert.rejects(fetchOSMTiles(b, { parse, fetchImpl: longBlock }), /limiting downloads .* about 60 minutes/);
  assert.equal(blocked, 1);
});
test('reimported GeoJSON does not masquerade as a verified live OSM connection', () => {
  const raw = {
    type: 'FeatureCollection',
    metadata: { sourceId: 'osm', acquisitionMode: 'live-osm' },
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [55.33, 25.22] },
        properties: { kind: 'activity' },
      },
    ],
  };
  const imported = fromGeoJSON(raw, { id: 'dubai', center: [55.33, 25.22] });
  assert.equal(imported.metadata.sourceId, 'user-import');
  assert.equal(imported.metadata.acquisitionMode, 'user-import');
});
