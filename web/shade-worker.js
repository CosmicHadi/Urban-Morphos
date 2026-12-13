import {
  prepareShadeStudy,
  analyseShadeDay,
  shadeSensitivity,
  sourceBuildings,
} from './shade-engine.js';
import { shadeSourceFeatures } from './shade-objects.js';
import { compareShadeSources } from './shade-source-comparison.js';
import { computePedestrianSVF } from './pedestrian-svf.js';
export const canReuseShadePreparation = (cached, input) =>
  !!cached &&
  cached.settings?.shadeSources === (input.shadeSources || 'buildings') &&
  cached.settings?.network === (input.network || 'all');
self.onmessage = (event) => {
  const { id, input, dates, cachedPrepared } = event.data;
  try {
    const prepared = canReuseShadePreparation(cachedPrepared, input)
      ? {
          ...cachedPrepared,
          protocol: input.protocol,
          settings: {
            ...cachedPrepared.settings,
            interval: input.interval,
            studyWindow: input.studyWindow,
            sensitivity: input.sensitivity,
          },
        }
      : prepareShadeStudy(input);
    self.postMessage({ id, type: 'prepared', prepared });
    const combinedBuildings = sourceBuildings(
      shadeSourceFeatures(input.sourceData?.features || input.data.features, 'combined'),
      prepared.study.center,
    );
    for (const date of dates) {
      const result = analyseShadeDay(prepared, date, (done, total, hour) =>
        self.postMessage({ id, hour, type: 'progress', date, done, total }),
      );
      // Deliver the maps before optional source and sky-view diagnostics.
      self.postMessage({ id, type: 'day', result });
      result.sourceComparison = compareShadeSources(
        prepared,
        result,
        combinedBuildings,
        (done, total, hour) =>
          self.postMessage({
            id,
            hour,
            type: 'progress',
            date,
            done,
            total,
            phase: 'shade-source-comparison',
          }),
      );
      if (prepared.settings.sensitivity)
        result.sensitivity = shadeSensitivity(prepared, date, result);
      if (!prepared.skyView) prepared.skyView = computePedestrianSVF(prepared);
      self.postMessage({ id, type: 'diagnostics', prepared, result });
    }
    self.postMessage({ id, type: 'done' });
  } catch (error) {
    self.postMessage({ id, type: 'error', message: error.message || 'Shade study failed.' });
  }
};
