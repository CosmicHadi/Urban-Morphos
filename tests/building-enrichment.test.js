import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeBuildingTile,
  buildingTiles,
  loadBuildingEnrichment,
  mergeBuildingEnrichment,
  normalizeNYCBuildings,
} from '../web/building-enrichment.js';
import { buildingDataResponse } from '../backend/building-data.js';
import { unproject } from '../web/geometry.js';
const center = [55.3335, 25.2215],
  study = { center },
  p = (x, y) => unproject([x, y], center),
  ring = (x, y, w = 20) =>
    [
      [x, y],
      [x + w, y],
      [x + w, y + w],
      [x, y + w],
      [x, y],
    ].map((v) => p(...v)),
  boundary = ring(-250, -250, 500);
const footprint = (id, x, y, properties = {}) => ({
  type: 'Feature',
  id,
  properties: { kind: 'building', ...properties },
  geometry: { type: 'Polygon', coordinates: [ring(x, y)] },
});
const v = (n) => {
    const a = [];
    while (n > 127) {
      a.push((n % 128) + 128);
      n = Math.floor(n / 128);
    }
    return [...a, n];
  },
  field = (n, bytes) => [...v(n * 8 + 2), ...v(bytes.length), ...bytes],
  str = (s) => [...new TextEncoder().encode(s)],
  zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
function fixture() {
  const coords = [
      [100, 100],
      [200, 100],
      [200, 200],
      [100, 200],
    ],
    commands = [
      9,
      ...v(zig(100)),
      ...v(zig(100)),
      26,
      ...v(zig(100)),
      0,
      0,
      ...v(zig(100)),
      ...v(zig(-100)),
      0,
      15,
    ],
    feature = [24, 3, ...field(4, commands)],
    layer = [...field(1, str('bingmlbuildings')), ...field(2, feature), 40, ...v(4096), 120, 2];
  return new Uint8Array(field(3, layer));
}
test('independent MVT decoder reads real polygon commands without inventing height', () => {
  const fs = decodeBuildingTile(fixture(), 13, 5355, 3502);
  assert.equal(fs.length, 1);
  assert.equal(fs[0].geometry.coordinates[0].length, 5);
  assert.equal(fs[0].properties.height, undefined);
  assert.equal(fs[0].properties.heightProxy, true);
  assert.equal(fs[0].properties.sourceLicense, 'ODbL-1.0');
  assert.ok(fs[0].geometry.coordinates[0].every((p) => p.every(Number.isFinite)));
  assert.throws(() => decodeBuildingTile(new Uint8Array([26, 255]), 13, 0, 0));
});
test('site requests are bounded to eligible geometry and at most nine zoom13 tiles', () => {
  const tiles = buildingTiles(study, boundary);
  assert.ok(tiles.length <= 9);
  assert.ok(tiles.every((t) => t.z === 13));
  assert.throws(() => buildingTiles(study, ring(-4000, -4000, 8000)));
  assert.throws(() => buildingTiles({ center: [NaN, 25] }, boundary));
});
test('reconciliation keeps original footprints/heights and adds only unmatched geometry', () => {
  const existing = {
      type: 'FeatureCollection',
      features: [footprint('osm', 0, 0, { height: '20', name: 'Preserve' })],
    },
    enrichment = {
      features: [footprint('duplicate', 1, 0, { height: 99 }), footprint('new', 100, 100)],
      metadata: { source: 'test' },
    };
  const result = mergeBuildingEnrichment(existing, enrichment, study, boundary);
  assert.equal(result.features.length, 2);
  assert.equal(result.features[0].properties.height, '20');
  assert.equal(result.metadata.buildingEnrichment.duplicates, 1);
  assert.equal(result.metadata.buildingEnrichment.added, 1);
  assert.equal(existing.features.length, 1);
});
test('only a high-IoU supplied height fills missing height, keeping actual storey tag', () => {
  const existing = [footprint('osm', 0, 0, { 'building:levels': 3 })],
    enrichment = {
      features: [
        footprint('city', 0, 0, {
          height: 25,
          source: 'City',
          sourceURL: 'https://example.org/',
          sourceHeightEstimated: false,
          sourceHeightMethod: 'Compiled city measurement',
        }),
      ],
      metadata: {},
    };
  const r = mergeBuildingEnrichment(existing, enrichment, study, boundary);
  assert.equal(r.features[0].properties.height, 25);
  assert.equal(r.features[0].properties['building:levels'], 3);
  assert.equal(r.features[0].properties.sourceHeightEstimated, false);
  assert.equal(r.metadata.buildingEnrichment.heightFilled, 1);
  assert.equal(existing[0].properties.height, undefined);
});
test('anonymous tile adapter validates coordinates and never accepts arbitrary URLs', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    assert.match(url, /^https:\/\/planetarycomputer\.microsoft\.com\/api\/data\/v1\/vector\//);
    return new Response(fixture());
  };
  assert.equal(
    (
      await buildingDataResponse(new Request('http://local/api/building-tile?z=12&x=1&y=1'), {
        fetcher,
      })
    ).status,
    400,
  );
  assert.equal(calls, 0);
  const r = await buildingDataResponse(
    new Request('http://local/api/building-tile?z=13&x=5355&y=3502'),
    { fetcher },
  );
  assert.equal(r.status, 200);
  assert.equal((await r.arrayBuffer()).byteLength, fixture().length);
  const tooBig = await buildingDataResponse(
    new Request('http://local/api/building-tile?z=13&x=1&y=1'),
    { fetcher: async () => new Response(new Uint8Array(20)), maxBytes: 10 },
  );
  assert.equal(tooBig.status, 502);
});
test('NYC normalization converts roof feet above ground without subtracting ground elevation', () => {
  const raw = {
    features: [
      {
        ...footprint('a', 0, 0),
        properties: {
          DOITT_ID: 1,
          HEIGHT_ROOF: 100,
          GROUND_ELEVATION: 25,
          FEATURE_CODE: 2100,
          GEOM_SOURCE: 'Photogrammetric',
        },
      },
      { ...footprint('b', 30, 0), properties: { DOITT_ID: 2, HEIGHT_ROOF: 0, FEATURE_CODE: 2100 } },
      {
        ...footprint('c', 60, 0),
        properties: { DOITT_ID: 3, HEIGHT_ROOF: 80, FEATURE_CODE: 1003 },
      },
    ],
  };
  const fs = normalizeNYCBuildings(raw);
  assert.equal(fs.length, 2);
  assert.equal(fs[0].properties.height, 30.48);
  assert.equal(fs[1].properties.height, undefined);
  assert.equal(fs[0].properties.sourceHeightEstimated, false);
});
test('NYC fixed-origin adapter keeps a bounded geographic query and checks failures', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    const u = new URL(url);
    assert.equal(u.hostname, 'services6.arcgis.com');
    assert.equal(u.searchParams.get('resultRecordCount'), '1000');
    return Response.json({ type: 'FeatureCollection', features: [] });
  };
  const bad = await buildingDataResponse(
    new Request('http://local/api/nyc-buildings?bbox=1,2,3,4'),
    { fetcher },
  );
  assert.equal(bad.status, 400);
  assert.equal(calls, 0);
  const good = await buildingDataResponse(
    new Request('http://local/api/nyc-buildings?bbox=-74.01,40.705,-74.005,40.71'),
    { fetcher },
  );
  assert.equal(good.status, 200);
  assert.equal((await good.json()).metadata.status, 'loaded');
});
test('unavailable source reports exact missing state and aborted loads do not mutate input', async () => {
  const r = await loadBuildingEnrichment(study, boundary, {
    fetcher: async () => new Response('Unavailable', { status: 503 }),
  });
  assert.equal(r.metadata.status, 'unavailable');
  assert.equal(r.features.length, 0);
  assert.ok(r.metadata.failures.length > 0);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(loadBuildingEnrichment(study, boundary, { signal: controller.signal }));
});
