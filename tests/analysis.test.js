import test from 'node:test';
import assert from 'node:assert/strict';
import { area, project, parseMetres } from '../web/geometry.js';
import { search, walkable } from '../web/network.js';
import { sun, shadeAt } from '../web/solar.js';
import { kmeans } from '../web/ml.js';
import { convert, areas } from '../web/data.js';
import { readFileSync } from 'node:fs';
test('metre-area and tagged height parsing preserve missingness', () => {
  assert.equal(
    area([
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
      [0, 0],
    ]),
    200,
  );
  assert.equal(parseMetres(undefined), null);
  assert.equal(parseMetres('50 unknown-unit'), null);
  assert.equal(parseMetres('50 m'), 50);
  assert.ok(Math.abs(project([55.334, 25.222], [55.333, 25.222])[0] - 100.59) < 1);
});
function network() {
  let nodes = new Map(['a', 'b', 'c'].map((id) => [id, { edges: [] }])),
    edges = [];
  for (let [a, b, length, exposure] of [
    ['a', 'b', 10, 1],
    ['a', 'c', 8, 0],
    ['c', 'b', 8, 0],
  ]) {
    let e = { a, b, length, exposure, shade: 1 - exposure };
    edges.push(e);
    nodes.get(a).edges.push({ to: b, e });
    nodes.get(b).edges.push({ to: a, e });
  }
  return { nodes, edges };
}
test('Dijkstra changes route under exposure penalty and handles disconnection', () => {
  let g = network();
  assert.equal(search(g, 'a', 'b', 0).length, 10);
  assert.equal(search(g, 'a', 'b', 2).length, 16);
  assert.equal(search(g, 'a', 'z', 0), null);
  assert.equal(search(g, 'a', 'a', 0).length, 0);
});
test('pedestrian restrictions respect explicit foot override', () => {
  assert.equal(walkable({ highway: 'motorway' }), false);
  assert.equal(walkable({ highway: 'residential', foot: 'no' }), false);
  assert.equal(walkable({ highway: 'service', access: 'no', foot: 'yes' }), true);
});
test('shade ray and night are distinct', () => {
  let b = [
    {
      height: 10,
      ring: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    },
  ];
  assert.equal(shadeAt([-5, 5], { altitude: 45, vector: [1, 0] }, b), true);
  assert.equal(shadeAt([-15, 5], { altitude: 45, vector: [1, 0] }, b), false);
  assert.equal(shadeAt([-5, 5], { altitude: -5, vector: [1, 0] }, b), false);
  let s = sun('2026-07-21', 12, areas[0]);
  assert.ok(s.altitude > 65 && s.altitude < 90);
});
test('real Al Jaddaf geometry supports deterministic clustering', () => {
  let d = convert(
    JSON.parse(readFileSync(new URL('../web/al-jaddaf-osm.json', import.meta.url))),
    areas[0],
  );
  assert.ok(d.features.filter((f) => f.properties.kind === 'building').length > 100);
  let a = kmeans(d.features, 3),
    b = kmeans(d.features, 3);
  assert.deepEqual(a.labels, b.labels);
  assert.equal(
    a.counts.reduce((x, y) => x + y, 0),
    a.ids.length,
  );
  console.log(
    'Real sample:',
    d.features.length,
    'features;',
    a.ids.length,
    'building observations',
  );
});
