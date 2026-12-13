import { computeSiteComparison } from './comparison-engine.js';
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: computeSiteComparison(data) });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
