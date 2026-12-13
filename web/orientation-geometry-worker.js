import { streetCatalogue } from './orientation-model.js';
import { prepareOrientation } from './orientation-batch.js';
import { enrichGeometry, sampleStreetByConfiguration } from './orientation-geometry.js';
self.onmessage = ({ data: { id, input, selected } }) => {
  try {
    const streets = streetCatalogue(input.data, input.study, input.boundary);
    const chosen = selected.map(key => streets.find(street => street.id === key));
    if (chosen.some(street => !street)) throw Error('A selected street is no longer inside this site.');
    self.postMessage({ id, type: 'progress', label: 'Preparing building geometry…' });
    const prepared = prepareOrientation(input);
    const rows = chosen.flatMap((street,index) => sampleStreetByConfiguration(street,index,prepared.buildings));
    self.postMessage({ id, type: 'progress', label: 'Measuring street canyons and local footprints…' });
    self.postMessage({ id, type: 'done', rows: enrichGeometry(rows, prepared) });
  } catch (error) { self.postMessage({ id, type: 'error', message: error.message || 'Street geometry could not be measured.' }); }
};
