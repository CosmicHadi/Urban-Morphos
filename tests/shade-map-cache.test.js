import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedDurationZones } from '../scripts/shade-map-cache.mjs';
import { shadeOverlapZones, multiArea } from '../web/shade-engine.js';
const rect = (a, b, c, d) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
  [a, b],
];
test('tiled saved-map duration classes equal the normal exact shadow partition', () => {
  const ring = rect(0, 0, 100, 100),
    open = [[ring, rect(45, 0, 55, 100)]],
    frames = [
      { solar: { altitude: 45 }, weight: 1, shadow: [[rect(0, 0, 60, 100)]] },
      { solar: { altitude: 45 }, weight: 1, shadow: [[rect(40, 0, 100, 100)]] },
    ];
  const expected = shadeOverlapZones(open, frames),
    actual = cachedDurationZones({ ring, open }, frames, { tileSize: 37 });
  for (const h of [0, 1, 2])
    assert.ok(
      Math.abs(
        actual.filter((z) => z.hours === h).reduce((n, z) => n + z.area, 0) -
          expected.filter((z) => z.hours === h).reduce((n, z) => n + z.area, 0),
      ) < 1e-6,
    );
  assert.ok(Math.abs(actual.reduce((n, z) => n + z.area, 0) - multiArea(open)) < 1e-6);
});

test('saved duration geometry skips night samples and preserves fractional sampling weights', () => {
  const ring = rect(0, 0, 100, 100),
    open = [[ring]],
    frames = [
      { solar: { altitude: -5 }, weight: 2, shadow: [[ring]] },
      { solar: { altitude: 40 }, weight: 0.5, shadow: [[rect(0, 0, 50, 100)]] },
      { solar: { altitude: 40 }, weight: 1.5, shadow: [[rect(25, 0, 75, 100)]] },
    ];
  const expected = shadeOverlapZones(open, frames),
    actual = cachedDurationZones({ ring, open }, frames, { tileSize: 37 });
  for (const h of [0, 0.5, 1.5, 2])
    assert.ok(
      Math.abs(
        actual.filter((z) => z.hours === h).reduce((n, z) => n + z.area, 0) -
          expected.filter((z) => z.hours === h).reduce((n, z) => n + z.area, 0),
      ) < 1e-6,
    );
});
