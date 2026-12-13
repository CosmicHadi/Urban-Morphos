// A small application-wide concurrency gate: queued work is cancellable before source transfer.
let running = 0,
  sequence = 0;
const queue = [],
  LIMIT = 2;
export function runtimeWorkerURL(url) {
  return typeof window !== 'undefined' && window.URBAN_BUNDLED_RUNTIME
    ? new URL('/runtime/' + new URL(url, location.href).pathname.split('/').at(-1), location.href)
    : url;
}
function drain() {
  queue.sort((a, b) => b.priority - a.priority || a.sequence - b.sequence);
  while (running < LIMIT && queue.length) {
    const task = queue.shift();
    if (!task.closed) task.start();
  }
}
export class ResearchWorker {
  constructor(url, { priority = 2 } = {}) {
    this.url = runtimeWorkerURL(url);
    this.priority = priority;
    this.sequence = sequence++;
    this.closed = false;
    this.worker = null;
    this.started = false;
    this.messages = [];
    this.onmessage = null;
    this.onerror = null;
  }
  postMessage(message, transfer) {
    if (this.closed) return;
    this.messages.push([message, transfer]);
    if (this.worker && this.started) this.flush();
    else if (!queue.includes(this)) {
      queue.push(this);
      drain();
    }
  }
  flush() {
    for (const [message, transfer] of this.messages.splice(0))
      this.worker.postMessage(message, transfer || []);
  }
  start() {
    if (this.closed) return;
    running++;
    this.started = true;
    try {
      if (!this.worker) {
        this.worker = new Worker(this.url, { type: 'module' });
        this.worker.onmessage = (e) => {
          if (!this.closed) this.onmessage?.(e);
        };
        this.worker.onerror = (e) => {
          if (!this.closed) this.onerror?.(e);
          this.terminate();
        };
      }
      this.flush();
    } catch (e) {
      this.onerror?.({ message: e.message });
      this.terminate();
    }
  }
  release() {
    if (this.closed || !this.started) return;
    this.started = false;
    running--;
    drain();
  }
  terminate() {
    if (this.closed) return;
    this.closed = true;
    this.messages = [];
    const index = queue.indexOf(this);
    if (index >= 0) queue.splice(index, 1);
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.started) {
      this.started = false;
      running--;
    }
    drain();
  }
}
export const researchWorkerStatus = () => ({ running, queued: queue.length, limit: LIMIT });
