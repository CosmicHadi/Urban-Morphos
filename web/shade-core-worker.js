import { shadeBoolean } from './shade-engine.js';
import { robustCoverageUnion } from './shade-coverage-union.js';
self.onmessage = ({ data }) => {
  try {
    let core = [];
    if (String(data.key).endsWith('coverage-2h')) core = robustCoverageUnion(data.shapes);
    else
      try {
        for (let i = 0; i < data.shapes.length; i += 60) {
          const batch = shadeBoolean('union', ...data.shapes.slice(i, i + 60));
          core = core.length ? shadeBoolean('union', core, batch) : batch;
        }
      } catch {
        core = robustCoverageUnion(data.shapes);
      }
    self.postMessage({ key: data.key, core });
  } catch (e) {
    self.postMessage({ key: data.key, error: e.message });
  }
};
