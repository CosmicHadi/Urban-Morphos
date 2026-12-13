import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareShadeStudy, analyseShadeDay, sourceBuildings } from '../web/shade-engine.js';
import { shadeSourceFeatures, shadeSourceAudit } from '../web/shade-objects.js';
import { compareShadeSources, shadeSourceComparisonHTML } from '../web/shade-source-comparison.js';
import { unproject } from '../web/geometry.js';
const origin = [55, 25],
  geo = (p) => unproject(p, origin),
  rect = (a, b, c, d) =>
    [
      [a, b],
      [c, b],
      [c, d],
      [a, d],
      [a, b],
    ].map(geo);
const roof = (id, props = {}) => ({
  type: 'Feature',
  id,
  properties: { kind: 'building', building: 'roof', height: 4, min_height: 3, ...props },
  geometry: { type: 'Polygon', coordinates: [rect(-12, -12, 12, 12)] },
});
function fixture(extra = []) {
  return {
    study: { name: 'Generated fixture', center: origin, tz: 4 },
    boundary: rect(-50, -50, 50, 50),
    interval: 120,
    studyWindow: [8, 16],
    data: {
      features: [
        {
          type: 'Feature',
          id: 'path',
          properties: { kind: 'road', highway: 'footway' },
          geometry: { type: 'LineString', coordinates: [geo([-40, 0]), geo([40, 0])] },
        },
        ...extra,
      ],
    },
  };
}
test('nested shade unions retain the exact baseline denominator and never double-count duplicate roofs', () => {
  const input = fixture([roof('one'), roof('two')]),
    p = prepareShadeStudy(input),
    r = analyseShadeDay(p, '2026-03-20'),
    all = sourceBuildings(shadeSourceFeatures(input.data.features, 'combined'), origin),
    c = compareShadeSources(p, r, all);
  assert.ok(Math.abs(c.denominator - 80) < 1e-6);
  assert.equal(c.rows[0].meanFraction, 0);
  assert.ok(c.rows[1].meanFraction > 0);
  assert.equal(c.rows[1].meanFraction, c.rows[2].meanFraction);
  assert.equal(c.rows[2].marginalPercentagePoints, 0);
  assert.ok(
    c.rows.every((row) =>
      row.frames.every((f) => Math.abs(f.eligibleLength - c.denominator) < 1e-6),
    ),
  );
  const one = compareShadeSources(p, r, all.slice(0, 1));
  assert.ok(Math.abs(one.rows[1].meanFraction - c.rows[1].meanFraction) < 1e-8);
  assert.match(shadeSourceComparisonHTML({ ...r, sourceComparison: c }), /percentage points/);
});
test('unsupported trees and point roofs do not become fabricated occluders or reported supported roofs', () => {
  const point = {
      type: 'Feature',
      id: 'roof-point',
      properties: { building: 'roof', height: 4, min_height: 3 },
      geometry: { type: 'Point', coordinates: origin },
    },
    tree = {
      type: 'Feature',
      id: 'tree',
      properties: { natural: 'tree', height: 8 },
      geometry: { type: 'Point', coordinates: origin },
    },
    input = fixture([point, tree]),
    audit = shadeSourceAudit(input.data.features);
  assert.equal(audit.overheadSupported, 0);
  assert.equal(audit.treeSupported, 0);
  const p = prepareShadeStudy(input),
    r = analyseShadeDay(p, '2026-03-20'),
    all = sourceBuildings(shadeSourceFeatures(input.data.features, 'combined'), origin),
    c = compareShadeSources(p, r, all);
  assert.equal(c.hasAdditionalGeometry, false);
  assert.ok(c.rows.every((row) => row.meanFraction === 0));
  assert.match(
    shadeSourceComparisonHTML({ ...r, sourceComparison: c }),
    /not absence of real trees/,
  );
});
test('worker cache rejects different source mode but reuses geometry before optional SVF', async () => {
  globalThis.self = {};
  const { canReuseShadePreparation } = await import('../web/shade-worker.js');
  assert.equal(
    canReuseShadePreparation(
      { settings: { shadeSources: 'buildings', network: 'all' }, skyView: {} },
      { shadeSources: 'combined', network: 'all' },
    ),
    false,
  );
  assert.equal(
    canReuseShadePreparation(
      { settings: { shadeSources: 'buildings', network: 'all' } },
      { shadeSources: 'buildings', network: 'all' },
    ),
    true,
  );
  assert.equal(
    canReuseShadePreparation(
      { settings: { shadeSources: 'buildings', network: 'all' }, skyView: {} },
      { shadeSources: 'buildings', network: 'all' },
    ),
    true,
  );
  delete globalThis.self;
});
