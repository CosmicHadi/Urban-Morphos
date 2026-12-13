import test from 'node:test';
import assert from 'node:assert/strict';
import { streetReview, streetViewURL, streetscapeSVG } from '../web/section-streetscape.js';
import { streetSectionDrawing } from '../web/section-sim-drawing.js';
const s = {
  id: 'test',
  roadId: 'way/201595412',
  center: [55.33589135306803, 25.228489837250745],
  typology: 'residential',
  axis: [1, 0],
  tangent: [0, 1],
  centerDistance: 25,
  profile: {
    coordinateUnit: 'm',
    length: 50,
    buildings: [
      { id: 'a', lo: 0, hi: 10, height: 12 },
      { id: 'b', lo: 40, hi: 50, height: 15 },
    ],
  },
};
test('imagery reviews are location-bound, not generic decoration on arbitrary streets', () => {
  assert.ok(streetReview(s));
  assert.equal(streetReview({ ...s, center: [55.4, 25.2] }), null);
  assert.equal(streetReview({ ...s, roadId: 'other' }), null);
  assert.match(streetViewURL(s), /viewpoint=25\.228/);
  const xy = (x, z) => [x, 100 - z],
    world = { xMax: 50 };
  assert.match(streetscapeSVG(s, xy, world), /data-street-object="tree"/);
  assert.doesNotMatch(
    streetscapeSVG({ ...s, roadId: 'unknown' }, xy, world),
    /data-street-object="tree"/,
  );
});
test('shade and wind views keep their linked plan and explain schematic detail', () => {
  for (const view of ['shade', 'wind']) {
    const d = streetSectionDrawing(
      s,
      { date: '2026-06-21', sun: { altitude: 40 }, wind: { cells: [] }, shadeIntervals: [] },
      { view },
    );
    assert.ok(d.plots.plan);
    assert.match(d.svg, /Street View reviewed/);
    assert.match(d.svg, /interior symbols \/ person schematic/);
    assert.match(d.svg, /data-section-view-direction/);
    assert.doesNotMatch(d.svg, /NaN|Infinity/);
  }
});
