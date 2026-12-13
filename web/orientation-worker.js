import { streetCatalogue, defaultStreets } from './orientation-model.js';
import { prepareOrientation, orientationFrames, evaluateOrientation } from './orientation-batch.js';
let input, streets, prepared, frames, frameKey;
self.onmessage = ({ data: message }) => {
  const { id, type } = message;
  try {
    if (type === 'init') {
      input = message.input; prepared = frames = frameKey = null;
      streets = streetCatalogue(input.data, input.study, input.boundary);
      self.postMessage({ id, type: 'catalogue', streets: streets.map(({ pieces, ...s }) => s), selected: defaultStreets(streets) });
      return;
    }
    if (!input) throw Error('Reload the site before running this batch.');
    if (!prepared) {
      self.postMessage({ id, type: 'progress', label: 'Preparing building geometry once…', done: 0, total: 1 });
      prepared = prepareOrientation(input);
    }
    const key = JSON.stringify([message.date, message.window, message.interval]);
    if (key !== frameKey) {
      frames = orientationFrames(prepared, message.date, message.window, message.interval, (done, total) =>
        self.postMessage({ id, type: 'progress', label: `Calculating shared shadows · ${done}/${total}`, done, total }));
      frameKey = key;
    }
    self.postMessage({ id, type: 'progress', label: 'Measuring shade across all selected segments…', done: 1, total: 1 });
    const result = evaluateOrientation(prepared, streets, message.selected, frames);
    self.postMessage({ id, type: 'done', result: { ...result, date: message.date, window: message.window, interval: message.interval } });
  } catch (error) { self.postMessage({ id, type: 'error', message: error.message || 'Orientation batch failed.' }); }
};
