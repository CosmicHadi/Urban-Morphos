import test from 'node:test';
import assert from 'node:assert/strict';
import { recordResearchArtifact, availableResearchArtifacts } from '../web/research-artifacts.js';
test('Completed studies retain measured values and dates only for the matching site revision', () => {
  const s = { boundaryId: 'a', revision: 1 };
  recordResearchArtifact(
    s,
    'shade',
    {
      date: '2026-06-21',
      meanFraction: 0.4,
      areaMean: 0.25,
      daylightHours: 13,
      streetGroups: [{ hwMin: 0.4, hwMax: 1.8 }],
    },
    {
      buildings: [{}, {}],
      supported: 1,
      settings: { interval: 60 },
      source: { source: 'Test geometry' },
    },
  );
  let a = availableResearchArtifacts(s);
  assert.equal(a.values.pedestrian_shade_percent, 40);
  assert.equal(a.values.ground_shade_percent, 25);
  assert.equal(a.coverage.pedestrian_shade_percent, 50);
  assert.equal(a.values.canyon_hw_max, 1.8);
  assert.equal(a.provenance.shade.date, '2026-06-21');
  s.revision++;
  assert.deepEqual(availableResearchArtifacts(s).values, {});
});
test('Street-cut comparison retains null shade and selects closest actual noon frame', () => {
  const s = { boundaryId: 'b', revision: 2 };
  recordResearchArtifact(s, 'street', {
    date: '2026-03-20',
    spacing: 50,
    sections: [
      {
        hw: 0.8,
        name: 'Test street',
        missingHeights: 0,
        frames: [
          { hour: 10, shadedFraction: 0.2 },
          { hour: 12, shadedFraction: 0.6 },
        ],
      },
      { hw: null, missingHeights: 1, frames: [{ hour: 12, shadedFraction: null }] },
    ],
  });
  const a = availableResearchArtifacts(s);
  assert.equal(a.values.cut_1_shade_noon, 60);
  assert.equal(a.values.cut_2_shade_noon, null);
  assert.equal(a.coverage.cut_2_shade_noon, 0);
  assert.equal(a.provenance.street.spacing, 50);
});
