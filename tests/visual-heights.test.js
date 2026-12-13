import test from 'node:test';
import assert from 'node:assert/strict';
import { assignHeights, visualHeight, supportedHeight } from '../web/heights.js';
import { sourceBuildings } from '../web/shade-engine.js';
const b = (height, extra = {}) => ({
  id: Math.random(),
  properties: { kind: 'building', height, ...extra },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [0.001, 0],
        [0.001, 0.001],
        [0, 0.001],
        [0, 0],
      ],
    ],
  },
});
test('unreported heights render without becoming analytical observations', () => {
  const fs = [b(undefined), b(2), b(2.9), b(undefined, { 'building:levels': 1 })];
  assignHeights(fs);
  assert.deepEqual(
    fs.map((f) => visualHeight(f.properties)),
    [9, 2, 2.9, 4],
  );
  assert.equal(supportedHeight(fs[0].properties), null);
  assert.equal(fs[0].properties.visualHeightEstimated, true);
  assert.equal(fs[1].properties.visualHeightEstimated, false);
  assert.equal(sourceBuildings(fs, [0, 0])[0].height, 0);
});
test('automatic massing uses sufficiently supported same-type median without modifying tags', () => {
  const fs = [
    ...Array.from({ length: 5 }, (_, i) => b(10 + i, { building: 'apartments' })),
    b(undefined, { building: 'apartments' }),
  ];
  assignHeights(fs);
  assert.equal(visualHeight(fs[5].properties), 12);
  assert.equal(fs[5].properties.height, undefined);
  assert.equal(fs[5].properties.displayHeight, null);
  assert.match(fs[5].properties.visualHeightMethod, /same mapped building type/);
});
test('raised unknown-height massing has a top above its base', () => {
  const fs = [b(undefined, { min_height: 15 })];
  assignHeights(fs);
  assert.equal(visualHeight(fs[0].properties), 18);
  assert.equal(supportedHeight(fs[0].properties), null);
});
