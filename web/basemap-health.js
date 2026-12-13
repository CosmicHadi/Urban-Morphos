// Switch providers only after their visible tiles are ready; recover from later tile failures.
export function watchBasemap(map, sourceIds, { onReady, onFailure, timeout = 10000 }) {
  let settled = false;
  const fail = () => {
    cleanup();
    onFailure();
  };
  const check = () => {
    if (settled || !sourceIds.every((id) => map.isSourceLoaded(id))) return;
    settled = true;
    clearTimeout(timer);
    map.off('idle', check);
    map.off('sourcedata', check);
    onReady();
  };
  const error = (event) => {
    if (sourceIds.includes(event.sourceId)) fail();
  };
  const timer = setTimeout(fail, timeout);
  function cleanup() {
    settled = true;
    clearTimeout(timer);
    map.off('idle', check);
    map.off('sourcedata', check);
    map.off('error', error);
  }
  map.on('idle', check);
  map.on('sourcedata', check);
  map.on('error', error);
  check();
  return cleanup;
}
