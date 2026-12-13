import test from 'node:test';
import assert from 'node:assert/strict';
import { studyCities, assertSiteScope, insideStudyCity } from '../web/site-policy.js';
import { circle } from '../web/boundary.js';
import { analysisPalettes } from '../web/analysis-palettes.js';
const ring = (x, y, d) => [
  [x, y],
  [x + d, y],
  [x + d, y + d],
  [x, y + d],
  [x, y],
];
test('five-city scope rejects cross-city and oversized sites', () => {
  assert.deepEqual(
    studyCities.map((c) => c.id),
    ['dubai', 'doha', 'riyadh', 'muscat', 'manama'],
  );
  for (const city of studyCities) {
    assert.equal(insideStudyCity(city.center, city.id), true);
    assertSiteScope(ring(...city.center, 0.005), city.id);
    assertSiteScope(circle(city.center, 2000), city.id);
  }
  assert.throws(() => assertSiteScope(ring(55.27, 25.2, 0.05), 'dubai'), /4 km/);
  assert.throws(() => assertSiteScope(ring(-0.1, 51.5, 0.005), 'dubai'), /inside/);
  assert.throws(() => assertSiteScope(ring(55.27, 25.2, 0.005), 'paris'), /Choose/);
});
test('ten ordered analytical palettes have scene colours independent from ramps', () => {
  assert.equal(analysisPalettes.length, 10);
  assert.equal(new Set(analysisPalettes.map((p) => p.id)).size, 10);
  for (const p of analysisPalettes) {
    assert.equal(p.colors.length, 6);
    assert.equal(p.scene.length, 6);
    assert.equal(new Set(p.colors).size, 6);
  }
});
