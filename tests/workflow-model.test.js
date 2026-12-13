import test from 'node:test';
import assert from 'node:assert/strict';
import {
  workflow,
  calculationKey,
  runStatus,
  invalidateWorkflow,
  rebaseRestoredRuns,
  relocateStudy,
  periodHours,
  compareRuns,
  applyAssumptions,
  correctFeature,
} from '../web/workflow-model.js';
import { project, unproject } from '../web/geometry.js';
import { assessmentExposure } from '../web/assessment-exposure.js';
const state = () => ({
  study: { center: [55, 25] },
  boundaryId: 'b',
  revision: 1,
  date: '2026-03-20',
  data: { features: [] },
});
test('presentation leaves completed run valid; geometry, assessment and calculation changes do not', () => {
  const s = state(),
    run = { options: { date: s.date }, key: calculationKey(s), status: 'Complete' };
  workflow(s).runs.push(run);
  s.is3d = true;
  s.theme = 'dark';
  s.groups = [{ color: '#000000' }];
  assert.equal(runStatus(s, run), 'Complete');
  s.revision++;
  assert.equal(runStatus(s, run), 'Recalculate');
  s.revision--;
  workflow(s).periods.push({ start: '09:00', end: '11:00' });
  assert.equal(runStatus(s, run), 'Recalculate');
});
test('offline restore rebases only matching complete results without reviving outdated records', () => {
  const s = state(),
    run = { options: { date: s.date }, key: calculationKey(s), status: 'Complete' };
  workflow(s).runs = [run];
  s.revision = 7;
  rebaseRestoredRuns(s, 1);
  assert.equal(runStatus(s, run), 'Complete');
  invalidateWorkflow(s, 'changed');
  rebaseRestoredRuns(s, 7);
  assert.equal(run.status, 'Recalculate');
});
test('reference relocation preserves physical dimensions and leaves original coordinates intact', () => {
  const origin = [55, 25],
    coordinates = [
      [0, 0],
      [100, 20],
    ].map((p) => unproject(p, origin)),
    input = {
      study: { center: origin },
      boundary: [...coordinates, coordinates[0]],
      data: { features: [{ geometry: { type: 'LineString', coordinates } }] },
    };
  const before = structuredClone(input),
    moved = relocateStudy(input, { center: [51, 26] });
  assert.deepEqual(input, before);
  const p = moved.data.features[0].geometry.coordinates.map((p) => project(p, [51, 26]));
  assert.ok(Math.abs(p[1][0] - 100) < 1e-7);
  assert.ok(Math.abs(p[1][1] - 20) < 1e-7);
});
test('source corrections retain original input and invalidate completed results', () => {
  const s = state();
  s.data.features = [{ id: 'a', properties: { kind: 'building', height: 10, displayHeight: 10 } }];
  const original = s.data;
  correctFeature(s, 'a', 'height', 15, 'observed');
  assert.equal(original.features[0].properties.height, 10);
  assert.equal(s.data.features[0].properties.height, 15);
  assert.equal(workflow(s).originalData, original);
  assert.equal(workflow(s).corrections[0].before, 10);
  assert.throws(() => applyAssumptions(s, { solarWindow: [16, 8] }));
});
test('connected-route exposure joins sun intervals across segment boundaries and unions activity periods', () => {
  const origin = [55, 25],
    p = {
      study: { center: origin },
      settings: { interval: 60 },
      open: [
        [
          [
            [-1, -1],
            [101, -1],
            [101, 2],
            [-1, 2],
            [-1, -1],
          ],
        ],
      ],
    },
    assessment = {
      id: 'a',
      name: 'route',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [50, 0],
          [100, 0],
        ].map((v) => unproject(v, origin)),
      },
    },
    frame = { hour: 9.5, weight: 1, shadow: [] };
  const r = assessmentExposure(p, { frames: [frame] }, assessment, [
    { assessmentId: 'a', start: '09:00', end: '10:00' },
    { assessmentId: 'a', start: '09:30', end: '10:00' },
  ]);
  assert.equal(r.shadePercent, 0);
  assert.ok(Math.abs(r.longestExposed - 100) < 1e-6);
  assert.equal(r.activeHours, 1);
  assert.equal(r.rows.length, 1);
  assert.throws(() => periodHours({ start: '22:00', end: '06:00' }));
});
test('incompatible dates, extents and methods are never silently paired', () => {
  const a = { settings: { date: '2026-03-20', method: 'm' }, extentKey: 'a', location: [1, 2] },
    b = structuredClone(a);
  assert.equal(compareRuns(a, b).compatible, true);
  b.extentKey = 'b';
  b.settings.date = '2026-06-21';
  assert.deepEqual(compareRuns(a, b).differences, ['date', 'extent']);
});

test('assessments without eligible ground report missing exposure rather than zero shade', () => {
  const origin = [55, 25],
    assessment = {
      id: 'out',
      name: 'Outside',
      geometry: {
        type: 'LineString',
        coordinates: [
          [200, 200],
          [300, 200],
        ].map((v) => unproject(v, origin)),
      },
    },
    p = {
      study: { center: origin },
      settings: { interval: 60 },
      open: [
        [
          [
            [0, 0],
            [100, 0],
            [100, 100],
            [0, 100],
            [0, 0],
          ],
        ],
      ],
    };
  const r = assessmentExposure(
    p,
    { frames: [{ hour: 9.5, start: 9, end: 10, weight: 1, shadow: [] }] },
    assessment,
  );
  assert.equal(r.shadePercent, null);
  assert.equal(r.shadeHours, null);
  assert.equal(r.longestExposed, null);
  assert.deepEqual(r.rows[0].eligibleIntervals, []);
});
