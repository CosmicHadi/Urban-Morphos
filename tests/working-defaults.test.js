import test from 'node:test';
import assert from 'node:assert/strict';
import { assignHeights } from '../web/heights.js';
import { sourceBuildings, shadowFootprint, multiArea } from '../web/shade-engine.js';
import { unproject } from '../web/geometry.js';
test('accepted missing-height defaults drive real model occlusion while original tags stay absent', () => {
  const origin = [55, 25],
    ring = [
      [-5, -5],
      [5, -5],
      [5, 5],
      [-5, 5],
      [-5, -5],
    ],
    feature = {
      type: 'Feature',
      id: 'unknown',
      properties: { kind: 'building', building: 'yes' },
      geometry: { type: 'Polygon', coordinates: [ring.map((p) => unproject(p, origin))] },
    };
  assignHeights([feature], { useDefaults: true });
  assert.equal(feature.properties.height, undefined);
  assert.equal(feature.properties.displayHeight, 9);
  assert.equal(feature.properties.heightEstimated, true);
  assert.equal(feature.properties.sourceHeightMissing, true);
  assert.equal(feature.properties.heightProxy, false);
  const b = sourceBuildings([feature], origin);
  assert.equal(b[0].height, 9);
  assert.equal(b[0].method, 'estimate');
  const shadow = shadowFootprint(b, { altitude: 45, vector: [1, 0] }, [
    [-50, -50],
    [50, -50],
    [50, 50],
    [-50, 50],
    [-50, -50],
  ]);
  assert(multiArea(shadow) > 150);
});
test('defaulting preserves supplied low building heights and only fills missing records', () => {
  const fs = [
    { properties: { kind: 'building', height: '2.5', building: 'yes' } },
    { properties: { kind: 'building', building: 'yes' } },
  ];
  assignHeights(fs, { useDefaults: true });
  assert.equal(fs[0].properties.displayHeight, 2.5);
  assert.equal(fs[0].properties.heightEstimated, undefined);
  assert.equal(fs[1].properties.displayHeight, 9);
});
