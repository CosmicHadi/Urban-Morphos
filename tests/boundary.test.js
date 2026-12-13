import test from 'node:test';
import assert from 'node:assert/strict';
import { clipSegment, restrict, validRing, circle, boundaryArea } from '../web/boundary.js';
const ring = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0, 0],
];
test('boundary clips crossing roads, without keeping outside lengths', () => {
  let parts = clipSegment([-1, 0.5], [2, 0.5], ring);
  assert.equal(parts.length, 1);
  assert.ok(Math.abs(parts[0].a[0]) < 1e-9);
  assert.ok(Math.abs(parts[0].b[0] - 1) < 1e-9);
});
test('concave boundary can split road into disconnected inside portions', () => {
  let p = [
    [0, 0],
    [3, 0],
    [3, 3],
    [2, 3],
    [2, 1],
    [1, 1],
    [1, 3],
    [0, 3],
    [0, 0],
  ];
  assert.equal(clipSegment([-0.5, 2], [3.5, 2], p).length, 2);
});
test('self-intersecting polygons rejected and circle area in metres', () => {
  assert.equal(
    validRing([
      [0, 0],
      [1, 1],
      [0, 1],
      [1, 0],
      [0, 0],
    ]),
    false,
  );
  let p = circle([55.33, 25.22], 500);
  assert.ok(Math.abs(boundaryArea(p, [55.33, 25.22]) - Math.PI * 500 ** 2) < 1000);
});
test('outside objects excluded and boundary-crossing polygon is not a partial morphology unit', () => {
  let features = [
    {
      type: 'Feature',
      id: 'b',
      properties: { kind: 'building' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0.5, 0.5],
            [1.5, 0.5],
            [1.5, 0.8],
            [0.5, 0.8],
            [0.5, 0.5],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'p',
      properties: { kind: 'activity' },
      geometry: { type: 'Point', coordinates: [2, 2] },
    },
    {
      type: 'Feature',
      id: 'r',
      properties: { kind: 'road', nodes: [1, 2] },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-1, 0.5],
          [2, 0.5],
        ],
      },
    },
  ];
  let d = restrict({ features, metadata: {} }, ring, [0, 0]);
  assert.equal(d.features.length, 1);
  assert.equal(d.features[0].properties.kind, 'road');
  assert.equal(d.metadata.excludedCrossingPolygons, 1);
  let c = d.features[0].geometry.coordinates;
  assert.ok(Math.abs(c[0][0]) < 1e-9 && Math.abs(c[1][0] - 1) < 1e-9);
  assert.equal(c[0][1], 0.5);
});
