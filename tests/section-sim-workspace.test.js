import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionTimeIndex, sectionStudyCSV } from '../web/section-sim-workspace.js';
test('street timeline finds a supplied local hour rather than assuming a24row array', () => {
  const hours = [{ hour: 0 }, { hour: 1 }, { hour: 1 }, { hour: 3 }, { hour: 12 }, { hour: 23 }];
  assert.equal(sectionTimeIndex(hours, 12), 4);
  assert.equal(sectionTimeIndex(hours, 2), 1);
  assert.equal(sectionTimeIndex([], 12), 0);
});
test('street table contains allthreecasehours, real timestamps, missing values and safe source names', () => {
  const frame = {
      hour: 12,
      label: '12:00',
      timestamp: Date.UTC(2026, 5, 21, 8),
      shadedFraction: 0.5,
      wind: { referenceSpeed: 3, crossSpeed: 2, alongSpeed: 1, maxSpeed: 4, status: 'modelled' },
    },
    study = {
      date: '2026-06-21',
      sections: Array.from({ length: 3 }, (_, i) => ({
        id: 's' + i,
        name: i ? 'Street ' + i : '=untrusted',
        typology: 'residential',
        roadBearing: 90,
        width: 20,
        height: i ? 15 : null,
        hw: i ? 0.75 : null,
        widthMethod: 'GISgap',
        frames: [frame, { ...frame, hour: 13, label: '13:00' }],
      })),
    },
    csv = sectionStudyCSV(study, 'Dubai');
  assert.equal(csv.trim().split('\r\n').length, 7);
  assert.match(csv, /2026-06-21T08:00:00.000Z/);
  assert.match(csv, /'=untrusted/);
  assert.match(csv, /"height_width_ratio"/);
  assert.doesNotMatch(csv, /NaN|Infinity|undefined/);
});
