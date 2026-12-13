import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRain } from '../web/context-rain.js';
import { unproject, project } from '../web/geometry.js';
const origin = [55, 25],
  p = (x, y) => unproject([x, y], origin);
function context(elevation = () => 0) {
  return {
    study: { center: origin },
    features: [],
    boundary: [
      [0, 0],
      [30, 0],
      [30, 30],
      [0, 30],
      [0, 0],
    ].map((v) => p(...v)),
    terrain: {
      cells: Array.from({ length: 9 }, (_, i) => ({
        x: 5 + (i % 3) * 10,
        y: 5 + Math.floor(i / 3) * 10,
        size: 10,
        elevation: elevation(i % 3, Math.floor(i / 3)),
      })),
    },
  };
}
const metric = (r, label) => r.stats.find((s) => s.label === label).value;
function mass(r) {
  const b = r.animation.budget;
  assert.ok(Math.abs(b.residual) < 1e-8);
  assert.ok(Math.abs(b.fallen - b.drained - b.infiltrated - b.outflow - b.stored) < 1e-8);
  for (const frame of r.animation.depthFrames)
    assert.ok(frame.every((d) => Number.isFinite(d) && d >= 0));
}
test('closed flat domain retains rainfall with conserved volume and time-resolved depths', () => {
  const r = computeRain(context(), { rain: 30, duration: 1, closedBoundary: true });
  mass(r);
  assert.equal(r.status, 'modelled');
  assert.ok(Math.abs(metric(r, 'Fallen volume') - 27) < 1e-5);
  assert.ok(Math.abs(metric(r, 'Stored volume') - 27) < 1e-5);
  assert.equal(r.animation.frames.length, 49);
  assert.equal(r.animation.times.at(-1), 3600);
  assert.ok(r.features.every((f) => Math.abs(f.properties.endDepthCm - 3) < 1e-7));
  assert.ok(r.animation.frames[20][0] > r.animation.frames[10][0]);
});
test('drainage and infiltration compete without exceeding available rainfall', () => {
  const r = computeRain(context(), {
    rain: 30,
    duration: 1,
    drain: 10,
    infiltration: 5,
    closedBoundary: true,
  });
  mass(r);
  assert.ok(Math.abs(metric(r, 'Drained volume') - 9) < 1e-5);
  assert.ok(Math.abs(metric(r, 'Infiltrated volume') - 4.5) < 1e-5);
  assert.ok(Math.abs(metric(r, 'Stored volume') - 13.5) < 1e-5);
  const dry = computeRain(context(), {
    rain: 10,
    drain: 100,
    infiltration: 100,
    closedBoundary: true,
  });
  mass(dry);
  assert.equal(metric(dry, 'Stored volume'), 0);
  assert.ok(Math.abs(metric(dry, 'Drained volume') - metric(dry, 'Infiltrated volume')) < 1e-9);
});
test('bowl terrain routes water to low cells rather than using uniform depth', () => {
  const r = computeRain(
    context((x, y) => (x === 1 && y === 1 ? 0 : 1)),
    { rain: 30, duration: 1, closedBoundary: true },
  );
  mass(r);
  const low = r.features.find((f) => f.properties.elevation === 0),
    high = r.features.filter((f) => f.properties.elevation === 1);
  assert.ok(low.properties.endDepthCm > Math.max(...high.map((f) => f.properties.endDepthCm)));
  assert.ok(r.animation.field.ux.some((f) => f.some((v) => v !== 0)));
});
test('open boundaries discharge and downhill velocities follow actual DEM gradient', () => {
  const r = computeRain(
    context((x) => 2 - x),
    { rain: 60, duration: 1, view: 'flow' },
  );
  mass(r);
  assert.ok(metric(r, 'Boundary outflow') > 0);
  assert.ok(metric(r, 'Stored volume') < metric(r, 'Fallen volume'));
  assert.equal(r.unit, 'm/s');
  assert.ok(r.animation.field.ux.some((f) => f.some((v) => v > 0)));
  assert.ok(r.animation.frames.every((f) => f.length === r.features.length));
});
test('building masks exclude flow cells but conserve roof rain by explicit routing', () => {
  const c = context();
  c.features = [
    {
      type: 'Feature',
      properties: { kind: 'building' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [10, 10],
            [20, 10],
            [20, 20],
            [10, 20],
            [10, 10],
          ].map((v) => p(...v)),
        ],
      },
    },
  ];
  const r = computeRain(c, { rain: 30, duration: 1, closedBoundary: true });
  mass(r);
  assert.equal(r.features.length, 8);
  assert.ok(Math.abs(metric(r, 'Building-mask area') - 100) < 1e-5);
  assert.ok(Math.abs(metric(r, 'Stored volume') - 27) < 1e-5);
});
test('dry weather stays dry and unsupported terrain returns unavailable without fabrication', () => {
  const dry = computeRain(context(), { rain: 0, duration: 1 });
  mass(dry);
  assert.equal(metric(dry, 'Stored volume'), 0);
  assert.ok(dry.animation.frames.every((f) => f.every((v) => v === 0)));
  const c = context();
  c.terrain.cells = [];
  assert.equal(computeRain(c).status, 'unavailable');
  c.terrain.cells = [{ x: 5000, y: 5000, elevation: 0, size: 10 }];
  assert.equal(computeRain(c).status, 'unavailable');
});
test('short storms retain 49 actual time frames and a zero-duration study has only its initial state', () => {
  const short = computeRain(context(), { duration: 0.25, rain: 30, closedBoundary: true });
  mass(short);
  assert.equal(short.animation.frames.length, 49);
  assert.ok(short.animation.stepSeconds <= 30);
  assert.equal(short.animation.times.at(-1), 900);
  const zero = computeRain(context(), { duration: 0 });
  mass(zero);
  assert.deepEqual(zero.animation.times, [0]);
  assert.equal(metric(zero, 'Fallen volume'), 0);
});
test('result polygons and rain budgets are clipped to a nonrectangular boundary', () => {
  const c = context();
  c.boundary = [
    [0, 0],
    [30, 0],
    [0, 30],
    [0, 0],
  ].map((v) => p(...v));
  const r = computeRain(c, { rain: 30, duration: 1, closedBoundary: true });
  mass(r);
  assert.ok(Math.abs(metric(r, 'Modelled surface area') - 450) < 1e-5);
  assert.ok(Math.abs(metric(r, 'Fallen volume') - 13.5) < 1e-5);
  for (const f of r.features)
    for (const ring of f.geometry.type === 'Polygon'
      ? f.geometry.coordinates
      : f.geometry.coordinates.flat())
      for (const q of ring) {
        const [x, y] = project(q, origin);
        assert.ok(x + y <= 30 + 1e-5);
      }
});
