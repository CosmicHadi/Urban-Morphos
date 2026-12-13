import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contextLegend,
  contextColour,
  contextHeatField,
  shouldHeat,
  contextDrawing,
} from '../web/context-map.js';
import { layerLegend, layerColour } from '../web/map-output.js';
import { defaultLayerGroups, numericAttribute } from '../web/map-layers.js';
const ring = [
    [0, 0],
    [0.001, 0],
    [0.001, 0.001],
    [0, 0.001],
    [0, 0],
  ],
  polygon = { type: 'Polygon', coordinates: [ring] },
  feature = (value, geometry = polygon, extra = {}) => ({
    type: 'Feature',
    geometry,
    properties: { value, ...extra },
  }),
  state = {
    study: { center: [0, 0], name: 'QA city' },
    boundary: ring,
    date: '2026-10-29',
    data: { features: [], metadata: { source: 'Generated QA data' } },
  };
test('numeric live legends never advertise source category overrides ignored by the numerical ramp', () => {
  const r = {
      id: 'heat',
      unit: '°C',
      features: [
        feature(20, polygon, { category: 'Warm', color: '#ff0000' }),
        feature(40, polygon, { category: 'Hot', color: '#00ff00' }),
      ],
    },
    l = contextLegend(r);
  assert.deepEqual(l.categories, []);
  assert.equal(contextColour(20, l), l.ramp[0]);
  assert.equal(contextColour(40, l), l.ramp.at(-1));
});
test('empty/range-only or whitespace observations do not become fabricated numeric gradients', () => {
  const l = contextLegend({
    id: 'wind',
    unit: 'local / inflow speed',
    range: [0, 2],
    features: [feature(null), feature(' ')],
  });
  assert.equal(l.min, null);
  assert.equal(l.max, null);
  assert.equal(l.missing, 2);
  assert.equal(l.constant, false);
  assert.equal(numericAttribute({ 'building:levels': ' ' }, 'floors'), null);
  assert.equal(numericAttribute({ 'building:levels': false }, 'floors'), null);
});
test('point activity counts and per-building coverage remain on their actual geometry', () => {
  assert.equal(
    shouldHeat({
      id: 'activity',
      unit: 'places',
      features: [feature(1, { type: 'Point', coordinates: [0.0005, 0.0005] })],
    }),
    false,
  );
  assert.equal(shouldHeat({ id: 'program', unit: 'known', features: [feature(1)] }), false);
  assert.equal(shouldHeat({ id: 'activity', unit: 'places/km²', features: [feature(20)] }), true);
  assert.equal(
    shouldHeat({
      id: 'heat',
      unit: '°C',
      features: [feature(35, { type: 'Point', coordinates: [0.0005, 0.0005] })],
    }),
    false,
  );
});
test('observed temperature heat surface does not spread supported values into QA-masked gaps', () => {
  const left = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0.0004, 0],
          [0.0004, 0.001],
          [0, 0.001],
          [0, 0],
        ],
      ],
    },
    right = {
      type: 'Polygon',
      coordinates: [
        [
          [0.0006, 0],
          [0.001, 0],
          [0.001, 0.001],
          [0.0006, 0.001],
          [0.0006, 0],
        ],
      ],
    },
    r = { id: 'heat', unit: '°C', features: [feature(25, left), feature(45, right)] },
    field = contextHeatField(state, r, { size: 100 }),
    alpha = (p) => {
      const [x, y] = field.pixel(p).map(Math.floor);
      return field.rgba[(y * field.width + x) * 4 + 3];
    };
  assert.equal(alpha([0.0002, 0.0005]), 255);
  assert.equal(alpha([0.0005, 0.0005]), 0);
  assert.equal(alpha([0.0008, 0.0005]), 255);
});
test('constant exports show one actual colour key, readable units and selected result date', () => {
  const r = {
      id: 'wind',
      title: 'Wind',
      unit: 'local / inflow speed',
      date: '2026-01-05',
      features: [feature(1)],
    },
    svg = contextDrawing(state, r, { is3d: false }).svg,
    start = svg.indexOf('>Legend</text>'),
    end = svg.indexOf('Unit:', start);
  assert.equal((svg.slice(start, end).match(/<rect /g) || []).length, 1);
  assert.match(svg, /same calculated value: 1 local \/ inflow speed/);
  assert.match(svg, /QA city · 2026-01-05/);
  assert.match(svg, /Unit: local \/ inflow speed/);
});
test('Site Analysis overlay legends and colours use actual supported values beyond former fixed scales', () => {
  for (const [key, max, unit] of [
    ['sunhours', 17, 'h direct sun'],
    ['slope', 72, '°'],
  ]) {
    const layer = defaultLayerGroups()
        .find((g) => g.id === 'environment')
        .leaves.find((l) => l.key === key),
      features = [feature(0, polygon, { overlay: key }), feature(max, polygon, { overlay: key })],
      legend = layerLegend(layer, features);
    assert.match(legend.at(-1).name, new RegExp(String(max) + '.0'));
    assert.ok(legend.at(-1).name.endsWith(unit));
    assert.equal(layerColour(layer, features.at(-1), features), legend.at(-1).color);
    assert.match(layerLegend(layer, [])[0].name, /no supported values/);
    assert.equal(layerColour(layer, feature(null, polygon, { overlay: key }), features), '#b8b8b8');
  }
});
test('flow line-vs-heat control and exported line weights reflect the selected display mode', () => {
  const geometry = {
      type: 'LineString',
      coordinates: [
        [0.0001, 0.0001],
        [0.0009, 0.0009],
      ],
    },
    r = {
      id: 'pedflow',
      unit: 'pedestrians/hour',
      displayMode: 'lines',
      features: [feature(0, geometry), feature(20, geometry)],
    };
  assert.equal(shouldHeat(r), false);
  assert.equal(shouldHeat({ ...r, displayMode: 'heat' }), true);
  const svg = contextDrawing(state, r, { is3d: false }).svg;
  assert.match(svg, /stroke-width="3.7"/);
  assert.match(svg, /stroke-width="1.1"/);
  assert.doesNotMatch(svg, /data-context-heat/);
});
test('cycling scales keep the full stated provision and stress domains', () => {
  const a = contextLegend({
      id: 'cycling',
      unit: 'recorded provision 0–1',
      features: [feature(1)],
    }),
    b = contextLegend({
      id: 'cycling',
      unit: 'stress index 1–4',
      features: [feature(2), feature(3)],
    });
  assert.deepEqual([a.min, a.max], [0, 1]);
  assert.deepEqual([b.min, b.max], [1, 4]);
});
