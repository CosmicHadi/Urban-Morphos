import test from 'node:test';
import assert from 'node:assert/strict';
import {
  radiantMRT,
  utci,
  utciCategory,
  matchRadiantWeather,
  radiantExposure,
  radiantExposureHTML,
  radiantExposureCSV,
} from '../web/radiant-exposure.js';
import { solarTimestamp } from '../web/solar-time.js';
import { thermalRows, thermalExposureHTML, thermalExposureCSV } from '../web/thermal-exposure.js';
test('UTCI matches published reference example and preserves input limits', () => {
  assert.ok(Math.abs(utci(25, 25, 1, 50) - 24.6) < 0.05);
  for (const args of [
    [25, 25, 0, 50],
    [25, 25, 18, 50],
    [51, 51, 1, 50],
    [25, 100, 1, 50],
    [25, 25, 1, 101],
    [null, 25, 1, 50],
    [40, 40, 1, 100],
  ])
    assert.equal(utci(...args), null);
  assert.equal(utciCategory(26), 'No thermal stress');
  assert.equal(utciCategory(26.1), 'Moderate heat stress');
});
test('UTCI JS translation preserves upstream Python expression across hot and cold fixtures', () => {
  for (const [args, expected] of [
    [[0, 0, 1, 50], -0.8200674401509809],
    [[30, 60, 2, 50], 37.03762521826429],
    [[40, 50, 3, 30], 42.51828157370774],
    [[-10, -5, 5, 70], -26.174467296718557],
  ])
    assert.ok(Math.abs(utci(...args) - expected) < 1e-9);
});
test('MRT radiation scenario preserves equilibrium, missingness and direct shade effect', () => {
  const a = { temperature: 30, dni: 800, dhi: 100, ghi: 700 };
  assert.ok(radiantMRT(a) > radiantMRT({ ...a, shade: 1 }));
  assert.ok(Math.abs(radiantMRT({ ...a, dni: 0, dhi: 0, ghi: 0 }) - 30) < 1e-10);
  assert.equal(radiantMRT({ ...a, dni: null }), null);
  assert.equal(radiantMRT({ ...a, shade: 2 }), null);
  assert.ok(radiantMRT({ ...a, shade: 1 }) > 30);
});
test('reference weather aligns LAST with radiation midpoint, not raw solar clock', () => {
  const study = { id: 'dubai', center: [55.3, 25.2] },
    date = '2026-06-21',
    hour = 12.5,
    local = new Date(solarTimestamp(date, hour, study) + 4 * 3600000),
    clock = local.getUTCHours(),
    row = { month: 6, day: 21, hour: clock + 1, temperature: 35 };
  assert.equal(matchRadiantWeather({ timezone: 4, rows: [row] }, date, hour, study), row);
  assert.equal(matchRadiantWeather({ rows: [row] }, date, hour, study), null);
  assert.equal(
    matchRadiantWeather({ timezone: 4, rows: [{ ...row, month: 12 }] }, date, hour, study),
    null,
  );
});
test('Dubai clock time selects the corresponding local weather hour', () => {
  const study = { center: [55.3, 25.2] };
  const row = { month: 6, day: 21, hour: 13, temperature: 35 };
  assert.equal(matchRadiantWeather({ timezone: 4, rows: [row] }, '2026-06-21', 12.5, study, 'Asia/Dubai'), row);
});
test('thermal section renders calculated UTCI rows', () => {
  const result = { date: '2026-06-21', timeBasis: 'Asia/Dubai', studyName: 'Dubai Marina' };
  const radiant = { frames: [{ hour: 12.5, shadeFraction: 0.4, temperature: 35,
    wind10m: 2, sunUTCI: 43, shadeUTCI: 37 }] };
  assert.equal(thermalRows(result, radiant).length, 1);
  assert.match(thermalExposureHTML(result, radiant), /Shaded UTCI/);
  assert.match(thermalExposureCSV(result, radiant), /"Dubai Marina"/);
  assert.doesNotMatch(thermalExposureHTML(result, null), /<tbody><tr><th>2026/);
});
test('MRT and UTCI scenarios remain distinct from observed comfort and missing weather', () => {
  const p = { study: { id: 'dubai', center: [55.3, 25.2] } },
    r = { date: '2026-06-21', frames: [{ hour: 12.5 }], atTime: [0.5] },
    missing = radiantExposure(p, r, null);
  assert.equal(missing.validMRT, 0);
  const rows = Array.from({ length: 24 }, (_, i) => ({
      month: 6,
      day: 21,
      hour: i + 1,
      temperature: 32,
      humidity: 40,
      speed: 2,
      dni: 700,
      dhi: 100,
      ghi: 650,
    })),
    c = { timezone: 4, rows, source: 'A&B', year: '2025' },
    d = radiantExposure(p, r, c);
  assert.equal(d.validMRT, 1);
  assert.equal(d.validUTCI, 1);
  assert.ok(d.frames[0].sunMRT > d.frames[0].networkMRT);
  assert.ok(d.frames[0].networkMRT > d.frames[0].shadeMRT);
  const html = radiantExposureHTML(p, r, c);
  assert.match(html, /A&amp;B/);
  assert.match(html, /not SOLWEIG/);
  assert.match(html, /Local LBM velocities are not substituted/);
  assert.match(html, /not an observation of the selected study day/);
});
test('radiant CSV includes scenario assumptions and preserves null values as blanks', () => {
  const csv = radiantExposureCSV(
    { study: { center: [55.3, 25.2] } },
    { date: '2026-06-21', frames: [{ hour: 12.5 }], atTime: [0] },
    null,
  );
  assert.match(csv, /network_energy_equivalent_mrt_c/);
  assert.match(csv, /shortwave_absorptivity/);
  assert.match(csv, /"false","false"/);
  assert.match(csv, /"","","",""/);
  assert.doesNotMatch(csv, /NaN|undefined/);
});
