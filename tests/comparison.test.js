import test from 'node:test';
import assert from 'node:assert/strict';
import { unproject } from '../web/geometry.js';
import {
  computeSiteComparison,
  comparisonCSV,
  reachableEdgePortions,
  comparisonMetrics,
} from '../web/comparison-engine.js';
import { movementGraph } from '../web/context-network.js';
const study = { id: 'dubai', name: 'Dubai', center: [55.3, 25.2] },
  p = (x, y) => unproject([x, y], study.center),
  ring = (a, b, c, d) =>
    [
      [a, b],
      [c, b],
      [c, d],
      [a, d],
      [a, b],
    ].map((v) => p(...v));
const building = (id, properties = {}) => ({
  type: 'Feature',
  id,
  properties: { kind: 'building', building: 'yes', ...properties },
  geometry: { type: 'Polygon', coordinates: [ring(-10, -10, 10, 10)] },
});
const road = {
  type: 'Feature',
  id: 'road',
  properties: { kind: 'road', highway: 'residential', sidewalk: 'both' },
  geometry: { type: 'LineString', coordinates: [p(-400, 20), p(400, 20)] },
};
test('comparison unions duplicate footprints, retains missing support and exports reproducible Grasshopper fields', () => {
  const c = {
      study,
      boundary: ring(-100, -100, 100, 100),
      features: [
        building('parent'),
        building('part', { 'building:part': 'yes', 'building:levels': '4', height: '12' }),
        road,
      ],
      origin: p(0, 20),
      metadata: { source: 'Generated QA geometry', acquiredAt: '2026-01-01' },
    },
    r = computeSiteComparison(c);
  assert(Math.abs(r.values.building_coverage - 1) < 0.01);
  assert(Math.abs(r.values.supported_far - 0.04) < 0.001);
  assert.equal(r.values.height_coverage, 50);
  assert(r.values.reach_5 > 0);
  assert(r.values.corridor_5 <= r.area + 0.01);
  assert(
    Math.abs(
      Array.from({ length: 8 }, (_, i) => r.values['landuse_' + i]).reduce((a, b) => a + b, 0) -
        100,
    ) < 1e-6,
  );
  assert(comparisonMetrics.length >= 30);
  const csv = comparisonCSV([{ ...r, label: '=untrusted' }]);
  assert.match(csv, /metric_key/);
  assert.match(csv, /boundary_geojson/);
  assert.match(csv, /'=untrusted/);
  assert.doesNotMatch(csv, /NaN|Infinity|undefined/);
});
test('network catchment includes a reachable part of a long edge and respects the budget', () => {
  const c = { study, boundary: ring(-600, -100, 600, 100), features: [road] },
    g = movementGraph(c),
    r = reachableEdgePortions(g, p(-400, 20), 1);
  assert(Math.abs(r.portions.reduce((s, e) => s + e.length, 0) - 80) < 0.01);
  const missing = reachableEdgePortions(g, p(0, 300), 15);
  assert.equal(missing.portions.length, 0);
});
