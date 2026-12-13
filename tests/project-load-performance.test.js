import test from 'node:test';
import assert from 'node:assert/strict';
import {
  packSavedProject,
  lazyEncodeSavedProject,
  restoreSavedProject,
  installLazySavedProject,
} from '../web/saved-project-codec.js';
import { matchesLayer, layerMatches, layerHasFeatures, defaultLayerGroups } from '../web/map-layers.js';

function project() {
  const routes = [{ id: 'r1', length: 10 }, { id: 'r2', length: 20 }];
  return {
    precomputed: {
      date: '2026-03-20',
      context: { syntax: { options: { mode: 'angular' }, result: { features: [{ properties: { v: 1 } }] } } },
      shade: {
        prepared: { supported: 1, missing: 0, points: [{ point: [1, 2], weight: 3, route: 0 }], routes, settings: { interval: 60 } },
        results: [{
          date: '2026-03-20', daylightHours: 2, times: [8, 9],
          pointValues: [{ hours: 1, longestSun: 1, mask: [true, false] }],
          routes: routes.map((r) => ({ ...r, sampledLength: 5, hours: 1, fraction: 0.5, longestSun: 1, longestGapMetres: 2, atTime: [], sunIntervals: [] })),
        }],
      },
      comparison: { city: 'X' },
    },
    researchArtifacts: { records: [{ date: '2026-03-20', routes: [] }] },
  };
}
const full = (s) => JSON.parse(JSON.stringify(s));

test('lazy encoding restores exactly the same saved results as references-1', () => {
  const eager = restoreSavedProject(full(packSavedProject(project())));
  const encoded = full(lazyEncodeSavedProject(packSavedProject(project())));
  assert.equal(typeof encoded.precomputed.shadeJSON, 'string');
  assert.equal(typeof encoded.precomputed.context.syntax.resultJSON, 'string');
  const lazy = installLazySavedProject(restoreSavedProject(encoded));
  assert.equal(lazy.storageEncoding, undefined);
  assert.deepEqual(lazy.precomputed.context.syntax.result, eager.precomputed.context.syntax.result);
  assert.deepEqual(full(lazy.precomputed.shade), full(eager.precomputed.shade));
  assert.deepEqual(full(lazy.researchArtifacts.records), full(eager.researchArtifacts.records));
  assert.equal(lazy.precomputed.comparison.relationshipRecords, lazy.researchArtifacts.records);
});

test('lazy results are parsed only when first read, and saving still includes them', () => {
  const lazy = installLazySavedProject(
    restoreSavedProject(full(lazyEncodeSavedProject(packSavedProject(project())))),
  );
  const shadeDescriptor = Object.getOwnPropertyDescriptor(lazy.precomputed, 'shade');
  assert.equal(typeof shadeDescriptor.get, 'function'); // not parsed yet
  // Reading a record's routes restores the shade study it comes from.
  assert.equal(lazy.researchArtifacts.records[0].routes.length, 2);
  assert.ok('value' in Object.getOwnPropertyDescriptor(lazy.precomputed, 'shade'));
  // A later save (JSON / structured clone) sees ordinary values, not the stored text.
  const saved = full(lazy);
  assert.equal(saved.precomputed.shadeJSON, undefined);
  assert.equal(saved.precomputed.shade.results[0].routes.length, 2);
  assert.equal(saved.precomputed.context.syntax.result.features[0].properties.v, 1);
});

test('cached layer matching equals a direct filter and follows array changes', () => {
  const features = [
    { properties: { kind: 'building' }, geometry: { type: 'Polygon' } },
    { properties: { kind: 'road', highway: 'primary' }, geometry: { type: 'LineString' } },
    { properties: { natural: 'tree' }, geometry: { type: 'Point' } },
  ];
  for (const layer of defaultLayerGroups().flatMap((g) => g.leaves))
    assert.deepEqual(layerMatches(features, layer), features.filter((f) => matchesLayer(layer, f)));
  const building = { group: 'building', key: 'building' };
  assert.equal(layerMatches(features, building), layerMatches(features, building)); // reused
  features.push({ properties: { kind: 'building' }, geometry: { type: 'Polygon' } });
  assert.equal(layerMatches(features, building).length, 2);
  assert.equal(layerHasFeatures({ group: 'cadastre', key: 'parcel' }, features), false);
});

test('site overview is shared by callers with and without a revision, and can be primed', async () => {
  const { siteOverview, primeSiteOverview } = await import('../web/plates.js');
  const state = { data: { features: [] }, boundary: [[0, 0]], study: { center: [0, 0] }, revision: 3 };
  const saved = { units: 42 };
  primeSiteOverview(state, saved);
  assert.equal(siteOverview(state), saved);
  assert.equal(siteOverview({ data: state.data, boundary: state.boundary, study: state.study }), saved);
  assert.notEqual(siteOverview({ ...state, revision: 4 }), saved);
});
