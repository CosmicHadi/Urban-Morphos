import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonGuidance } from '../web/comparison-presentation.js';
test('comparison guidance walks an unsaved first case through saving and a second site without changing records', () => {
  const a = { id: 'a' },
    b = { id: 'b' },
    saved = [],
    records = [];
  assert.equal(comparisonGuidance({ records, saved }).action, 'setup');
  assert.equal(comparisonGuidance({ loaded: true, busy: true, records, saved }).action, 'wait');
  assert.equal(comparisonGuidance({ loaded: true, current: a, records: [a], saved }).action, 'add');
  saved.push(a);
  assert.equal(
    comparisonGuidance({ loaded: true, current: a, records: [a], saved }).action,
    'setup',
  );
  assert.equal(
    comparisonGuidance({ loaded: true, current: b, records: [a, b], saved }).action,
    'add',
  );
  assert.equal(comparisonGuidance({ loaded: true, records: [a], saved }).action, 'recalculate');
  assert.deepEqual(saved, [a]);
  assert.deepEqual(records, []);
});
