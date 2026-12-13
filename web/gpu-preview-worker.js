import { gpuShadePreview } from './gpu-shadow-preview.js';
self.onmessage = ({ data }) => {
  try {
    const result = gpuShadePreview(data.prepared, data.date, {
      resolution: data.resolution || 512,
      onProgress: (done, total) => self.postMessage({ type: 'progress', done, total }),
    });
    self.postMessage({ type: 'result', result }, result.seconds ? [result.seconds.buffer] : []);
  } catch (e) {
    self.postMessage({ type: 'result', result: { supported: false, reason: e.message } });
  }
};
