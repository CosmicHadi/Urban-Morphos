import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEnvironment } from '../web/context-environment.js';
import { unproject, measure } from '../web/geometry.js';
import { contains } from '../web/boundary.js';

const origin = [55, 25],
  geo = (p) => unproject(p, origin),
  ring = (x0, y0, x1, y1) =>
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ].map(geo);
const polygon = (id, coords, properties = {}) =>
  measure(
    { type: 'Feature', id, properties, geometry: { type: 'Polygon', coordinates: [coords] } },
    origin,
  );
const building = (id, x0, y0, x1, y1, properties = {}) =>
  polygon(id, ring(x0, y0, x1, y1), { kind: 'building', ...properties });
const road = (points, properties = {}) =>
  measure(
    {
      type: 'Feature',
      id: 'road',
      properties: { kind: 'road', highway: 'primary', ...properties },
      geometry: { type: 'LineString', coordinates: points.map(geo) },
    },
    origin,
  );
const context = (features = [], extra = {}) => ({
  features,
  boundary: ring(-50, -50, 50, 50),
  study: { center: origin, name: 'Synthetic site', tz: 4 },
  date: '2026-12-21',
  hour: 12,
  ...extra,
});
const stat = (r, label) => r.stats.find((s) => s.label === label)?.value;
const coordinates = (geometry) =>
  geometry.type === 'Point'
    ? [geometry.coordinates]
    : geometry.type === 'LineString'
      ? geometry.coordinates
      : geometry.type === 'Polygon'
        ? geometry.coordinates.flat()
        : geometry.coordinates.flat(2);

test('shade preserves daylight/night distinction, rejects missing heights and stays within boundary', () => {
  let c = context([building('tower', -5, -5, 5, 5, { height: '30' })]),
    r = computeEnvironment('insolation', c, {
      mode: 'shadows',
      date: '2026-12-21',
      hour: 9,
      resolution: 'fast',
    });
  assert.equal(r.unit, 'shade fraction');
  assert.ok(r.features.length);
  assert.ok(r.features.some((f) => f.properties.value === 1));
  assert.ok(r.features.some((f) => f.properties.value === 0));
  assert.ok(r.features.every((f) => coordinates(f.geometry).every((p) => contains(p, c.boundary))));
  const night = computeEnvironment('insolation', c, { mode: 'shadows', hour: 0 });
  assert.equal(night.features.length, 0);
  assert.equal(stat(night, 'Direct sun available'), 0);
  assert.match(night.method, /below the horizon/);
  const missing = computeEnvironment(
    'insolation',
    context([building('unknown', -5, -5, 5, 5, { displayHeight: 9, heightProxy: true })]),
    { mode: 'hours' },
  );
  assert.equal(missing.status, 'unavailable');
  assert.equal(missing.features.length, 0);
});
test('sampled sunlight remains bounded and labels excluded/levels-derived heights', () => {
  const c = context([
      building('levels', -5, -5, 5, 5, { 'building:levels': '5' }),
      building('missing', 20, 20, 25, 25),
    ]),
    r = computeEnvironment('insolation', c, { mode: 'hours', samples: 15.5, norm: 2 });
  assert.equal(r.status, 'mixed');
  assert.ok(r.features.every((f) => f.properties.value >= 0 && f.properties.value <= 24));
  assert.equal(stat(r, 'Excluded missing heights'), 1);
  assert.ok(r.limitations.some((s) => /storeys/.test(s)));
  assert.equal(r.rows.find((x) => x.label === 'Solar time samples').value, 16);
  assert.equal(computeEnvironment('insolation', c, { date: '2026-02-30' }).status, 'unavailable');
});
test('directional shelter is an index, never a velocity ratio or Lawson result', () => {
  let c = context([building('b', -10, 10, 10, 20, { height: '20' })]),
    r = computeEnvironment('wind', c, { mode: 'shelter', direction: 0 });
  assert.equal(r.unit, 'index 0–1');
  assert.ok(r.features.every((f) => f.properties.value >= 0 && f.properties.value <= 1));
  assert.ok(r.features.some((f) => f.properties.value > 0));
  assert.equal(computeEnvironment('wind', c, { metric: 'lawson' }).status, 'unavailable');
  assert.equal(computeEnvironment('wind', c, { mode: 'climate' }).status, 'unavailable');
});
test('regional wind preserves valid zero speeds and direction frequencies', () => {
  const r = computeEnvironment(
    'wind',
    context([], {
      climate: {
        source: 'Fixture station',
        year: '2025',
        rows: [
          { speed: 0, direction: 0 },
          { speed: 2, direction: 90 },
          { speed: null, direction: 180 },
        ],
      },
    }),
    { mode: 'climate' },
  );
  assert.equal(r.unit, 'm/s');
  assert.equal(stat(r, 'Regional mean wind speed'), 1);
  assert.equal(stat(r, 'Valid wind records'), 2);
  assert.equal(
    r.rows.reduce((s, x) => s + x.value, 0),
    100,
  );
});
test('noise observations do not become fabricated dB and proximity is segmentation invariant', () => {
  const empty = computeEnvironment(
    'noise',
    context([
      road([
        [-40, 0],
        [40, 0],
      ]),
    ]),
    { mode: 'observed' },
  );
  assert.equal(empty.status, 'unavailable');
  assert.equal(empty.features.length, 0);
  const measured = computeEnvironment(
    'noise',
    context([
      {
        type: 'Feature',
        id: 'n',
        properties: { noise_db: 0 },
        geometry: { type: 'Point', coordinates: geo([0, 0]) },
      },
    ]),
    { mode: 'observed' },
  );
  assert.equal(measured.features[0].properties.value, 0);
  const a = computeEnvironment(
      'noise',
      context([
        road([
          [-40, 0],
          [40, 0],
        ]),
      ]),
      { mode: 'proxy' },
    ),
    b = computeEnvironment(
      'noise',
      context([
        road([
          [-40, 0],
          [0, 0],
          [40, 0],
        ]),
      ]),
      { mode: 'proxy' },
    );
  assert.equal(a.unit, 'index 0–1');
  assert.ok(a.features.every((f) => f.properties.value >= 0 && f.properties.value <= 1));
  assert.ok(
    a.features.every(
      (f, i) => Math.abs(f.properties.value - b.features[i].properties.value) < 1e-9,
    ),
  );
});
test('rain uses explicit dimensions and does not invent puddle locations without terrain', () => {
  let c = context([building('roof', -50, -50, 50, 50)]),
    r = computeEnvironment('rain', c, { rain: 30, duration: 1, drain: 0 });
  assert.equal(r.unit, 'mm scenario runoff');
  assert.ok(r.features.every((f) => Math.abs(f.properties.value - 27) < 1e-9));
  assert.ok(Math.abs(stat(r, 'Potential excess runoff volume') - 270) < 0.1);
  assert.equal(stat(r, 'Terrain low-point candidates'), null);
  assert.ok(
    computeEnvironment('rain', c, { rain: 15, duration: 1, drain: 35 }).features.every(
      (f) => f.properties.value === 0,
    ),
  );
});
test('green coverage requires actual canopy geometry and counts mapped trees only', () => {
  const forest = polygon('forest', ring(-20, -20, 20, 20), { landuse: 'forest' }),
    c = context([
      forest,
      {
        type: 'Feature',
        id: 'inside',
        properties: { natural: 'tree' },
        geometry: { type: 'Point', coordinates: geo([0, 0]) },
      },
      {
        type: 'Feature',
        id: 'outside',
        properties: { natural: 'tree' },
        geometry: { type: 'Point', coordinates: geo([100, 0]) },
      },
    ]);
  assert.equal(computeEnvironment('green', c, { mode: 'canopy' }).status, 'unavailable');
  assert.equal(
    stat(computeEnvironment('green', c, { mode: 'trees' }), 'Mapped individual trees'),
    1,
  );
  const crowns = context([
      polygon('a', ring(-10, -10, 10, 10), { kind: 'canopy' }),
      polygon('b', ring(0, -10, 20, 10), { kind: 'canopy' }),
    ]),
    r = computeEnvironment('green', crowns, { mode: 'canopy' });
  assert.ok(Math.abs(stat(r, 'Selected-area canopy share') - 6) < 0.01);
  assert.equal(stat(r, 'Three trees visible per dwelling'), null);
});
test('green proximity is polygon distance and explicitly distinct from walking access', () => {
  const c = context([
      building('home', -1, -1, 1, 1),
      polygon('park', ring(20, -5, 30, 5), { leisure: 'park' }),
    ]),
    r = computeEnvironment('green', c, { mode: 'parks' });
  assert.ok(Math.abs(r.features[0].properties.value - 20) < 0.01);
  assert.equal(r.unit, 'm straight-line');
  assert.ok(r.limitations.some((s) => /walking distance/.test(s)));
});
test('heat accepts supplied surface observations but never substitutes air temperature', () => {
  const generic = context([
    {
      type: 'Feature',
      properties: { temperature: 32 },
      geometry: { type: 'Point', coordinates: geo([0, 0]) },
    },
  ]);
  assert.equal(computeEnvironment('heat', generic, { mode: 'observed' }).status, 'unavailable');
  const surface = context([
    {
      type: 'Feature',
      properties: { surface_temperature_c: 0 },
      geometry: { type: 'Point', coordinates: geo([0, 0]) },
    },
  ]);
  assert.equal(
    computeEnvironment('heat', surface, { mode: 'observed' }).features[0].properties.value,
    0,
  );
  const proxy = computeEnvironment('heat', generic, { mode: 'proxy' });
  assert.equal(proxy.unit, 'index 0–1');
  assert.ok(proxy.features.every((f) => f.properties.value >= 0 && f.properties.value <= 1));
});
test('PV scenario conserves area, conversion and coverage assumptions without height invention', () => {
  const c = context([building('roof', -5, -5, 5, 5, { heightProxy: true })], {
      climate: { annual_ghi_kwh_m2: 1000 },
    }),
    r = computeEnvironment('solar', c, {
      mode: 'yield',
      coverage: 60,
      efficiency: 20,
      performance: 80,
    });
  assert.equal(r.unit, 'kWh/year');
  assert.ok(Math.abs(r.features[0].properties.value - 9600) < 0.1);
  assert.equal(r.status, 'modelled');
  assert.ok(
    computeEnvironment('solar', c, { mode: 'yield', coverage: 0 }).features.every(
      (f) => f.properties.value === 0,
    ),
  );
  assert.equal(computeEnvironment('solar', context(c.features)).status, 'unavailable');
  assert.equal(
    computeEnvironment(
      'solar',
      context(c.features, { climate: { rows: [{ month: 1, ghi: 100 }] } }),
    ).status,
    'unavailable',
  );
});
test('annual solar integration requires complete irradiation instead of filling missing hours', () => {
  const rows = Array.from({ length: 8760 }, (_, i) => ({
      month: Math.floor(i / 730) + 1,
      ghi: 100,
    })),
    c = context([building('roof', -5, -5, 5, 5)], {
      climate: { rows, source: 'Synthetic complete year' },
    }),
    r = computeEnvironment('solar', c);
  assert.equal(r.features[0].properties.value, 876);
  rows[0].ghi = null;
  assert.equal(computeEnvironment('solar', c).status, 'unavailable');
});
test('outputs are bounded to the selected site and unsupported tools have explicit states', () => {
  const crossing = polygon('hot', ring(-80, -80, 80, 80), { surface_temperature_c: 40 }),
    c = context([crossing]),
    r = computeEnvironment('heat', c);
  assert.ok(r.features.every((f) => coordinates(f.geometry).every((p) => contains(p, c.boundary))));
  assert.equal(computeEnvironment('unknown', c).status, 'unavailable');
  assert.equal(computeEnvironment('heat', {}).status, 'unavailable');
});
