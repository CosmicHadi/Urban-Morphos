import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultLayerGroups, matchesLayer } from '../web/map-layers.js';
import { layerLegend, layerColour } from '../web/map-output.js';
import { diagramGeometry } from '../web/diagram-geometry.js';
test('road hierarchy classifies major and pedestrian roads with explicit legends', () => {
  const l = defaultLayerGroups()
      .flatMap((g) => g.leaves)
      .find((l) => l.id === 'traffic-hierarchy'),
    features = ['motorway', 'primary', 'tertiary', 'residential', 'footway', 'cycleway'].map(
      (highway) => ({
        properties: { kind: 'road', highway },
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [0.001, 0],
          ],
        },
      }),
    );
  assert(features.every((f) => matchesLayer(l, f)));
  assert.equal(layerLegend(l, features).length, 6);
  assert.equal(new Set(features.map((f) => layerColour(l, f, features))).size, 6);
});
test('aligned stack geometry raises display massing while preserving source heights', () => {
  const f = {
      id: 'missing',
      properties: {
        kind: 'building',
        building: 'yes',
        heightProxy: true,
        displayHeight: null,
        visualHeight: 9,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [0.001, 0],
            [0.001, 0.001],
            [0, 0.001],
            [0, 0],
          ],
        ],
      },
    },
    boundary = [
      [-0.001, -0.001],
      [0.002, -0.001],
      [0.002, 0.002],
      [-0.001, 0.002],
      [-0.001, -0.001],
    ],
    layers = defaultLayerGroups()
      .find((g) => g.id === 'building')
      .leaves.filter((l) => l.key === 'building'),
    args = {
      data: { features: [f] },
      boundary,
      study: { center: [0, 0] },
      layers,
      colour: () => '#bbbbbb',
      context: false,
    };
  const plan = diagramGeometry({ ...args, projection: 'plan' }),
    stack = diagramGeometry({ ...args, projection: 'stack' });
  assert(!plan.markup.includes('<polygon'));
  assert(stack.markup.includes('<polygon'));
  assert.equal(f.properties.displayHeight, null);
  assert.equal(f.properties.heightProxy, true);
});
