import test from 'node:test';
import assert from 'node:assert/strict';
import { pointSkyView, computePedestrianSVF, pedestrianSVFHTML } from '../web/pedestrian-svf.js';
const rect = (a, b, c, d) => [
    [a, b],
    [c, b],
    [c, d],
    [a, d],
    [a, b],
  ],
  box = (rings, height = 20, baseHeight = 0) => ({ rings, height, baseHeight });
test('SVF open sky is one and solid eye-position obstruction is undefined', () => {
  assert.equal(pointSkyView([0, 0], []), 1);
  assert.equal(pointSkyView([0, 0], [box([rect(-2, -2, 2, 2)])]), null);
});
test('solid horizon all around yields expected horizontal sky weighting', () => {
  const buildings = [box([rect(-10, -10, 10, 10), rect(-5, -5, 5, 5)], 6.6)];
  const svf = pointSkyView([0, 0], buildings, { directions: 360 });
  assert.ok(svf > 0.5 && svf < 0.7);
  assert.equal(pointSkyView([0, 0], buildings, { radius: 4 }), 1);
});
test('courtyard holes remain open and tall near canyon reduces sky view', () => {
  const court = box([rect(-20, -20, 20, 20), rect(-5, -5, 5, 5)], 20),
    low = box([rect(-20, -20, 20, 20), rect(-5, -5, 5, 5)], 3);
  assert.ok(pointSkyView([0, 0], [court]) < pointSkyView([0, 0], [low]));
  assert.ok(pointSkyView([0, 0], [court]) > 0);
});
test('raised overhead slab blocks zenith without inventing obstruction below its base', () => {
  const slab = box([rect(-10, -10, 10, 10)], 10, 9);
  const value = pointSkyView([0, 0], [slab]);
  assert.ok(value > 0 && value < 0.5);
  assert.equal(pointSkyView([0, 0], [box([rect(-10, -10, 10, 10)], 1, 0.5)]), 1);
});
test('overlapping obstacles do not double-count angular occlusion', () => {
  const b = box([rect(2, -4, 5, 4)]);
  assert.equal(pointSkyView([0, 0], [b]), pointSkyView([0, 0], [b, b]));
});
test('route sampling bounded, unknown heights disclosed, HTML contains units and no invalid geometry', () => {
  const routes = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      name: 'Route <x>',
      a: [0, i],
      b: [20, i],
      length: 20,
      hw: 0.5,
      eligibleIntervals: [{ lo: 0.2, hi: 0.8 }],
    })),
    d = computePedestrianSVF(
      { routes, buildings: [box([rect(30, 30, 40, 40)], 0)] },
      { maxRoutes: 5 },
    );
  assert.equal(d.rows.length, 5);
  assert.equal(d.eligibleRoutes, 20);
  assert.equal(d.missingHeightBuildings, 1);
  assert.equal(d.rows[0].point[0], 10);
  const html = pedestrianSVFHTML(d, { routes: [] });
  assert.match(html, /SVF 0/);
  assert.match(html, /&lt;x&gt;/);
  assert.doesNotMatch(html, /NaN|Infinity/);
  assert.throws(() => pointSkyView([0, 0], [], { directions: 0 }));
});
