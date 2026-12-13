import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMovement,
  movementGraph,
  graphReach,
  targetMinutes,
} from '../web/context-network.js';
import { computeSyntax } from '../web/context-syntax.js';
import { computePeople } from '../web/context-people.js';
import { unproject } from '../web/geometry.js';
const center = [55, 25],
  p = (x, y = 0) => unproject([x, y], center),
  road = (id, coords, properties = {}) => ({
    type: 'Feature',
    id,
    properties: { kind: 'road', highway: 'residential', ...properties },
    geometry: { type: 'LineString', coordinates: coords.map((c) => p(...c)) },
  }),
  point = (id, x, y, properties) => ({
    type: 'Feature',
    id,
    properties,
    geometry: { type: 'Point', coordinates: p(x, y) },
  }),
  context = (features) => ({
    features,
    study: { center },
    boundary: [p(-100, -100), p(1000, -100), p(1000, 500), p(-100, 500), p(-100, -100)],
  });
test('segment snapping reaches services and stops on long roads without invented disconnected joins', () => {
  const c = context([
      road('long', [
        [0, 0],
        [1000, 0],
      ]),
      point('stop', 700, 0, { highway: 'bus_stop' }),
      point('shop', 800, 0, { shop: 'supermarket' }),
    ]),
    g = movementGraph(c),
    reach = graphReach(g, p(500), 5);
  assert.ok(Math.abs(targetMinutes(g, reach, p(700)) - 2.5) < 1e-5);
  const transit = computeMovement('transit', c, { mode: 'access' });
  assert.equal(transit.features.length, 1);
  assert.ok(Math.abs(transit.features[0].properties.value - 2.5) < 1e-5);
  const walk = computePeople('walkability', c, { measure: 'access', minutes: 5 });
  assert.equal(walk.features.length, 1);
  assert.equal(walk.features[0].properties.value, 2);
});
test('walking/driving graphs do not accidentally include railway tracks', () => {
  const c = context([
    road('street', [
      [0, 0],
      [100, 0],
    ]),
    road(
      'rail',
      [
        [0, 10],
        [100, 10],
      ],
      { highway: undefined, railway: 'rail' },
    ),
  ]);
  assert.equal(movementGraph(c).edges.length, 1);
  assert.equal(movementGraph(c, { network: 'driving' }).edges.length, 1);
});
test('angular coverage extends past former first400segment cap and controls affect numerical answers', () => {
  const coords = Array.from({ length: 422 }, (_, i) => [i * 2, i % 2 ? 2 : 0]),
    c = context([road('zigzag', coords)]),
    small = computeSyntax(c, { radius: 10, measure: 'nain' }),
    large = computeSyntax(c, { radius: 30, measure: 'nain' }),
    choice = computeSyntax(c, { radius: 30, measure: 'nach' });
  assert.equal(large.features.length, 421);
  assert.equal(large.stats.find((s) => s.label === 'Origin coverage').value, 100);
  assert.ok(large.features.every((f) => f.properties.originSampled));
  assert.notEqual(
    small.features[200].properties.nodeCount,
    large.features[200].properties.nodeCount,
  );
  assert.notEqual(large.features[200].properties.value, choice.features[200].properties.value);
});
test('metric measure controls select distinct all-origin analyses', () => {
  const c = context([
      road('r', [
        [0, 0],
        [100, 0],
        [100, 100],
        [200, 100],
      ]),
    ]),
    reach = computeMovement('syntax', c, { mode: 'metric', metricMeasure: 'reach', radius: 400 }),
    choice = computeMovement('syntax', c, { mode: 'metric', metricMeasure: 'choice', radius: 400 });
  assert.equal(reach.stats.find((s) => s.label === 'Origin coverage').value, 100);
  assert.notDeepEqual(
    reach.features.map((f) => f.properties.value),
    choice.features.map((f) => f.properties.value),
  );
  assert.equal(choice.unit, '% routed pairs');
});
test('flow aggregates every eligible mapped origin rather than silently discarding most demand', () => {
  const c = context([
      road('r', [
        [0, 0],
        [100, 0],
      ]),
      ...Array.from({ length: 100 }, (_, i) =>
        point('origin' + i, i % 2 ? 100 : 0, 0, { amenity: 'cafe' }),
      ),
    ]),
    flow = computeMovement('pedflow', c, { scenario: true, trips: 2, time: 12 });
  assert.equal(flow.stats.find((s) => s.label === 'Eligible origin candidates').value, 100);
  assert.ok(
    Math.abs(flow.stats.find((s) => s.label === 'Assigned trip demand').value - 200) < 1e-8,
  );
  assert.ok(Math.abs(flow.features[0].properties.value - 200) < 1e-8);
});
test('transit stop colours represent modes rather than an all1 quantitative gradient', () => {
  const c = context([
      point('bus', 0, 0, { highway: 'bus_stop' }),
      point('rail', 100, 0, { railway: 'station' }),
    ]),
    r = computeMovement('transit', c, { mode: 'stops' });
  assert.equal(r.unit, 'category');
  assert.deepEqual(
    r.features.map((f) => f.properties.category),
    ['Bus', 'Rail / metro'],
  );
  assert.ok(r.features.every((f) => f.properties.value === undefined));
});
test('walkability has numeric topology fallback when service tags are absent', () => {
  const c = context([
      road('r', [
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
    ]),
    r = computePeople('walkability', c);
  assert.match(r.unit, /reachable walking network/);
  assert.equal(r.features.length, 2);
  assert.ok(r.features.every((f) => f.properties.value > 0));
  assert.match(r.method, /No mapped services/);
});
test('building-use contextual inference is explicit and activity categories retain distinct colours', () => {
  const ring = [p(0, 0), p(100, 0), p(100, 100), p(0, 100), p(0, 0)],
    b = [p(10, 10), p(20, 10), p(20, 20), p(10, 20), p(10, 10)],
    c = context([
      {
        type: 'Feature',
        id: 'area',
        properties: { kind: 'landuse', landuse: 'commercial' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      },
      {
        type: 'Feature',
        id: 'building',
        properties: { kind: 'building', building: 'yes' },
        geometry: { type: 'Polygon', coordinates: [b] },
      },
      point('food', 40, 40, { amenity: 'cafe' }),
      point('health', 50, 50, { amenity: 'clinic' }),
    ]),
    r = computePeople('program', c, { mode: 'use', places: true });
  assert.equal(r.features[0].properties.category, 'Commercial');
  assert.equal(r.features[0].properties.useInferred, true);
  assert.match(r.features[0].properties.useConfidence, /low/);
  assert.notEqual(r.features[1].properties.color, r.features[2].properties.color);
});
