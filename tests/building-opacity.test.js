import test from 'node:test';
import assert from 'node:assert/strict';
import { enforceScientificStyles } from '../web/academic-workspace-ui.js';
import { captureDrawing } from '../web/map-export-drawing.js';
import { diagramGeometry } from '../web/diagram-geometry.js';
const boundary = [
    [0, 0],
    [0.001, 0],
    [0.001, 0.001],
    [0, 0.001],
    [0, 0],
  ],
  feature = {
    type: 'Feature',
    id: 'proxy',
    geometry: { type: 'Polygon', coordinates: [boundary] },
    properties: {
      kind: 'building',
      building: 'yes',
      heightProxy: true,
      displayHeight: null,
      visualHeight: 12,
    },
  },
  layer = {
    id: 'building-building',
    group: 'building',
    key: 'building',
    name: 'Building',
    visible: true,
    color: '#cccccc',
    stroke: '#888888',
    opacity: 15,
    width: 1,
    pattern: 'solid',
  };
test('every mapped layer stays solid when saved styles request transparency', () => {
  const leaves = [
    { ...layer },
    { ...layer, group: 'building-info', key: 'use', opacity: 25 },
    { ...layer, group: 'water', opacity: 35 },
  ];
  enforceScientificStyles([{ leaves }]);
  assert.deepEqual(
    leaves.map((l) => l.opacity),
    [100, 100, 100],
  );
});
test('plan capture and axonometric export ignore building transparency without changing analytical height', () => {
  const data = { features: [feature] },
    before = structuredClone(data),
    study = { center: [0.0005, 0.0005] },
    scene = { data, boundary, study, layers: [layer], groups: [], theme: 'light' };
  const capture = captureDrawing(scene, (p) => ({ x: p[0] * 100000, y: p[1] * 100000 }), {
    width: 100,
    height: 100,
  });
  assert.match(capture.svg, /opacity="1"/);
  assert.doesNotMatch(capture.svg, /opacity="0\.15"/);
  const axon = diagramGeometry({
    data,
    boundary,
    study,
    layers: [layer],
    colour: () => layer.color,
    projection: 'isometric',
    context: false,
  });
  assert.match(axon.markup, /fill-opacity="1"/);
  assert.doesNotMatch(axon.markup, /opacity="0\.15"/);
  assert.deepEqual(data, before);
});
