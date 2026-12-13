import test from 'node:test';
import assert from 'node:assert/strict';
import { contextLegend } from '../web/context-map.js';
test('numeric legend classification scans source measures linearly for dense networks', () => {
  let reads = 0;
  const features = Array.from({ length: 4000 }, (_, i) => ({
      properties: {
        value: i,
        get measure() {
          reads++;
          return 'network reach';
        },
      },
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [0.001, 0.001],
        ],
      },
    })),
    result = contextLegend({ id: 'walkability', unit: 'reachable service categories', features });
  assert.equal(result.min, 0);
  assert.equal(result.max, 3999);
  assert.ok(reads <= features.length * 3, 'Repeated full-result scans must not return: ' + reads);
  assert.equal(features[100].properties.value, 100);
});
