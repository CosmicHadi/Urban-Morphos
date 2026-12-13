import test from 'node:test';
import assert from 'node:assert/strict';
import {
  terrainElevation,
  automaticSection,
  createSectionProfile,
  sectionSVG,
} from '../web/section-profile.js';
import { unproject } from '../web/geometry.js';
const origin = [55, 25],
  geographic = (p) => unproject(p, origin),
  ring = (a) => a.map(geographic);
test('terrain interpolation preserves exact/constant observations and refuses unsupported gaps', () => {
  const cells = [
    { x: 0, y: 0, size: 10, elevation: 20 },
    { x: 10, y: 0, size: 10, elevation: 20 },
    { x: 0, y: 10, size: 10, elevation: 20 },
    { x: 10, y: 10, size: 10, elevation: 20 },
  ];
  assert.equal(terrainElevation(cells, 0, 0), 20);
  assert.equal(terrainElevation(cells, 5, 5), 20);
  assert.equal(terrainElevation(cells, 100, 100), null);
  assert.equal(terrainElevation([{ x: 0, y: 0, size: 10, elevation: null }], 0, 0), null);
});
test('automatic section stays in the longest interior segment of a concave boundary', () => {
  const boundary = ring([
      [-20, -20],
      [20, -20],
      [20, 20],
      [10, 20],
      [10, -10],
      [-10, -10],
      [-10, 20],
      [-20, 20],
      [-20, -20],
    ]),
    points = automaticSection(boundary, origin);
  assert.equal(points.length, 2);
  const p = createSectionProfile({ features: [], origin, start: points[0], end: points[1] });
  assert.ok(Math.abs(p.length - 10) < 0.001);
});
test('profile retains terrain missingness and excludes proxy heights while preserving courtyard cuts', () => {
  const f = {
      id: 'courtyard',
      properties: { kind: 'building', displayHeight: 12 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          ring([
            [-10, -10],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ]),
          ring([
            [-5, -5],
            [-5, 5],
            [5, 5],
            [5, -5],
            [-5, -5],
          ]),
        ],
      },
    },
    proxy = { ...f, id: 'proxy', properties: { ...f.properties, heightProxy: true } };
  const p = createSectionProfile({
    features: [f, proxy],
    origin,
    start: geographic([-20, 0]),
    end: geographic([20, 0]),
    terrain: null,
  });
  assert.equal(p.buildings.length, 2);
  assert.equal(p.minimum, null);
  assert.equal(p.maximum, null);
  assert.equal(p.terrainAvailable, false);
  assert.ok(p.samples.every((s) => s.elevation === null));
  assert.ok(p.buildings.every((b) => b.ground === null));
  assert.match(sectionSVG(p).svg, /Relative ground datum/);
  assert.doesNotMatch(sectionSVG(p).svg, /NaN|Infinity/);
});
test('terrain section statistics use ground rather than building roof elevation and reverse correctly', () => {
  const cells = [
      { x: -20, y: 0, size: 10, elevation: 100 },
      { x: -10, y: 0, size: 10, elevation: 105 },
      { x: 0, y: 0, size: 10, elevation: 110 },
      { x: 10, y: 0, size: 10, elevation: 115 },
      { x: 20, y: 0, size: 10, elevation: 120 },
    ],
    terrain = { cells };
  const options = {
      features: [],
      origin,
      start: geographic([-20, 0]),
      end: geographic([20, 0]),
      terrain,
      sampleCount: 5,
    },
    p = createSectionProfile(options),
    reversed = createSectionProfile({ ...options, start: options.end, end: options.start });
  assert.equal(p.minimum, 100);
  assert.equal(p.maximum, 120);
  assert.equal(p.range, 20);
  assert.deepEqual(
    p.samples.map((s) => Math.round(s.elevation)),
    reversed.samples.map((s) => Math.round(s.elevation)).reverse(),
  );
  assert.match(sectionSVG(p, { units: 'imperial' }).svg, /ft/);
});
test('manual section leaves samples outside a concave selected boundary missing', () => {
  const boundary = ring([
      [-20, -20],
      [20, -20],
      [20, 20],
      [10, 20],
      [10, -10],
      [-10, -10],
      [-10, 20],
      [-20, 20],
      [-20, -20],
    ]),
    cells = Array.from({ length: 9 }, (_, i) => ({ x: -20 + i * 5, y: 0, size: 5, elevation: 50 }));
  const p = createSectionProfile({
    features: [],
    origin,
    start: geographic([-20, 0]),
    end: geographic([20, 0]),
    boundary,
    terrain: { cells },
    sampleCount: 9,
  });
  assert.equal(p.samples[4].elevation, null);
  assert.equal(p.samples[0].elevation, 50);
  assert.equal(p.samples[8].elevation, 50);
});

test('automatic compact section reveals relief and draws surfaces on ground rather than a second barcode', () => {
  const profile = {
      length: 2000,
      minimum: 0,
      maximum: 3,
      terrainAvailable: true,
      samples: [
        { t: 0, elevation: 0 },
        { t: 0.5, elevation: 3 },
        { t: 1, elevation: 0 },
      ],
      buildings: [{ lo: 0.2, hi: 0.3, ground: 1, height: 20, baseHeight: 0 }],
      surfaces: [{ lo: 0.2, hi: 0.4, kind: 'Green', name: 'Mapped green' }],
      roads: [{ t: 0.5, width: 10, name: 'Street' }],
    },
    s = sectionSVG(profile, { exaggeration: 'auto', compact: true }).svg;
  assert.match(s, /data-section-road/);
  assert.match(s, /data-section-surface="Green"/);
  assert.doesNotMatch(s, /y="262"/);
  assert.match(s, /Equal X\/Y scale/);
  assert.match(s, /data-section-scale-person/);
  assert.doesNotMatch(s, /NaN|Infinity/);
});

test('dense terrain lookup preserves the original four-neighbour interpolation', () => {
  const cells = Array.from({ length: 4225 }, (_, i) => ({
      x: ((i % 65) - 32) * 10,
      y: (Math.floor(i / 65) - 32) * 10,
      size: 10,
      elevation: i % 17 ? Math.sin((i % 65) / 8) * 5 + Math.floor(i / 65) / 4 : null,
    })),
    valid = cells.filter((c) => Number.isFinite(c.elevation));
  for (let i = 0; i < 40; i++) {
    const x = -290 + i * 14.31,
      y = 267 - i * 12.7,
      nearest = valid
        .map((c) => ({ c, d: Math.hypot(c.x - x, c.y - y) }))
        .sort((a, b) => a.d - b.d),
      support = nearest.filter((p) => p.d <= 17.5).slice(0, 4),
      weight = support.reduce((sum, p) => sum + 1 / p.d ** 2, 0),
      expected = weight
        ? support.reduce((sum, p) => sum + p.c.elevation / p.d ** 2, 0) / weight
        : null,
      actual = terrainElevation(cells, x, y);
    if (expected === null) assert.equal(actual, null);
    else assert.ok(Math.abs(actual - expected) < 1e-10);
  }
});

test('architectural cut preserves equal horizontal/vertical physical scales', () => {
  const profile = {
      length: 100,
      minimum: 0,
      maximum: 0,
      terrainAvailable: true,
      samples: [
        { t: 0, elevation: 0 },
        { t: 1, elevation: 0 },
      ],
      buildings: [{ lo: 0.2, hi: 0.3, ground: 0, height: 20, baseHeight: 0, levels: 5 }],
      surfaces: [],
      roads: [],
      vegetation: [],
    },
    svg = sectionSVG(profile, { compact: true }).svg,
    rect = svg.match(/data-section-building><rect[^>]*width="([^"]+)" height="([^"]+)"/);
  assert.ok(rect);
  assert.ok(Math.abs(Number(rect[2]) / Number(rect[1]) - 2) < 1e-9);
  assert.match(svg, /Equal X\/Y scale/);
  assert.doesNotMatch(svg, /matrix\(|skew/);
});

test('compact section frame crops empty sky while retaining true equal-scale geometry', () => {
  const make = (height) => ({
    length: 1000,
    minimum: 0,
    maximum: 0,
    terrainAvailable: false,
    flatGround: true,
    buildings: [{ lo: 0.3, hi: 0.6, height, ground: 0, baseHeight: 0 }],
    backgroundBuildings: [],
    samples: [
      { t: 0, elevation: 0 },
      { t: 1, elevation: 0 },
    ],
    roads: [],
    surfaces: [],
    vegetation: [],
    trees: [],
    crossings: [],
  });
  const low = sectionSVG(make(10), { compact: true }),
    tall = sectionSVG(make(200), { compact: true });
  assert.ok(low.contentBounds.height < tall.contentBounds.height);
  assert.ok(low.contentBounds.height < 150);
  assert.equal(low.cartography.metersPerUnit, 1000 / 890);
  assert.match(low.svg, /viewBox="40 [0-9.]+ 930 [0-9.]+"/);
  assert.doesNotMatch(low.svg, /NaN|Infinity/);
});
