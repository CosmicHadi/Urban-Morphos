export class Jobs {
  constructor() {
    this.worker = null;
    this.pending = new Map();
    this.sequence = 0;
  }
  start() {
    if (this.worker) return;
    this.worker = new Worker(new URL('./analysis-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      const p = this.pending.get(data.id);
      if (!p) return;
      this.pending.delete(data.id);
      data.error ? p.reject(Error(data.error)) : p.resolve(data.result);
    };
    this.worker.onerror = () => this.cancel('Calculation worker unavailable. Retry the tool.');
  }
  run(job, state, options = {}) {
    this.start();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, job, state, options });
    });
  }
  cancel(message = 'Calculation cancelled') {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.pending.values()) p.reject(new DOMException(message, 'AbortError'));
    this.pending.clear();
  }
  close() {
    this.cancel();
  }
}
