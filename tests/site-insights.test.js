import test from 'node:test';
import assert from 'node:assert/strict';
import {
  distribution,
  climateSeries,
  diagramPresets,
  sectionIntersections,
} from '../web/site-insights.js';
import { unproject } from '../web/geometry.js';
test('section cuts preserve courtyard openings and exclude display-only heights', () => {
  const origin = [55, 25],
    ring = (points) => points.map((p) => unproject(p, origin)),
    f = {
      id: 'b',
      properties: { kind: 'building', displayHeight: 12 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          ring([
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ]),
          ring([
            [-5, -5],
            [-5, 5],
            [5, 5],
            [5, -5],
            [-5, -5],
          ]),
        ],
      },
    };
  let pieces = sectionIntersections([f], origin, [-20, 0], [20, 0]);
  assert.equal(pieces.length, 2);
  assert.ok(Math.abs(pieces.reduce((a, p) => a + (p.hi - p.lo) * 40, 0) - 10) < 0.001);
  assert.equal(
    sectionIntersections(
      [{ ...f, properties: { ...f.properties, heightProxy: true } }],
      origin,
      [-20, 0],
      [20, 0],
    ).length,
    0,
  );
});
test('distribution preserves tied and boundary observations without inventing missing values', () => {
  let rs = distribution([0, 1, 2, 3, 4, null, NaN]);
  assert.equal(
    rs.reduce((n, r) => n + r.value, 0),
    5,
  );
  assert.deepEqual(distribution([7, 7]), [
    { label: '7', value: 2, color: '#4f9d92', min: 7, max: 7, last: true },
  ]);
  assert.deepEqual(distribution([null, undefined, NaN]), []);
});
test('station climate aggregation preserves missing months, radiation units and seasonal wind frequencies', () => {
  let c = {
    rows: [
      {
        month: 1,
        temperature: 10,
        humidity: 50,
        speed: 2,
        direction: 359,
        ghi: 100,
        dni: 200,
        dhi: 20,
      },
      {
        month: 1,
        temperature: 20,
        humidity: 70,
        speed: 4,
        direction: 1,
        ghi: 300,
        dni: 400,
        dhi: 80,
      },
      {
        month: 7,
        temperature: 40,
        humidity: 30,
        speed: 6,
        direction: 90,
        ghi: 500,
        dni: 600,
        dhi: 100,
      },
    ],
  };
  let a = climateSeries(c, 'winter');
  assert.equal(a.months[0].temperature, 15);
  assert.equal(a.months[0].ghi, 0.4);
  assert.equal(a.months[1].temperature, null);
  assert.equal(a.rows, 2);
  assert.equal(a.wind[0].count, 2);
  assert.equal(a.wind[0].speed, 3);
  assert.equal(a.wind[4].count, 0);
  assert.equal(climateSeries(c, 'summer').wind[4].count, 1);
});
test('diagram catalogue keeps all observed analytical choices distinct', () => {
  assert.equal(diagramPresets.length, 30);
  assert.equal(new Set(diagramPresets.map(([id]) => id)).size, 30);
  for (let id of ['shadow', 'sunhours', 'sky', 'height', 'wind'])
    assert.ok(diagramPresets.some(([key]) => key === id));
});
