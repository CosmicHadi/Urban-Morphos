import test from 'node:test';
import assert from 'node:assert/strict';
import { watchBasemap } from '../web/basemap-health.js';
function fakeMap() {
  const events = new Map(),
    loaded = new Set();
  return {
    loaded,
    on(t, f) {
      if (!events.has(t)) events.set(t, new Set());
      events.get(t).add(f);
    },
    off(t, f) {
      events.get(t)?.delete(f);
    },
    isSourceLoaded(id) {
      return loaded.has(id);
    },
    emit(t, e = {}) {
      for (const f of [...(events.get(t) || [])]) f(e);
    },
  };
}
test('basemap handover waits for every source and recovers from later tile errors', () => {
  const map = fakeMap();
  let ready = 0,
    failed = 0;
  const stop = watchBasemap(map, ['free-a', 'free-b'], {
    onReady: () => ready++,
    onFailure: () => failed++,
  });
  map.loaded.add('free-a');
  map.emit('idle');
  assert.equal(ready, 0);
  map.loaded.add('free-b');
  map.emit('idle');
  assert.equal(ready, 1);
  map.emit('error', { sourceId: 'analysis' });
  assert.equal(failed, 0);
  map.emit('error', { sourceId: 'free-a' });
  assert.equal(failed, 1);
  map.emit('error', { sourceId: 'free-b' });
  assert.equal(failed, 1);
  stop();
});
test('stalled basemap tiles keep the fallback instead of leaving a partial map', async () => {
  let failures = 0;
  const map = fakeMap();
  watchBasemap(map, ['free-a'], {
    timeout: 5,
    onReady: () => assert.fail('not loaded'),
    onFailure: () => failures++,
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(failures, 1);
  map.loaded.add('free-a');
  map.emit('idle');
  assert.equal(failures, 1);
});
