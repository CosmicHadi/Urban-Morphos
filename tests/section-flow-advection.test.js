import test from 'node:test';
import assert from 'node:assert/strict';
import { createSectionSampler, advectSectionParticle } from '../web/section-flow-advection.js';
const cells = [];
for (let x = 0; x <= 10; x++)
  for (let z = 0; z <= 10; z++) cells.push({ x, z, vx: 1 + z / 10, vz: x / 10, size: 1 });
test('bilinear advection is continuous across cell boundaries and samples a linear field exactly', () => {
  const s = createSectionSampler(cells);
  assert.deepEqual(s.sample(2.5, 3.5), { vx: 1.35, vz: 0.25 });
  const a = s.sample(3 - 0.00001, 4),
    b = s.sample(3 + 0.00001, 4);
  assert.ok(Math.abs(a.vz - b.vz) < 0.00001);
  const n = advectSectionParticle(s, { x: 2, z: 3 }, 0.1, 1);
  assert.ok(n.x > 2.13 && n.z > 3.02);
});
test('particle integration cannot draw through a supported wall or across an enormous dropped-frame step', () => {
  const s = createSectionSampler(cells, [{ lo: 4, hi: 6, height: 8 }]);
  assert.equal(s.sample(5, 2), null);
  assert.equal(advectSectionParticle(s, { x: 5, z: 2 }, 0.1), null);
  const n = advectSectionParticle(s, { x: 2, z: 3 }, 20);
  assert.ok(Math.hypot(n.x - 2, n.z - 3) < 0.5);
});
