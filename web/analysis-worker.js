import { computeMapEnvironment } from './map-environment.js';
import { graph } from './network.js';
import { occluders, shadows } from './solar.js';
import { restrictClipped } from './boundary.js';
import { computeEnvironmentalGrid } from './plates.js';
import { assess, propose, evaluateProposal } from './design-engine.js';
self.onmessage = ({ data: { id, job, state, options } }) => {
  try {
    let result;
    if (job === 'map-environment') result = computeMapEnvironment(state);
    else if (job === 'network')
      result = graph(
        state.data.features,
        state.solar,
        occluders(state.data.features, true),
        state.study.center,
        options.exposure !== false,
      );
    else if (job === 'shade')
      result = restrictClipped(
        shadows(occluders(state.data.features, true), state.solar, state.study.center),
        state.boundary,
        state.study.center,
      );
    else if (job === 'environment') result = computeEnvironmentalGrid(state);
    else if (job === 'assess') result = assess(state, options.intent);
    else if (job === 'propose') result = propose(state, options);
    else if (job === 'evaluate') result = evaluateProposal(state, options.proposal);
    else throw Error('Unknown calculation');
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
