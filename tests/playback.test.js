import test from 'node:test';
import assert from 'node:assert/strict';
import { advancePlayback, restartPlayback } from '../web/playback.js';
test('finite timelines reach and hold their last sample without wrapping', () => {
  let value = 2;
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const next = advancePlayback(value, 4);
    value = next.value;
    seen.push(value);
  }
  assert.deepEqual(seen, [3, 4, 4, 4, 4, 4]);
  assert.deepEqual(advancePlayback(4, 4), { value: 4, complete: true });
});
test('fractional day steps clamp the final time and explicit replay restarts', () => {
  assert.deepEqual(advancePlayback(23.5, 23.983333, 0.5), { value: 23.983333, complete: true });
  assert.equal(restartPlayback(23.983333, 23.983333), 0);
  assert.equal(restartPlayback(12, 23.5), 12);
  assert.deepEqual(advancePlayback(0, 0), { value: 0, complete: true });
});
