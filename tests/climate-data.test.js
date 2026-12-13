import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHistoricalWeather,
  historicalYear,
  historicalURL,
  temperatureBands,
  precipitationSeries,
  radiationRose,
  daylightHours,
  loadSiteClimate,
} from '../web/climate-data.js';
import { climateSeries } from '../web/site-insights.js';
const study = { id: 'london', name: 'London', center: [-0.1276, 51.5072], tz: 0 };
const fixture = {
  latitude: 51.5,
  longitude: -0.1,
  utc_offset_seconds: 0,
  elevation: 20,
  hourly_units: { wind_speed_10m: 'm/s' },
  hourly: {
    time: ['2025-01-01T00:00', '2025-01-01T01:00', '2025-07-01T12:00'],
    temperature_2m: [null, 0, 25],
    relative_humidity_2m: [null, 100, 50],
    wind_speed_10m: [null, 2, 5],
    wind_direction_10m: [null, 359, 90],
    shortwave_radiation: [null, 0, 800],
    direct_normal_irradiance: [null, 0, 600],
    diffuse_radiation: [null, 0, 200],
    precipitation: [null, 0, 2],
    snowfall: [null, 0, 1],
  },
};
test('historical weather keeps missing values missing and solar hourly means integrate to kWh', () => {
  let c = parseHistoricalWeather(fixture, study, 2025),
    m = climateSeries(c);
  assert.equal(c.rows[0].temperature, null);
  assert.equal(c.rows[0].speed, null);
  assert.equal(c.rows[1].temperature, 0);
  assert.equal(c.meanTemperature, 12.5);
  assert.equal(m.months[6].ghi, 0.8);
  assert.equal(m.months[6].dhi, 0.2);
  assert.equal(m.months[1].temperature, null);
  assert.equal(c.bins[0][1], 1);
  assert.equal(c.timezone, 0);
});
test('API speed units convert only when units require conversion', () => {
  let c = parseHistoricalWeather(
    { ...fixture, hourly_units: { wind_speed_10m: 'km/h' } },
    study,
    2025,
  );
  assert.equal(c.rows[1].speed, 2 / 3.6);
  assert.equal(c.rows[0].speed, null);
});
test('invalid responses do not become climate data', () => {
  assert.throws(
    () => parseHistoricalWeather({ error: true, reason: 'Quota' }, study, 2025),
    /Quota/,
  );
  assert.throws(() => parseHistoricalWeather({ hourly: { time: [] } }, study, 2025), /no hourly/);
  assert.throws(
    () =>
      parseHistoricalWeather(
        { ...fixture, hourly: { ...fixture.hourly, temperature_2m: [null, null, null] } },
        study,
        2025,
      ),
    /unavailable/,
  );
});
test('temperature-only bands preserve edges and their valid-hour denominator', () => {
  let b = temperatureBands({
    rows: [-1, 0, 8.9, 9, 25.9, 26, 31.9, 32, null].map((temperature) => ({
      month: 1,
      temperature,
    })),
  })[0];
  assert.equal(b.total, 8);
  assert.deepEqual(
    b.bands.map((x) => x.count),
    [1, 2, 2, 2, 1],
  );
  assert.equal(
    b.bands.reduce((s, x) => s + x.share, 0),
    1,
  );
});
test('precipitation absence remains absence instead of zero annual rainfall', () => {
  let a = precipitationSeries({
    rows: [
      { month: 1, precipitation: null, snowfall: null },
      { month: 2, precipitation: 0, snowfall: 0 },
    ],
  });
  assert.equal(a[0].precipitation, null);
  assert.equal(a[1].precipitation, 0);
  assert.equal(a[2].snowfall, null);
});
test('completed-year requests preserve selected coordinates and explicitly request wind units', () => {
  assert.equal(historicalYear('2026-10-28', new Date('2026-10-28T00:00Z')), 2025);
  let u = new URL(historicalURL(study, 2025));
  assert.equal(u.searchParams.get('latitude'), '51.5072');
  assert.equal(u.searchParams.get('longitude'), '-0.1276');
  assert.equal(u.searchParams.get('wind_speed_unit'), 'ms');
  assert.equal(u.searchParams.get('models'), 'era5');
});
test('radiation rose refuses absent radiometry and keeps valid zero values', () => {
  let missing = radiationRose(
    { rows: [{ month: 6, day: 21, hour: 13, dni: null, dhi: 200, ghi: 800 }] },
    study,
  );
  assert.ok(missing.every((x) => x.value === null));
  let valid = radiationRose(
    { timezone: 0, rows: [{ month: 6, day: 21, hour: 13, dni: 0, dhi: 0, ghi: 0 }] },
    study,
  );
  assert.ok(valid.every((x) => x.value === 0));
});
test('daylight handles polar day/night and equatorial ranges', () => {
  assert.equal(daylightHours(90, '2025-06-21'), 24);
  assert.equal(daylightHours(90, '2025-12-21'), 0);
  assert.ok(Math.abs(daylightHours(0, '2025-06-21') - 12) < 0.001);
});
test('arbitrary cities load their own ERA5 coordinates and reuse completed results', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    assert.equal(new URL(url).searchParams.get('latitude'), '51.5072');
    return { ok: true, json: async () => fixture };
  };
  const a = await loadSiteClimate(study, '2025-06-01', { fetcher }),
    b = await loadSiteClimate(study, '2025-12-01', { fetcher });
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(a.kind, 'reanalysis');
  assert.deepEqual(a.requestedCenter, study.center);
});
test('coalesced climate consumers do not cancel each other', async () => {
  let release,
    calls = 0,
    controller = new AbortController(),
    site = { id: 'test-coalesced', center: [14, 35] },
    fetcher = async () => {
      calls++;
      await new Promise((resolve) => (release = resolve));
      return { ok: true, json: async () => fixture };
    };
  let first = loadSiteClimate(site, '2025-01-01', { fetcher, signal: controller.signal }),
    second = loadSiteClimate(site, '2025-01-01', { fetcher });
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  release();
  let result = await second;
  assert.equal(calls, 1);
  assert.deepEqual(result.requestedCenter, [14, 35]);
});
