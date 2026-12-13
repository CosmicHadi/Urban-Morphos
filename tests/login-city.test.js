import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CITY_CYCLE,
  cityBuildings,
  cityHeight,
  cityPhase,
  cityProject,
  cityShadow,
  cityWindRoutes,
  cityAirVelocity,
} from '../web/login-city.js';
test('Login narrative rises, holds geometry for exposure/access, and returns continuously to its first frame', () => {
  for (const b of cityBuildings) {
    assert.equal(cityHeight(b, 0), 0);
    assert.equal(cityHeight(b, 4), b.h);
    assert.equal(cityHeight(b, 15), b.h);
    assert.equal(cityHeight(b, 18), b.h);
    assert.equal(cityHeight(b, CITY_CYCLE), 0);
  }
  assert.deepEqual(
    [cityPhase(2).name, cityPhase(10).name, cityPhase(20).name, cityPhase(CITY_CYCLE + 2).name],
    ['form', 'environment', 'access', 'form'],
  );
});
test('Illustrative canyon wind paths stay outside every solid building footprint', () => {
  for (const route of cityWindRoutes)
    for (const [x, y, z] of route)
      assert.ok(
        !cityBuildings.some((b) => z < b.h && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.d),
      );
});
test('Illustrative cast shadows extend away from the visible sun rather than skewing a fixed mark', () => {
  const b = cityBuildings.find((b) => b.index === 4),
    p = cityProject(b.x + b.w / 2, b.y + b.d / 2),
    a = cityShadow(b, [535, 95]),
    c = cityShadow(b, [105, 95]);
  assert.notDeepEqual(a, c);
  assert.ok(Math.min(...a.map((p) => p[0])) < p[0] - 30);
  assert.ok(Math.max(...c.map((p) => p[0])) > p[0] + 30);
});
test('Illustrative wind has elevated trails, local deflection and closed wake patterns', () => {
  assert.ok(cityWindRoutes.length > 10);
  assert.ok(cityWindRoutes.every((r) => r.every((p) => p[2] >= 18)));
  assert.ok(cityWindRoutes.some((r) => Math.hypot(...r[0].map((v, i) => v - r.at(-1)[i])) < 0.01));
  const a = cityAirVelocity(-60, 40, 30),
    b = cityAirVelocity(40, -60, 30);
  assert.ok(Math.abs(Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0])) > 0.2);
});
