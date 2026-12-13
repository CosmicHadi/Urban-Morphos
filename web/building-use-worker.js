import { computePeople } from './context-people.js';
self.onmessage = ({ data }) => {
  try {
    self.postMessage({
      result: computePeople('program', data.context, { mode: 'use', places: false }),
    });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
