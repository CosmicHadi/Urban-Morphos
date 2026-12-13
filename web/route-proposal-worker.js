import { compareRouteProposal } from './route-proposal.js';
self.onmessage = ({ data }) => {
  try {
    const result = compareRouteProposal(
      data.prepared,
      data.group,
      data.date,
      data.options,
      (done, total) => self.postMessage({ id: data.id, type: 'progress', done, total }),
    );
    self.postMessage({ id: data.id, type: 'result', result });
  } catch (e) {
    self.postMessage({ id: data.id, type: 'error', error: e.message });
  }
};
