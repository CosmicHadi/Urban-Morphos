import test from 'node:test';
import assert from 'node:assert/strict';
import { streetAnalysisDrawing } from '../web/section-sim-drawing.js';
import { selectedSiteSectionPlan } from '../web/section-site-plan.js';
import { unproject } from '../web/geometry.js';
test('section figure and plan preserve location/time and geometry attribution', () => {
  const center = [55.3, 25.2],
    p = (x, y) => unproject([x, y], center),
    boundary = [p(-80, -80), p(80, -80), p(80, 80), p(-80, 80), p(-80, -80)],
    section = {
      name: 'Test street',
      cutNumber: 2,
      profile: { length: 80, coordinateUnit: 'm', buildings: [{ lo: 0, hi: 15, height: 12 }] },
    },
    frame = {
      date: '2025-12-21',
      label: '12:00',
      timestamp: 1,
      sun: { altitude: 45 },
      shadeIntervals: [{ lo: 15, hi: 25 }],
      wind: { cells: [] },
    };
  const d = streetAnalysisDrawing(section, frame, { source: 'OpenStreetMap / Overpass' });
  assert.match(d.svg, /2025-12-21 12:00 local/);
  assert.match(d.svg, /OpenStreetMap contributors/);
  assert.equal(d.height, 660);
  assert.match(d.svg, /height="660" viewBox="0 0 1200 660"/);
  const plan = selectedSiteSectionPlan({
    study: { name: 'Dubai', center },
    boundary,
    features: [],
    metadata: { source: 'OpenStreetMap' },
  });
  assert.match(plan, /OpenStreetMap contributors/);
  assert.doesNotMatch(plan, /NaN|Infinity/);
});
