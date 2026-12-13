import test from 'node:test';
import assert from 'node:assert/strict';
import { roadLineWeight, roadWidthExpression } from '../web/road-styling.js';
import { shouldHeat, contextHeatField } from '../web/context-map.js';
test('road hierarchy has restrained distinct major, local and pedestrian line weights', () => {
  const w = ['motorway', 'primary', 'tertiary', 'residential', 'footway'].map((highway) =>
    roadLineWeight({ highway }),
  );
  assert.ok(w.every((n, i) => n > 0 && n <= 2.4 && (!i || n < w[i - 1])));
  assert.equal(roadWidthExpression[0], 'interpolate');
});
test('walking access uses a smooth display field while source network values remain unchanged', () => {
  const features = [0, 10].map((value, i) => ({
      type: 'Feature',
      properties: { value },
      geometry: {
        type: 'LineString',
        coordinates: [
          [i * 0.0008, 0.0001],
          [i * 0.0008, 0.0009],
        ],
      },
    })),
    result = { id: 'walkability', unit: 'reachable service categories', features },
    boundary = [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
      [0, 0.001],
      [0, 0],
    ],
    before = JSON.stringify(features);
  assert.equal(shouldHeat(result), true);
  const field = contextHeatField({ boundary, data: { features: [] } }, result, { size: 64 });
  assert.ok([...field.values].filter(Number.isFinite).every((v) => v >= 0 && v <= 10));
  assert.equal(JSON.stringify(features), before);
});
