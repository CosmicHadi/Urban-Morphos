import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contextColour,
  contextHeatField,
  shouldHeat,
  contextDrawing,
  contextLegend,
  setupContextMap,
} from '../web/context-map.js';
const polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
      [0, 0.001],
      [0, 0],
    ],
  ],
};
const result = {
  title: 'Observed test',
  status: 'mixed',
  unit: '%',
  method: 'Known method',
  features: {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: polygon, properties: { value: 0 } },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [0.0005, 0.0005] },
        properties: { value: 50 },
      },
      { type: 'Feature', geometry: polygon, properties: { value: null } },
      { type: 'Feature', geometry: polygon, properties: { category: 'Park', color: '#339966' } },
    ],
  },
};
const state = {
  boundary: polygon.coordinates[0],
  study: { center: [0, 0], name: 'Test city' },
  date: '2026-10-29',
  data: {
    features: [
      { type: 'Feature', geometry: polygon, properties: { kind: 'building', heightProxy: true } },
    ],
    metadata: { source: 'Permitted test data' },
  },
};
test('legend keeps zero, excludes null and records categorical overrides', () => {
  const l = contextLegend(result);
  assert.equal(l.min, 0);
  assert.equal(l.max, 50);
  assert.equal(l.missing, 1);
  assert.deepEqual(l.categories, [{ label: 'Park', color: '#339966' }]);
  assert.notEqual(contextColour(0, l), contextColour(50, l));
  assert.equal(contextColour(null, l), '#b8b8b8');
  assert.equal(contextColour(10, l, '#339966'), '#339966');
});
test('vector drawing includes real polygon holes/multipolygons, labels, metadata and below-map legend', () => {
  const r = {
    ...result,
    features: {
      type: 'FeatureCollection',
      features: [
        ...result.features.features,
        {
          type: 'Feature',
          geometry: { type: 'MultiPolygon', coordinates: [polygon.coordinates] },
          properties: { value: 20 },
        },
      ],
    },
  };
  const out = contextDrawing(state, r, { is3d: true, values: 'columns' });
  assert.ok(out.svg.includes('fill-rule="evenodd"'));
  assert.ok(out.svg.includes('Permitted test data'));
  assert.ok(out.svg.includes('Known method'));
  assert.ok(out.svg.includes('Vector display contours'));
  assert.ok(out.svg.includes('missing height'));
  assert.ok(out.svg.includes('y="654"'));
  assert.equal(out.width, 640);
  assert.ok(out.height >= 760);
  assert.ok(!out.svg.includes('NaN'));
});
test('empty output stays explicit, escapes metadata and has no fabricated numeric legend', () => {
  const out = contextDrawing(
    { ...state, study: { name: '<unsafe>' } },
    { title: 'Empty', features: [], status: 'unavailable' },
    { is3d: false },
  );
  assert.ok(out.svg.includes('&lt;unsafe&gt;'));
  assert.ok(out.svg.includes('No numeric or categorical data available'));
  assert.ok(!out.svg.includes('NaN'));
});

test('axonometric export fits tall supported roofs rather than cropping them', () => {
  const tall = {
    ...state,
    data: {
      ...state.data,
      features: [
        {
          type: 'Feature',
          geometry: polygon,
          properties: { kind: 'building', displayHeight: 900, heightProxy: false },
        },
      ],
    },
  };
  const output = contextDrawing(
    tall,
    { ...result, features: [] },
    { is3d: true, verticalScale: 3 },
  );
  for (const path of [...output.svg.matchAll(/<path d="([^"]+)"/g)])
    for (const point of [...path[1].matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)]) {
      assert.ok(Number(point[1]) >= 29 && Number(point[1]) <= 611);
      assert.ok(Number(point[2]) >= 104 && Number(point[2]) <= 596);
    }
  assert.doesNotMatch(output.svg, /NaN|Infinity/);
});

test('persistent map preserves original scene visibility and camera, with view toggles and clean teardown', () => {
  const oldDocument = globalThis.document;
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    createElement(tag) {
      return {
        style: {},
        setAttribute() {},
        remove() {},
        getContext() {
          return {
            createImageData(w, h) {
              return { data: new Uint8ClampedArray(w * h * 4) };
            },
            putImageData() {},
            setTransform() {},
            clearRect() {},
            measureText(t) {
              return { width: t.length * 6 };
            },
            strokeText() {},
            fillText() {},
          };
        },
      };
    },
  };
  const layers = [
      { id: 'free-basemap', layout: { visibility: 'visible' } },
      { id: 'scene-buildings', layout: { visibility: 'none' } },
      { id: 'scene-roads', layout: { visibility: 'visible' } },
    ],
    sources = new Map(),
    container = { clientWidth: 800, clientHeight: 600, append() {} };
  let styleLoaded = true,
    nextRender = null;
  let camera = { center: [0, 0], zoom: 14, pitch: 20, bearing: 30 };
  const map = {
    getStyle: () => ({ layers }),
    getLayer: (id) => layers.find((l) => l.id === id),
    getLayoutProperty: (id, key) => layers.find((l) => l.id === id)?.layout?.[key],
    setLayoutProperty(id, key, value) {
      const l = this.getLayer(id);
      l.layout ||= {};
      l.layout[key] = value;
    },
    getSource: (id) => sources.get(id),
    addSource(id, s) {
      sources.set(id, {
        ...s,
        setData(d) {
          this.data = d;
        },
      });
    },
    removeSource: (id) => sources.delete(id),
    addLayer: (l) => layers.push(l),
    removeLayer(id) {
      layers.splice(
        layers.findIndex((l) => l.id === id),
        1,
      );
    },
    setPaintProperty(id, p, v) {
      this.getLayer(id).paint[p] = v;
    },
    getCenter: () => ({ toArray: () => camera.center }),
    getZoom: () => camera.zoom,
    getPitch: () => camera.pitch,
    getBearing: () => camera.bearing,
    easeTo: (o) => {
      camera = { ...camera, ...o };
    },
    jumpTo: (o) => {
      camera = { ...camera, ...o };
    },
    isStyleLoaded: () => styleLoaded,
    once: (event, callback) => {
      nextRender = callback;
    },
    triggerRepaint() {},
    getContainer: () => container,
    project: () => ({ x: 200, y: 200 }),
    on() {},
    off() {},
  };
  try {
    const c = setupContextMap({ map, state, scene: () => ({}) });
    c.show(result, { buildings: 'off', roads: false, is3d: true, points: false });
    assert.equal(map.getLayoutProperty('scene-roads', 'visibility'), 'none');
    assert.equal(map.getLayoutProperty('free-basemap', 'visibility'), 'visible');
    assert.equal(map.getLayoutProperty('context-building', 'visibility'), 'none');
    assert.equal(map.getLayoutProperty('context-road', 'visibility'), 'none');
    assert.equal(map.getLayoutProperty('context-analysis-point', 'visibility'), 'none');
    assert.equal(camera.pitch, 35.264);
    assert.equal(
      map.getLayer('context-building-missing'),
      undefined,
      'flat proxy footprints must not paint over opaque massing',
    );
    assert.equal(map.getLayer('context-building').paint['fill-extrusion-opacity'], 1);
    assert.equal(map.getSource('context-building').data.features[0].properties._proxy, true);
    assert.ok(map.getSource('context-building').data.features[0].properties._height > 0);
    styleLoaded = false;
    c.show(result, { values: 'columns' });
    c.show(result, { values: 'ground', buildings: 'ghost' });
    assert.ok(nextRender);
    styleLoaded = true;
    nextRender();
    assert.equal(map.getSource('context-surface').type, 'canvas');
    assert.equal(map.getLayer('context-grid'), undefined);
    assert.equal(map.getLayer('context-columns'), undefined);
    assert.equal(map.getLayoutProperty('context-analysis-fill', 'visibility'), 'visible');
    c.setVisible(false);
    assert.equal(map.getLayoutProperty('scene-roads', 'visibility'), 'visible');
    assert.equal(map.getLayoutProperty('scene-buildings', 'visibility'), 'none');
    assert.equal(camera.pitch, 20);
    assert.equal(camera.bearing, 30);
    c.destroy();
    assert.equal(layers.length, 3);
    assert.equal(sources.size, 0);
  } finally {
    globalThis.document = oldDocument;
  }
});

test('smooth quantitative raster has opaque interpolated colours, exact site mask and footprint courtyard holes', () => {
  const ring = [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
      [0, 0.001],
      [0, 0],
    ],
    outer = [
      [0.0002, 0.0002],
      [0.0008, 0.0002],
      [0.0008, 0.0008],
      [0.0002, 0.0008],
      [0.0002, 0.0002],
    ],
    hole = [
      [0.0004, 0.0004],
      [0.0006, 0.0004],
      [0.0006, 0.0006],
      [0.0004, 0.0006],
      [0.0004, 0.0004],
    ],
    site = {
      ...state,
      boundary: ring,
      data: {
        features: [
          {
            type: 'Feature',
            properties: { kind: 'building' },
            geometry: { type: 'Polygon', coordinates: [outer, hole] },
          },
        ],
      },
    },
    r = {
      unit: '°C',
      features: [
        {
          type: 'Feature',
          properties: { value: 10 },
          geometry: { type: 'Point', coordinates: [0.0001, 0.0001] },
        },
        {
          type: 'Feature',
          properties: { value: 30 },
          geometry: { type: 'Point', coordinates: [0.0009, 0.0009] },
        },
      ],
    },
    field = contextHeatField(site, r, { size: 96 });
  const alpha = (p) => {
    const [x, y] = field.pixel(p).map(Math.floor);
    return field.rgba[(y * field.width + x) * 4 + 3];
  };
  assert.equal(alpha([0.0003, 0.0003]), 0);
  assert.equal(alpha([0.0005, 0.0005]), 255);
  assert.equal(alpha([0.0001, 0.0001]), 255);
  const valid = [...field.values].filter(Number.isFinite);
  assert.ok(valid.every((v) => v >= 10 && v <= 30));
  assert.ok(new Set(valid.map((v) => v.toFixed(3))).size > 50);
  assert.ok([...field.rgba].filter((_, i) => i % 4 === 3).every((a) => a === 0 || a === 255));
  const concave = {
      ...site,
      data: { features: [] },
      boundary: [
        [0, 0],
        [0.001, 0],
        [0.001, 0.0005],
        [0.0005, 0.0005],
        [0.0005, 0.001],
        [0, 0.001],
        [0, 0],
      ],
    },
    clipped = contextHeatField(concave, r, { size: 64 }),
    [x, y] = clipped.pixel([0.0008, 0.0008]).map(Math.floor);
  assert.equal(clipped.rgba[(y * clipped.width + x) * 4 + 3], 0);
});
test('all ten palettes drive numeric legend and surface consistently; exact shadows and categories stay vector', async () => {
  const { analysisPalettes } = await import('../web/analysis-palettes.js');
  assert.equal(analysisPalettes.length, 10);
  for (const p of analysisPalettes) {
    const legend = contextLegend(result, p.id);
    assert.deepEqual(legend.ramp, p.colors);
    assert.equal(contextColour(legend.min, legend), p.colors[0]);
    assert.equal(contextColour(legend.max, legend), p.colors.at(-1));
  }
  const shadows = {
    id: 'insolation',
    temporal: true,
    unit: 'shade fraction',
    features: [
      {
        type: 'Feature',
        geometry: polygon,
        properties: { value: 1, color: '#777982', measure: 'geometric cast shadow' },
      },
    ],
  };
  assert.equal(shouldHeat(shadows), false);
  assert.equal(contextLegend(shadows).min, null);
  assert.ok(!contextDrawing(state, shadows, {}).svg.includes('data-context-heat'));
  const category = {
    unit: 'category',
    features: [
      {
        type: 'Feature',
        geometry: polygon,
        properties: { value: 1, color: '#339966', category: 'Trees' },
      },
    ],
  };
  assert.equal(shouldHeat(category), false);
  assert.equal(contextLegend(category).categories[0].color, '#339966');
});

test('cached heat interpolation repaints changed frame values and palette without mutating numeric geometry', () => {
  const site = { ...state, data: { features: [] } },
    r = {
      unit: 'cm',
      range: [0, 100],
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [0.0001, 0.0001] },
          properties: { value: 0 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [0.0009, 0.0009] },
          properties: { value: 10 },
        },
      ],
    },
    first = contextHeatField(site, r, { size: 64, palette: 'mist' }),
    before = [...first.rgba];
  r.features[0].properties.value = 90;
  r.features[1].properties.value = 100;
  const next = contextHeatField(site, r, { size: 64, palette: 'ember' });
  assert.notDeepEqual([...next.rgba], before);
  assert.ok([...next.values].filter(Number.isFinite).every((v) => v >= 89.99 && v <= 100.01));
  assert.deepEqual(r.features[0].geometry.coordinates, [0.0001, 0.0001]);
});
