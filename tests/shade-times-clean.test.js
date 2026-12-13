import test from 'node:test';
import assert from 'node:assert/strict';
import { shadeTimes } from '../web/shade-engine.js';
test('irregular sunrise produces clean half-hour samples with exact daylight weights', () => {
  for (const minutes of [60, 120, 180]) {
    const start = 6.0183,
      end = 17.9917,
      times = shadeTimes(start, end, minutes);
    assert(times.length > 0);
    assert(times.every((t) => Number.isInteger(t.hour * 2) && t.hour > start && t.hour < end));
    assert(Math.abs(times.reduce((s, t) => s + t.weight, 0) - (end - start)) < 1e-10);
    for (let i = 1; i < times.length; i++) {
      assert.equal(times[i].hour - times[i - 1].hour, minutes / 60);
      assert.equal(times[i].start, times[i - 1].end);
    }
  }
});
