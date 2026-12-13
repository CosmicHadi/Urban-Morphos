import test from 'node:test';
import assert from 'node:assert/strict';
import { basemapColours as B, basemapPaint, basemapFeatureColour } from '../web/basemap-palette.js';
import { defaultLayerGroups } from '../web/map-layers.js';
import { landCoverCategoryColours } from '../web/site-insights.js';
import { statisticMapFeatures } from '../web/statistics-map.js';
test('basemaps retain source paint expressions instead of recolouring all land as park', () => {
  const colour = ['match', ['get', 'class'], 'park', 'rgb(230, 233, 229)', 'rgb(234, 234, 230)'];
  const original = { type: 'fill', paint: { 'fill-color': colour, 'fill-opacity': 0.4 } };
  assert.deepEqual(basemapPaint(original)['fill-color'], colour);
  assert.equal(basemapPaint(original)['fill-opacity'], 1);
  assert.equal(original.paint['fill-opacity'], 0.4);
  assert.equal(basemapFeatureColour({ landuse: 'residential' }), B.residential);
  assert.equal(basemapFeatureColour({ landuse: 'commercial' }), B.ground);
  assert.equal(basemapFeatureColour({ natural: 'sand' }), B.ground);
  assert.equal(basemapFeatureColour({ leisure: 'park' }), B.park);
  assert.notEqual(B.ground, B.park);
  const groups = defaultLayerGroups();
  assert.equal(groups.flatMap((g) => g.leaves).find((l) => l.id === 'water-sea').color, B.water);
  assert.ok(groups.find((g) => g.id === 'text').leaves.every((l) => !l.visible));
});
test('footprint statistics map black polygons and preserve analytical category colours', () => {
  const f = {
    id: 'b',
    properties: { kind: 'building', displayHeight: 10 },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
    },
  };
  const out = statisticMapFeatures(
    { groups: [], data: { features: [f] } },
    { name: 'Building footprints', rows: [{ label: 'Building footprints', color: '#000000' }] },
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].properties.statColor, '#000000');
  assert.equal(out[0].properties.statLabel, 'Building footprints');
  assert.equal(
    new Set(['sand', 'park', 'recreation'].map((k) => landCoverCategoryColours[k])).size,
    3,
  );
});
