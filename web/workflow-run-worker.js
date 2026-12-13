import { prepareShadeStudy, analyseShadeDay } from './shade-engine.js';
import { assessmentExposure } from './assessment-exposure.js';
import { relocateStudy } from './workflow-model.js';
import { project, unproject } from './geometry.js';
self.onmessage = ({ data }) => {
  try {
    let input = data.input,
      assessments = data.assessments || [];
    if (data.location) {
      const move = (v) =>
        typeof v[0] === 'number'
          ? unproject(project(v, input.study.center), data.location.center)
          : v.map(move);
      assessments = assessments.map((a) => ({
        ...a,
        geometry: { ...a.geometry, coordinates: move(a.geometry.coordinates) },
      }));
      input = relocateStudy(input, data.location);
    }
    const prepared = data.cached?.prepared || prepareShadeStudy(input),
      results = [];
    for (const date of data.dates) {
      const result =
        data.cached?.result?.date === date
          ? data.cached.result
          : analyseShadeDay(
              prepared,
              date,
              (done, total, hour) =>
                self.postMessage({ type: 'progress', done, total, hour, date }),
              { durationZones: false },
            );
      const exposure = assessments.map((a) =>
        assessmentExposure(prepared, result, a, data.periods || []),
      );
      results.push({ result, assessments: exposure });
    }
    self.postMessage({ type: 'done', prepared, results });
  } catch (e) {
    self.postMessage({ type: 'error', message: e.message });
  }
};
