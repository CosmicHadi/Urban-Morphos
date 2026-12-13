import { ResearchWorker } from './research-worker-pool.js';
export function createScenePreparation(state, onUpdate = () => {}) {
  let source = null,
    revision = null,
    worker = null,
    token = 0;
  return {
    refresh() {
      if (!state.loaded) {
        worker?.terminate();
        worker = null;
        source = null;
        state.scenePreparation = null;
        return;
      }
      if (state.raw === source && state.revision === revision) return;
      source = state.raw;
      revision = state.revision;
      worker?.terminate();
      const id = ++token;
      state.scenePreparation = {
        status: 'preparing',
        done: 0,
        total: 4,
        label: 'Indexing selected case',
      };
      worker = new ResearchWorker(new URL('./scene-index-worker.js', import.meta.url), {
        priority: 1,
      });
      worker.onmessage = ({ data }) => {
        if (data.id !== token) return;
        if (data.type === 'progress') Object.assign(state.scenePreparation, data);
        else if (data.type === 'error') {
          state.scenePreparation = { status: 'error', error: data.error };
          worker.terminate();
          worker = null;
        } else {
          state.scenePreparation = {
            status: 'ready',
            key: state.boundaryId + ':' + state.revision,
            index: data.result,
            prepared: data.prepared,
            done: 4,
            total: 4,
          };
          worker.terminate();
          worker = null;
        }
        onUpdate();
      };
      worker.onerror = (e) => {
        state.scenePreparation = { status: 'error', error: e.message };
        worker?.terminate();
        worker = null;
        onUpdate();
      };
      worker.postMessage({
        id,
        input: {
          data: state.data,
          sourceData: state.raw,
          study: state.study,
          boundary: state.boundary,
        },
      });
      onUpdate();
    },
    destroy() {
      token++;
      worker?.terminate();
    },
  };
}
