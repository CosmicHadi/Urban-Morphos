import { accessShadeDiagnostic } from './access-shade-diagnostic.js';
import { testDesignScenario } from './academic-sandbox.js';
self.onmessage = ({ data }) => {
  const { id, action, context, routes, options, streetStudy, protocol } = data;
  try {
    const progress = (done, total) => self.postMessage({ id, type: 'progress', done, total }),
      result =
        action === 'access-shade'
          ? accessShadeDiagnostic(context, routes, options, progress)
          : testDesignScenario(context, streetStudy, options, protocol, progress);
    self.postMessage({ id, type: 'result', result });
  } catch (e) {
    self.postMessage({ id, type: 'error', error: e.message });
  }
};
