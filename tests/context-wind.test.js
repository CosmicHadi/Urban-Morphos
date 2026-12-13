import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { computeWind } from '../web/context-wind.js';
import { unproject } from '../web/geometry.js';
const origin = [55, 25],
  geo = (p) => unproject(p, origin),
  ring = (a, b, c, d) =>
    [
      [a, b],
      [c, b],
      [c, d],
      [a, d],
      [a, b],
    ].map(geo);
const context = (features = []) => ({
  study: { center: origin },
  boundary: ring(-100, -100, 100, 100),
  features,
});
const block = (props = {}) => ({
  type: 'Feature',
  properties: { kind: 'building', height: '15', ...props },
  geometry: { type: 'Polygon', coordinates: [ring(-10, -35, 10, 35)] },
});
test('free-field ratio stays near one, wind from north flows south and reverses', () => {
  for (const direction of [0, 180]) {
    const r = computeWind(context(), { resolution: 'fast', direction });
    assert.equal(r.status, 'modelled');
    assert.ok(r.animation.cells.length > 100);
    assert.ok(r.animation.cells.every((c) => Math.abs(c.value - 1) < 0.001));
    assert.ok(r.animation.cells.every((c) => (direction === 0 ? c.vy < -0.99 : c.vy > 0.99)));
    assert.ok(r.animation.cells.every((c) => Math.abs(c.vx) < 1e-6));
  }
});
test('supported building causes resolved wake and acceleration, unknown height excluded', () => {
  const r = computeWind(context([block()]), { resolution: 'fast', direction: 270 });
  assert.equal(r.status, 'modelled');
  assert.ok(r.animation.cells.some((c) => c.value < 0.7));
  assert.ok(r.animation.cells.some((c) => c.value > 1.05));
  const unknown = computeWind(context([block({ heightProxy: true })]), {
    resolution: 'fast',
    direction: 270,
  });
  assert.ok(unknown.animation.cells.every((c) => Math.abs(c.value - 1) < 0.001));
  assert.match(unknown.limitations.join(' '), /Unknown building heights/);
});
test('eight-direction output retains fields, bounded grids and comfort is honest', () => {
  const r = computeWind(context(), { resolution: 'fast', directions: 8, steps: 1e9 });
  assert.equal(r.animation.directions.length, 8);
  assert.equal(r.stats.find((s) => s.label === 'Solver steps per direction').value, 512);
  assert.ok(r.animation.directions.every((d) => d.cells.every((c) => Number.isFinite(c.value))));
  assert.equal(computeWind(context(), { mode: 'comfort' }).status, 'unavailable');
});
test('disposable worker termination cancels synchronous solver', async () => {
  const moduleUrl = new URL('../web/context-wind.js', import.meta.url).href;
  const worker = new Worker(
    `const {parentPort}=require('node:worker_threads');(async()=>{const {computeWind}=await import(${JSON.stringify(moduleUrl)});parentPort.postMessage('ready');while(true)computeWind(${JSON.stringify(context([block()]))},{resolution:'fine',directions:8,steps:512});})();`,
    { eval: true },
  );
  await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  const start = Date.now();
  await worker.terminate();
  assert.ok(Date.now() - start < 3000);
});
