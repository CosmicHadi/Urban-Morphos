import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, unproject } from '../web/geometry.js';
import { square, contains } from '../web/boundary.js';
import {
  classifyQuestion,
  evaluateProposal,
  propose,
  rectangle,
  spearman,
} from '../web/design-engine.js';
import { streetStats, streetTemplate, streetGeometry, streetSVG } from '../web/street.js';
import { occluders, shadeAt } from '../web/solar.js';
const origin = [55.33, 25.22],
  xy = (p) => unproject(p, origin);
const road = (points, id = 'r') =>
  measure(
    {
      id,
      type: 'Feature',
      properties: { kind: 'road', highway: 'footway', nodes: points.map((_, i) => i + 1) },
      geometry: { type: 'LineString', coordinates: points.map(xy) },
    },
    origin,
  );
const state = (features) => ({
  study: { name: 'Dubai', center: origin, tz: 4 },
  boundary: square(origin, 400),
  data: { features },
  solar: { altitude: 90, vector: [1, 0] },
  time: '12:00',
});
test('canopy benefit is calculated from rays, changes with geometry, and does not claim shade at night', () => {
  let s = state([
      road([
        [-50, 0],
        [50, 0],
      ]),
    ]),
    p = {
      kind: 'canopy',
      center: origin,
      width: 4,
      length: 30,
      height: 4,
      bearing: 90,
      targetId: 'r',
    },
    r = evaluateProposal(s, p);
  assert.equal(r.valid, true);
  assert.ok(r.benefit >= 25 && r.benefit <= 35);
  let larger = evaluateProposal(s, { ...p, length: 60 });
  assert.ok(larger.benefit > r.benefit);
  let night = evaluateProposal({ ...s, solar: { altitude: -10, vector: [1, 0] } }, p);
  assert.equal(night.benefit, 0);
  assert.equal(night.metrics[0][1], 'Unavailable');
});
test('proposals remain within boundary and massing cannot overlap existing footprints', () => {
  let f = measure(
      {
        id: 'b',
        type: 'Feature',
        properties: { kind: 'building', height: '12' },
        geometry: { type: 'Polygon', coordinates: [rectangle(origin, 20, 20, 0, origin)] },
      },
      origin,
    ),
    s = state([f]);
  assert.equal(
    evaluateProposal(s, {
      kind: 'massing',
      center: origin,
      width: 10,
      length: 10,
      height: 18,
      bearing: 0,
    }).valid,
    false,
  );
  assert.equal(
    evaluateProposal(s, {
      kind: 'canopy',
      center: xy([199, 0]),
      width: 20,
      length: 30,
      height: 4,
      bearing: 0,
    }).valid,
    false,
  );
});
test('connection compares actual network distance and refuses a mapped building barrier', () => {
  let s = state([
      road([
        [-40, 0],
        [-40, 40],
        [40, 40],
        [40, 0],
      ]),
    ]),
    p = { kind: 'connection', points: [xy([-40, 0]), xy([40, 0])] };
  let r = evaluateProposal(s, p);
  assert.ok(r.valid);
  assert.equal(r.metrics[0][1], 160);
  assert.equal(r.metrics[1][1], 80);
  let block = measure(
    {
      id: 'b',
      type: 'Feature',
      properties: { kind: 'building', height: '9' },
      geometry: { type: 'Polygon', coordinates: [rectangle(origin, 10, 10, 0, origin)] },
    },
    origin,
  );
  assert.equal(
    evaluateProposal({ ...s, data: { features: [...s.data.features, block] } }, p).valid,
    false,
  );
});
test('street budget, editing and generated map polygons use explicit geometry', () => {
  let elements = streetTemplate(),
    before = streetStats(elements, 24);
  assert.ok(before.fits);
  elements[0].width += 2;
  assert.equal(streetStats(elements, 24).fits, false);
  let s = state([]),
    features = streetGeometry(s, elements, 40);
  assert.ok(features.length);
  assert.ok(features.every((f) => f.geometry.coordinates[0].every((p) => contains(p, s.boundary))));
  let svg = streetSVG(elements);
  assert.match(svg.svg, /m total street width/);
  assert.doesNotMatch(svg.svg, /<image/);
});
test('relationship calculation handles ties and insufficient evidence; question wording selects supported tasks', () => {
  assert.equal(spearman([[1, 2]]), null);
  assert.equal(spearman(Array.from({ length: 8 }, (_, i) => [i, i * 2])), 1);
  assert.equal(spearman(Array.from({ length: 8 }, () => [1, 2])), null);
  assert.equal(classifyQuestion('remove this building'), 'removal');
  assert.equal(classifyQuestion('give people shade'), 'shade');
  assert.equal(classifyQuestion('make walking more direct'), 'access');
});
test('shade acceleration preserves exact ray results and unsupported heights cannot generate a comparison', () => {
  let f = measure(
      {
        id: 'b',
        type: 'Feature',
        properties: { kind: 'building', height: '20' },
        geometry: { type: 'Polygon', coordinates: [rectangle(origin, 15, 20, 0, origin)] },
      },
      origin,
    ),
    bs = occluders([f], true),
    plain = bs.map(({ bounds, ...b }) => b);
  for (let angle of [0, 45, 135, 225, 315]) {
    let s = {
      altitude: 30,
      vector: [Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)],
    };
    for (let x = -40; x <= 40; x += 8)
      for (let y = -40; y <= 40; y += 8)
        assert.equal(shadeAt([x, y], s, bs), shadeAt([x, y], s, plain));
  }
  assert.equal(
    propose(
      state([
        road([
          [-40, 0],
          [40, 0],
        ]),
      ]),
      { intent: 'shade' },
    ).options.length,
    0,
  );
});
