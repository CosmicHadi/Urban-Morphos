import { runtimeWorkerURL } from './research-worker-pool.js';
export function createShadeViewRenderer() {
  let worker,
    prepared,
    result,
    routes,
    sequence = 0,
    active = null,
    queued = null,
    pointsSent = false;
  function clear() {
    pointsSent = false;
    worker?.terminate();
    worker = null;
    prepared = null;
    result = null;
    routes = null;
    active?.resolve(null);
    queued?.resolve(null);
    active = queued = null;
  }
  function start(job) {
    active = job;
    if (!worker) {
      worker = new Worker(runtimeWorkerURL(new URL('./shade-render-worker.js', import.meta.url)), {
        type: 'module',
      });
      worker.onmessage = ({ data }) => {
        const finished = active;
        active = null;
        finished?.resolve(data);
        if (queued) {
          const next = queued;
          queued = null;
          start(next);
        }
      };
      worker.onerror = () => clear();
    }
    const { p, r, config, mapViews } = job,
      data = {
        id: ++sequence,
        index: config.index,
        frame: r.frames[config.index],
        config,
        mapViews,
      };
    // Network sample points are only drawn when the network is shown; cloning them for every
    // fresh worker cost ~1.4 s on a 2 km site.
    const needsPoints = !!config.showNetwork,
      resendPoints = needsPoints && !pointsSent;
    if (prepared !== p || routes !== p.routes || resendPoints) {
      prepared = p;
      routes = p.routes;
      pointsSent = needsPoints;
      data.prepared = {
        ring: p.ring,
        displayBuildings: p.displayBuildings || p.buildings,
        buildings: [],
        study: p.study,
        source: p.source,
        settings: p.settings,
        points: needsPoints ? p.points : [],
        routes: p.routes.map(({ a, b, id, name, width, diagnosticColor }) => ({
          a,
          b,
          id,
          name,
          width,
          diagnosticColor,
        })),
      };
    }
    if (result !== r || (needsPoints && data.prepared)) {
      result = r;
      data.result = {
        date: r.date,
        window: r.window,
        frames: [],
        zones: r.zones,
        meanFraction: r.meanFraction,
        pointValues: needsPoints ? r.pointValues : [],
        spatialGapByTime: r.spatialGapByTime,
        streetGroups: r.streetGroups,
      };
    }
    worker.postMessage(data);
  }
  function draw(p, r, config, mapViews) {
    return new Promise((resolve) => {
      const job = {
        p,
        r,
        config,
        mapViews: { left: { ...mapViews.left }, right: { ...mapViews.right } },
        resolve,
      };
      if (active) {
        queued?.resolve(null);
        queued = job;
      } else start(job);
    });
  }
  return { draw, clear };
}
