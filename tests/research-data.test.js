import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convert, fromGeoJSON } from '../web/osm.js';
import { circle, square, contains } from '../web/boundary.js';
import {
  prepareSite,
  summarizeSite,
  layerFeatures,
  featureColor,
  geometryCSV,
  exportGeometry,
} from '../web/research-data.js';
const study = { id: 'dubai', name: 'Dubai', center: [55.3335, 25.2215], tz: 4 },
  boundary = circle(study.center, 500);
const raw = convert(
  JSON.parse(readFileSync(new URL('../web/al-jaddaf-osm.json', import.meta.url))),
  study,
);
test('existing-site workflow clips real geometry and uses accepted default heights as analytical model inputs', () => {
  const data = prepareSite(raw, boundary, study),
    summary = summarizeSite(data, boundary, study);
  assert.ok(summary.buildings > 100);
  assert.ok(summary.roadLength > 1000);
  assert.ok(summary.area > 780000 && summary.area < 790000);
  const buildings = layerFeatures(data, 'buildings');
  assert.equal(buildings.length, summary.buildings);
  for (const f of data.features)
    if (f.geometry.type === 'LineString')
      for (const p of f.geometry.coordinates) assert.ok(contains(p, boundary));
  assert.equal(
    summary.heights.tagged +
      summary.heights.levels +
      summary.heights.proxy +
      summary.heights.estimated,
    summary.buildings,
  );
  assert.ok(summary.heights.estimated > 0);
  assert.ok(Number.isFinite(summary.heights.median));
  assert.ok(layerFeatures(data, 'walk').every((f) => f.properties.kind === 'road'));
});
test('street orientation layer uses clipped individual segment axes and separates buildings', () => {
  const data = prepareSite(raw, boundary, study),
    streets = layerFeatures(data, 'street-axis');
  assert.ok(streets.length > 0);
  for (const f of streets) {
    assert.equal(f.geometry.coordinates.length, 2);
    assert.ok(
      f.properties.metrics.orientation.value >= 0 && f.properties.metrics.orientation.value < 180,
    );
    assert.match(featureColor(f, 'street-axis'), /^hsl/);
  }
});
test('CSV preserves supported values, labels estimated default heights, quotes values and neutralises formulas', () => {
  const b = square(study.center, 100),
    r = b.map(([x, y]) => [x, y]);
  const data = prepareSite(
    fromGeoJSON(
      {
        type: 'FeatureCollection',
        features: [
          {
            id: '=1+1',
            properties: { kind: 'building', source: 'Quoted "source", name' },
            geometry: { type: 'Polygon', coordinates: [r] },
          },
        ],
      },
      study,
    ),
    b,
    study,
  );
  const csv = geometryCSV(data, study, 'boundary-1');
  assert.match(csv, /height_m/);
  assert.doesNotMatch(csv, /display_proxy|height_status|inferred_height/);
  assert.match(csv, /"'=1\+1"/);
  assert.match(csv, /Quoted ""source"", name/);
  assert.doesNotMatch(csv, /Display-only/);
  assert.match(csv, /estimated default/);
  const row = data.features[0];
  assert.equal(row.properties.heightProxy, false);
  assert.equal(summarizeSite(data, b, study).heights.median, 9);
});

test('GeoJSON export contains numeric geometry without input-classification fields', () => {
  const data = prepareSite(raw, boundary, study),
    out = exportGeometry(data, { boundaryId: 'study-1' });
  assert.equal(out.features.length, data.features.length);
  for (const f of out.features) {
    for (const key of [
      'heightProxy',
      'heightStatus',
      'heightMethod',
      'displayHeight',
      'status',
      'validation',
    ])
      assert.equal(key in f.properties, false, key);
    for (const metric of Object.values(f.properties.metrics))
      assert.deepEqual(Object.keys(metric), ['value', 'unit']);
  }
  assert.equal(out.metadata.boundaryId, 'study-1');
  assert.ok(
    out.features.some(
      (f) =>
        f.properties.kind === 'building' &&
        f.properties.height_basis === 'estimated default' &&
        f.properties.height_m > 0,
    ),
  );
});
