import { calibrateMovement } from './movement-calibration.js';
import { restrictClipped } from './boundary.js';
import { computeSyntax } from './context-syntax.js';
import { computePeople } from './context-people.js';
import { computeMovement } from './context-network.js';
import { computeEnvironment } from './context-environment.js';
self.onmessage = async ({ data }) => {
  const { generation, tool, category, context, options } = data;
  try {
    const compute =
        tool === 'noise'
          ? computeEnvironment
          : category === 'people'
            ? computePeople
            : category === 'movement'
              ? computeMovement
              : computeEnvironment,
      rawResult =
        tool === 'syntax' && options.mode === 'angular'
          ? computeSyntax(
              {
                ...context,
                features: context.sourceFeatures?.length
                  ? context.sourceFeatures
                  : context.features,
              },
              options,
            )
          : await compute(tool, context, options);
    let result = ['pedflow', 'carflow'].includes(tool)
      ? calibrateMovement(rawResult, context.flowCalibration)
      : rawResult;
    if (context.walkingSpeed && context.walkingSpeed !== 80 && typeof result.method === 'string')
      result.method = result.method.replaceAll('80 m/min', context.walkingSpeed + ' m/min');
    if (Array.isArray(result.features) && context.boundary) {
      result.features = restrictClipped(
        { type: 'FeatureCollection', features: result.features },
        context.boundary,
        context.study.center,
      ).features;
      result.limitations = [
        ...(result.limitations || []),
        'Output is clipped to the case boundary; graph context uses supplied surrounding source geometry where available. A 250 m buffer does not eliminate all edge effects.',
      ];
    }
    self.postMessage({ generation, result });
  } catch (error) {
    self.postMessage({
      generation,
      error: error.message || 'The selected analysis could not be calculated.',
    });
  }
};
