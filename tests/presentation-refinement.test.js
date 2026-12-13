import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutPrintPages } from '../web/print-layout.js';
import { statisticMapFeatures } from '../web/statistics-map.js';
import { distribution } from '../web/site-insights.js';
const drawing = {
  width: 500,
  height: 600,
  title: 'Shade',
  svg: '<svg><path d="M0 0L50 60"/></svg>',
};
test('paper layout preserves vectors, real paper ratio and sheet boundaries', () => {
  const [portrait] = layoutPrintPages(drawing, { paper: 'a4', orientation: 'portrait' }),
    [landscape] = layoutPrintPages(drawing, { paper: 'a3', orientation: 'landscape' });
  assert.ok(portrait.width < portrait.height);
  assert.ok(landscape.width > landscape.height);
  assert.match(portrait.svg, /<path d="M0 0L50 60"/);
  assert.doesNotMatch(portrait.svg, /<image/);
  const pages = layoutPrintPages({ ...drawing, pages: [drawing, { ...drawing, title: 'Wind' }] });
  assert.equal(pages.length, 2);
  assert.match(pages[1].svg, /Wind/);
  assert.match(pages[1].svg, /2 \/ 2/);
});
test('statistics select only a category and preserve the chart colour', () => {
  const features = ['residential', 'commercial', 'residential'].map((building, id) => ({
      id,
      geometry: { type: 'Polygon', coordinates: [] },
      properties: { kind: 'building', building, displayHeight: 10 + id },
    })),
    state = { data: { features }, groups: [] },
    section = {
      name: 'Building use',
      rows: [
        { label: 'Residential', color: '#123456' },
        { label: 'Commercial', color: '#987654' },
      ],
    };
  const filtered = statisticMapFeatures(state, section, 'Residential');
  assert.deepEqual(
    filtered.map((f) => f.id),
    [0, 2],
  );
  assert.ok(filtered.every((f) => f.properties.statColor === '#123456'));
  assert.equal(statisticMapFeatures(state, section).length, 3);
  assert.equal(features[0].properties.statColor, undefined);
});
test('numeric graph bin isolation is exhaustive and does not double count boundaries', () => {
  const values = [10, 15, 20, 25, 30],
    state = {
      groups: [],
      data: {
        features: values.map((displayHeight, id) => ({
          id,
          geometry: { type: 'Polygon', coordinates: [] },
          properties: { kind: 'building', displayHeight, heightProxy: false },
        })),
      },
    },
    section = { name: 'Building height', rows: distribution(values, 4) },
    ids = section.rows.flatMap((r) =>
      statisticMapFeatures(state, section, r.label).map((f) => f.id),
    );
  assert.equal(ids.length, values.length);
  assert.equal(new Set(ids).size, values.length);
});
