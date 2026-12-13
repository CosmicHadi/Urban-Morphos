import test from 'node:test';
import assert from 'node:assert/strict';
import { inMulti } from '../web/shade-engine.js';
import { lineInMulti, subtractIntervals, mergeIntervals } from '../web/line-exposure.js';
import { contains, clipSegment } from '../web/boundary.js';
import { windTrailColour } from '../web/wind-trails-3d.js';
import { contextColour, contextLegend } from '../web/context-map.js';
const rect = (x, y, w = 4) => [
  [x, y],
  [x + w, y],
  [x + w, y + w],
  [x, y + w],
  [x, y],
];
test('indexed shadow queries retain exact polygon holes, edges and disjoint components', () => {
  const shape = [
    [
      rect(0, 0, 100),
      ...Array.from({ length: 100 }, (_, i) => rect((i % 10) * 9 + 2, Math.floor(i / 10) * 9 + 2)),
    ],
    [rect(200, 0, 20)],
  ];
  for (let x = -5; x < 225; x += 2.7)
    for (let y = -5; y < 110; y += 3.3) {
      const p = [x, y],
        expected = shape.some(
          (poly) => contains(p, poly[0]) && !poly.slice(1).some((h) => contains(p, h)),
        );
      assert.equal(inMulti(p, shape), expected);
    }
  for (let y = -1; y < 105; y += 2.7) {
    const a = [-10, y],
      b = [230, y];
    const expected = mergeIntervals(
      shape.flatMap((poly) => {
        let spans = clipSegment(a, b, poly[0]).map(({ lo, hi }) => ({ lo, hi }));
        for (const hole of poly.slice(1)) spans = subtractIntervals(spans, clipSegment(a, b, hole));
        return spans;
      }),
    );
    assert.deepEqual(lineInMulti(a, b, shape), expected);
  }
});
test('3D wind trail colours match the actual map legend at low, intermediate and high speeds', () => {
  const legend = contextLegend({
    id: 'wind',
    unit: 'local / inflow speed',
    features: [0, 2.5].map((value) => ({ properties: { value } })),
  });
  for (const value of [-1, 0, 0.3, 1, 2, 2.5, 4]) {
    const expected = contextColour(value, legend),
      rgb = windTrailColour(value, legend.max);
    const actual =
      '#' +
      rgb
        .map((v) =>
          Math.round(v * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');
    assert.equal(actual, expected);
  }
});

test('shadow worker delivers maps before optional diagnostics and retains the same result', async () => {
  const { prepareShadeStudy } = await import('../web/shade-engine.js');
  const { unproject } = await import('../web/geometry.js');
  const center = [55, 25],
    input = {
      study: { name: 'Test', center, tz: 4 },
      boundary: rect(-50, -50, 100).map((p) => unproject(p, center)),
      data: { features: [] },
      shadeSources: 'combined',
      network: 'all',
      interval: 60,
      studyWindow: [8, 16],
    };
  const prepared = prepareShadeStudy(input),
    messages = [];
  globalThis.self = { postMessage: (m) => messages.push(structuredClone(m)) };
  await import('../web/shade-worker.js');
  self.onmessage({ data: { id: 1, input, dates: ['2026-03-20'], cachedPrepared: prepared } });
  const day = messages.findIndex((m) => m.type === 'day'),
    diagnostics = messages.findIndex((m) => m.type === 'diagnostics');
  assert.ok(day >= 0 && diagnostics > day);
  assert.equal(messages[day].result.sourceComparison, undefined);
  assert.ok(messages[diagnostics].prepared.skyView);
  assert.deepEqual(messages[day].result.frames, messages[diagnostics].result.frames);
  assert.equal(messages.at(-1).type, 'done');
  delete globalThis.self;
});
