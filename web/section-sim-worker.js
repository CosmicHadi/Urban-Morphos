import { computeStreetStudy, selectStreetSections } from './section-sim-engine.js';
self.onmessage = ({ data }) => {
  const { generation, context, options, weather, action } = data;
  try {
    const result =
      action === 'candidates'
        ? selectStreetSections(context, options)
        : computeStreetStudy(context, options, weather);
    self.postMessage({ generation, result });
  } catch (error) {
    self.postMessage({
      generation,
      error: error.message || 'The street section study could not be calculated.',
    });
  }
};
