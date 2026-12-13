import { createShadeViewRenderer } from './shade-view-renderer.js';
import { ResearchWorker } from './research-worker-pool.js';
import { projectCache, loadSavedShadeMap, hydrateSavedShade } from './saved-project-data.js';
import { ensureStudyProtocol } from './research-contract.js';
import { clockLabel } from './shade-drawing.js';
import { shadeCoverageShapes } from './shade-engine.js';

export function panShadeCamera(camera, dx, dy, width) {
  const unitsPerPixel = 900 / Math.max(1, width);
  camera.panX += dx * unitsPerPixel;
  camera.panY += dy * unitsPerPixel;
}
export function zoomShadeCamera(camera, x, y, width, deltaY) {
  const unitsPerPixel = 900 / Math.max(1, width);
  const targetX = x * unitsPerPixel, targetY = y * unitsPerPixel;
  const next = Math.max(.75, Math.min(4, camera.zoom * Math.exp(-deltaY * .001)));
  const ratio = next / camera.zoom;
  camera.panX = targetX - 450 - ratio * (targetX - 450 - camera.panX);
  camera.panY = targetY - 335 - ratio * (targetY - 335 - camera.panY);
  camera.zoom = next;
}

// The same two site-wide shadow views used by the earlier Solar & Shade workspace.
// Saved Project 1 map frames are hydrated on demand; other dates are analysed off-thread.
export function createOrientationMaps(state) {
  const element = document.createElement('section'); element.className = 'orientation-map-section';
  element.innerHTML = `<div class="orientation-map-grid"><article><header><b>01 / Animated building shadows</b><label class="orientation-projection-switch"><span>2D</span><input type="checkbox" role="switch" aria-label="Animated view 3D" data-projection="left" checked><i aria-hidden="true"></i><span>3D</span></label></header><div class="orientation-map-canvas" data-map="left" role="img" aria-label="Animated building shadow map"></div></article><article><header><b>02 / Combined daily shadows</b><label><input type="checkbox" data-coverage> ≥2 h coverage outline</label><label class="orientation-projection-switch"><span>2D</span><input type="checkbox" role="switch" aria-label="Combined view 3D" data-projection="right" checked><i aria-hidden="true"></i><span>3D</span></label></header><div class="orientation-map-canvas" data-map="right" role="img" aria-label="Combined daily building shadow map"></div></article></div><div class="orientation-map-timeline"><button data-play aria-label="Play shadow day">▶ Play</button><output data-time></output><input type="range" data-index min="0" max="0" value="0" aria-label="Select shadow time"><span>Solar time</span></div><p data-status role="status" aria-live="polite">Loading shadow maps…</p>`;
  const q = s => element.querySelector(s), renderer = createShadeViewRenderer();
  const camera = { zoom: 1, panX: 0, panY: 0, bearing: 45 }; // axonometric: north top-left, east top-right
  const views = { left: { projection: 'isometric' }, right: { projection: 'isometric' } };
  let currentKey, prepared, result, worker, coreWorker, core = null, coverage = false, index = 0, generation = 0, drawSerial = 0, timer;
  // A site-wide shadow drawing holds ~56,000 SVG shapes (7–25 MB). As live DOM it made every
  // restyle, pan, zoom and animation step freeze the app for 1–2 s; shown as an image it costs
  // no DOM nodes. The maps have no per-shape interaction (pan/zoom are handled on the host).
  const urls = new WeakMap();
  const showSVG = (host, svg, label) => {
    let img = host.querySelector(':scope > img.orientation-map-image');
    if (!img) {
      // Keep the "Loading…" note until the first image has decoded; then swap it in.
      img = document.createElement('img'); img.className = 'orientation-map-image'; img.decoding = 'async'; img.draggable = false; img.hidden = true; host.append(img);
    }
    img.alt = label;
    const old = urls.get(img), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    urls.set(img, url);
    img.onload = () => { if (old) URL.revokeObjectURL(old); if (img.hidden) { host.querySelector(':scope > .orientation-map-loading')?.remove(); img.hidden = false; } };
    img.onerror = () => { if (old) URL.revokeObjectURL(old); host.querySelector(':scope > .orientation-map-loading')?.replaceChildren('This shadow map could not be drawn.'); };
    img.src = url;
  };
  const stop = () => { if (timer) clearInterval(timer); timer = null; q('[data-play]').textContent = '▶ Play'; };
  const status = message => { q('[data-status]').textContent = message; };
  async function draw() {
    if (!prepared || !result) return;
    if (!result.frames.length) { status('No daylight shadow frames in this selected period.'); return; }
    const serial = ++drawSerial;
    const config = { index, core: coverage ? core : null, coverageOutline: coverage, showCore: false,
      theme: window.UrbanTheme?.get?.() || 'light', colorMode: 'colour', compact: true };
    const drawing = await renderer.draw(prepared, result, config, {
      left: { ...camera, ...views.left }, right: { ...camera, ...views.right },
    });
    if (serial !== drawSerial || !drawing) return;
    if (drawing.error) { status('Shadow maps could not be drawn: ' + drawing.error); return; }
    showSVG(q('[data-map=left]'), drawing.left.svg, 'Animated building shadow map');
    showSVG(q('[data-map=right]'), drawing.right.svg, 'Combined daily building shadow map');
    q('[data-index]').value = index;
    q('[data-time]').textContent = clockLabel(result.frames[index].hour) + ' LAST';
    status('Site-wide building shadows · same boundary and study period as the charts.');
  }
  async function coverageCore() {
    if (!coverage || !result || core !== null) return;
    if (Array.isArray(result.savedCoverage2h)) { core = result.savedCoverage2h; draw(); return; }
    const key = currentKey + ':coverage-2h', shapes = shadeCoverageShapes(result, 2);
    if (!shapes.length) { core = []; draw(); return; }
    coreWorker?.terminate(); coreWorker = new ResearchWorker('./shade-core-worker.js', { priority: 1 });
    coreWorker.onmessage = ({ data }) => { if (data.key !== key) return; core = data.core || []; coreWorker?.terminate(); coreWorker = null; draw(); };
    coreWorker.onerror = () => { core = []; coreWorker?.terminate(); coreWorker = null; status('The ≥2 h coverage outline is unavailable for this date.'); };
    coreWorker.postMessage({ key, shapes });
  }
  function setData(p, r) {
    prepared = p; result = r; core = null; index = Math.min(index, Math.max(0, r.frames.length - 1));
    q('[data-index]').max = Math.max(0, r.frames.length - 1);
    q('[data-index]').disabled = !r.frames.length;
    draw(); coverageCore();
  }
  async function load(period) {
    const key = JSON.stringify([state.boundaryId, state.revision, period]);
    if (key === currentKey && (prepared || worker)) return;
    currentKey = key; const run = ++generation;
    stop(); renderer.clear(); worker?.terminate(); worker = null; coreWorker?.terminate(); coreWorker = null;
    prepared = result = null; core = null; index = 0;
    q('[data-map=left]').innerHTML = q('[data-map=right]').innerHTML = '<div class="orientation-map-loading">Loading site shadows…</div>';
    status('Loading the two shadow maps for the selected date and time.');
    const cache = projectCache(state)?.shade;
    const saved = state.savedShadeMaps?.some(x => x.date === period.date);
    if (cache && saved && cache.prepared?.settings?.interval === period.interval &&
      JSON.stringify(cache.prepared.settings.studyWindow) === JSON.stringify(period.window)) {
      try {
        const patch = await loadSavedShadeMap(state, period.date);
        if (run !== generation) return;
        const hydrated = hydrateSavedShade(cache, patch);
        setData(hydrated.prepared, hydrated.result);
        return;
      } catch (error) { if (run !== generation) return; status(`Saved maps unavailable; calculating again. ${error.message}`); }
    }
    if (!state.loaded || !state.boundary?.length) { status('Select and load a site first.'); return; }
    worker = new ResearchWorker('./shade-worker.js', { priority: 1 });
    let preparedFromWorker;
    worker.onmessage = ({ data }) => {
      if (run !== generation || data.id !== run) return;
      if (data.type === 'prepared') { preparedFromWorker = data.prepared; status('Calculating the two site-wide shadow maps…'); }
      else if (data.type === 'progress') status(`Calculating shadow time ${data.done}/${data.total}…`);
      else if (data.type === 'day') { worker?.terminate(); worker = null; setData(preparedFromWorker, data.result); }
      else if (data.type === 'error') { worker?.terminate(); worker = null; status(data.message); }
    };
    worker.onerror = e => { worker = null; status(e.message || 'Shadow maps could not be calculated.'); };
    const assumptions = state.workflow?.assumptions || {};
    worker.postMessage({ id: run, input: { data: state.data, sourceData: state.raw?.features?.length ? state.raw : state.data,
      study: state.study, boundary: state.boundary, protocol: ensureStudyProtocol(state),
      interval: period.interval, studyWindow: period.window, shadeSources: 'combined',
      ...(state.workflow?.heightPolicyConfigured ? { defaultHeight: assumptions.defaultHeight, storeyHeight: assumptions.storeyHeight } : {}) },
      dates: [period.date] });
  }
  element.addEventListener('change', e => {
    if (e.target.matches('[data-projection]')) { const v = views[e.target.dataset.projection]; v.projection = e.target.checked ? 'isometric' : 'plan'; draw(); }
    if (e.target.matches('[data-coverage]')) { coverage = e.target.checked; coverageCore(); draw(); }
  });
  q('[data-index]').addEventListener('input', e => { index = Number(e.target.value); stop(); draw(); });
  q('[data-play]').addEventListener('click', () => {
    if (timer) { stop(); return; }
    if (!result?.frames?.length) return;
    q('[data-play]').textContent = '■ Stop';
    timer = setInterval(() => { index = (index + 1) % result.frames.length; draw(); }, 900);
  });
  for (const host of element.querySelectorAll('[data-map]')) {
    host.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      zoomShadeCamera(camera, e.clientX - rect.left, e.clientY - rect.top, rect.width, e.deltaY);
      draw();
    }, { passive: false });
    let start;
    host.addEventListener('pointerdown', e => { if (e.button !== 0) return; start = [e.clientX, e.clientY, e.shiftKey]; host.setPointerCapture(e.pointerId); e.preventDefault(); });
    host.addEventListener('pointermove', e => { if (!start) return;
      const dx = e.clientX - start[0], dy = e.clientY - start[1];
      if (start[2]) camera.bearing = (camera.bearing + dx * .5 + 360) % 360;
      else panShadeCamera(camera, dx, dy, host.getBoundingClientRect().width);
      start = [e.clientX, e.clientY, start[2]]; draw();
    });
    host.addEventListener('pointerup', () => { start = null; });
    host.addEventListener('pointercancel', () => { start = null; });
  }
  return { element, load, close() { generation++; stop(); worker?.terminate(); coreWorker?.terminate(); renderer.clear(); worker = coreWorker = null; }, destroy() { this.close(); element.remove(); } };
}
