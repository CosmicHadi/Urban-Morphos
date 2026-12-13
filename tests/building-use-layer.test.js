import test from 'node:test';
import assert from 'node:assert/strict';
import { buildingUseLayer } from '../web/building-use-layer.js';
test('building-use map preserves evidence, unknown categories and opaque model heights', () => {
  const source = {
    rows: [
      { label: 'Residential', value: 1 },
      { label: 'Unknown', value: 1 },
    ],
    method: 'Recorded tags or contextual estimate',
    features: [
      {
        id: 'a',
        properties: {
          category: 'Residential',
          displayHeight: 18,
          useInferred: true,
          useConfidence: 'contextual',
        },
        geometry: { type: 'Polygon', coordinates: [] },
      },
      {
        id: 'b',
        properties: { category: 'Unknown', displayHeight: 9 },
        geometry: { type: 'Polygon', coordinates: [] },
      },
    ],
  };
  const layer = buildingUseLayer(source, 'site');
  assert.equal(layer.features[0].properties.useInferred, true);
  assert.equal(layer.features[0].properties.statHeight, 18);
  assert.equal(layer.features[1].properties.statLabel, 'Unknown');
  assert.notEqual(layer.rows[0].color, layer.rows[1].color);
  assert.equal(source.features[0].properties.statColor, undefined);
});
