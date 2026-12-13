import { workflow, invalidateWorkflow } from './workflow-model.js';
import { ResearchWorker } from './research-worker-pool.js';
import { contains } from './boundary.js';
export const AB_ASSESSMENT_ID = 'automatic-ab-route';
export function setupABRoutes({ state, map, tell }) {
  let worker,
    contextKey = null,
    requestId = 0,
    calculation = null,
    markers = [],
    visible = false,
    lastPrepared = null,
    lastResult = null;
  let desired = null,
    routeToken = 0,
    exposureMemo = null;
  const requests = new Map(),
    listeners = new Set();
  const key = () => state.boundaryId + ':' + state.revision;
  const get = () => workflow(state).abRoute;
  function ask(data) {
    if (!worker) {
      worker = new ResearchWorker(new URL('./ab-route-worker.js', import.meta.url), {
        priority: 3,
      });
      worker.onmessage = ({ data }) => {
        const job = requests.get(data.id);
        requests.delete(data.id);
        if (job) data.error ? job.reject(Error(data.error)) : job.resolve(data.value);
        if (!requests.size) worker?.release();
      };
      worker.onerror = (e) => {
        for (const job of requests.values()) job.reject(Error(e.message));
        requests.clear();
        worker?.terminate();
        worker = null;
        contextKey = null;
        lastPrepared = lastResult = null;
      };
    }
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      requests.set(id, { resolve, reject });
      worker.postMessage({ ...data, id });
    });
  }
  function context() {
    return {
      study: state.study,
      boundary: state.boundary,
      features: state.data.features
        .filter((f) => f.properties?.kind === 'road')
        .map((f) => {
          const p = f.properties;
          return {
            ...f,
            properties: {
              kind: p.kind,
              highway: p.highway,
              access: p.access,
              foot: p.foot,
              nodes: p.nodes,
              'oneway:foot': p['oneway:foot'],
            },
          };
        }),
    };
  }
  function show() {
    visible = true;
    const value = get();
    if (!value?.a || !globalThis.maplibregl?.Marker) return;
    for (let i = 0; i < 2; i++) {
      const id = i ? 'b' : 'a';
      if (!markers[i]) {
        const element = document.createElement('button');
        element.className = 'section-endpoint ab-route-endpoint';
        element.textContent = id.toUpperCase();
        element.setAttribute('aria-label', 'Drag walking route point ' + id.toUpperCase());
        markers[i] = new maplibregl.Marker({ element, draggable: true })
          .setLngLat(value[id])
          .addTo(map);
        markers[i].on('dragend', () => {
          const p = markers[i].getLngLat();
          setEndpoint(id, [p.lng, p.lat]).catch((e) => tell(e.message));
        });
      }
      markers[i].setLngLat(value[id]);
    }
    paint();
  }
  function paint() {
    const value = get(),
      source = map.getSource('automatic-ab-route');
    if (!source) {
      map.addSource('automatic-ab-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'automatic-ab-route-line',
        source: 'automatic-ab-route',
        type: 'line',
        paint: { 'line-color': '#c54f53', 'line-width': 5 },
      });
    }
    map
      .getSource('automatic-ab-route')
      .setData({
        type: 'FeatureCollection',
        features: value?.geometry
          ? [
              {
                type: 'Feature',
                properties: { name: 'A–B walking route' },
                geometry: value.geometry,
              },
            ]
          : [],
      });
    map.setLayoutProperty('automatic-ab-route-line', 'visibility', visible ? 'visible' : 'none');
  }
  function hide() {
    visible = false;
    markers.forEach((m) => m?.remove());
    markers = [];
    if (map.getLayer('automatic-ab-route-line'))
      map.setLayoutProperty('automatic-ab-route-line', 'visibility', 'none');
  }
  async function calculate(points, notify = false) {
    const token = ++routeToken,
      site = key(),
      w = workflow(state),
      speed = w.assumptions.walkingSpeed || 80,
      previous = w.abRoute;
    const data = { action: 'route', speed, points };
    if (contextKey !== site) {
      desired = points;
      data.context = context();
      contextKey = site;
      lastPrepared = lastResult = null;
    }
    try {
      const route = await ask(data);
      if (site !== key() || token !== routeToken) return null;
      desired = { a: route.a, b: route.b };
      w.abRoute = { ...route, siteKey: site, speed, status: 'Complete' };
      const assessment = {
        id: AB_ASSESSMENT_ID,
        name: 'A–B walking route',
        kind: 'route',
        evidence: 'assumed',
        source: route.method,
        geometry: route.geometry,
        automatic: true,
      };
      const old = w.assessments.findIndex((a) => a.id === AB_ASSESSMENT_ID);
      if (old >= 0) w.assessments[old] = assessment;
      else w.assessments.push(assessment);
      if (!previous || JSON.stringify(previous.geometry) !== JSON.stringify(route.geometry))
        invalidateWorkflow(state, 'A–B assessment route changed');
      if (visible) show();
      if (notify) for (const listener of listeners) listener(w.abRoute);
      return w.abRoute;
    } catch (error) {
      if (site === key() && token === routeToken) {
        w.abRoute = {
          a: points?.a || previous?.a,
          b: points?.b || previous?.b,
          siteKey: site,
          status: 'Recalculate',
          error: error.message,
        };
        w.assessments = w.assessments.filter((a) => a.id !== AB_ASSESSMENT_ID);
        invalidateWorkflow(state, 'A–B route is unavailable');
        if (visible) show();
        if (notify) for (const listener of listeners) listener(w.abRoute);
      }
      throw error;
    }
  }
  async function ensure() {
    if (!state.loaded) return null;
    const value = get(),
      speed = workflow(state).assumptions.walkingSpeed || 80;
    if (value?.siteKey === key() && value.speed === speed && value.status === 'Complete')
      return value;
    if (value?.siteKey === key() && value.status === 'Recalculate') throw Error(value.error);
    if (calculation) return calculation;
    const points =
      value?.a && value?.b && contains(value.a, state.boundary) && contains(value.b, state.boundary)
        ? { a: value.a, b: value.b }
        : null;
    calculation = calculate(points).finally(() => (calculation = null));
    return calculation;
  }
  async function setEndpoint(id, point) {
    if (!contains(point, state.boundary)) {
      if (visible) show();
      throw Error('Keep A and B inside the selected boundary.');
    }
    const existing = get(),
      value = desired || (existing?.a && existing?.b ? existing : await ensure());
    desired = { a: value.a, b: value.b, [id]: point };
    return calculate(desired, true);
  }
  async function exposure(p, r) {
    const route = await ensure();
    if (!route) return null;
    const signature = JSON.stringify([key(), route.geometry, workflow(state).periods]);
    if (exposureMemo?.p === p && exposureMemo.r === r && exposureMemo.signature === signature)
      return exposureMemo.promise;
    const data = {
      action: 'exposure',
      assessment: workflow(state).assessments.find((a) => a.id === AB_ASSESSMENT_ID),
      periods: workflow(state).periods,
    };
    if (lastPrepared !== p || lastResult !== r) {
      lastPrepared = p;
      lastResult = r;
      data.prepared = { study: p.study, settings: p.settings, open: p.open };
      data.result = {
        frames: r.frames.map(({ hour, start, end, weight, shadow }) => ({
          hour,
          start,
          end,
          weight,
          shadow,
        })),
      };
    }
    const promise = ask(data);
    exposureMemo = { p, r, signature, promise };
    promise.catch(() => {
      if (exposureMemo?.promise === promise) exposureMemo = null;
    });
    return promise;
  }
  return {
    ensure,
    setEndpoint,
    get,
    show,
    hide,
    exposure,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
