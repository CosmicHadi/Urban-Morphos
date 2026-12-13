import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBasemapColours,
  basemapPaint,
  basemapFeatureColour,
  referenceRoadPaint,
} from '../web/basemap-palette.js';

test('day and night cartography keep water, land, opaque buildings and road edges distinct', () => {
  for (const mode of ['light', 'dark']) {
    const c = getBasemapColours(mode);
    assert.notEqual(c.ground, c.water);
    assert.notEqual(c.ground, c.building3d);
    assert.notEqual(c.road, c.roadEdge);
    assert.equal(basemapFeatureColour({ kind: 'water' }, mode), c.water);
    assert.equal(referenceRoadPaint(true, mode)['line-color'], c.roadEdge);
    const input = {
      type: 'fill',
      'source-layer': 'water',
      paint: { 'fill-color': '#fff', 'fill-opacity': 0.3 },
    };
    const paint = basemapPaint(input, mode);
    assert.equal(paint['fill-color'], c.water);
    assert.equal(paint['fill-opacity'], 1);
    assert.equal(input.paint['fill-opacity'], 0.3);
  }
  assert.equal(getBasemapColours('dark').outside, '#15181c');
});
