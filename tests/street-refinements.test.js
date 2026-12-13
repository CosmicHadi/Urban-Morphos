import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sectionShadowVolume,
  sectionShadowLayers,
  sectionBackgroundBuildings,
} from '../web/section-shadow-volume.js';
import { multiArea } from '../web/shade-engine.js';
import { sectionWindLegend } from '../web/section-sim-workspace.js';
import { streetAnalysisDrawing } from '../web/section-sim-drawing.js';
import { streetStudyShell } from '../web/section-survey-layout.js';
const box = (a, b, c, d) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
  [a, b],
];
const section = {
  localStart: [0, 0],
  localEnd: [100, 0],
  axis: [1, 0],
  tangent: [0, 1],
  cutNumber: 1,
  profile: {
    coordinateUnit: 'm',
    length: 100,
    buildings: [{ id: 'cut', lo: 40, hi: 50, height: 20, levels: 4 }],
  },
};
const buildings = [
  { id: 'cut', height: 20, rings: [box(40, -10, 50, 10)] },
  { id: 'behind', height: 30, levels: 6, rings: [box(70, 5, 80, 15)] },
  { id: 'far', height: 20, rings: [box(0, 90, 10, 100)] },
];
test('shadow source colours partition the original calculated occlusion without changing its area', () => {
  const sun = { altitude: 45, vector: [Math.SQRT1_2, Math.SQRT1_2] };
  const layers = sectionShadowLayers(section, sun, buildings),
    original = sectionShadowVolume(section, sun, buildings);
  assert.ok(layers.cut.length);
  assert.ok(layers.surrounding.length);
  assert.ok(Math.abs(multiArea(layers.all) - multiArea(original)) < 0.001);
  assert.ok(
    Math.abs(multiArea(layers.cut) + multiArea(layers.surrounding) - multiArea(original)) < 0.02,
  );
  const frame = { sun, shadowVolume: layers.all, shadowVolumes: layers, wind: { cells: [] } };
  const svg = streetAnalysisDrawing(section, frame, { kind: 'shade', live: true }).svg;
  assert.match(svg, /data-shadow-source="cut"/);
  assert.match(svg, /data-shadow-source="surrounding"/);
  assert.match(svg, /#666b73/);
  assert.match(svg, /#dce1dc/);
});
test('background buildings are actual nearby prisms behind the cut, drawn only as outlines', () => {
  const background = sectionBackgroundBuildings(section, buildings);
  assert.deepEqual(
    background.map((b) => b.id),
    ['behind'],
  );
  assert.equal(background[0].lo, 70);
  assert.equal(background[0].height, 30);
  const s = { ...section, backgroundBuildings: background };
  const a = streetAnalysisDrawing(
    s,
    { wind: { cells: [] } },
    { kind: 'shade', live: true, physicalHeightExtent: 40 },
  );
  const b = streetAnalysisDrawing(
    s,
    { wind: { cells: [] } },
    { kind: 'wind', live: true, physicalHeightExtent: 40 },
  );
  assert.match(a.svg, /data-section-background-building="behind" fill="none"/);
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  assert.deepEqual(a.plot.world, b.plot.world);
  assert.deepEqual(a.plot.origin, b.plot.origin);
  assert.doesNotMatch(b.svg, /feGaussianBlur|#fff9df/);
});
test('compact direction legend follows wind-rose FROM convention and signed cut direction', () => {
  assert.equal(
    sectionWindLegend({ referenceDirection: 270, referenceSpeed: 3, crossSpeed: 3 }, 1),
    'Wind from W · 270° — A → B',
  );
  assert.equal(
    sectionWindLegend({ referenceDirection: 90, referenceSpeed: 3, crossSpeed: -3 }, 2),
    'Wind from E · 90° — D → C',
  );
  assert.match(
    sectionWindLegend({ referenceDirection: 359, referenceSpeed: 3, crossSpeed: 0 }),
    /Wind from N · 359° — along street/,
  );
  assert.equal(sectionWindLegend({ referenceDirection: null }), 'Wind direction unavailable');
});
test('street shell has compact paired keys and no airflow pause control', () => {
  const html = streetStudyShell({ city: 'Doha', metrics: [], sections: [] });
  assert.doesNotMatch(html, /data-street-flow|Pause airflow|Play airflow/);
  assert.match(html, /data-wind-direction/);
  assert.match(html, /Cut buildings/);
  assert.match(html, /Surrounding buildings/);
});

test('finite edge footprints do not become artificial walls across the upstream buffer', async () => {
  const { sectionWindDomain } = await import('../web/section-sim-wind.js');
  const d = sectionWindDomain({
    profile: { length: 100, buildings: [{ lo: 0, hi: 10, height: 20 }] },
  });
  const z = 3,
    x = 1,
    px = d.x0 + (x - 0.5) * d.h;
  assert.ok(px < 0);
  assert.equal(d.solid[z * d.nx + x], 0);
  const bx = Math.round((5 - d.x0) / d.h + 0.5);
  assert.equal(d.solid[z * d.nx + bx], 1);
});
