import test from 'node:test';
import assert from 'node:assert/strict';
import { contourGrid } from '../web/terrain-contours.js';
import { unproject, project } from '../web/geometry.js';
import { publicDataResponse } from '../backend/public-data.js';
const origin = [55.3, 25.2],
  boundary = [
    [-1, -1],
    [3, -1],
    [3, 3],
    [-1, 3],
    [-1, -1],
  ].map((p) => unproject(p, origin));
const opts = {
  width: 3,
  height: 3,
  minX: 0,
  minY: 0,
  stepX: 1,
  stepY: 1,
  origin,
  boundary,
  interval: 1,
};
test('contours recover known linear elevation levels and keep actual units', () => {
  const r = contourGrid([0, 1, 2, 0, 1, 2, 0, 1, 2], opts);
  assert.equal(r.min, 0);
  assert.equal(r.max, 2);
  assert.ok(r.features.length);
  for (const f of r.features) {
    for (const p of f.geometry.coordinates)
      assert.ok(Math.abs(project(p, origin)[0] - f.properties.ele) < 1e-6);
    assert.equal(f.properties.interval_m, 1);
  }
});
test('flat and missing terrain never create fictional relief', () => {
  assert.equal(contourGrid(Array(9).fill(10), opts).features.length, 0);
  assert.throws(() => contourGrid(Array(9).fill(null), opts), /no supported/);
  assert.equal(contourGrid([0, null, 2, null, null, null, 0, null, 2], opts).features.length, 0);
});
test('contours clip every recovered segment to the selected study polygon', () => {
  const b = [
      [0.5, 0.5],
      [1.5, 0.5],
      [1.5, 1.5],
      [0.5, 1.5],
      [0.5, 0.5],
    ].map((p) => unproject(p, origin)),
    r = contourGrid([0, 1, 2, 0, 1, 2, 0, 1, 2], { ...opts, boundary: b });
  assert.ok(r.features.length);
  for (const f of r.features)
    for (const p of f.geometry.coordinates) {
      const [x, y] = project(p, origin);
      assert.ok(x >= 0.5 - 1e-6 && x <= 1.5 + 1e-6 && y >= 0.5 - 1e-6 && y <= 1.5 + 1e-6);
    }
});
test('terrain proxy has a fixed provider and bounded tile requests', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    assert.equal(url, 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/10700/7000.png');
    return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  };
  const request = (q) => new Request('https://local/api/terrain-tile?' + q);
  const r = await publicDataResponse(request('z=14&x=10700&y=7000'), { fetcher });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/png');
  for (const q of ['z=13&x=0&y=0', 'z=14&x=-1&y=0', 'z=14&x=16384&y=0', 'z=14&x=https://other&y=0'])
    assert.equal((await publicDataResponse(request(q), { fetcher })).status, 400);
  assert.equal(calls, 1);
  const large = await publicDataResponse(request('z=14&x=10700&y=7000'), {
    fetcher: async () => new Response(new Uint8Array(1024 * 1024 + 1)),
  });
  assert.equal(large.status, 502);
});

test('elevation tiles fail over to the EU replica when both US endpoints fail', async () => {
  const calls = [];
  const r = await publicDataResponse(
    new Request('https://local/api/terrain-tile?z=14&x=10700&y=7001'),
    {
      fetcher: async (url) => {
        calls.push(url);
        if (calls.length < 3) throw Error('provider timeout');
        return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
      },
    },
  );
  assert.equal(r.status, 200);
  assert.equal(calls.length, 3);
  assert.match(calls[2], /elevation-tiles-prod-eu/);
});
test('independent SRTM fallback is bounded to a supported city and preserves null values', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    assert.match(url, /api.opentopodata.org\/v1\/srtm90m/);
    return Response.json({
      status: 'OK',
      results: Array.from({ length: 81 }, (_, i) => ({ elevation: i === 1 ? null : i })),
    });
  };
  const r = await publicDataResponse(
      new Request('https://local/api/elevation-grid?bbox=55.27,25.20,55.28,25.21'),
      { fetcher },
    ),
    d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.values[1], null);
  assert.equal(d.width * d.height, 81);
  assert.match(d.source, /SRTM/);
  assert.equal(
    (
      await publicDataResponse(new Request('https://local/api/elevation-grid?bbox=1,1,2,2'), {
        fetcher,
      })
    ).status,
    400,
  );
  assert.equal(calls, 1);
});
