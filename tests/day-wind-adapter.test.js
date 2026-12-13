import test from 'node:test';
import assert from 'node:assert/strict';
import { dayWindResponse } from '../backend/day-wind.js';
const req = (q) => new Request('http://localhost/api/day-wind?' + q);
test('day weather adapter restricts cities, bounds and methods before network', async () => {
  let n = 0;
  const fetcher = async () => {
    n++;
    throw Error('not reached');
  };
  for (const query of [
    'city=paris&lat=48&lon=2&date=2026-01-01',
    'city=dubai&lat=51.5&lon=0&date=2026-01-01',
    'city=dubai&lat=25&date=2026-01-01',
    'city=dubai&lat=25.2&lon=55.3&date=invalid',
  ])
    assert.equal((await dayWindResponse(req(query), { fetcher })).status, 400);
  assert.equal(n, 0);
  assert.equal(
    (await dayWindResponse(new Request('http://localhost/api/day-wind', { method: 'POST' })))
      .status,
    405,
  );
});
test('day weather adapter requests only fixed weather origin and validates local day', async () => {
  let endpoint;
  const date = '2026-09-20',
    raw = {
      latitude: 25.2,
      longitude: 55.3,
      hourly_units: { wind_speed_10m: 'm/s' },
      hourly: {
        time: [Date.parse(date + 'T12:00Z') / 1000],
        wind_speed_10m: [3],
        wind_direction_10m: [90],
      },
    },
    response = await dayWindResponse(
      req('city=dubai&lat=25.2&lon=55.3&date=' + date + '&url=https://example.com'),
      {
        fetcher: async (url, options) => {
          assert.equal(options.redirect, 'manual');
          endpoint = new URL(url);
          return Response.json(raw);
        },
      },
    );
  assert.equal(response.status, 200);
  assert.equal(endpoint.origin, 'https://archive-api.open-meteo.com');
  assert.equal(endpoint.searchParams.get('start_date'), date);
  assert.equal(endpoint.searchParams.get('end_date'), date);
  assert.deepEqual(await response.json(), raw);
});
test('invalid and oversized upstream weather do not become a successful day', async () => {
  const request = req('city=dubai&lat=25.2&lon=55.3&date=2026-09-20');
  assert.equal(
    (
      await dayWindResponse(request, {
        fetcher: async () => Response.json({ hourly: { time: [] } }),
      })
    ).status,
    502,
  );
  assert.equal(
    (await dayWindResponse(request, { fetcher: async () => new Response('x'.repeat(256001)) }))
      .status,
    502,
  );
});
