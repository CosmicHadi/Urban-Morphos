import test from 'node:test';
import assert from 'node:assert/strict';
import { diagramGeometry } from '../web/diagram-geometry.js';
import { stackProjection } from '../web/map-stack-workspace.js';
import { unproject } from '../web/geometry.js';
test('exploded building walls stay vertical with physical height under every ground rotation', () => {
  const origin = [55, 25],
    geo = (p) => unproject(p, origin),
    feature = {
      properties: { kind: 'building', displayHeight: 20, heightProxy: false },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [10, 10],
            [20, 10],
            [20, 20],
            [10, 20],
            [10, 10],
          ].map(geo),
        ],
      },
    },
    boundary = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
      [-100, -100],
    ].map(geo),
    layer = { group: 'building', key: 'building', color: '#cccccc', width: 1, opacity: 100 };
  for (const rotation of [0, 15, 45, 90, 180, 270]) {
    const p = stackProjection(rotation, 35),
      d = diagramGeometry({
        data: { features: [feature] },
        boundary,
        study: { center: origin },
        layers: [layer],
        colour: () => layer.color,
        projection: 'stack',
        context: false,
        stackCamera: p,
        elevation: 35,
      }),
      wall = d.markup
        .match(/<polygon points="([^"]+)"/)[1]
        .split(' ')
        .map((t) => t.split(',').map(Number)),
      delta = [wall[3][0] - wall[0][0], wall[3][1] - wall[0][1]],
      dx = p.a * delta[0] + p.c * delta[1],
      dy = p.b * delta[0] + p.d * delta[1];
    assert.ok(Math.abs(dx) < 0.002);
    assert.ok(Math.abs(dy + 20 * 2.4 * Math.cos((35 * Math.PI) / 180)) < 0.002);
    assert.doesNotMatch(d.markup, /NaN|Infinity/);
  }
});
