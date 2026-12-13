import test from 'node:test';
import assert from 'node:assert/strict';
import { drawBoundary, solarAt, validateProject } from '../web/map-model.js';
import { defaultLayerGroups, matchesLayer, applyPalette, palettes } from '../web/map-layers.js';
import { unproject, area, measure } from '../web/geometry.js';
import { buildingsOBJ, cuttingSVG } from '../web/map-output.js';
import { buildingMeshes, stlMeshes, binarySTL, meshDXF } from '../web/model-formats.js';
import { captureDrawing, drawingDXF } from '../web/map-export-drawing.js';
import { square } from '../web/boundary.js';
import { assignHeights } from '../web/heights.js';
const origin = [55.3335, 25.2215],
  xy = (p) => unproject(p, origin);
function courtyard() {
  return measure(
    {
      type: 'Feature',
      id: 'building/courtyard',
      properties: { kind: 'building', height: '12' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ],
          [
            [-5, -5],
            [-5, 5],
            [5, 5],
            [5, -5],
            [-5, -5],
          ],
        ].map((r) => r.map(xy)),
      },
    },
    origin,
  );
}
test('circle, rectangle and polygon tools create closed boundaries and reject crossing polygons', () => {
  const circle = drawBoundary('circle', origin, xy([150, 0]));
  assert.equal(circle.ring.length, 97);
  assert.ok(Math.abs(circle.radius - 150) < 0.001);
  const rect = drawBoundary('rectangle', xy([-100, -50]), xy([100, 50]));
  assert.equal(rect.ring.length, 5);
  assert.ok(
    Math.abs(area(rect.ring.map((p) => [(p[0] - origin[0]) * 10000, (p[1] - origin[1]) * 10000]))) >
      0,
  );
  assert.throws(
    () => drawBoundary('polygon', null, null, [xy([-1, -1]), xy([1, 1]), xy([-1, 1]), xy([1, -1])]),
    /without crossing/,
  );
  assert.equal(
    drawBoundary('polygon', null, null, [xy([0, 0]), xy([20, 0]), xy([10, 20])]).ring.length,
    4,
  );
});
test('solar-time noon follows the same solar geometry independently of civil UTC offset', () => {
  const a = solarAt('2026-06-21', 12, { center: origin, tz: 4 }),
    b = solarAt('2026-06-21', 12, { center: origin, tz: 0 });
  assert.ok(Math.abs(a.altitude - b.altitude) < 0.1);
  assert.ok(a.altitude > 85);
  assert.ok(solarAt('2026-06-21', 0, { center: origin, tz: 4 }).altitude < 0);
});
test('layer groups support source-tag filtering and palette editing without changing source geometry', () => {
  const groups = defaultLayerGroups(),
    flat = groups.flatMap((g) => g.leaves);
  assert.equal(groups.length, 15);
  assert.ok(flat.length > 120);
  const f = {
    properties: { kind: 'road', highway: 'cycleway' },
    geometry: { type: 'LineString', coordinates: [origin, xy([10, 0])] },
  };
  assert.equal(
    matchesLayer(
      flat.find((l) => l.id === 'traffic-cycleway'),
      f,
    ),
    true,
  );
  assert.equal(
    matchesLayer(
      flat.find((l) => l.id === 'traffic-road'),
      f,
    ),
    false,
  );
  applyPalette(groups, palettes[2]);
  assert.equal(flat.find((l) => l.id === 'building-building').color, palettes[2].scene[0]);
  assert.equal(f.properties.highway, 'cycleway');
});
test('building mesh triangulation keeps courtyard holes and excludes non-numeric height geometry', () => {
  const feature = courtyard();
  assignHeights([feature]);
  const data = { features: [feature] },
    meshes = buildingMeshes(data, origin);
  assert.equal(meshes.length, 1);
  const m = meshes[0];
  let roofArea = 0;
  for (const f of m.faces) {
    const ps = f.map((i) => m.vertices[i]);
    assert.ok(f.every((i) => i >= 0 && i < m.vertices.length));
    if (ps.every((p) => p[2] === 12) && ps.length === 3)
      roofArea += area([...ps.map((p) => p.slice(0, 2)), ps[0].slice(0, 2)]);
  }
  assert.ok(Math.abs(roofArea - 300) < 0.001);
  assert.equal(m.vertices.length, 16);
  const absent = {
    ...feature,
    properties: { ...feature.properties, height: undefined, 'building:levels': undefined },
  };
  assignHeights([absent]);
  assert.equal(buildingMeshes({ features: [absent] }, origin).length, 0);
});
test('STL scale/base and DXF mesh output preserve model dimensions and file structure', () => {
  const feature = courtyard();
  assignHeights([feature]);
  const data = { features: [feature] },
    meshes = stlMeshes(data, origin, square(origin, 40), { scale: 500, baseThickness: 2 });
  assert.equal(meshes.length, 2);
  assert.equal(Math.max(...meshes[0].vertices.map((p) => p[2])), 24);
  assert.equal(Math.min(...meshes[1].vertices.map((p) => p[2])), -2);
  const stl = binarySTL(meshes),
    view = new DataView(stl.buffer);
  assert.equal(stl.byteLength, 84 + view.getUint32(80, true) * 50);
  assert.ok(view.getUint32(80, true) > 0);
  const dxf = meshDXF(buildingMeshes(data, origin));
  assert.match(dxf, /3DFACE/);
  assert.match(dxf, /\$INSUNITS\r\n70\r\n6/);
  assert.ok(dxf.endsWith('0\r\nEOF\r\n'));
});
test('2D exports preserve viewport or area scope, polygon holes, layer styling and CAD units', () => {
  const feature = courtyard();
  assignHeights([feature]);
  const groups = defaultLayerGroups(),
    scene = {
      data: { features: [feature], metadata: { source: 'OSM' } },
      study: { center: origin },
      boundary: square(origin, 40),
      groups,
      layers: groups.flatMap((g) => g.leaves),
      theme: 'light',
    };
  const project = (p) => ({
    x: (p[0] - origin[0]) * 100000 + 300,
    y: (origin[1] - p[1]) * 100000 + 250,
  });
  const areaView = captureDrawing(scene, project, { width: 800, height: 600 }, 'area'),
    full = captureDrawing(scene, project, { width: 800, height: 600 }, 'view');
  assert.equal(full.width, 800);
  assert.equal(full.height, 600);
  assert.ok(areaView.width < 800);
  assert.match(areaView.svg, /fill-rule="evenodd"/);
  assert.doesNotMatch(areaView.svg, /Site diagram|Height status|Display-only/);
  const dxf = drawingDXF(scene);
  assert.match(dxf, /HATCH/);
  assert.match(dxf, /LWPOLYLINE/);
  assert.match(dxf, /91\r\n2\r\n/);
});
test('project imports reject invalid boundaries and require a compatible project format', () => {
  const good = {
    application: 'UrbanMorphos',
    version: 2,
    boundary: square(origin, 40),
    data: { type: 'FeatureCollection', features: [] },
  };
  assert.equal(validateProject(good), good);
  assert.throws(() => validateProject({ ...good, application: 'other' }), /compatible/);
  assert.throws(
    () =>
      validateProject({
        ...good,
        boundary: [
          [0, 0],
          [0, 1],
          [Infinity, 2],
          [0, 0],
        ],
      }),
    /invalid/,
  );
});

test('laser outlines retain courtyard cuts and honor physical scale', () => {
  const data = { features: [courtyard()] },
    a = cuttingSVG(data, origin, 500),
    b = cuttingSVG(data, origin, 1000);
  const width = (s) => Number(s.match(/width="([\d.]+)mm"/)[1]);
  assert.ok(Math.abs((width(a) - 10) / (width(b) - 10) - 2) < 0.00001);
  assert.equal((a.match(/<path /g) || []).length, 2);
  assert.ok(a.includes('fill="none"'));
  assert.throws(() => cuttingSVG(data, origin, 0), /scale/);
});
