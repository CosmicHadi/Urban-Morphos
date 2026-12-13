import test from 'node:test';
import assert from 'node:assert/strict';
import { publicDataResponse } from '../backend/public-data.js';
import { worldCoverTile, decodeSurfaceTemperature } from '../web/context-data.js';
import '../web/boundary.js';
test('land-cover adapter accepts only fixed tiles and small byte ranges', async () => {
  let called = 0;
  const fetcher = async (url, options) => {
    called++;
    assert.match(url, /ESA_WorldCover_10m_2021_v200_N24E054_Map.tif$/);
    assert.equal(options.headers.Range, 'bytes=0-63');
    return new Response(new Uint8Array(64), {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-63/20000' },
    });
  };
  const good = await publicDataResponse(
    new Request('https://local/api/landcover?tile=N24E054', { headers: { Range: 'bytes=0-63' } }),
    { fetcher },
  );
  assert.equal(good.status, 206);
  assert.equal((await good.arrayBuffer()).byteLength, 64);
  for (const query of ['tile=https://elsewhere', 'tile=../../file', 'tile=N24E054'])
    assert.equal(
      (await publicDataResponse(new Request('https://local/api/landcover?' + query), { fetcher }))
        .status,
      400,
    );
  assert.equal(called, 1);
  assert.equal(
    (
      await publicDataResponse(
        new Request('https://local/api/landcover?tile=N24E054', {
          headers: { Range: 'bytes=0-99999999' },
        }),
        { fetcher },
      )
    ).status,
    400,
  );
});
test('range-refusing providers cannot trigger a full raster download', async () => {
  const r = await publicDataResponse(
    new Request('https://local/api/landcover?tile=N24E054', { headers: { Range: 'bytes=0-63' } }),
    { fetcher: async () => new Response('full-file', { status: 200 }) },
  );
  assert.equal(r.status, 502);
});
test('population adapter returns only validated provider totals for the actual polygon', async () => {
  const ring = [
      [55, 25],
      [55.01, 25],
      [55.01, 25.01],
      [55, 25],
    ],
    url =
      'https://local/api/population?' +
      new URLSearchParams({ ring: JSON.stringify(ring), year: '2025' });
  let calls = 0;
  const r = await publicDataResponse(new Request(url), {
    fetcher: async (url, options) => {
      calls++;
      if (options.method === 'POST') {
        assert.deepEqual(JSON.parse(options.body).geojson.coordinates, [ring]);
        return Response.json({ task_id: '12345678-1234-1234-1234-123456789abc' });
      }
      return Response.json({
        status: 'success',
        result: { total_population: 0, data_year: 2025, data_source: 'test' },
      });
    },
  });
  assert.equal(calls, 2);
  const data = await r.json();
  assert.equal(data.total, 0);
  assert.equal(data.year, 2025);
  assert.equal(data.kind, 'modelled gridded population');
});
test('WorldCover tile names respect three-degree grid in either hemisphere', () => {
  assert.equal(worldCoverTile([55.3, 25.2]), 'N24E054');
  assert.equal(worldCoverTile([-0.1, -0.1]), 'S03W003');
});
test('satellite temperature decodes Kelvin with QA and preserves real coarse pixel geometry', () => {
  const data = {
      xllcorner: 0,
      yllcorner: 0,
      cellsize: 1000,
      nrows: 1,
      ncols: 2,
      subset: [
        { calendar_date: '2025-06-01', band: 'LST_Day_1km', data: [15000, 16000] },
        { calendar_date: '2025-06-01', band: 'QC_Day', data: [0, 2] },
      ],
    },
    boundary = [
      [-0.1, -0.1],
      [0.1, -0.1],
      [0.1, 0.1],
      [-0.1, 0.1],
      [-0.1, -0.1],
    ],
    r = decodeSurfaceTemperature(data, boundary);
  assert.equal(r.features.length, 1);
  assert.ok(Math.abs(r.features[0].properties.value - 26.85) < 1e-9);
  assert.equal(r.date, '2025-06-01');
  assert.equal(r.resolution, 1000);
  assert.ok(r.features[0].geometry.coordinates[0][1][0] > 0.008);
});
