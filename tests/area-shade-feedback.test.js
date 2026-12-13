import test from 'node:test';
import assert from 'node:assert/strict';
import { areaShadeExposure, areaShadePlots, shadeTrend } from '../web/area-shade-graphs.js';
import { shadeCoverageShapes, shadeBoolean, multiArea, inMulti } from '../web/shade-engine.js';
import { robustCoverageUnion } from '../web/shade-coverage-union.js';

test('integer coverage union preserves courtyard holes, separate islands and shared boundaries', () => {
  const a = rect(0, 0, 10, 10),
    hole = rect(2, 2, 3, 3)[0],
    b = rect(10, 0, 10, 10),
    island = rect(30, 0, 5, 5);
  const union = robustCoverageUnion([[[a[0], hole]], [b], [island]]);
  assert.equal(multiArea(union), 216);
  assert.equal(inMulti([3, 3], union), false);
  assert.equal(inMulti([25, 2], union), false);
  assert.equal(inMulti([15, 3], union), true);
});
const rect = (x, y, w, h) => [
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ],
];
test('shade coverage uses cumulative two-hour ground zones rather than the hull of every shadow', () => {
  const r = {
    zones: [
      { hours: 1.9, shape: [rect(0, 0, 10, 10)] },
      { hours: 2, shape: [rect(20, 0, 10, 10)] },
      { hours: 3, shape: [rect(40, 0, 10, 10)] },
    ],
  };
  const shapes = shadeCoverageShapes(r),
    union = shadeBoolean('union', ...shapes);
  assert.equal(shapes.length, 2);
  assert.equal(multiArea(union), 200);
  assert.equal(inMulti([5, 5], union), false);
  assert.equal(inMulti([25, 5], union), true);
  assert.equal(inMulti([35, 5], union), false);
});
test('whole-area graphs weight all street lengths and time weights without inventing unsupported shade', () => {
  const routes = [
    { id: 'a', name: 'A', a: [0, 0], b: [10, 0], length: 10, sampledLength: 10, atTime: [1, 0] },
    { id: 'b', name: 'B', a: [0, 10], b: [90, 10], length: 90, sampledLength: 90, atTime: [0, 1] },
  ];
  const model = areaShadeExposure(routes, {
    frames: [
      { hour: 8, weight: 1 },
      { hour: 10, weight: 3 },
    ],
  });
  assert.equal(model.frames[0].fraction, 0.1);
  assert.equal(model.frames[1].fraction, 0.9);
  assert.ok(Math.abs(model.meanFraction - 0.7) < 1e-9);
  assert.equal(model.length, 100);
  const plot = areaShadePlots(model);
  assert.equal((plot.svg.match(/data-shade-street-point=/g) || []).length, 4);
  assert.match(plot.svg, /Time of day/);
  assert.match(plot.svg, /data-area-shade-trend/);
  assert.doesNotMatch(plot.svg, /NaN|Infinity/);
  const unknown = areaShadeExposure([{ ...routes[0], atTime: [null, null] }], {
    frames: [
      { hour: 8, weight: 1 },
      { hour: 9, weight: 1 },
    ],
  });
  assert.equal(unknown.meanFraction, null);
});
test('scatter retains extreme dots while the 1.5 IQR trend excludes them', () => {
  const values = [0.1, 0.11, 0.12, 0.13, 0.14, 0.15, 1],
    trend = shadeTrend(values.map((value, i) => ({ id: String(i), value, weight: 1 })));
  assert.equal(trend.points.length, 7);
  assert.equal(trend.points.filter((p) => p.outlier).length, 1);
  assert.ok(Math.abs(trend.mean - 0.125) < 1e-9);
  assert.ok(
    Math.abs(
      shadeTrend([
        { value: 0.2, weight: 1 },
        { value: 0.8, weight: 3 },
      ]).mean - 0.65,
    ) < 1e-9,
  );
});

test('balanced coverage merges preserve holes across more than one merge batch', () => {
  const shapes = Array.from({ length: 140 }, (_, i) => {
    const x = (i % 14) * 20,
      y = Math.floor(i / 14) * 20;
    return [[rect(x, y, 10, 10)[0], rect(x + 2, y + 2, 3, 3)[0]]];
  });
  const result = robustCoverageUnion(shapes);
  assert.equal(multiArea(result), 140 * 91);
  assert.equal(inMulti([3, 3], result), false);
  assert.equal(inMulti([8, 8], result), true);
  assert.equal(inMulti([15, 5], result), false);
});
