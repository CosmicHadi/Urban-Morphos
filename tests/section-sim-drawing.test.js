import test from 'node:test';
import assert from 'node:assert/strict';
import {
  streetSectionDrawing,
  streetWindTraces,
  streetWindColour,
} from '../web/section-sim-drawing.js';
import { unproject } from '../web/geometry.js';
const origin = [55.33, 25.22],
  geo = (p) => unproject(p, origin),
  box = (a, b, c, d) =>
    [
      [a, b],
      [c, b],
      [c, d],
      [a, d],
      [a, b],
    ].map(geo),
  section = {
    id: 'qa:A',
    name: 'Generated QA street',
    typology: 'residential',
    center: origin,
    start: geo([-50, 0]),
    end: geo([50, 0]),
    width: 25,
    height: 25,
    hw: 1,
    orientation: 'N–S',
    source: 'Generated GIS fixture — not observations',
    profile: {
      coordinateUnit: 'm',
      length: 100,
      buildings: [
        { lo: 0, hi: 15, height: 20, levels: 4 },
        { lo: 80, hi: 100, height: 30 },
      ],
    },
    boundary: box(-125, -60, 125, 60),
    localFeatures: [
      {
        type: 'Feature',
        properties: { kind: 'building' },
        geometry: { type: 'Polygon', coordinates: [box(-50, -20, -35, 20)] },
      },
      {
        type: 'Feature',
        properties: { kind: 'road', highway: 'residential' },
        geometry: { type: 'LineString', coordinates: [geo([-125, 0]), geo([125, 0])] },
      },
    ],
  },
  cells = [];
for (let x = 2.5; x < 100; x += 5)
  for (let z = 2.5; z < 60; z += 5)
    if (!((x < 15 && z < 20) || (x > 80 && z < 30)))
      cells.push({
        x,
        z,
        vx: 2,
        vz: 0.15 * Math.sin(x / 20),
        value: Math.hypot(2, 0.15 * Math.sin(x / 20)),
      });
const frame = {
  date: '2026-06-21',
  hour: 14,
  label: '14:00',
  timestamp: '2026-06-21T10:00:00Z',
  sun: { altitude: 50, azimuth: 240 },
  shadeIntervals: [{ lo: 15, hi: 35 }],
  shadeShape: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [box(-140, -80, 0, 80)] },
      },
    ],
  },
  shadedFraction: 0.8,
  wind: {
    cells,
    unit: 'm/s (2D cross-section estimate)',
    maxSpeed: 2.01,
    referenceSpeed: 3,
    crossSpeed: 2,
    alongSpeed: Math.sqrt(5),
    status: 'modelled',
  },
};
export { section, frame };
test('street shade preserves exact metre intervals and equal horizontal/vertical scale', () => {
  const d = streetSectionDrawing(section, frame, { view: 'shade' }),
    p = d.plots.shade,
    mark = d.svg.match(/data-section-ground-shade="true" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/);
  assert.ok(mark);
  assert.ok(Math.abs(Number(mark[1]) - (p.x + 15 * p.scaleX)) < 1e-7);
  assert.ok(Math.abs(Number(mark[2]) - 20 * p.scaleX) < 1e-7);
  assert.equal(p.scaleX, p.scaleZ);
  assert.match(d.svg, /Building-shaded ground/);
  assert.doesNotMatch(d.svg, /NaN|Infinity/);
});
test('wind traces use supplied vector direction, stop at buildings and remain in air bounds', () => {
  const traces = streetWindTraces(section, frame);
  assert.ok(traces.length > 10);
  for (const t of traces)
    for (let i = 0; i < t.points.length; i++) {
      const [x, z] = t.points[i];
      assert.ok(x >= 0 && x <= 100 && z >= 0 && z <= 60);
      assert.ok(!((x < 15 && z < 20) || (x > 80 && z < 30)));
      if (i) assert.ok(x >= t.points[i - 1][0]);
    }
  const calm = streetWindTraces(section, {
    ...frame,
    wind: { cells: cells.map((c) => ({ ...c, vx: 0, vz: 0, value: 0 })) },
  });
  assert.deepEqual(calm, []);
});
test('paired diagram exposes wind animation transform, light traces, actual speed units and local GIS plan', () => {
  const d = streetSectionDrawing(section, frame, { view: 'paired', windMax: 4 });
  assert.equal(d.width, 1200);
  assert.equal(d.plots.wind.scaleX, d.plots.wind.scaleZ);
  assert.equal(d.windPlot, d.plots.wind);
  assert.ok(d.windPlot.traces.length > 0);
  assert.deepEqual(d.windPlot.range, [0, 4]);
  assert.match(d.svg, /#fff9df/);
  assert.match(d.svg, /2D cross-section screening estimate/);
  assert.match(d.svg, /Local GIS context · 250 m across/);
  assert.match(d.svg, /data-section-cut/);
  assert.match(d.svg, /2026-06-21 · 14:00/);
  assert.match(d.svg, /clip-path="url\(#section-qa-A-paired-plan-site\)"/);
  assert.doesNotMatch(d.svg, /°C|temperature.*[0-9]+|NaN|Infinity/);
});
test('source dates, unsafe names and missing heights remain explicit in every view', () => {
  for (const view of ['shade', 'wind', 'plan', 'paired']) {
    const d = streetSectionDrawing({ ...section, name: '<unsafe>', missingHeights: 2 }, frame, {
      view,
      theme: 'dark',
    });
    assert.match(d.svg, /&lt;unsafe&gt;/);
    assert.match(d.svg, /Height unavailable for 2/);
    assert.match(d.svg, /2026-06-21/);
    assert.ok(d.svg.startsWith('<svg'));
    assert.doesNotMatch(d.svg, /NaN|Infinity/);
  }
  assert.match(streetSectionDrawing({}, frame).svg, /No supported street section length/);
});
test('fraction profile compatibility is explicit and physical geometry is not silently guessed', () => {
  const fractional = {
      ...section,
      profile: {
        ...section.profile,
        coordinateUnit: 'fraction',
        buildings: section.profile.buildings.map((b) => ({ ...b, lo: b.lo / 100, hi: b.hi / 100 })),
      },
    },
    a = streetSectionDrawing(section, frame, { view: 'shade' }),
    b = streetSectionDrawing(fractional, frame, { view: 'shade' });
  assert.equal(a.svg, b.svg);
  assert.notEqual(streetWindColour(0, 3), streetWindColour(3, 3));
  assert.equal(streetWindColour(null, 3), '#afb4b8');
});
test('night, missing weather and calm/parallel flow are shown without fabricated shadows or motion', () => {
  const night = {
      ...frame,
      sun: { altitude: -5, azimuth: 90 },
      wind: { status: 'unavailable', cells: [] },
    },
    d = streetSectionDrawing(section, night, { view: 'paired' });
  assert.match(d.svg, /No daylight · shade percentage not applicable/);
  assert.match(d.svg, /No supported wind field/);
  assert.doesNotMatch(d.svg, /data-section-ground-shade|#244b75|data-section-sun-ray/);
  const calm = {
      ...frame,
      wind: { ...frame.wind, cells: cells.map((c) => ({ ...c, vx: 0, vz: 0, value: 0 })) },
    },
    c = streetSectionDrawing(section, calm, { view: 'wind' });
  assert.match(c.svg, /Uniform cross-section field: 0 m\/s · no cross-street motion/);
  assert.deepEqual(c.windPlot.traces, []);
});
test('shadows remain filled calculated intervals without dashed solar-ray overlays', () => {
  const s = { ...section, axis: [1, 0] },
    f = { ...frame, sun: { altitude: 45, azimuth: 90, vector: [1, 0] } },
    d = streetSectionDrawing(s, f, { view: 'shade' });
  assert.doesNotMatch(d.svg, /data-section-sun-ray|Sun rays projected/);
  assert.match(d.svg, /data-section-ground-shade/);
});

test('separate orthographic shade and airflow panels do not mix their analytical marks', () => {
  for (const theme of ['light', 'dark']) {
    const d = streetSectionDrawing(section, frame, { view: 'paired', theme }),
      shade = d.svg
        .split('data-section-analysis="shade">')[1]
        .split('data-section-analysis="wind">')[0],
      wind = d.svg.split('data-section-analysis="wind">')[1];
    assert.match(shade, /data-section-ground-shade/);
    assert.doesNotMatch(shade, /data-section-wind-traces/);
    assert.match(wind, /data-section-wind-traces/);
    assert.doesNotMatch(wind, /data-section-ground-shade/);
    assert.match(d.svg, /01 \/ SOLAR SHADING/);
    assert.match(d.svg, /02 \/ AIRFLOW/);
    assert.match(d.svg, /data-projection="orthographic"/);
    assert.ok(d.plots.shade.y + d.plots.shade.height < d.plots.wind.y);
  }
});

// Both live analyses must keep the exact same neutral illustration geometry.
test('Street Study shade and airflow reuse the Street Section illustration at the same scale', async () => {
  const { streetAnalysisDrawing } = await import('../web/section-sim-drawing.js');
  const options = { fullHeight: true, physicalHeightExtent: 60 };
  const a = streetAnalysisDrawing(section, frame, { ...options, kind: 'shade' });
  const b = streetAnalysisDrawing(section, frame, { ...options, kind: 'wind' });
  const shared = (svg) =>
    svg.match(/<g data-shared-section-illustration="true">([\s\S]*?)<\/g><\/g>/)?.[0];
  assert.ok(shared(a.svg));
  assert.equal(shared(a.svg), shared(b.svg));
  assert.equal(a.plot.scaleX, b.plot.scaleX);
});
