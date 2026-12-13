import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionShadowVolume } from '../web/section-shadow-volume.js';
import { inMulti, multiArea } from '../web/shade-engine.js';
import { streetAnalysisDrawing } from '../web/section-sim-drawing.js';
const rectangle = (a, b, c, d) => [
    [a, b],
    [c, b],
    [c, d],
    [a, d],
    [a, b],
  ],
  building = { height: 20, baseHeight: 0, rings: [rectangle(40, -10, 50, 10)] },
  section = {
    localStart: [0, 0],
    localEnd: [100, 0],
    axis: [1, 0],
    tangent: [0, 1],
    profile: {
      length: 100,
      coordinateUnit: 'm',
      buildings: [{ id: 'b', lo: 40, hi: 50, height: 20 }],
    },
  };
test('solar section volume is the geometric grey wedge, not a highlighted ground edge', () => {
  const solar = { altitude: 45, vector: [1, 0] },
    shape = sectionShadowVolume(section, solar, [building]);
  assert.ok(Math.abs(multiArea(shape) - 200) < 0.01);
  assert.ok(inMulti([30, 5], shape));
  assert.ok(!inMulti([30, 15], shape));
  assert.ok(!inMulti([45, 5], shape));
  assert.ok(!inMulti([60, 5], shape));
  const other = sectionShadowVolume(section, { altitude: 45, vector: [-1, 0] }, [building]);
  assert.ok(inMulti([60, 5], other));
  assert.ok(!inMulti([30, 5], other));
  const d = streetAnalysisDrawing(
    section,
    {
      sun: solar,
      shadowVolume: shape,
      shadeIntervals: [{ lo: 20, hi: 40 }],
      shadedFraction: 0.2,
      wind: { cells: [] },
    },
    { kind: 'shade', fullHeight: true },
  );
  assert.match(d.svg, /data-section-shadow-volume="true"/);
  assert.match(d.svg, /#666b73/);
  assert.match(d.svg, /data-section-ground-shade/);
  assert.doesNotMatch(d.svg, /NaN|Infinity/);
});
test('parallel-to-street sun uses finite footprint depth; it does not invent a cross-canyon wedge', () => {
  assert.equal(
    sectionShadowVolume(section, { altitude: 45, vector: [0, 1] }, [building]).length,
    0,
  );
  const offPlane = { ...building, rings: [rectangle(40, 5, 50, 15)] },
    noCutBuildings = { ...section, profile: { ...section.profile, buildings: [] } },
    shape = sectionShadowVolume(noCutBuildings, { altitude: 45, vector: [0, 1] }, [offPlane]);
  assert.ok(inMulti([45, 10], shape));
  assert.ok(!inMulti([45, 18], shape));
  assert.ok(!inMulti([30, 5], shape));
});
test('night and missing-height inputs produce no invented solar volume', () => {
  assert.deepEqual(sectionShadowVolume(section, { altitude: -2, vector: [1, 0] }, [building]), []);
  assert.deepEqual(
    sectionShadowVolume(section, { altitude: 45, vector: [1, 0] }, [{ ...building, height: 0 }]),
    [],
  );
});
