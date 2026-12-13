import test from 'node:test';
import assert from 'node:assert/strict';
import { halfCarriageway, sidewalkOffset } from '../web/sidewalk-line.js';
import { segmentCanyon } from '../web/orientation-geometry.js';
import { explainedShare, sampleSD, hwBand, streetBootstrap } from '../web/condition-statistics.js';
import { bestGroup, conditionTable, rowsFromRecords } from '../web/condition-figures.js';

const box = (id, x0, x1, y0, y1, holes = []) => ({ id, shadeKind: 'building', baseHeight: 0, height: 20, method: 'tagged', bounds: [x0, y0, x1, y1], rings: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], ...holes] });
test('carriageway width uses the width tag, then lanes, then the road class', () => {
  assert.equal(halfCarriageway({ width: '10' }), 5);
  assert.equal(halfCarriageway({ lanes: '4' }), 7);
  assert.equal(halfCarriageway({ highway: 'tertiary' }), 3.5);
});
test('the sidewalk line follows a parallel footway, else sits 2 m outside the road edge and clear of facades', () => {
  const pieces = [{ a: [0, 0], b: [100, 0], length: 100, sourceId: 'way/1' }];
  const tags = new Map([['way/1', { highway: 'tertiary', lanes: '2' }]]);
  const walk = { roads: [], foot: [{ a: [0, 7], b: [100, 7], bearing: 90 }], tags };
  assert.equal(sidewalkOffset(pieces, walk, [], 1).source, 'mapped footway');
  assert.ok(Math.abs(sidewalkOffset(pieces, walk, [], 1).offset - 7) < 1e-9);
  const none = { roads: [], foot: [], tags }, built = sidewalkOffset(pieces, none, [], -1);
  assert.equal(built.source, 'constructed from road edge'); assert.ok(Math.abs(built.offset - 5.5) < 1e-9);
  assert.ok(Math.abs(sidewalkOffset(pieces, none, [box('F', 0, 100, 4, 20)], 1).offset - 3) < 1e-9);
});
test('a building with a courtyard keeps the facade beyond the courtyard as the canyon edge', () => {
  const row = { pieces: [{ a: [0, 0], b: [40, 0], length: 40 }] };
  const courtyard = [[10, 20], [30, 20], [30, 30], [10, 30], [10, 20]];
  const result = segmentCanyon(row, [box('L', 0, 40, 10, 40, [courtyard]), box('R', 0, 40, -40, -10)]);
  assert.ok(Math.abs(result.clearGap - 20) < 1e-6);
  assert.equal(result.leftBuildingId, 'L'); assert.equal(result.rightBuildingId, 'R');
});
test('statistics: sample SD, H/W bands, adjusted explained share and reproducible street resampling', () => {
  assert.equal(sampleSD([1]), null); assert.ok(Math.abs(sampleSD([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138) < 1e-3);
  assert.deepEqual([0.1, 0.3, 0.7, 1.5, 3].map(hwBand), [0, 1, 2, 3, 4]);
  assert.ok(explainedShare([1, 1, 9, 9], ['a', 'a', 'b', 'b']) > .99);
  assert.equal(explainedShare([5, 5, 5], ['a', 'b', 'b']), null);
  const rows = [1, 2, 3, 4].map(i => ({ site: 's', street: 'st' + i, v: i }));
  assert.deepEqual(streetBootstrap(rows, r => r.reduce((s, x) => s + x.v, 0) / r.length, { draws: 50 }), streetBootstrap(rows, r => r.reduce((s, x) => s + x.v, 0) / r.length, { draws: 50 }));
});
test('a best group needs five segments and 10% shade; figures read both sidewalks from saved records', () => {
  assert.equal(bestGroup([{ n: 4, mean: 90 }, { n: 6, mean: 8 }]), null);
  assert.equal(bestGroup([{ n: 5, mean: 40 }, { n: 9, mean: 30 }]).mean, 40);
  const record = { cityId: 'dubai-marina', orientationSample: { rows: [{ streetIndex: 0, segment: 1, street: 'A', angle: 10, hw: 1.2 }] },
    conditionSeasons: ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21'].map(date => ({ period: { date }, rows: [{ streetIndex: 0, segment: 1, reporting: [{ 9: [80], 12: [20], 15: [60] }, { 9: [40], 12: [0], 15: [20] }] }] })) };
  const rows = rowsFromRecords([record]);
  assert.equal(rows[0].axis, 'N–S'); assert.equal(rows[0].conditions['2026-03-20/9'].shade, 60);
  assert.match(conditionTable(rows), /n = 1/);
});