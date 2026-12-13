import test from 'node:test';
import assert from 'node:assert/strict';
import { transportRows, transportType, ratioSections } from '../web/site-insights.js';
import { unproject } from '../web/geometry.js';
import { defaultLayerGroups } from '../web/map-layers.js';
const origin = [55, 25],
  geo = (p) => unproject(p, origin),
  boundary = [
    [-50, -50],
    [50, -50],
    [50, 50],
    [-50, 50],
    [-50, -50],
  ].map(geo),
  line = (a, b, properties = {}, type = 'LineString') => ({
    type: 'Feature',
    properties: {
      kind: 'road',
      highway: 'residential',
      metrics: { length: { value: -1 } },
      ...properties,
    },
    geometry: { type, coordinates: type === 'LineString' ? [a, b].map(geo) : [[a, b].map(geo)] },
  }),
  state = (features) => ({
    study: { center: origin },
    boundary,
    data: { features },
    groups: defaultLayerGroups(),
  });
test('transport categories assign each dual-tag geometry once and include pedestrian steps', () => {
  assert.equal(transportType({ kind: 'road', highway: 'residential', railway: 'tram' }), 'road');
  assert.equal(transportType({ kind: 'road', railway: 'rail' }), 'railway');
  assert.equal(transportType({ highway: 'steps' }), 'footpath');
  assert.equal(transportType({ highway: 'motorway_link' }), 'motorway');
  assert.equal(transportType({ kind: 'road', highway: 'bus_stop' }), null);
  const rows = transportRows(state([line([-10, 0], [10, 0], { railway: 'rail' })]));
  assert.deepEqual(
    rows.map((r) => r.label),
    ['Roads'],
  );
  assert.ok(Math.abs(rows[0].value - 20) < 0.001);
});
test('transport lengths are clipped geometry rather than stale negative or whole-feature metrics', () => {
  const input = state([
      line([-100, 0], [100, 0]),
      line([-100, 60], [100, 60]),
      line([-20, 10], [20, 10], { highway: 'cycleway', metrics: { length: { value: 999999 } } }),
    ]),
    rows = transportRows(input);
  assert.ok(Math.abs(rows.find((r) => r.label === 'Roads').value - 100) < 0.001);
  assert.ok(Math.abs(rows.find((r) => r.label === 'Cycleways').value - 40) < 0.001);
  assert.ok(Math.abs(rows.reduce((sum, r) => sum + r.value, 0) - 140) < 0.001);
});
test('identical reversed same-type segments deduplicate while separate carriageways and levels remain', () => {
  const rows = transportRows(
    state([
      line([-10, 0], [10, 0]),
      line([10, 0], [-10, 0]),
      line([-10, 5], [10, 5]),
      line([-10, 0], [10, 0], { layer: 1, bridge: 'yes' }),
    ]),
  );
  assert.ok(Math.abs(rows[0].value - 60) < 0.001);
});
test('transport ignores invalid or polygon lengths and supports multiline geometries', () => {
  const invalid = line([-10, 0], [10, 0]);
  invalid.geometry.coordinates[1][0] = NaN;
  const polygon = {
    properties: { highway: 'residential', kind: 'road', metrics: { length: { value: 1000 } } },
    geometry: { type: 'Polygon', coordinates: [boundary] },
  };
  const rows = transportRows(
    state([
      invalid,
      polygon,
      line([-5, 0], [5, 0], { railway: 'rail', highway: undefined }, 'MultiLineString'),
    ]),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'Railways');
  assert.ok(Math.abs(rows[0].value - 10) < 0.001);
});
test('transport ratio colours remain distinct and independent of near-white map styling', () => {
  const input = state([
    line([-10, 0], [10, 0]),
    line([-10, 10], [10, 10], { highway: 'cycleway' }),
    line([-10, 20], [10, 20], { highway: 'motorway' }),
  ]);
  input.groups.find((g) => g.id === 'traffic').leaves.forEach((l) => (l.color = '#ffffff'));
  const transport = ratioSections(input).find((s) => s.name === 'Transport');
  assert.equal(new Set(transport.rows.map((r) => r.color)).size, 3);
  assert.ok(transport.rows.every((r) => r.color !== '#ffffff'));
  assert.match(transport.note, /inside the site/);
  assert.match(transport.note, /not road area or traffic volume/);
});
