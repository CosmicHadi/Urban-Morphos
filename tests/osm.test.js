import test from 'node:test';
import assert from 'node:assert/strict';
import { convert, fromGeoJSON } from '../web/osm.js';
import { assignHeights } from '../web/heights.js';
import { createPlate, siteOverview } from '../web/plates.js';
import { square, restrictClipped } from '../web/boundary.js';
const study = { id: 'dubai', center: [55.3, 25.2], bbox: [25.19, 55.29, 25.21, 55.31] },
  ring = [
    [55.3, 25.2],
    [55.301, 25.2],
    [55.301, 25.201],
    [55.3, 25.201],
    [55.3, 25.2],
  ],
  geom = ring.map((p) => ({ lon: p[0], lat: p[1] }));
test('footprint coverage survives a failed sweep without counting overlapping parts twice', () => {
  const hole = ring.map(([x, y]) => [55.3005 + (x - 55.3005) * 0.3, 25.2005 + (y - 25.2005) * 0.3]);
  const data = fromGeoJSON(
    {
      type: 'FeatureCollection',
      features: [1, 2].map((id) => ({
        id,
        properties: { kind: 'building' },
        geometry: { type: 'Polygon', coordinates: [ring, hole] },
      })),
    },
    study,
  );
  const state = { study, data, boundary: square(study.center, 1000), revision: 1 };
  const expected = siteOverview(state);
  const original = globalThis.polygonClipping.union;
  let calls = 0;
  globalThis.polygonClipping.union = () => {
    calls++;
    throw Error('coincident edges');
  };
  try {
    state.revision++;
    const actual = siteOverview(state);
    assert.ok(actual.coverage > 0);
    assert.ok(Math.abs(actual.footprintArea - expected.footprintArea) < 0.2);
    assert.equal(siteOverview(state), actual);
    assert.equal(calls, 1);
    state.revision++;
    siteOverview(state);
    assert.equal(calls, 2);
  } finally {
    globalThis.polygonClipping.union = original;
  }
});
test('building parts imported; assembled relation retains inner courtyard', () => {
  let raw = {
    elements: [
      { type: 'way', id: 1, geometry: geom, tags: {} },
      {
        type: 'way',
        id: 2,
        geometry: [
          [55.3002, 25.2002],
          [55.3008, 25.2002],
          [55.3008, 25.2008],
          [55.3002, 25.2008],
          [55.3002, 25.2002],
        ].map((p) => ({ lon: p[0], lat: p[1] })),
        tags: {},
      },
      {
        type: 'relation',
        id: 3,
        tags: { type: 'multipolygon', building: 'yes' },
        members: [
          { type: 'way', ref: 1, role: 'outer' },
          { type: 'way', ref: 2, role: 'inner' },
        ],
      },
      { type: 'way', id: 4, geometry: geom, tags: { 'building:part': 'yes', height: '828' } },
    ],
  };
  let d = convert(raw, study);
  assert.equal(d.features.length, 2);
  assert.equal(d.features[0].geometry.coordinates.length, 2);
  assignHeights(d.features);
  assert.equal(d.features[1].properties.displayHeight, 828);
  assert.equal(d.features[1].properties.buildingPart, true);
});
test('overlapping parts do not inflate site footprint coverage', () => {
  let d = fromGeoJSON(
    {
      type: 'FeatureCollection',
      features: [1, 2].map((i) => ({
        id: 'b' + i,
        properties: { kind: 'building' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      })),
    },
    study,
  );
  let boundary = square(study.center, 1000);
  d = restrictClipped(d, boundary, study.center);
  assignHeights(d.features);
  let state = { study, boundary, data: d, date: '2026-07-21' };
  let summary = siteOverview(state);
  assert.ok(Math.abs(summary.footprintArea - d.features[0].properties.metrics.area.value) < 1);
  let p = createPlate('height', state);
  assert.ok(p.legend.some((x) => x.label === 'Unsupported height'));
  assert.equal(p.status, 'Inferred');
  assert.equal(createPlate('zoning', state).status, 'No Data');
});
