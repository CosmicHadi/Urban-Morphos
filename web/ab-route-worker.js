import { movementGraph } from './context-network.js';
import { defaultABPoints, routeBetweenAB } from './ab-route-model.js';
import { assessmentExposure } from './assessment-exposure.js';
let graph, context, prepared, result;
self.onmessage = ({ data }) => {
  try {
    let value;
    if (data.action === 'exposure') {
      if (data.prepared) prepared = data.prepared;
      if (data.result) result = data.result;
      value = assessmentExposure(prepared, result, data.assessment, data.periods || []);
    } else {
      if (data.context) {
        context = data.context;
        graph = movementGraph(context, { travel: 'walking' });
      }
      if (!graph) throw Error('Walking geometry is not ready.');
      graph.speed = data.speed || 80;
      const points = data.points || defaultABPoints(graph, context.boundary, context.study.center);
      value = routeBetweenAB(graph, points.a, points.b);
    }
    self.postMessage({ id: data.id, value });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
