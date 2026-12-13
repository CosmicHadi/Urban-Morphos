import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMovement,
  movementGraph,
  graphReach,
  targetMinutes,
} from '../web/context-network.js';
import { unproject } from '../web/geometry.js';
const center = [55, 25],
  p = (x, y = 0) => unproject([x, y], center);
const road = (id, coords, props = {}) => ({
  type: 'Feature',
  id,
  properties: { kind: 'road', highway: 'residential', ...props },
  geometry: { type: 'LineString', coordinates: coords.map((x) => p(...x)) },
});
const c = (features) => ({
  features,
  study: { center },
  boundary: [p(-100, -100), p(1000, -100), p(1000, 400), p(-100, 400), p(-100, -100)],
});
test('explicit pedestrian permission overrides general access but does not open the driving network', () => {
  const permitted = road(
      'a',
      [
        [0, 0],
        [100, 0],
      ],
      { access: 'no', foot: 'yes' },
    ),
    denied = road(
      'b',
      [
        [100, 0],
        [200, 0],
      ],
      { access: 'private', foot: 'no' },
    );
  assert.equal(movementGraph(c([permitted, denied]), { network: 'walking' }).edges.length, 1);
  assert.equal(movementGraph(c([permitted, denied]), { network: 'driving' }).edges.length, 0);
});
test('directed topology excludes disconnected components despite Euclidean proximity', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
      [200, 0],
    ]),
    road('b', [
      [0, 10],
      [100, 10],
      [200, 10],
    ]),
  ]);
  const g = movementGraph(ctx),
    r = graphReach(g, p(0), 5);
  assert.ok(targetMinutes(g, r, p(200)) < 3);
  assert.equal(targetMinutes(g, r, p(200, 10)), null);
  assert.equal(r.edges.length, 2);
});
test('foot restrictions, motorways, driving one-way and walking aliases matter', () => {
  const ctx = c([
    road(
      'a',
      [
        [0, 0],
        [100, 0],
      ],
      { oneway: 'yes' },
    ),
    road(
      'b',
      [
        [100, 0],
        [200, 0],
      ],
      { foot: 'no' },
    ),
    road(
      'm',
      [
        [200, 0],
        [300, 0],
      ],
      { highway: 'motorway' },
    ),
  ]);
  const walk = movementGraph(ctx, { network: 'walking', mode: 'reach' });
  assert.equal(walk.edges.length, 1);
  assert.equal(graphReach(walk, p(100), 5).edges.length, 1);
  const drive = movementGraph(ctx, { travel: 'driving' });
  assert.equal(drive.edges.length, 3);
  assert.equal(targetMinutes(drive, graphReach(drive, p(300), 5), p(0)), null);
});
test('isochrone requires selected point and obeys complete-edge travel budget', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
      [200, 0],
    ]),
  ]);
  assert.equal(computeMovement('isochrones', ctx).status, 'unavailable');
  const result = computeMovement('isochrones', ctx, {
    origin: p(0),
    minutes: 1,
    travel: 'walking',
  });
  assert.equal(result.features.length, 0);
  assert.equal(result.status, 'modelled');
});
test('parking capacities preserve missingness and area scenarios are explicit and bounded', () => {
  const parking = (id, x, props) => ({
    type: 'Feature',
    id,
    properties: { amenity: 'parking', ...props },
    geometry: {
      type: 'Polygon',
      coordinates: [[p(x, 0), p(x + 30, 0), p(x + 30, 30), p(x, 30), p(x, 0)]],
    },
  });
  const ctx = c([
    parking('a', 0, { capacity: 0 }),
    parking('b', 100, {}),
    parking('c', 200, { capacity: 100, access: 'private' }),
  ]);
  const measured = computeMovement('parking', ctx);
  assert.equal(measured.status, 'measured');
  assert.equal(measured.features.length, 2);
  assert.equal(measured.features[0].properties.value, 0);
  assert.equal(measured.features[1].properties.value, undefined);
  const model = computeMovement('parking', ctx, { estimate: true });
  assert.equal(model.status, 'mixed');
  assert.ok(Math.abs(model.features[1].properties.value - 30) <= 1);
});
test('flow is unavailable without counts, supplied counts win, demand zero remains zero', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
    ]),
  ]);
  assert.equal(computeMovement('pedflow', ctx).status, 'unavailable');
  const zero = computeMovement('pedflow', ctx, { trips: 0, time: 8 });
  assert.equal(zero.status, 'modelled');
  assert.ok(zero.features.every((f) => f.properties.value === 0));
  const observed = c([
    road(
      'a',
      [
        [0, 0],
        [100, 0],
      ],
      { pedestrian_count: 37 },
    ),
  ]);
  const r = computeMovement('pedflow', observed, { trips: 2 });
  assert.equal(r.status, 'measured');
  assert.equal(r.features[0].properties.value, 37);
});
test('metric syntax covers all origins and relative betweenness remains bounded', () => {
  const coords = Array.from({ length: 81 }, (_, i) => [i * 10, 0]);
  const r = computeMovement('syntax', c([road('a', coords)]), {
    network: 'walking',
    mode: 'choice',
    radius: 400,
  });
  assert.equal(r.stats.find((s) => s.label === 'Analysed origins').value, 81);
  assert.ok(r.features.every((f) => f.properties.value >= 0 && f.properties.value <= 100));
  assert.match(r.method, /not NACH/);
});

test('hourly demand routes complete connected paths and produces numeric trips per hour', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
    ]),
  ]);
  const r = computeMovement('pedflow', ctx, { scenario: true, trips: 2, time: 8 });
  assert.equal(r.status, 'modelled');
  assert.equal(r.unit, 'pedestrians/hour');
  assert.ok(r.features.every((f) => Number.isFinite(f.properties.value)));
  assert.ok(r.features.some((f) => f.properties.value > 0));
  assert.equal(r.animation.type, 'agents');
  assert.ok(r.animation.paths.some((path) => path.length >= 3));
  const g = movementGraph(ctx),
    pairs = new Set(
      g.edges.flatMap((e) => [JSON.stringify(e.coords), JSON.stringify([...e.coords].reverse())]),
    );
  for (const path of r.animation.paths)
    for (let i = 1; i < path.length; i++)
      assert.ok(
        pairs.has(JSON.stringify([path[i - 1], path[i]])),
        'each agent segment must follow a real connected edge',
      );
  assert.equal(r.stats.find((s) => s.label === 'Assigned trip demand').value, 12);
  assert.match(r.method, /never measured counts/);
});
test('time scenarios change actual assigned values, while an explicit hourly factor overrides the profile', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
      [200, 0],
    ]),
  ]);
  const night = computeMovement('pedflow', ctx, { scenario: true, trips: 2, time: 0 }),
    morning = computeMovement('pedflow', ctx, { scenario: true, trips: 2, time: 8 }),
    custom = computeMovement('pedflow', ctx, { scenario: true, trips: 2, time: 8, timeFactor: 0 });
  for (let i = 0; i < night.features.length; i++)
    assert.ok(
      Math.abs(morning.features[i].properties.value - night.features[i].properties.value * 6) <
        1e-9,
    );
  assert.ok(custom.features.every((f) => f.properties.value === 0));
  assert.deepEqual(custom.animation.paths, []);
  assert.equal(night.stats.find((s) => s.label === 'Scenario hour').value, 0);
});
test('driving demand respects one-way restrictions, and capacity ratios require explicit capacity', () => {
  const ctx = c([
    road(
      'a',
      [
        [0, 0],
        [100, 0],
        [200, 0],
      ],
      { oneway: 'yes' },
    ),
  ]);
  const r = computeMovement('carflow', ctx, { scenario: true, trips: 10, carShare: 50, time: 12 });
  assert.equal(r.unit, 'vehicles/hour');
  for (const path of r.animation.paths)
    for (let i = 1; i < path.length; i++) assert.ok(path[i][0] > path[i - 1][0]);
  assert.ok(r.features.every((f) => f.properties.volumeCapacity === undefined));
  assert.ok(r.stats.find((s) => s.label === 'Unserved origin demand').value > 0);
  const capacity = computeMovement('carflow', ctx, {
    scenario: true,
    trips: 10,
    carShare: 50,
    time: 12,
    capacity: 100,
  });
  assert.ok(
    capacity.features.every(
      (f) => Math.abs(f.properties.volumeCapacity - f.properties.value / 100) < 1e-12,
    ),
  );
});
test('flow never bridges disconnected roads and samples bounded eligible origins', () => {
  const ctx = c([
    road('a', [
      [0, 0],
      [100, 0],
      [200, 0],
    ]),
    road('b', [
      [0, 10],
      [100, 10],
      [200, 10],
    ]),
    road('outside', [
      [1100, 0],
      [1200, 0],
    ]),
  ]);
  const r = computeMovement('pedflow', ctx, { scenario: true, trips: 1 });
  assert.equal(r.stats.find((s) => s.label === 'Eligible origin candidates').value, 6);
  for (const path of r.animation.paths) {
    const y = path[0][1];
    assert.ok(path.every((p) => p[1] === y));
    assert.ok(path.every((coord) => coord[0] < p(1000)[0]));
  }
  assert.equal(r.features.at(-1).properties.value, 0);
});
test('car flow builds its own driving graph even if the default walking graph has no edges', () => {
  const ctx = c([
    road(
      'm',
      [
        [0, 0],
        [100, 0],
      ],
      { highway: 'motorway' },
    ),
  ]);
  const r = computeMovement('carflow', ctx, { scenario: true, trips: 2 });
  assert.equal(r.status, 'modelled');
  assert.ok(r.features[0].properties.value > 0);
});
