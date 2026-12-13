import test from 'node:test';
import assert from 'node:assert/strict';
import { ResearchWorker, researchWorkerStatus } from '../web/research-worker-pool.js';
test('pool limits concurrency, prioritizes queued work and cancels before sending input', () => {
  const original = globalThis.Worker,
    created = [];
  globalThis.Worker = class {
    constructor(url) {
      this.url = url;
      created.push(this);
    }
    postMessage(m) {
      this.input = m;
    }
    terminate() {
      this.dead = true;
    }
  };
  try {
    const a = new ResearchWorker('a'),
      b = new ResearchWorker('b'),
      c = new ResearchWorker('c', { priority: 1 }),
      d = new ResearchWorker('d', { priority: 3 });
    for (const w of [a, b, c, d]) w.postMessage(w.url);
    assert.equal(created.length, 2);
    assert.deepEqual(researchWorkerStatus(), { running: 2, queued: 2, limit: 2 });
    a.terminate();
    assert.equal(created[2].url, 'd');
    c.terminate();
    b.terminate();
    d.terminate();
    assert.deepEqual(researchWorkerStatus(), { running: 0, queued: 0, limit: 2 });
  } finally {
    globalThis.Worker = original;
  }
});
test('worker constructor failure releases its slot and reports an actionable error', () => {
  const original = globalThis.Worker;
  globalThis.Worker = class {
    constructor() {
      throw Error('worker blocked');
    }
  };
  try {
    let error = '';
    const w = new ResearchWorker('blocked');
    w.onerror = (e) => (error = e.message);
    w.postMessage({});
    assert.equal(error, 'worker blocked');
    assert.equal(researchWorkerStatus().running, 0);
  } finally {
    globalThis.Worker = original;
  }
});
test('idle compiled workers release capacity and reacquire before receiving new work', () => {
  const original = globalThis.Worker,
    created = [];
  globalThis.Worker = class {
    constructor(url) {
      this.url = url;
      this.messages = [];
      created.push(this);
    }
    postMessage(m) {
      this.messages.push(m);
    }
    terminate() {
      this.dead = true;
    }
  };
  try {
    const a = new ResearchWorker('reusable'),
      b = new ResearchWorker('b'),
      c = new ResearchWorker('c');
    a.postMessage(1);
    b.postMessage(2);
    c.postMessage(3);
    a.release();
    assert.equal(created.length, 3);
    assert.equal(researchWorkerStatus().running, 2);
    a.postMessage(4);
    assert.deepEqual(created[0].messages, [1]);
    b.terminate();
    assert.deepEqual(created[0].messages, [1, 4]);
    assert.equal(created.length, 3);
    a.release();
    a.terminate();
    c.terminate();
    assert.deepEqual(researchWorkerStatus(), { running: 0, queued: 0, limit: 2 });
  } finally {
    globalThis.Worker = original;
  }
});
