import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretContext } from '../web/context-interpretation.js';
import { contextCategories } from '../web/context-catalogue.js';
test('every selected tool has a short interpretation tied to actual result values', () => {
  for (const c of contextCategories)
    for (const [id] of c.tools) {
      const r = interpretContext(
        { id, status: 'modelled', stats: [{ label: 'Supported result', value: 12.5, unit: 'm' }] },
        { mode: 'flow' },
      );
      assert.ok(r.summary.includes('12.5 m'), id);
      assert.ok(r.meaning.length > 30, id);
      assert.ok(r.summary.length < 600, id);
      assert.doesNotMatch(r.summary, /NaN|undefined/);
    }
});
test('missing results do not become a zero or invented design conclusion', () => {
  const r = interpretContext({
    id: 'heat',
    status: 'unavailable',
    method: 'No satellite observations.',
  });
  assert.match(r.summary, /not enough/);
  assert.equal(r.meaning, 'No satellite observations.');
});
test('screening results are not described as simulated velocity or puddles', () => {
  assert.match(
    interpretContext({ id: 'wind', status: 'modelled' }, { mode: 'shelter' }).meaning,
    /not a calculated/,
  );
  assert.match(
    interpretContext({ id: 'rain', status: 'modelled' }, { mode: 'screening' }).meaning,
    /does not route/,
  );
});
