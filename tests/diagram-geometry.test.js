import test from 'node:test';
import assert from 'node:assert/strict';
import { diagramGeometry } from '../web/diagram-geometry.js';
import { unproject } from '../web/geometry.js';
test('axonometric geometry has real vertical walls, retained courtyard roofs and fitted tall buildings', () => {
  const origin = [55, 25],
    ring = (xs) => xs.map((p) => unproject(p, origin)),
    boundary = ring([
      [-500, -500],
      [500, -500],
      [500, 500],
      [-500, 500],
      [-500, -500],
    ]),
    feature = {
      properties: { kind: 'building', displayHeight: 828 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          ring([
            [-20, -20],
            [20, -20],
            [20, 20],
            [-20, 20],
            [-20, -20],
          ]),
          ring([
            [-5, -5],
            [-5, 5],
            [5, 5],
            [5, -5],
            [-5, -5],
          ]),
        ],
      },
    },
    layer = {
      group: 'building',
      key: 'building',
      color: '#cccccc',
      stroke: '#888888',
      width: 1,
      opacity: 100,
    };
  const result = diagramGeometry({
    data: { features: [feature] },
    boundary,
    study: { center: origin },
    layers: [layer],
    colour: () => layer.color,
    projection: 'isometric',
    context: false,
  });
  assert.equal((result.markup.match(/<polygon/g) || []).length, 8);
  assert.match(result.markup, /fill-rule="evenodd"/);
  assert.doesNotMatch(result.markup, /NaN|Infinity/);
  for (const numbers of [...result.markup.matchAll(/points="([^"]+)"/g)].map((m) => m[1]))
    for (const p of numbers.split(' ')) {
      let [x, y] = p.split(',').map(Number);
      assert.ok(x >= 25 && x <= 575);
      assert.ok(y >= 75 && y <= 590);
    }
  const plan = diagramGeometry({
    data: { features: [feature] },
    boundary,
    study: { center: origin },
    layers: [layer],
    colour: () => layer.color,
    projection: 'plan',
  });
  assert.equal((plan.markup.match(/<polygon/g) || []).length, 0);
});
