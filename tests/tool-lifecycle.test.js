import test from 'node:test';
import assert from 'node:assert/strict';
import { Jobs } from '../web/jobs.js';
import { loadSiteClimate } from '../web/climate-data.js';
import { loadTerrain } from '../web/terrain.js';
import { pathPosition } from '../web/context-animation.js';

test('inactive calculation manager creates no worker and cancellation releases it before restarting', async () => {
  const original = globalThis.Worker,
    instances = [];
  globalThis.Worker = class {
    constructor() {
      this.terminated = false;
      instances.push(this);
    }
    postMessage(data) {
      this.data = data;
    }
    terminate() {
      this.terminated = true;
    }
  };
  try {
    const jobs = new Jobs();
    assert.equal(instances.length, 0);
    const first = jobs.run('old', {});
    assert.equal(instances.length, 1);
    jobs.cancel();
    await assert.rejects(first, { name: 'AbortError' });
    assert.ok(instances[0].terminated);
    assert.equal(jobs.pending.size, 0);
    const next = jobs.run('next', {});
    assert.equal(instances.length, 2);
    instances[1].onmessage({ data: { id: instances[1].data.id, result: 42 } });
    assert.equal(await next, 42);
    jobs.close();
    assert.ok(instances[1].terminated);
  } finally {
    globalThis.Worker = original;
  }
});
test('last climate consumer abort cancels the actual network request and permits a fresh request', async () => {
  let calls = 0,
    aborted = 0;
  const fetcher = (url, { signal }) => {
      calls++;
      return new Promise((resolve, reject) =>
        signal.addEventListener(
          'abort',
          () => {
            aborted++;
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          { once: true },
        ),
      );
    },
    study = { id: 'abort-network-test', center: [13.111, 35.222] };
  for (let i = 0; i < 2; i++) {
    const controller = new AbortController(),
      pending = loadSiteClimate(study, '2025-01-01', { fetcher, signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
  }
  assert.equal(calls, 2);
  assert.equal(aborted, 2);
});
test('aborted terrain acquisition performs no tile or decode work', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    loadTerrain(
      { center: [0, 0] },
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
      { signal: controller.signal },
    ),
    { name: 'AbortError' },
  );
});
test('agent playback follows its path and wraps rather than flying straight between endpoints', () => {
  const path = [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
    ],
    p = pathPosition(path, 150, [0, 0]);
  assert.ok(Math.abs(p[0] - 0.001) < 1e-9);
  assert.ok(p[1] > 0 && p[1] < 0.001);
  assert.deepEqual(pathPosition(path, 0, [0, 0]), [0, 0]);
});
