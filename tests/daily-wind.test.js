import test from 'node:test';
import assert from 'node:assert/strict';
import { dayWindURL, parseDayWind, loadDayWind } from '../web/daily-wind.js';
import { computeWind, prevailingWind } from '../web/context-wind.js';
import { studyCities } from '../web/site-policy.js';
import { unproject } from '../web/geometry.js';
const dubai = studyCities[0],
  now = new Date('2026-10-29T21:00:00Z'),
  stamp = (s) => Date.parse(s) / 1000;
const response = (time, speed, direction, unit = 'm/s') => ({
  hourly: { time, wind_speed_10m: speed, wind_direction_10m: direction },
  hourly_units: { wind_speed_10m: unit },
  latitude: 25.2,
  longitude: 55.3,
});

test('selected day requests only wind, exact dates and city timezone; endpoint matches local day', () => {
  for (const city of studyCities) {
    const r = dayWindURL(city, '2026-10-29', { now }),
      u = new URL(r.url);
    assert.equal(u.searchParams.get('start_date'), '2026-10-29');
    assert.equal(u.searchParams.get('end_date'), '2026-10-29');
    assert.equal(u.searchParams.get('hourly'), 'wind_speed_10m,wind_direction_10m');
    assert.equal(u.searchParams.get('wind_speed_unit'), 'ms');
    assert.equal(u.searchParams.get('timeformat'), 'unixtime');
    assert.notEqual(u.searchParams.get('timezone'), 'GMT');
  }
  assert.equal(dayWindURL(dubai, '2026-10-29', { now }).today, '2026-10-30');
  assert.equal(dayWindURL(studyCities[4], '2026-10-29', { now }).today, '2026-10-30');
  const old = dayWindURL(dubai, '2020-06-21', { now });
  assert.equal(new URL(old.url).hostname, 'archive-api.open-meteo.com');
  assert.equal(new URL(old.url).searchParams.get('models'), 'era5');
  assert.equal(old.date, '2020-06-21');
  assert.equal(
    new URL(dayWindURL(dubai, '2026-10-27', { now }).url).hostname,
    'api.open-meteo.com',
  );
});
test('invalid, out-of-program and out-of-forecast dates fail without a replacement year', () => {
  assert.throws(() => dayWindURL(dubai, '2026-02-30', { now }), /valid/);
  assert.throws(() => dayWindURL(dubai, '1939-12-31', { now }), /1940/);
  assert.throws(() => dayWindURL(dubai, '2027-01-01', { now }), /15 days/);
  assert.throws(
    () => dayWindURL({ ...dubai, center: [0, 0] }, '2026-10-29', { now }),
    /five study cities/,
  );
});
test('parser filters by actual local day and keeps invalid wind missing, with unit conversion', () => {
  const date = '2026-10-20',
    raw = response(
      [
        stamp('2026-10-19T19:00Z'),
        stamp('2026-10-19T20:00Z'),
        stamp('2026-10-20T01:00Z'),
        stamp('2026-10-20T02:00Z'),
        stamp('2026-10-20T20:00Z'),
      ],
      [36, 36, null, -1, 36],
      [90, 360, 180, 180, 90],
      'km/h',
    ),
    r = parseDayWind(raw, dubai, date, dayWindURL(dubai, date, { now }));
  assert.equal(r.rows.length, 3);
  assert.equal(r.validHours, 1);
  assert.equal(r.rows[0].speed, 10);
  assert.equal(r.rows[0].direction, 0);
  assert.equal(r.rows[1].speed, null);
  assert.ok(r.rows.every((h) => h.date === date));
  assert.equal(r.period, date);
  assert.equal(r.kind, 'daily-wind');
  assert.equal(r.timezoneName, 'Asia/Dubai');
  assert.throws(
    () => parseDayWind(raw, dubai, '2026-10-22', dayWindURL(dubai, '2026-10-22', { now })),
    /No supported wind records/,
  );
});
test('Gulf local day retains exactly 24 distinct hours without a DST shift', () => {
  const city = studyCities[4],
    time = Array.from({ length: 24 }, (_, i) => stamp('2026-10-31T21:00:00Z') + i * 3600),
    r = parseDayWind(
      response(
        time,
        time.map(() => 3),
        time.map(() => 90),
      ),
      city,
      '2026-11-01',
      dayWindURL(city, '2026-11-01', { now }),
    );
  assert.equal(r.rows.length, 24);
  assert.equal(r.rows.filter((r) => r.hour === 1).length, 1);
  assert.equal(new Set(r.rows.map((r) => r.timestamp)).size, 24);
});
test('daily loader caches separately by date and cancels actual weather work', async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    const date = new URL(url).searchParams.get('start_date');
    return new Response(
      JSON.stringify(response([stamp(date + 'T06:00Z')], [3], [calls === 1 ? 0 : 180])),
    );
  };
  const a = await loadDayWind(dubai, '2026-09-20', { now, fetcher, refresh: true }),
    b = await loadDayWind(dubai, '2026-09-21', { now, fetcher, refresh: true });
  assert.notEqual(a.date, b.date);
  assert.equal(a.rows[0].direction, 0);
  assert.equal(b.rows[0].direction, 180);
  await loadDayWind(dubai, '2026-09-20', { now, fetcher });
  assert.equal(calls, 2);
  const controller = new AbortController();
  let aborted = false;
  const pending = loadDayWind(dubai, '2026-09-22', {
    now,
    refresh: true,
    signal: controller.signal,
    fetcher: (_, { signal }) =>
      new Promise((_, reject) =>
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        ),
      ),
  });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(aborted, true);
});
test('wind simulation isolates selected date even when supplied rows span several days', () => {
  const origin = dubai.center,
    context = {
      study: dubai,
      features: [],
      boundary: [
        [-100, -100],
        [100, -100],
        [100, 100],
        [-100, 100],
        [-100, -100],
      ].map((p) => unproject(p, origin)),
      climate: {
        kind: 'daily-wind',
        source: 'Generated QA day records',
        rows: [
          { date: '2026-10-20', speed: 3, direction: 0 },
          { date: '2026-10-21', speed: 6, direction: 180 },
        ],
      },
    };
  const north = computeWind(
      { ...context, date: '2026-10-20' },
      { climateDriven: true, resolution: 'fast' },
    ),
    south = computeWind(
      { ...context, date: '2026-10-21' },
      { climateDriven: true, resolution: 'fast' },
    );
  assert.ok(north.animation.cells.every((c) => c.vy < 0));
  assert.ok(south.animation.cells.every((c) => c.vy > 0));
  assert.equal(north.date, '2026-10-20');
  assert.equal(north.animation.regionalWind.records, 1);
  assert.equal(north.animation.regionalWind.speed, 3);
  assert.equal(south.animation.regionalWind.speed, 6);
  assert.equal(north.animation.speedScale, 1);
  assert.equal(south.animation.speedScale, 2);
  assert.equal(
    computeWind({ ...context, date: '2026-10-22' }, { climateDriven: true }).status,
    'unavailable',
  );
});
test('zero-wind day has a finite calm result and no invented direction or moving traces', () => {
  const origin = dubai.center,
    date = '2026-10-20',
    climate = {
      kind: 'daily-wind',
      date,
      rows: [
        { date, speed: 0, direction: null },
        { date, speed: 0, direction: 270 },
      ],
    },
    context = {
      study: dubai,
      date,
      features: [],
      boundary: [
        [-50, -50],
        [50, -50],
        [50, 50],
        [-50, 50],
        [-50, -50],
      ].map((p) => unproject(p, origin)),
      climate,
    };
  const summary = prevailingWind(climate),
    r = computeWind(context, { climateDriven: true });
  assert.equal(summary.direction, null);
  assert.equal(summary.calm, true);
  assert.equal(r.status, 'modelled');
  assert.equal(r.unit, 'm/s');
  assert.ok(r.features.length > 0 && r.features.every((f) => f.properties.value === 0));
  assert.equal(r.animation, undefined);
  assert.match(r.method, /No arbitrary/);
  const light = prevailingWind({ rows: [{ speed: 0.2, direction: 90 }] });
  assert.equal(light.calm, false);
  assert.equal(light.direction, 90);
  assert.equal(light.speed, 0.2);
});

test('browser retries the same selected-day source directly when shared-host quota is exhausted', async () => {
  const oldWindow = globalThis.window;
  globalThis.window = {};
  const calls = [];
  try {
    const result = await loadDayWind(dubai, '2025-06-21', {
      refresh: true,
      fetcher: async (url) => {
        calls.push(String(url));
        if (calls.length === 1) return new Response('{}', { status: 429 });
        return Response.json(response([stamp('2025-06-21T12:00Z')], [4], [120]));
      },
    });
    assert.match(calls[0], /^\/api\/day-wind/);
    assert.match(calls[1], /^https:\/\/archive-api.open-meteo.com/);
    assert.equal(new URL(calls[1]).searchParams.get('start_date'), '2025-06-21');
    assert.equal(result.rows[0].speed, 4);
    assert.match(result.source, /ERA5/);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
test('authentication failure never triggers an alternative request route', async () => {
  const oldWindow = globalThis.window;
  globalThis.window = {};
  let calls = 0;
  try {
    await assert.rejects(
      loadDayWind(dubai, '2025-06-22', {
        refresh: true,
        fetcher: async () => {
          calls++;
          return new Response('{}', { status: 401 });
        },
      }),
      /HTTP 401/,
    );
    assert.equal(calls, 1);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
