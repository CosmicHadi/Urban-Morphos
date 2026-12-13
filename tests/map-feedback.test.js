import test from 'node:test';
import assert from 'node:assert/strict';
import { englishName, englishText, englishProperties } from '../web/english-names.js';
import { defaultOrigin } from '../web/travel-origin.js';
import { contains } from '../web/boundary.js';
import { flowSegmentClear } from '../web/context-animation.js';
import { semanticRamp } from '../web/analysis-semantics.js';
import { contextLegend, contextColour, contextDrawing } from '../web/context-map.js';
test('English labels prefer source translations, retain originals and romanize other scripts', () => {
  const p = { name: 'شارع الشيخ زايد', 'name:en': 'Sheikh Zayed Road', highway: 'primary' };
  assert.equal(englishName(p), 'Sheikh Zayed Road');
  const out = englishProperties(p);
  assert.equal(out.name, 'Sheikh Zayed Road');
  assert.equal(out['name:original'], p.name);
  assert.equal(p.name, 'شارع الشيخ زايد');
  assert.equal(englishText('قناة دبي'), 'Dubai Canal');
  assert.equal(englishName({ name: 'مراسي درايف' }), 'Marasi Drive');
  for (const name of ['شارع السلام', 'Москва', '東京', 'Αθήνα', '서울']) {
    const label = englishName({ name });
    assert.match(label, /[a-z]/i);
    assert.doesNotMatch(label, /[^\x20-\x7e]/);
  }
  assert.equal(englishName({ name: 'Rue de Rivoli', 'name:en': 'Rivoli Street' }), 'Rivoli Street');
});
test('travel origin starts at selected boundary centre and stays inside concave sites', () => {
  assert.deepEqual(
    defaultOrigin(
      [
        [10, 20],
        [12, 20],
        [12, 24],
        [10, 24],
        [10, 20],
      ],
      [0, 0],
    ),
    [11, 22],
  );
  const concave = [
    [0, 0],
    [4, 0],
    [4, 1],
    [1, 1],
    [1, 4],
    [0, 4],
    [0, 0],
  ];
  assert.ok(contains(defaultOrigin(concave, [20, 20]), concave));
});
test('flow traces cannot tunnel across a narrow footprint between grid samples', () => {
  const rings = [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ];
  assert.equal(flowSegmentClear([-1, 0.5], [2, 0.5], [rings]), false);
  assert.equal(flowSegmentClear([-1, 2], [2, 2], [rings]), true);
  const courtyard = [
    rings[0],
    [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.8, 0.8],
      [0.2, 0.8],
      [0.2, 0.2],
    ],
  ];
  assert.equal(flowSegmentClear([0.3, 0.3], [0.7, 0.7], [courtyard]), true);
  assert.equal(flowSegmentClear([-1, 0.5], [2, 0.5], [courtyard]), false);
});
test('analysis scales differ by meaning and map colours agree with legend endpoints', () => {
  const ids = [
    'noise',
    'heat',
    'wind',
    'syntax',
    'pedflow',
    'carflow',
    'isochrones',
    'access',
    'transit',
  ];
  assert.equal(new Set(ids.map((id) => JSON.stringify(semanticRamp({ id })))).size, ids.length);
  for (const id of ids) {
    const features = [0, 1].map((value) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: { value },
    }));
    const l = contextLegend({ id, unit: 'index 0–1', features });
    assert.equal(contextColour(l.min, l), l.ramp[0]);
    assert.equal(contextColour(l.max, l), l.ramp.at(-1));
  }
  assert.deepEqual(
    semanticRamp({ id: 'heat', isDifference: true }),
    semanticRamp({ id: 'noise', isDifference: true }),
  );
});
