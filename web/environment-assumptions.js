import { visualHeight } from './heights.js';
import { heightOf } from './context-core.js';
/** Scenario copy only: never write estimated heights into the source dataset. */
export function environmentalScenario(context, options = {}) {
  if (!options.assumeMissingHeights) return { context, count: 0, notes: [] };
  let count = 0;
  const features = (context.features || []).map((f) => {
    if (f.properties?.kind !== 'building' || heightOf(f) !== null) return f;
    count++;
    const height = visualHeight(f.properties);
    return {
      ...f,
      properties: {
        ...f.properties,
        displayHeight: height,
        heightProxy: false,
        heightScenario: true,
        heightMethod: 'Specified scenario height from display massing; not an observation',
      },
    };
  });
  return {
    context: { ...context, features },
    count,
    notes: count
      ? [
          count +
            ' missing building heights estimated using same-type/site medians where supported, otherwise 9 m. Scenario geometry only; source heights remain missing.',
        ]
      : [],
  };
}
