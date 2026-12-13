import test from 'node:test';
import assert from 'node:assert/strict';
import { computePeople } from '../web/context-people.js';
import { unproject } from '../web/geometry.js';
const center = [55, 25],
  p = (x, y = 0) => unproject([x, y], center);
const polygon = (id, x, properties = {}) => ({
  type: 'Feature',
  id,
  properties: { kind: 'building', building: 'residential', ...properties },
  geometry: {
    type: 'Polygon',
    coordinates: [[p(x, 0), p(x + 10, 0), p(x + 10, 10), p(x, 10), p(x, 0)]],
  },
});
const c = (features) => ({
  features,
  study: { center },
  boundary: [p(-50, -50), p(1000, -50), p(1000, 500), p(-50, 500), p(-50, -50)],
});
const point = (id, x, y, properties) => ({
  type: 'Feature',
  id,
  properties,
  geometry: { type: 'Point', coordinates: p(x, y) },
});
test('population absent is unknown, observed zero is retained and denominator is explicit', () => {
  const ctx = c([polygon('a', 0, { population: 0 }), polygon('b', 50)]),
    r = computePeople('population', ctx);
  assert.equal(r.status, 'measured');
  assert.equal(r.features[0].properties.value, 0);
  assert.equal(r.features[1].properties.value, undefined);
  assert.equal(r.stats.find((s) => s.label === 'Building count coverage').value, 50);
  assert.equal(computePeople('population', c([polygon('a', 0)])).status, 'unavailable');
});
test('floor-area scenario requires explicit enablement, tagged floors and eligible use', () => {
  const ctx = c([
    polygon('a', 0, { 'building:levels': 2 }),
    polygon('b', 50, { building: 'yes', height: 30 }),
    polygon('c', 100, { building: 'office', 'building:levels': 3 }),
  ]);
  assert.equal(computePeople('population', ctx).features[0].properties.value, undefined);
  const r = computePeople('population', ctx, { scenario: true, livingSpace: 25 });
  assert.ok(Math.abs(r.features[0].properties.value - 8) < 1e-6);
  assert.equal(r.features[1].properties.value, undefined);
  assert.equal(r.features[2].properties.value, undefined);
  assert.equal(r.status, 'modelled');
  const j = computePeople('population', ctx, { scenario: true, mode: 'jobs', jobSpace: 30 });
  assert.ok(Math.abs(j.features[2].properties.value - 10) < 1e-6);
});
test('economic values cannot be fabricated; source attributes and explicit scenarios remain distinct', () => {
  const ctx = c([polygon('a', 0, { sale_price_m2: 4000 }), polygon('b', 50)]),
    r = computePeople('economy', ctx, { mode: 'price' });
  assert.equal(r.features[0].properties.value, 4000);
  assert.equal(r.features[1].properties.value, undefined);
  assert.equal(r.stats.find((s) => s.label === 'Mean known value').value, 4000);
  assert.equal(computePeople('economy', ctx, { mode: 'rent' }).status, 'unavailable');
  assert.equal(
    computePeople('economy', ctx, { mode: 'rent', scenario: true, price: 200 }).status,
    'modelled',
  );
});
test('network service access does not cross disconnected parallel roads', () => {
  const road = (id, y) => ({
    type: 'Feature',
    id,
    properties: { kind: 'road', highway: 'residential' },
    geometry: { type: 'LineString', coordinates: [p(0, y), p(100, y), p(200, y)] },
  });
  const ctx = c([
    polygon('home', 0),
    road('a', 0),
    road('b', 30),
    point('shop', 200, 30, { shop: 'supermarket' }),
  ]);
  const r = computePeople('access', ctx, { minutes: 15 });
  assert.equal(r.features[0].properties.value, 0);
  assert.equal(r.features[0].properties.reachablePlaces, 0);
});
test('public-space green share and quality never replace missing attributes with zero', () => {
  const park = polygon('park', 0, { kind: 'green', leisure: 'park', building: undefined }),
    ctx = c([park]);
  assert.equal(computePeople('publicspaces', ctx, { mode: 'green' }).status, 'unavailable');
  assert.equal(
    computePeople('publicspaces', ctx, { mode: 'quality' }).features[0].properties.value,
    undefined,
  );
  park.properties.green_share = 42;
  park.properties.lit = 'yes';
  park.properties.bench = 'no';
  assert.equal(
    computePeople('publicspaces', ctx, { mode: 'green' }).features[0].properties.value,
    42,
  );
  assert.equal(
    computePeople('publicspaces', ctx, { mode: 'quality' }).features[0].properties.value,
    50,
  );
});
test('program unknowns and activity count have honest categories', () => {
  const ctx = c([
    polygon('a', 0, { building: 'yes' }),
    polygon('b', 50),
    point('c', 0, 50, { amenity: 'cafe' }),
  ]);
  const r = computePeople('program', ctx, { mode: 'source' });
  assert.equal(r.features[0].properties.value, 0);
  assert.equal(r.stats.find((s) => s.label === 'Known-use coverage').value, 50);
  const a = computePeople('activity', ctx);
  assert.equal(a.stats.find((s) => s.label === 'Mapped activities').value, 1);
  assert.equal(a.rows[0].label, 'Food and drink');
});

test('default public-space map returns recorded geometry and area without inventing amenity quality', () => {
  const park = polygon('park', 20, { kind: 'green', building: undefined, leisure: 'park' }),
    r = computePeople('publicspaces', c([park]));
  assert.equal(r.status, 'mapped');
  assert.equal(r.unit, 'category');
  assert.equal(r.features.length, 1);
  assert.ok(r.stats.find((s) => s.label === 'Mapped polygon area').value > 0);
  assert.equal(r.features[0].properties.category, 'park');
});
