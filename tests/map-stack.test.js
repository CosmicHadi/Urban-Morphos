import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveStackPlates,
  stackProjection,
  stackPlanePoint,
  explodedLayout,
} from '../web/map-stack-workspace.js';
import { defaultLayerGroups } from '../web/map-layers.js';
test('stack plate catalogue includes only mapped inputs and preserves active versus hidden layers', () => {
  const groups = defaultLayerGroups(),
    layers = groups.flatMap((g) => g.leaves);
  for (const l of layers) l.visible = false;
  layers.find((l) => l.id === 'building-info-use').visible = true;
  layers.find((l) => l.id === 'traffic-road').visible = true;
  const features = [
    {
      properties: {
        kind: 'building',
        building: 'apartments',
        displayHeight: 20,
        heightProxy: false,
      },
      geometry: { type: 'Polygon', coordinates: [] },
    },
    {
      properties: { kind: 'road', highway: 'residential' },
      geometry: { type: 'LineString', coordinates: [] },
    },
  ];
  let plates = deriveStackPlates({ groups, layers, data: { features } });
  assert.deepEqual(plates[0], { id: 'site', sourceIds: [], name: 'Site', enabled: true });
  assert.ok(plates.find((p) => p.id === 'building-info-use').enabled);
  assert.ok(plates.find((p) => p.id === 'group-traffic').enabled);
  assert.equal(plates.find((p) => p.id === 'building-info-height').enabled, false);
  assert.equal(
    plates.some((p) => p.id === 'group-water'),
    false,
  );
  assert.equal(
    plates.some((p) => p.id === 'environment-flood'),
    false,
  );
  groups.find((g) => g.id === 'traffic').visible = false;
  assert.equal(
    deriveStackPlates({ groups, layers, data: { features } }).find((p) => p.id === 'group-traffic')
      .enabled,
    false,
  );
});
test('stack projection shares horizontal coordinates and preserves vertical plate spacing at every bearing', () => {
  for (const bearing of [0, 45, 90, 180, 270, 359]) {
    const p = stackProjection(bearing, 35, 100),
      top = stackPlanePoint([35, 80], 100, p),
      bottom = stackPlanePoint([35, 80], 220, p);
    assert.equal(top[0], bottom[0]);
    assert.ok(Math.abs(bottom[1] - top[1] - 120) < 1e-9);
    assert.ok(Object.values(p).every(Number.isFinite));
  }
  let normal = stackProjection(0, 35, 100),
    zoom = stackProjection(0, 35, 150);
  assert.ok(Math.abs(zoom.a / normal.a - 1.5) < 1e-12);
});
test('exploded layout fits every analytical plane and labels without changing fit during rotation', () => {
  const plates = ['Building', 'Transport', 'Green', 'Water'].map((name) => ({ name })),
    baseline = explodedLayout(plates, { spacing: 160 });
  assert.deepEqual(baseline.anchors, [480, 320, 160, 0]);
  const [x, y, w, h] = baseline.viewBox;
  assert(Math.abs(baseline.centre[0] - x - w / 2) < 1e-9);
  assert(Math.abs(baseline.centre[1] - y - h / 2) < 1e-9);
  for (let rotation = 0; rotation < 360; rotation += 7) {
    const l = explodedLayout(plates, { spacing: 160, rotation });
    assert.deepEqual(l.viewBox, baseline.viewBox);
    for (const point of l.corners) {
      assert(point[0] >= x && point[0] <= x + w);
      assert(point[1] >= y && point[1] <= y + h);
    }
  }
  const compact = explodedLayout(plates, { spacing: 40 });
  assert(compact.viewBox[3] < h);
  assert(w < 1400);
  assert(h < 1400);
  assert(explodedLayout([]).viewBox.every(Number.isFinite));
});
