import test from 'node:test';
import assert from 'node:assert/strict';
import { assignHeights, heightSummary } from '../web/heights.js';
import { parseMetres } from '../web/geometry.js';
import { restrictClipped, square, boundaryArea } from '../web/boundary.js';
import { decodeTerrarium } from '../web/terrain.js';
test('terrain decoding preserves signed heights and fractions', () => {
  assert.equal(decodeTerrarium(128, 0, 0), 0);
  assert.equal(decodeTerrarium(128, 10, 128), 10.5);
  assert.equal(decodeTerrarium(127, 255, 0), -1);
});
test('Dubai supertall heights and feet are parsed without flattening', () => {
  assert.equal(parseMetres('828 m'), 828);
  assert.ok(Math.abs(parseMetres('100 ft') - 30.48) < 0.001);
});
test('missing heights remain null with explicit provenance', () => {
  let fs = [
    { properties: { kind: 'building', height: '100', metrics: {} } },
    { properties: { kind: 'building', 'building:levels': '4', metrics: {} } },
    { properties: { kind: 'building', metrics: {} } },
  ];
  assignHeights(fs);
  assert.deepEqual(
    fs.map((f) => f.properties.displayHeight),
    [100, 16, null],
  );
  assert.equal(fs[2].properties.heightProxy, true);
  assert.equal(heightSummary(fs).mean, 58);
});
test('crossing building kept and clipped instead of disappearing', () => {
  let f = {
    id: 'b',
    properties: { kind: 'building', metrics: { area: { value: 1 } } },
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
  };
  let d = restrictClipped(
    { features: [f], metadata: {} },
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
    [0, 0],
  );
  assert.equal(d.features.length, 1);
  assert.equal(d.features[0].properties.siteClipped, true);
  assert.ok(d.features[0].geometry.coordinates[0].every((p) => p[0] <= 1));
});
test('square area is the selected side squared', () => {
  let r = square([55.3, 25.2], 1000);
  assert.ok(Math.abs(boundaryArea(r, [55.3, 25.2]) - 1e6) < 1);
});
