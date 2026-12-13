import test from 'node:test';
import assert from 'node:assert/strict';
import { thermalDiagnostics, thermalResearchHTML } from '../web/thermal-research.js';
import { shadeResearchHTML } from '../web/shade-research.js';
const row = (hour, temperature, extra = {}) => ({
  month: 6,
  day: 21,
  hour,
  temperature,
  humidity: 70,
  speed: 0.5,
  ghi: 700,
  ...extra,
});
test('thermal diagnostics separate missing, zero, compound denominators and consecutive support', () => {
  const d = thermalDiagnostics({
    rows: [
      row(1, 35),
      row(2, 36),
      row(3, null),
      row(4, 38),
      row(6, 38),
      row(7, 0),
      row(8, 35, { humidity: null }),
    ],
  });
  assert.equal(d.n, 6);
  assert.equal(d.hotHours, 5);
  assert.equal(d.longestHotHours, 2);
  assert.equal(d.jointN, 5);
  assert.equal(d.compoundHours, 4);
  assert.equal(d.months[5].hotHours, 5);
  assert.equal(d.months[0].hotPercent, null);
});
test('thermal sensitivity changes the result without changing input observations', () => {
  const c = { rows: [row(12, 31), row(13, 34), row(14, 39)] };
  assert.equal(thermalDiagnostics(c, { temperature: 32 }).hotHours, 2);
  assert.equal(thermalDiagnostics(c, { temperature: 38 }).hotHours, 1);
  assert.equal(c.rows[0].temperature, 31);
});
test('missing hours and month transitions cannot extend consecutive hot runs', () => {
  const d = thermalDiagnostics({
    rows: [row(24, 38), row(1, 38, { month: 7, day: 1 }), row(2, 38, { month: 7, day: 1 })],
  });
  assert.equal(d.longestHotHours, 2);
  assert.equal(thermalDiagnostics({ rows: [] }).hotPercent, null);
});
test('research graphics retain units and do not turn screening into comfort', () => {
  const html = thermalResearchHTML({ rows: [row(1, 35)], source: 'A&B', year: '2025' });
  assert.match(html, /not a physiological stress category/);
  assert.match(html, /Local UTCI is not calculated/);
  assert.match(html, /A&amp;B/);
  assert.match(html, /P10–P90/);
});
test('shade graphics keep orientation strata and missing H W out of paired analysis', () => {
  const html = shadeResearchHTML({
    routes: [{ name: 'Route', bucket: 'N–S', sampledLength: 100, fraction: 0.1, hw: null }],
    longestSpatialGapMetres: 80,
  });
  assert.match(html, /100.0%/);
  assert.match(html, /Undefined/);
  assert.match(html, /80.0 m/);
  assert.match(html, /not independent neighbourhood/);
});
