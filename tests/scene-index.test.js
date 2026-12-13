import test from 'node:test';
import assert from 'node:assert/strict';
import { indexScene } from '../web/scene-index.js';
import { contextUnderlay } from '../web/map-academic-overlays.js';
import { unproject } from '../web/geometry.js';
const study = { id: 'dubai', center: [55.3, 25.2] },
  coords = (points) => points.map((p) => unproject(p, study.center)),
  boundary = coords([
    [-100, -100],
    [100, -100],
    [100, 100],
    [-100, 100],
    [-100, -100],
  ]),
  building = {
    type: 'Feature',
    id: 'b',
    properties: { kind: 'building', height: 10 },
    geometry: {
      type: 'Polygon',
      coordinates: [
        coords([
          [80, 0],
          [120, 0],
          [120, 20],
          [80, 20],
          [80, 0],
        ]),
      ],
    },
  },
  road = {
    type: 'Feature',
    id: 'r',
    properties: { kind: 'road', highway: 'residential' },
    geometry: {
      type: 'LineString',
      coordinates: coords([
        [-150, 0],
        [0, 0],
        [150, 0],
      ]),
    },
  },
  data = { features: [building, road] };
test('source index and directed twins preserve mapped topology and typed geometry', () => {
  const r = indexScene({ data, study });
  assert.equal(r.counts.streetEdges, 2);
  assert.equal(r.halfEdges.length, 8);
  assert.deepEqual([...r.halfEdges.slice(0, 4)], [0, 1, 1, 0]);
  assert.equal(r.audit.reported, 1);
  assert.equal(globalThis.Flatbush.from(r.spatialIndex).numItems, 2);
});
test('context geometry contains only outside fragments and excludes distant geometry', () => {
  const outside = {
    ...building,
    id: 'far',
    geometry: {
      type: 'Polygon',
      coordinates: [
        coords([
          [700, 0],
          [720, 0],
          [720, 20],
          [700, 20],
          [700, 0],
        ]),
      ],
    },
  };
  const r = contextUnderlay([building, road, outside], boundary, study.center);
  assert.ok(r.length);
  assert.equal(r.filter((f) => f.id === 'far').length, 0);
  const bp = r.find((f) => f.id === 'b');
  assert.ok(bp);
  assert.equal(bp.geometry.type, 'MultiPolygon');
});
