import { contextUnderlay } from './map-academic-overlays.js';
import { indexScene } from './scene-index.js';

self.onmessage = ({ data }) => {
  const { id, input } = data;
  try {
    const result = indexScene(input, (done, total, label) =>
      self.postMessage({ id, type: 'progress', done, total: total + 1, label }),
    );
    self.postMessage({
      id,
      type: 'progress',
      done: 3,
      total: 4,
      label: 'Preparing source context',
    });
    result.displayContext = contextUnderlay(
      input.sourceData?.features || input.data.features,
      input.boundary,
      input.study.center,
    );
    const prepared = null,
      transfers = Object.values(result)
        .filter((v) => ArrayBuffer.isView(v))
        .map((v) => v.buffer);
    if (result.spatialIndex) transfers.push(result.spatialIndex);
    self.postMessage({ id, type: 'result', result, prepared }, transfers);
  } catch (e) {
    self.postMessage({ id, type: 'error', error: e.message });
  }
};
