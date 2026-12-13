import test from 'node:test';
import assert from 'node:assert/strict';
import { stackLift, stackWallPath } from '../web/stack-motion.js';
import { stackProjection } from '../web/map-stack-workspace.js';
import { computePeople } from '../web/context-people.js';
import { unproject } from '../web/geometry.js';
test('in-place exploded motion keeps extrusion vertical at every bearing', () => {
  for (const angle of [0, 45, 90, 135, 180, 270, 359]) {
    const p = stackProjection(angle),
      lift = stackLift(p, 40);
    assert.ok(Math.abs(p.a * lift[0] + p.c * lift[1]) < 1e-9);
    assert.ok(Math.abs(p.b * lift[0] + p.d * lift[1] + 40) < 1e-9);
    assert.doesNotMatch(stackWallPath([1, 2, 11, 2], 0, 40, p), /NaN|Infinity/);
  }
});
test('walkability has a default centre and origin changes preserve whole-area indicator values', () => {
  const center = [55, 25],
    geo = (p) => unproject(p, center),
    boundary = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
      [-100, -100],
    ].map(geo);
  const c = {
    study: { center },
    boundary,
    features: [
      {
        id: 'r',
        type: 'Feature',
        properties: { kind: 'road', highway: 'footway', sidewalk: 'both' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-80, 0],
            [80, 0],
          ].map(geo),
        },
      },
    ],
  };
  const a = computePeople('walkability', c, { measure: 'sidewalk' }),
    b = computePeople('walkability', c, { measure: 'sidewalk', origin: geo([20, 0]) });
  assert.ok(a.origin.every(Number.isFinite));
  assert.deepEqual(a.features, b.features);
  assert.deepEqual(b.origin, geo([20, 0]));
  assert.ok(a.stats.some((s) => s.label === 'From origin · reachable walking network'));
});
