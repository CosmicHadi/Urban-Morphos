import test from 'node:test';
import assert from 'node:assert/strict';
import { routeCohorts, routeExposure, routePlots, routeCSV } from '../web/route-exposure.js';
import { routeInterventions, compareRouteProposal } from '../web/route-proposal.js';
import { shadeSourceFeatures, shadeSourceAudit } from '../web/shade-objects.js';
import { prepareShadeStudy, analyseShadeDay } from '../web/shade-engine.js';
import { unproject, measure } from '../web/geometry.js';
const route = (id, a, b, extra = {}) => ({
  id,
  parentId: 'path',
  name: 'Test path',
  a,
  b,
  length: Math.hypot(b[0] - a[0], b[1] - a[1]),
  sampledLength: 100,
  eligibleIntervals: [{ lo: 0, hi: 1 }],
  atTime: [0.5, 0.25],
  sunIntervals: [[{ lo: 0.5, hi: 1 }], [{ lo: 0.25, hi: 1 }]],
  ...extra,
});
const r = [route('a', [0, 0], [100, 0]), route('b', [100, 0], [200, 0])],
  frames = [
    { hour: 9, start: 8, end: 10, weight: 2 },
    { hour: 11, start: 10, end: 12, weight: 2 },
  ];
test('route cohorts never invent connections and disambiguate repeated source IDs', () => {
  const groups = routeCohorts([...r, route('b', [300, 0], [400, 0])]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].eligibleLength, 200);
  assert.notEqual(groups[0].id, groups[1].id);
});
test('walking estimates retain exact length fractions, time weights and speed assumption', () => {
  const g = routeCohorts(r)[0],
    m = routeExposure(g, { frames }, { speed: 1 });
  assert.equal(m.meanFraction, 0.375);
  assert.equal(m.frames[0].sunMetres, 100);
  assert.equal(m.frames[0].sunMinutes, 100 / 60);
  assert.equal(m.frames[1].gapMetres, 75);
  assert.equal(m.walkingMinutes, 200 / 60);
  assert.throws(() => routeExposure(g, { frames }, { speed: 0 }));
  assert.match(routePlots(m).svg, /Distance × solar time/);
  assert.match(routeCSV(m, '2026-06-21'), /walking_speed_ms/);
});
test('raised interventions follow source route and never create occupied ground', () => {
  const g = routeCohorts(r)[0],
    objects = routeInterventions(g, { type: 'canopy', width: 4, height: 3, start: 90, length: 30 });
  assert.equal(objects.length, 2);
  assert.equal(objects[0].baseHeight, 2.8);
  assert.throws(() => routeInterventions(g, { type: 'canopy', start: 190, length: 30 }));
  assert(
    routeInterventions(g, { type: 'trees', width: 4, height: 7, start: 0, length: 30 }).every(
      (b) => b.baseHeight > 0,
    ),
  );
});
test('optional source geometry requires explicit crown and overhead base dimensions', () => {
  const tree = {
      id: 't',
      geometry: { type: 'Point', coordinates: [55, 25] },
      properties: { natural: 'tree', height: 8, crown_diameter: 6 },
    },
    roof = {
      id: 'c',
      geometry: { type: 'Polygon', coordinates: [] },
      properties: { building: 'roof', height: 3 },
    };
  assert.equal(shadeSourceFeatures([roof], 'overhead').length, 0);
  assert.equal(shadeSourceFeatures([tree], 'combined')[0].geometry.type, 'Point');
  tree.properties.crown_base_height = 3;
  roof.properties.min_height = 2.8;
  assert.equal(shadeSourceFeatures([tree], 'combined')[0].properties.shadeKind, 'tree');
  assert.equal(shadeSourceAudit([tree, roof]).treeSupported, 1);
  assert.equal(shadeSourceFeatures([roof], 'buildings').length, 0);
});
test('baseline proposal comparison preserves pedestrian denominator and improves geometric coverage', () => {
  const origin = [55, 25],
    study = { id: 'dubai', name: 'Generated QA', center: origin, tz: 4 },
    geo = (p) => unproject(p, origin),
    boundary = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
      [-100, -100],
    ].map(geo),
    f = measure(
      {
        type: 'Feature',
        id: 'walk',
        properties: { kind: 'road', highway: 'footway', width: 2 },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-50, 0],
            [50, 0],
          ].map(geo),
        },
      },
      origin,
    ),
    p = prepareShadeStudy({
      data: { features: [f] },
      study,
      boundary,
      studyWindow: [10, 14],
      sensitivity: null,
    }),
    day = analyseShadeDay(p, '2026-06-21'),
    g = routeCohorts(day.routes)[0],
    comparison = compareRouteProposal(p, g, day.date, {
      type: 'canopy',
      width: 10,
      height: 3,
      start: 0,
      length: 100,
      speed: 1.2,
    });
  assert.equal(comparison.selected[0].model.length, comparison.selected[1].model.length);
  assert(comparison.seasons.some((s) => s.delta > 0));
  assert.equal(comparison.selected[0].model.meanFraction, 0);
  assert(comparison.seasons.every((s) => s.proposalShade >= s.baselineShade));
  assert.equal(p.buildings.length, 0);
  assert.match(comparison.method, /not thermal comfort/);
});
test('mapped raised roofs cast shade without deleting the pedestrian line below', () => {
  const origin = [55, 25],
    study = { center: origin, tz: 4 },
    geo = (p) => unproject(p, origin),
    boundary = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
      [-100, -100],
    ].map(geo),
    road = {
      type: 'Feature',
      id: 'p',
      properties: { kind: 'road', highway: 'footway' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-40, 0],
          [40, 0],
        ].map(geo),
      },
    },
    roof = {
      type: 'Feature',
      id: 'roof',
      properties: { kind: 'building', building: 'roof', height: 3, min_height: 2.8 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-45, -10],
            [45, -10],
            [45, 10],
            [-45, 10],
            [-45, -10],
          ].map(geo),
        ],
      },
    },
    data = { features: [road, roof] },
    baseline = prepareShadeStudy({ data, study, boundary, shadeSources: 'buildings' }),
    combined = prepareShadeStudy({ data, study, boundary, shadeSources: 'overhead' }),
    b = analyseShadeDay(baseline, '2026-06-21'),
    c = analyseShadeDay(combined, '2026-06-21');
  assert(Math.abs(c.totalLength - b.totalLength) < 1e-6);
  assert(c.meanFraction > b.meanFraction);
  assert.equal(combined.openArea, baseline.openArea);
  assert.equal(combined.routes[0].hw, null);
});
