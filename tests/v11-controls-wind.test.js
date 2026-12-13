import test from 'node:test';
import assert from 'node:assert/strict';
import { prevailingWind, computeWind } from '../web/context-wind.js';
import { toolControls, contextCategories } from '../web/context-catalogue.js';
import { unproject } from '../web/geometry.js';
test('wind rose sets automatic inflow using noncalm frequencies and circular direction', () => {
  const climate = {
      source: 'QA wind records',
      period: '2025',
      rows: [
        { direction: 359, speed: 4 },
        { direction: 1, speed: 6 },
        { direction: 180, speed: 2 },
        { direction: 270, speed: 0 },
      ],
    },
    p = prevailingWind(climate);
  assert.ok(p.direction < 1 || p.direction > 359);
  assert.equal(p.speed, 5);
  assert.equal(p.frequency, 50);
  assert.equal(p.calmShare, 25);
  const origin = [55, 25],
    context = {
      study: { center: origin },
      boundary: [
        [-100, -100],
        [100, -100],
        [100, 100],
        [-100, 100],
        [-100, -100],
      ].map((p) => unproject(p, origin)),
      features: [],
      climate,
    },
    r = computeWind(context, { resolution: 'fast', climateDriven: true, direction: 180 });
  assert.ok(r.animation.cells.every((c) => c.vy < 0));
  assert.equal(r.animation.regionalWind.speed, 5);
  assert.equal(
    computeWind({ ...context, climate: null }, { climateDriven: true }).status,
    'unavailable',
  );
});
test('retained tool catalogue has no removed tools or duplicate settings', () => {
  const ids = contextCategories.flatMap((c) => c.tools.map((t) => t[0]));
  assert.equal(ids.length, 14);
  for (const id of ['population', 'economy', 'parking', 'rain', 'green', 'solar'])
    assert.ok(!ids.includes(id));
  for (const id of ids) {
    const controls = toolControls(id);
    assert.equal(new Set(controls.map((c) => c.id)).size, controls.length, id);
  }
  assert.deepEqual(
    toolControls('wind').map((c) => c.id),
    ['date'],
  );
});
