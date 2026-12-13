import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSyntax, angularTurn, angularNormalise } from '../web/context-syntax.js';
import { unproject } from '../web/geometry.js';
const center = [55, 25],
  p = (x, y = 0) => unproject([x, y], center),
  road = (id, coords, props = {}) => ({
    type: 'Feature',
    id,
    properties: { kind: 'road', highway: 'residential', ...props },
    geometry: { type: 'LineString', coordinates: coords.map((x) => p(...x)) },
  }),
  context = (features) => ({ features, study: { center } });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);
test('normalised angular costs distinguish straight, right turn and reversal', () => {
  near(angularTurn([1, 0], [1, 0]), 0);
  near(angularTurn([1, 0], [0, 1]), 1);
  near(angularTurn([1, 0], [-1, 0]), 2);
});
test('directed segment angular depth and published normalisations are calculated, not metric closeness', () => {
  const c = context([
      road('elbow', [
        [-100, 0],
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
    ]),
    r = computeSyntax(c, { radius: 'global', measure: 'nain' }),
    a = r.features[0].properties,
    z = r.features[2].properties;
  assert.equal(a.nodeCount, 3);
  near(a.totalDepth, 1);
  near(a.value, Math.pow(3, 1.2));
  near(z.totalDepth, 2);
  near(z.meanDepth, 1);
  near(r.features[1].properties.angularChoice, 2);
  near(r.features[1].properties.nach, Math.log(3) / Math.log(4));
  assert.match(r.method, /not|Independent/);
  assert.ok(r.limitations.some((s) => s.includes('not validated')));
});
test('zero-depth straight system keeps undefined integration explicit, but finite choice/depth', () => {
  const c = context([
      road('straight', [
        [0, 0],
        [100, 0],
        [200, 0],
        [300, 0],
      ]),
    ]),
    nain = computeSyntax(c, { radius: 'global' }),
    nach = computeSyntax(c, { radius: 'global', measure: 'nach' }),
    depth = computeSyntax(c, { radius: 'global', measure: 'meanDepth' });
  assert.ok(
    nain.features.every((f) => f.properties.value === undefined && f.properties.nain === null),
  );
  assert.ok(nach.features.every((f) => Number.isFinite(f.properties.value)));
  near(nach.features[1].properties.value, 1);
  assert.ok(depth.features.every((f) => f.properties.value === 0));
  assert.deepEqual(angularNormalise(1, 0, 0), { nain: null, nach: 0, meanDepth: 0 });
});
test('metric-radius budget changes reachable angular targets at segment midpoints', () => {
  const c = context([
      road('elbow', [
        [-100, 0],
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
    ]),
    small = computeSyntax(c, { radius: 110 }),
    large = computeSyntax(c, { radius: 210 });
  assert.equal(small.features[0].properties.nodeCount, 2);
  near(small.features[0].properties.totalDepth, 0);
  assert.equal(large.features[0].properties.nodeCount, 3);
  near(large.features[0].properties.totalDepth, 1);
});
test('one-way driving/access restrictions are preserved and disconnected crossings stay separate', () => {
  const c = context([
      road(
        'a',
        [
          [0, 0],
          [100, 0],
          [100, 100],
        ],
        { oneway: 'yes' },
      ),
      road(
        'blocked',
        [
          [100, 100],
          [200, 100],
        ],
        { access: 'private' },
      ),
      road('disconnected', [
        [0, 10],
        [100, 10],
      ]),
    ]),
    r = computeSyntax(c, { network: 'driving', radius: 'global' });
  assert.equal(r.features.length, 3);
  assert.equal(r.features[0].properties.nodeCount, 2);
  assert.equal(r.features[1].properties.nodeCount, 1);
  assert.equal(r.features[2].properties.nodeCount, 1);
  assert.equal(r.features[1].properties.totalDepth, 0);
});
test('sampling is explicit and input geometry is retained', () => {
  const c = context([
      road('a', [
        [0, 0],
        [100, 0],
        [100, 100],
        [200, 100],
        [200, 200],
      ]),
    ]),
    r = computeSyntax(c, { originLimit: 2, measure: 'nach' });
  assert.equal(r.stats.find((s) => s.label === 'Analysed origins').value, 2);
  assert.ok(r.limitations.some((s) => s.includes('subsampling')));
  assert.equal(r.features.filter((f) => f.properties.originSampled).length, 2);
  assert.deepEqual(r.features[0].geometry.coordinates, [p(0), p(100)]);
  assert.equal(computeSyntax(context([])).status, 'unavailable');
});

test('symmetric equal-angle/equal-distance alternatives share through-choice', () => {
  const c = context([
    road('origin', [
      [-100, 0],
      [0, 0],
    ]),
    road('upper', [
      [0, 0],
      [100, 100],
      [200, 0],
    ]),
    road('lower', [
      [0, 0],
      [100, -100],
      [200, 0],
    ]),
    road('destination', [
      [200, 0],
      [300, 0],
    ]),
  ]);
  const r = computeSyntax(c, { radius: 'global', measure: 'nach' });
  near(r.features[1].properties.angularChoice, r.features[3].properties.angularChoice);
  near(r.features[2].properties.angularChoice, r.features[4].properties.angularChoice);
  near(r.features[0].properties.totalDepth, 6);
  assert.ok(r.features.every((f) => Number.isFinite(f.properties.value)));
});
