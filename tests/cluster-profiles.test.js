import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterProfiles } from '../web/ml.js';
test('cluster summaries treat north-facing axes consistently and preserve empty groups', () => {
  const features = [
    { id: 'a', properties: { metrics: { area: { value: 100 }, orientation: { value: 179 } } } },
    { id: 'b', properties: { metrics: { area: { value: 300 }, orientation: { value: 1 } } } },
  ];
  const [group, empty] = clusterProfiles(features, {
    ids: ['a', 'b'],
    labels: [0, 0],
    counts: [2, 0],
  });
  assert.equal(group.medianArea, 200);
  assert.equal(group.share, 100);
  assert.ok(Math.min(group.direction, 180 - group.direction) < 2);
  assert.equal(empty.medianArea, null);
  assert.equal(empty.direction, null);
  assert.equal(empty.share, 0);
});
