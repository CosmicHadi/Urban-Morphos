import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEnvironment } from '../web/context-environment.js';
import { environmentalScenario } from '../web/environment-assumptions.js';
import { unproject } from '../web/geometry.js';
const origin = [55, 25],
  geo = (p) => unproject(p, origin),
  ring = (a, b, c, d) =>
    [
      [a, b],
      [c, b],
      [c, d],
      [a, d],
      [a, b],
    ].map(geo),
  building = {
    type: 'Feature',
    id: 'unknown',
    properties: {
      kind: 'building',
      building: 'yes',
      heightProxy: true,
      displayHeight: null,
      visualHeight: 12,
    },
    geometry: { type: 'Polygon', coordinates: [ring(-10, -10, 10, 10)] },
  },
  context = {
    features: [building],
    boundary: ring(-50, -50, 50, 50),
    study: { center: origin, tz: 4 },
    date: '2026-03-20',
    hour: 12,
  };
test('environment height scenarios compute shade without mutating missing source heights', () => {
  const baseline = computeEnvironment('insolation', context, { samples: 8, rows: 5 }),
    scenario = computeEnvironment('insolation', context, {
      assumeMissingHeights: true,
      samples: 8,
      rows: 5,
    });
  assert.equal(baseline.status, 'unavailable');
  assert(scenario.features.length);
  assert(scenario.features.every((f) => Number.isFinite(f.properties.value)));
  assert.equal(scenario.status, 'modelled');
  assert.match(scenario.assumptions.join(' '), /missing building heights estimated/);
  assert.equal(building.properties.displayHeight, null);
  assert.equal(building.properties.heightProxy, true);
  assert.equal(
    environmentalScenario(context, { assumeMissingHeights: true }).context.features[0].properties
      .displayHeight,
    12,
  );
});
test('heat screening returns a finite scenario rather than fabricated temperature', () => {
  const r = computeEnvironment('heat', context, { mode: 'proxy', rows: 5 });
  assert(r.features.length);
  assert(r.features.every((f) => f.properties.value >= 0 && f.properties.value <= 1));
  assert.equal(r.unit, 'index 0–1');
  assert.match(r.limitations.join(' '), /not observed temperature/);
});
test('assumed wind runs as a labelled scenario when no regional weather is supplied', () => {
  const r = computeEnvironment('wind', context, {
    mode: 'flow',
    climateDriven: false,
    assumeMissingHeights: true,
    assumedInflow: true,
    direction: 0,
    resolution: 'fast',
  });
  assert.notEqual(r.status, 'unavailable');
  assert(r.features.length);
  assert.match(r.assumptions.join(' '), /3 m\/s/);
  assert.equal(r.unit, 'local / inflow speed');
  assert(r.animation.cells.length);
});
