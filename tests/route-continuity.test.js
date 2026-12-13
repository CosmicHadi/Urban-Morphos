import test from 'node:test';
import assert from 'node:assert/strict';
import { continuityRows, continuityHTML } from '../web/route-continuity.js';
test('continuity distinguishes uninterrupted gap from equal total exposure', () => {
  const m = {
    speed: 1,
    frames: [
      { hour: 8.5, sunMinutes: 10, gapMinutes: 2, gapMetres: 120, sunMetres: 600 },
      { hour: 9.5, sunMinutes: 10, gapMinutes: 10, gapMetres: 600, sunMetres: 600 },
    ],
  };
  assert.deepEqual(
    continuityRows(m).map((r) => r.fragmentation),
    [0.2, 1],
  );
  assert.match(continuityHTML(m), /fixed-time snapshots/);
});
test('continuity preserves missing and wholly shaded denominators', () => {
  const rows = continuityRows({
    frames: [
      { hour: 12, sunMetres: 0, gapMetres: 0 },
      { hour: 13, sunMetres: null, gapMetres: null },
    ],
  });
  assert.equal(rows[0].fragmentation, null);
  assert.equal(rows[1].fragmentation, null);
});
