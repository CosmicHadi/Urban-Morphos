import test from 'node:test';
import assert from 'node:assert/strict';
import { computePeople } from '../web/context-people.js';
import {
  computeMovement,
  movementGraph,
  nearestTargetTimes,
  nearestTargetMinutes,
} from '../web/context-network.js';
import { computeSyntax } from '../web/context-syntax.js';
import { computeEnvironment } from '../web/context-environment.js';
import { legendExplanation } from '../web/analysis-semantics.js';
import { unproject } from '../web/geometry.js';
const origin = [55.33, 25.22],
  geo = (x, y = 0) => unproject([x, y], origin),
  ring = (x, y, w = 10, h = 10) =>
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ].map(([a, b]) => geo(a, b));
const building = (id, x, y = 5, p = {}) => ({
    type: 'Feature',
    id,
    properties: { kind: 'building', building: 'residential', height: '15', ...p },
    geometry: { type: 'Polygon', coordinates: [ring(x, y)] },
  }),
  road = (id, a, b, p = {}) => ({
    type: 'Feature',
    id,
    properties: {
      kind: 'road',
      highway: 'residential',
      sidewalk: 'both',
      maxspeed: 30,
      lanes: 2,
      ...p,
    },
    geometry: { type: 'LineString', coordinates: [geo(...a), geo(...b)] },
  }),
  point = (id, x, y, p) => ({
    type: 'Feature',
    id,
    properties: p,
    geometry: { type: 'Point', coordinates: geo(x, y) },
  });
const c = (features) => ({
  features,
  study: { center: origin, tz: 4 },
  boundary: ring(-50, -50, 600, 400),
  date: '2026-06-21',
  hour: 12,
});
const context = () =>
  c([
    road('road', [0, 0], [400, 0]),
    road('turn', [200, 0], [200, 200]),
    building('home', 50),
    building('office', 250, 5, { building: 'office' }),
    point('shop', 100, 0, { shop: 'supermarket' }),
    point('stop', 300, 0, { highway: 'bus_stop' }),
    point('heat', 150, 10, { surface_temperature_c: 35, noise_db: 55 }),
    {
      type: 'Feature',
      id: 'park',
      properties: { kind: 'green', leisure: 'park', lit: 'yes', bench: 'no', green_share: 42 },
      geometry: { type: 'Polygon', coordinates: [ring(150, 20, 30, 30)] },
    },
    {
      type: 'Feature',
      id: 'land',
      properties: { landuse: 'residential' },
      geometry: { type: 'Polygon', coordinates: [ring(0, 0, 400, 80)] },
    },
  ]);
test('all retained non-wind analysis modes return finite explicit units and meaningful legends', () => {
  const cases = [
    ...['use', 'landuse', 'mix', 'source'].map((mode) => [
      'people',
      'program',
      { mode, places: true },
    ]),
    ...['points', 'density', 'diversity'].map((mode) => ['people', 'activity', { mode }]),
    ['people', 'access', { minutes: 15 }],
    ...['quality', 'active', 'access', 'green'].map((mode) => ['people', 'publicspaces', { mode }]),
    ...['access', 'connectivity', 'sidewalk'].map((measure) => [
      'people',
      'walkability',
      { measure },
    ]),
    ...['nain', 'nach', 'meanDepth'].map((measure) => [
      'angular',
      'syntax',
      { measure, radius: 800 },
    ]),
    ...['reach', 'integration', 'choice'].map((metricMeasure) => [
      'movement',
      'syntax',
      { mode: 'metric', metricMeasure },
    ]),
    ['movement', 'pedflow', { scenario: true, trips: 2, time: 8 }],
    ['movement', 'carflow', { scenario: true, trips: 2, time: 18 }],
    ...['stops', 'routes', 'access'].map((mode) => ['movement', 'transit', { mode }]),
    ...['infrastructure', 'stress'].map((mode) => ['movement', 'cycling', { mode, showAll: true }]),
    ...['walking', 'cycling', 'driving'].map((travel) => [
      'movement',
      'isochrones',
      { travel, origin: geo(0), minutes: 15 },
    ]),
    ...['hours', 'shadows'].map((mode) => [
      'environment',
      'insolation',
      { mode, date: '2026-06-21', hour: 12, resolution: 'fast' },
    ]),
    ...['observed', 'proxy'].map((mode) => ['environment', 'noise', { mode }]),
    ...['observed', 'proxy'].map((mode) => ['environment', 'heat', { mode }]),
  ];
  for (const [engine, id, options] of cases) {
    const r = {
      people: computePeople,
      movement: computeMovement,
      angular: (_, c, o) => computeSyntax(c, o),
      environment: computeEnvironment,
    }[engine](id, context(), options);
    assert.ok(r.unit, id + JSON.stringify(options) + ' has unit');
    assert.ok(Array.isArray(r.features));
    for (const f of r.features)
      assert.ok(
        f.properties.value === undefined || Number.isFinite(f.properties.value),
        id + ' finite values',
      );
    const legend = legendExplanation(r);
    assert.ok(legend.description.length > 45, id + ' explanatory legend');
    assert.ok(!/NaN|Infinity/.test(JSON.stringify(r)), id + ' finite report');
  }
});
test('satellite cover mode never silently substitutes building-use data', () => {
  const r = computePeople('program', context(), { mode: 'cover' });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.features.length, 0);
  assert.match(r.method, /not substituted/);
});
test('diversity/density maps retain all origins beyond old40 cap', () => {
  const buildings = Array.from({ length: 85 }, (_, i) =>
      building('b' + i, (i % 17) * 25, Math.floor(i / 17) * 25),
    ),
    places = Array.from({ length: 85 }, (_, i) =>
      point('p' + i, (i % 17) * 25, Math.floor(i / 17) * 25, {
        shop: i % 2 ? 'supermarket' : 'clothes',
      }),
    );
  const ctx = c([...buildings, ...places, road('main', [0, 0], [500, 0])]);
  for (const mode of ['mix', 'source'])
    assert.equal(computePeople('program', ctx, { mode }).features.length, 85);
  for (const mode of ['density', 'diversity'])
    assert.equal(computePeople('activity', ctx, { mode }).features.length, 85);
  assert.equal(computePeople('access', ctx, { minutes: 15 }).features.length, 85);
});
test('categorical activity and numeric cycling provision have different self-explaining semantics', () => {
  const activities = computePeople('activity', context(), { mode: 'points' });
  assert.equal(activities.unit, 'category');
  assert.ok(new Set(activities.features.map((f) => f.properties.color)).size >= 2);
  const infra = computeMovement('cycling', context(), { mode: 'infrastructure', showAll: true });
  assert.equal(infra.unit, 'recorded provision 0–1');
  assert.match(legendExplanation(infra).description, /Zero does not prove/);
  const stress = computeMovement('cycling', context(), { mode: 'stress' });
  assert.equal(stress.unit, 'stress index 1–4');
  assert.match(legendExplanation(stress).description, /Lower stress/);
  assert.match(
    legendExplanation(
      computeMovement('syntax', context(), { mode: 'metric', metricMeasure: 'reach' }),
    ).description,
    /Count of graph vertices/,
  );
});
test('point to target walking cost respects directed same-edge position and connectors', () => {
  const ctx = c([road('oneway', [0, 0], [100, 0], { 'oneway:foot': 'yes' })]),
    g = movementGraph(ctx, { mode: 'walking' }),
    solution = nearestTargetTimes(g, [geo(80, 10)], 5);
  assert.ok(Math.abs(nearestTargetMinutes(g, solution, geo(20, 10)) - 1) < 1e-5);
  assert.equal(nearestTargetMinutes(g, solution, geo(90, 10)), null);
});
test('isochrone map legend minutes include connector plus midpoint travel', () => {
  const r = computeMovement(
    'isochrones',
    c([road('straight', [0, 0], [100, 0], { 'oneway:foot': 'yes' })]),
    { origin: geo(0, -20), minutes: 5 },
  );
  assert.equal(r.features.length, 1);
  assert.ok(Math.abs(r.features[0].properties.value - 0.875) < 1e-5);
});
test('public space walking access uses all origins and reports minutes rather than sampled counts', () => {
  const ctx = context();
  ctx.features = ctx.features.filter((f) => f.id !== 'turn');
  const r = computePeople('publicspaces', ctx, { mode: 'access' });
  assert.equal(r.features.length, 2);
  assert.equal(r.unit, 'min to nearest public space');
  assert.ok(r.features.every((f) => f.properties.value > 0));
  assert.match(legendExplanation(r).description, /Shortest walking minutes/);
});
