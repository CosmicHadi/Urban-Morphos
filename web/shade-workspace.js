import { project } from './geometry.js';
import { setupOrientationWorkspace } from './orientation-workspace.js';
import { bindShadeEndpoints } from './shade-endpoints.js';
import { assessmentHeatmap } from './assessment-results.js';
import { runStatus, workflow, invalidateWorkflow } from './workflow-model.js';
import { createShadeViewRenderer } from './shade-view-renderer.js';
import { projectCache, loadSavedShadeMap, hydrateSavedShade } from './saved-project-data.js';
import { pedestrianSVFHTML } from './pedestrian-svf.js';
import { shadeSourceComparisonHTML } from './shade-source-comparison.js';
import { radiantExposureHTML, radiantExposureCSV, radiantExposure } from './radiant-exposure.js';
import { loadSiteClimate } from './climate-data.js';
import { connectedSourceGapDetail } from './line-exposure.js';
import { setupRouteExposure } from './route-exposure-panel.js';
import { shadeResearchHTML } from './shade-research.js';
import { ResearchWorker } from './research-worker-pool.js';
import { shadeSkeleton } from './shade-skeleton.js';
import { ensureStudyProtocol } from './research-contract.js';
import { civilLabel } from './solar-time.js';
import { thermalExposureHTML, thermalExposureCSV } from './thermal-exposure.js';
import { recordResearchArtifact } from './research-artifacts.js';
import { advancePlayback, restartPlayback } from './playback.js';
import {
  seasonalDays,
  shadeCSV,
  multiArea,
  shadeBoolean,
  shadeCoverageShapes,
} from './shade-engine.js';
import {
  shadeDrawing,
  linkedShadeDrawing,
  shadeChartDrawing,
  shadeColour,
  clockLabel,
} from './shade-drawing.js';
import { download } from './map-export-ui.js';

const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const n = (v, d = 1) =>
    Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: d }) : '—',
  pct = (v) => (Number.isFinite(v) ? n(v * 100) + '%' : '—');
const gestures = new WeakMap();
export function bindShadeMapInteractions(host, view, redraw, onPick) {
  host.tabIndex = 0;
  host.setAttribute(
    'aria-label',
    'Interactive linked shade map: drag pan, Shift-drag rotate, wheel zoom, arrows pan, plus/minus zoom',
  );
  host.onpointerdown = (e) => {
    if (e.button !== 0) return;
    host.setPointerCapture(e.pointerId);
    gestures.set(host, {
      x: e.clientX,
      y: e.clientY,
      shift: e.shiftKey,
      routeId: e.target?.closest?.('[data-map-route]')?.dataset.mapRoute,
      moved: false,
    });
    e.preventDefault();
  };
  host.onpointermove = (e) => {
    const drag = gestures.get(host);
    if (!drag) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 2) drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.shift) view.bearing = (view.bearing + dx * 0.5 + 360) % 360;
    else {
      const scale = 900 / host.getBoundingClientRect().width;
      view.panX += dx * scale;
      view.panY += dy * scale;
    }
    redraw();
  };
  host.onpointerup = () => {
    const drag = gestures.get(host);
    gestures.delete(host);
    if (drag?.routeId && !drag.moved) onPick?.(drag.routeId);
  };
  host.onpointercancel = () => gestures.delete(host);
  host.onwheel = (e) => {
    const svg = host.querySelector?.('svg');
    if (svg?.createSVGPoint && svg.getScreenCTM()) {
      const p = svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      const q = p.matrixTransform(svg.getScreenCTM().inverse());
      if (q.x < 15 || q.x > 885 || q.y < 78 || q.y > 568) return;
    }
    e.preventDefault();
    e.stopPropagation?.();
    view.zoom = Math.max(0.5, Math.min(6, view.zoom * Math.exp(-e.deltaY * 0.001)));
    redraw();
  };
  host.onkeydown = (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'ArrowLeft') view.panX -= 20;
      if (e.key === 'ArrowRight') view.panX += 20;
      if (e.key === 'ArrowUp') view.panY -= 20;
      if (e.key === 'ArrowDown') view.panY += 20;
      if (e.key === '+' || e.key === '=') view.zoom = Math.min(6, view.zoom * 1.15);
      if (e.key === '-') view.zoom = Math.max(0.5, view.zoom / 1.15);
      redraw();
    }
  };
}
export function setupShadeWorkspace(api) {
  let orientation, legacy, current;
  return {
    open(options) {
      options ||= {};
      current = ['radiant', 'thermal'].includes(options.resultTab)
        ? (legacy ||= setupLegacyShadeWorkspace(api))
        : (orientation ||= setupOrientationWorkspace(api));
      current.open(options);
    },
    close() { current?.close(); },
    refresh() { current?.refresh(); },
    destroy() { orientation?.destroy(); legacy?.destroy(); }
  };
}
function setupLegacyShadeWorkspace({ state, tell, safeExport, onExit, onAssessments, abRoutes }) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'shade-workspace.css';
  document.head.append(css);
  const routeCSS = document.createElement('link');
  routeCSS.rel = 'stylesheet';
  routeCSS.href = 'route-study.css';
  document.head.append(routeCSS);
  const root = document.createElement('section');
  root.id = 'shade-workspace';
  root.hidden = true;
  root.setAttribute('aria-label', 'Building Shade and Pedestrian Exposure');
  document.getElementById('workspace').append(root);
  let active = false,
    key = null,
    prepared = null,
    results = new Map(),
    worker = null,
    generation = 0,
    busy = false,
    error = '',
    progress = '',
    timer = null,
    index = 0,
    core = null,
    coreKey = null,
    lastDrawings = null,
    lastRenderedState = null,
    resultTab = 'maps',
    routePage = 0;
  const viewRenderer = createShadeViewRenderer();
  let drawSerial = 0;
  let abExposure = null,
    abExposureToken = 0,
    routeExploration = false;
  async function updateABExposure() {
    if (!abRoutes || !active || !prepared || !selected()) return;
    const token = ++abExposureToken;
    const node = q('[data-ab-reading]');
    if (node) node.textContent = 'Calculating A–B route exposure…';
    try {
      const result = await abRoutes.exposure(prepared, selected());
      if (!active || token !== abExposureToken) return;
      abExposure = result;
      const target = q('[data-ab-reading]'),
        route = abRoutes.get();
      if (target)
        target.textContent =
          'A–B · ' +
          n(route.length) +
          ' m · ' +
          n(route.minutes) +
          ' min · ' +
          n(result.shadePercent) +
          '% shaded · ' +
          n(result.shadeHours) +
          ' h shade · ' +
          n(result.longestExposed) +
          ' m longest exposed stretch. Drag A or B on either map.';
      if (resultTab === 'routes') showResults(resultTab);
    } catch (e) {
      abExposure = null;
      const target = q('[data-ab-reading]');
      if (target) target.textContent = e.message;
    }
  }
  const unsubscribeAB = abRoutes?.subscribe(() => {
    if (active) {
      abExposure = null;
      routeExploration = false;
      drawViews();
      if (resultTab === 'routes') showResults(resultTab);
      updateABExposure();
    }
  });
  let climateController = null,
    climateToken = 0,
    radiantClimate = null,
    radiantClimateKey = null,
    radiantError = '';
  let scrubFrame = 0,
    scrubbing = false;
  let gpuWorker = null;
  let coreWorker = null,
    pendingCoreKey = null;
  let date = '2026-03-20';
  const settings = { interval: 60, gridSize: 20, network: 'all', shadeSources: 'combined' },
    view = {
      colorMode: 'colour',
      coverageOutline: false,
      projection: 'isometric',
      threshold: 90,
      showCore: false,
      showNetwork: false,
      bearing: 35,
      palette: 'shade-duration',
      zoom: 1,
      panX: 0,
      panY: 0,
    };
  const mapViews = {
    left: { projection: 'isometric', bearing: 35, zoom: 1, panX: 0, panY: 0 },
    right: { projection: 'isometric', bearing: 35, zoom: 1, panX: 0, panY: 0 },
  };
  const q = (selector) => root.querySelector(selector),
    days = () => seasonalDays(Number(date.slice(0, 4))),
    selected = () => (results.get(date)?._savedMapPending ? null : results.get(date));
  const pendingSavedMaps = new Set();
  function ensureSavedMap() {
    const record = results.get(date);
    if (!record?._savedMapPending || pendingSavedMaps.has(date)) return;
    const wanted = date,
      token = generation,
      cache = projectCache(state)?.shade;
    pendingSavedMaps.add(wanted);
    busy = true;
    progress = 'Loading saved shadow maps…';
    loadSavedShadeMap(state, wanted)
      .then((patch) => {
        if (token !== generation || !active) return;
        const restored = hydrateSavedShade(cache, patch);
        prepared = restored.prepared;
        results.set(wanted, restored.result);
        pendingSavedMaps.delete(wanted);
        busy = false;
        progress = '';
        coreKey = null;
        if (date === wanted) {
          recordResearchArtifact(state, 'shade', restored.result, prepared);
          state.latestShadeCacheKey = currentKey();
        }
        render();
      })
      .catch((e) => {
        if (token !== generation || !active) return;
        pendingSavedMaps.delete(wanted);
        results.delete(wanted);
        prepared = null;
        busy = false;
        error = e.message + ' Use Recalculate study to retry.';
        render();
      });
  }
  const routePanel = setupRouteExposure({
    state,
    safeExport,
    onTime: (i) => {
      stop();
      index = i;
      drawViews();
    },
    onSelection: (ids) => {
      view.selectedRouteIds = ids;
      drawViews();
    },
  });
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    const b = q('[data-shade="play"]');
    if (b) {
      b.textContent = '▶ Play';
      b.setAttribute('aria-pressed', 'false');
    }
  }
  function invalidate() {
    drawSerial++;
    viewRenderer.clear();
    pendingSavedMaps.clear();
    routePanel.close();
    gpuWorker?.terminate();
    gpuWorker = null;
    delete state.gpuShadePreview;
    coreWorker?.terminate();
    coreWorker = null;
    pendingCoreKey = null;
    stop();
    worker?.terminate();
    worker = null;
    generation++;
    prepared = null;
    results.clear();
    core = null;
    coreKey = null;
    error = '';
    busy = false;
  }
  function exit() {
    drawSerial++;
    viewRenderer.clear();
    pendingSavedMaps.clear();
    climateToken++;
    climateController?.abort();
    climateController = null;
    radiantClimateKey = null;
    routePanel.close();
    document.dispatchEvent(
      new CustomEvent('urban-computation-progress', { detail: { active: false } }),
    );
    if (scrubFrame) cancelAnimationFrame(scrubFrame);
    scrubFrame = 0;
    gpuWorker?.terminate();
    gpuWorker = null;
    coreWorker?.terminate();
    coreWorker = null;
    pendingCoreKey = null;
    const wasActive = active;
    stop();
    active = false;
    worker?.terminate();
    worker = null;
    busy = false;
    generation++;
    root.hidden = true;
    // Retain completed figures while hidden; reopening the same study need not rebuild the SVG DOM.
    document.body.classList.remove('shade-mode');
    if (wasActive) onExit?.();
  }
  function ensureRadiantClimate() {
    const k = state.boundaryId + ':' + date;
    if (k === radiantClimateKey) return;
    radiantClimateKey = k;
    radiantClimate = null;
    radiantError = '';
    climateController?.abort();
    if (projectCache(state) && state.climate?.rows?.length) {
      // Saved sites already contain the same source weather used by their analysis.
      radiantClimate = state.climate;
      return;
    }
    climateController = new AbortController();
    const token = ++climateToken;
    loadSiteClimate(state.study, date, { signal: climateController.signal }).then(
      (c) => {
        if (token !== climateToken || !active) return;
        radiantClimate = c;
        if (['radiant', 'thermal'].includes(resultTab)) showResults(resultTab);
      },
      (e) => {
        if (token !== climateToken || e.name === 'AbortError') return;
        radiantError = e.message;
        if (active && ['radiant', 'thermal'].includes(resultTab)) showResults(resultTab);
      },
    );
  }
  function currentKey() {
    return state.boundaryId + ':' + state.revision + ':' + JSON.stringify(settings);
  }
  function status() {
    root.setAttribute('aria-busy', String(busy));
    const text = q('[data-shade-status]');
    if (text) text.textContent = busy ? progress : error || 'Ready';
    for (const b of root.querySelectorAll('[data-shade-run]')) b.disabled = busy;
    const cancel = q('[data-shade="cancel"]');
    if (cancel) cancel.hidden = !busy;
  }
  function run(compare = false) {
    if (!state.loaded || !state.boundary) return;
    const protocol = ensureStudyProtocol(state);
    settings.studyWindow = [...protocol.solarWindow];
    settings.sensitivity = protocol.sensitivity.enabled ? { ...protocol.sensitivity } : null;
    const next = currentKey();
    if (key !== next) {
      invalidate();
      key = next;
    }
    const dates = compare
      ? days()
          .map((d) => d.date)
          .filter((d) => !results.has(d))
      : results.has(date)
        ? []
        : [date];
    if (!dates.length) {
      render();
      return;
    }
    ensureRadiantClimate();
    stop();
    worker?.terminate();
    const id = ++generation;
    busy = true;
    error = '';
    progress = 'Preparing site geometry and existing street sections…';
    render();
    try {
      worker = new ResearchWorker(new URL('./shade-worker.js', import.meta.url), { priority: 2 });
      worker.onmessage = (e) => {
        const data = e.data;
        if (data.id !== generation || !active) return;
        if (data.type === 'prepared') {
          prepared = data.prepared;
          progress = 'Computing building shadows…';
          render();
        } else if (data.type === 'progress') {
          progress =
            data.date +
            (data.phase === 'shade-source-comparison'
              ? ' · maps ready · source diagnostics '
              : ' · solar ray-cast ') +
            data.done +
            ' / ' +
            data.total +
            (Number.isFinite(data.hour) ? ' [' + clockLabel(data.hour) + (prepared?.settings?.timeBasis === 'Asia/Dubai' ? ' GST]' : ' LAST]') : '');
          document.dispatchEvent(
            new CustomEvent('urban-computation-progress', {
              detail: { active: true, label: progress, done: data.done, total: data.total },
            }),
          );
          status();
        } else if (data.type === 'day') {
          if (!data.result.frames.length) {
            error =
              'The selected time window has no daylight. Adjust the window in Site Setup.';
            render();
            return;
          }
          results.set(data.result.date, data.result);
          if (data.result.date === date) {
            recordResearchArtifact(state, 'shade', data.result, prepared);
            state.latestShadeCacheKey = currentKey();
          }
          coreKey = null;
          render();
        } else if (data.type === 'diagnostics') {
          prepared = data.prepared;
          results.set(data.result.date, data.result);
          if (data.result.date === date)
            recordResearchArtifact(state, 'shade', data.result, prepared);
          showResults(resultTab);
        } else if (data.type === 'done') {
          document.dispatchEvent(
            new CustomEvent('urban-computation-progress', { detail: { active: false } }),
          );
          busy = false;
          worker?.terminate();
          worker = null;
          render();
        } else if (data.type === 'error') {
          busy = false;
          error = data.message;
          worker?.terminate();
          worker = null;
          render();
        }
      };
      worker.onerror = (e) => {
        if (id !== generation) return;
        busy = false;
        error = e.message || 'Calculation worker failed. Retry the study.';
        worker?.terminate();
        worker = null;
        render();
      };
      worker.postMessage({
        id,
        cachedPrepared:
          prepared ||
          (settings.network === 'all' &&
          state.scenePreparation?.status === 'ready' &&
          state.scenePreparation.key === state.boundaryId + ':' + state.revision
            ? state.scenePreparation.prepared
            : null),
        input: {
          protocol: ensureStudyProtocol(state),
          data: state.data,
          sourceData: state.raw?.features?.length ? state.raw : state.data,
          study: state.study,
          boundary: state.boundary,
          ...settings,
        },
        dates,
      });
    } catch (e) {
      busy = false;
      error = e.message;
      render();
    }
  }
  function runGPU() {
    const base = prepared || state.scenePreparation?.prepared;
    if (!base) {
      tell('Prepare the selected site first.');
      return;
    }
    gpuWorker?.terminate();
    const protocol = ensureStudyProtocol(state),
      button = q('[data-gpu-preview]');
    button.disabled = true;
    gpuWorker = new ResearchWorker(new URL('./gpu-preview-worker.js', import.meta.url), {
      priority: 2,
    });
    gpuWorker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        button.textContent = 'GPU pass ' + data.done + '/' + data.total;
        return;
      }
      gpuWorker.terminate();
      gpuWorker = null;
      button.disabled = false;
      button.textContent = 'GPU screening preview';
      state.gpuShadePreview = data.result;
      const reading = data.result.supported
        ? 'Raster GPU screening: ' +
          (Number.isFinite(data.result.groundFraction)
            ? (data.result.groundFraction * 100).toFixed(1) + '%'
            : 'Undefined eligible ground') +
          ' open-ground area–time shade · ' +
          data.result.resolution +
          '² pixels · ' +
          data.result.elapsedMilliseconds.toFixed(1) +
          ' ms. Exact vector results remain authoritative.'
        : data.result.reason + ' Exact worker calculations remain available.';
      if (q('[data-gpu-reading]')) q('[data-gpu-reading]').textContent = reading;
    };
    gpuWorker.onerror = (e) => {
      gpuWorker?.terminate();
      gpuWorker = null;
      button.disabled = false;
      button.textContent = 'GPU screening preview';
      tell('GPU screening unavailable: ' + e.message);
    };
    gpuWorker.postMessage({
      prepared: { ...base, settings: { ...base.settings, studyWindow: protocol.solarWindow } },
      date,
    });
  }
  function runDiagnostic() {
    const r = selected();
    if (!r || busy) return;
    stop();
    worker?.terminate();
    const id = ++generation;
    busy = true;
    progress = 'Joining network access and exact pedestrian shade…';
    status();
    worker = new ResearchWorker(new URL('./academic-worker.js', import.meta.url), { priority: 2 });
    worker.onmessage = ({ data }) => {
      if (data.id !== generation || !active) return;
      if (data.type === 'progress') {
        progress = 'Access origins ' + data.done + ' / ' + data.total;
        status();
        return;
      }
      busy = false;
      worker.terminate();
      worker = null;
      if (data.type === 'error') error = data.error;
      else {
        r.routes = data.result.routes;
        r.accessShade = data.result;
        prepared.routes = prepared.routes.map((route, i) => ({
          ...route,
          diagnosticColor: r.routes[i].diagnosticColor,
        }));
        view.showNetwork = true;
        view.showDiagnostic = true;
        state.accessShadeDiagnostic = {
          ...data.result,
          date,
          caseId: ensureStudyProtocol(state).caseId,
        };
        recordResearchArtifact(state, 'shade', r, prepared);
      }
      render();
    };
    worker.onerror = (e) => {
      busy = false;
      error = e.message;
      worker?.terminate();
      worker = null;
      render();
    };
    worker.postMessage({
      id,
      action: 'access-shade',
      context: {
        study: state.study,
        boundary: state.boundary,
        features: state.data.features,
        sourceFeatures: state.raw?.features,
      },
      routes: r.routes,
      options: { minutes: 15 },
    });
  }
  function chooseDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    stop();
    date = value;
    index = 0;
    coreKey = null;
    if (results.has(date)) {
      render();
      return;
    }
    run();
  }
  function consistent() {
    const r = selected();
    if (!r || !prepared || !r.daylightHours || (!view.showCore && !view.coverageOutline)) return [];
    const k =
      date +
      ':' +
      (view.coverageOutline ? 'coverage-2h' : view.threshold + ':' + view.durationHours);
    if (k === coreKey) return core || [];
    if (view.coverageOutline && Array.isArray(r.savedCoverage2h)) {
      coreKey = k;
      core = r.savedCoverage2h;
      return core;
    }
    if (!view.coverageOutline && view.threshold === 100) {
      coreKey = k;
      core = r.common;
      return core;
    }
    if (pendingCoreKey !== k) {
      coreWorker?.terminate();
      pendingCoreKey = k;
      coreWorker = new ResearchWorker(new URL('./shade-core-worker.js', import.meta.url), {
        priority: 2,
      });
      const threshold = view.coverageOutline
          ? 2 / r.daylightHours
          : view.threshold === -2
            ? Number(view.durationHours || 6) / r.daylightHours
            : view.threshold === -1
              ? Math.max(...r.zones.map((z) => z.hours / r.daylightHours))
              : view.threshold / 100,
        shapes = view.coverageOutline
          ? shadeCoverageShapes(r, 2)
          : threshold > 0
            ? r.zones
                .filter((z) => z.hours / r.daylightHours >= threshold - 1e-8)
                .map((z) => z.shape)
            : r.zones.map((z) => z.shape);
      coreWorker.onmessage = ({ data }) => {
        if (!active || data.key !== pendingCoreKey) return;
        coreKey = data.key;
        pendingCoreKey = null;
        core = data.core || [];
        coreWorker.terminate();
        coreWorker = null;
        if (data.error) error = 'Consistent-shade boundary unavailable: ' + data.error;
        drawViews();
        status();
      };
      coreWorker.onerror = (e) => {
        error = e.message;
        coreWorker?.terminate();
        coreWorker = null;
        pendingCoreKey = null;
        coreKey = k;
        core = [];
        status();
      };
      coreWorker.postMessage({ key: k, shapes });
    }
    return [];
  }
  function exportDrawing() {
    if (!lastDrawings) return;
    const scope = q('[data-shade="export-scope"]')?.value || 'paired',
      drawing =
        scope === 'combined'
          ? lastDrawings.right
          : scope === 'instant'
            ? lastDrawings.left
            : scope === 'charts'
              ? shadeChartDrawing(prepared, [...results.values()])
              : linkedShadeDrawing(lastDrawings.left, lastDrawings.right);
    stop();
    safeExport(drawing);
    document.querySelector('#export-dialog .export-inspect').open = true;
  }
  function render() {
    if (!active) return;
    ensureSavedMap();
    if (!state.loaded || !state.boundary) {
      root.innerHTML =
        '<div class="shade-empty"><span class="shade-eyebrow">02 / BUILDING SHADE & PEDESTRIAN EXPOSURE</span><h1>Start with your site.</h1><p>Select a boundary and load its buildings and streets in Site Analysis. This section uses the same buildings, walkable streets and selected boundary.</p><button data-shade="back" class="primary">Go to Site Analysis</button></div>';
      if (q('[data-gpu-preview]')) q('[data-gpu-preview]').onclick = runGPU;
      q('[data-shade="back"]').onclick = exit;
      return;
    }
    const r = selected(),
      source = state.data.metadata || {};
    root.innerHTML =
      '<aside class="shade-settings"><button data-shade="back" class="shade-back">← Environmental overview</button><span class="shade-eyebrow">PEDESTRIAN SHADE</span><h1>Building shade &<br>pedestrian exposure</h1><p class="shade-intro">Building shadows cover your entire selected site. Pedestrian exposure is calculated separately on the mapped walking network.</p><div class="shade-site"><b>' +
      esc(state.study.name) +
      '</b><span>' +
      state.data.features.filter((f) => f.properties.kind === 'building').length +
      ' buildings · same selected boundary</span></div><p class="shade-note">Supported building, overhead and tree-crown geometry is combined automatically. Data providers and calculation methods are selected in the background.</p><div class="shade-label">STUDY DAY</div><div class="shade-seasons">' +
      days()
        .map(
          (d) =>
            '<button data-shade-date="' +
            d.date +
            '" aria-pressed="' +
            (date === d.date) +
            '" class="' +
            (date === d.date ? 'selected' : '') +
            '">' +
            esc(d.label) +
            '<small>' +
            esc(d.date) +
            '</small></button>',
        )
        .join('') +
      '</div><label class="shade-field">Date<input type="date" data-shade="date" value="' +
      date +
      '"></label><p class="shade-note">' +
      (days()[0].exact
        ? 'Month-based names apply to every city. The buttons use 2026 USNO UTC reference days; the event can fall on a neighbouring local date.'
        : 'Month-based names apply to every city. The buttons use representative study dates for this year.') +
      ' Choose the local study date above when needed. Daylight and shade use ' +
      esc(state.study.name) +
      (state.study?.tz === 4 ? ' latitude. Hours below are Dubai clock time.</p><p class="shade-note">The selected Dubai-time window is intersected with daylight. Shadows are sampled at the configured interval.</p>' : ' latitude. Hours below are local solar time.</p><p class="shade-note">The selected local-solar-time window is intersected with daylight. Shadows are sampled at the configured interval.</p>') + '<label class="shade-field">Time interval<select data-setting="interval"><option value="10">10 minutes</option><option value="20">20 minutes</option><option value="30">30 minutes</option><option value="40">40 minutes</option><option value="50">50 minutes</option><option value="60">60 minutes</option><option value="70">70 minutes</option><option value="80">80 minutes</option><option value="90">90 minutes</option><option value="100">100 minutes</option><option value="110">110 minutes</option><option value="120">120 minutes</option><option value="130">130 minutes</option><option value="140">140 minutes</option><option value="150">150 minutes</option><option value="160">160 minutes</option><option value="170">170 minutes</option><option value="180">180 minutes</option></select></label><label class="shade-field">Pedestrian network<select data-setting="network"><option value="all">Walkable street / path centrelines</option><option value="paths">Mapped paths & pedestrian streets only</option></select></label><p class="shade-note shade-network-note">Mapped walkable street and path centrelines from the selected site. These show where people can walk; they are not measured pedestrian counts or surveyed sidewalk widths.</p><button class="primary shade-run" data-shade-run data-shade="run">' +
      (r ? 'Recalculate study' : 'Calculate shade') +
      '</button><button data-shade="cancel" hidden>Cancel calculation</button><p class="shade-status" data-shade-status role="status" aria-live="polite"></p><details class="shade-details"><summary>Method & data quality</summary><div data-shade-quality></div><p class="shade-note">Flat-ground building model. Estimated heights are used where source heights are absent; source tags are preserved. Clear-sky shade is not a thermal-comfort measurement.</p><a href="https://gml.noaa.gov/grad/solcalc/solareqns.PDF" target="_blank" rel="noopener">Solar equations · NOAA</a><br><a href="https://aa.usno.navy.mil/data/Earth_Seasons" target="_blank" rel="noopener">Seasonal dates · USNO</a><p class="shade-note">' +
      esc(source.source || 'User geometry / provenance not independently source-confirmed') +
      ' · ' +
      esc(source.acquiredAt?.slice(0, 10) || 'acquisition date unavailable') +
      '</p></details></aside><div class="shade-content"><header class="shade-content-head"><div><span class="shade-eyebrow">SHADOW STUDY</span><h2>Follow the shade.</h2></div><div class="shade-export"><button data-shade="export" ' +
      (!r ? 'disabled' : '') +
      '>Preview & export</button></div></header><p class="gpu-screening-reading" data-gpu-reading role="status"></p><div class="shade-kpis" data-shade-kpis></div><p class="ab-route-summary" data-ab-reading role="status">A–B walking route · drag either point to recalculate.</p><div class="shade-views"><article><div class="shade-view-title"><b>01 / Animated view</b><label class="switch-field shade-map-switch"><span>2D</span><input type="checkbox" role="switch" data-shade-projection="left" aria-label="Animated view in 3D" ' +
      (mapViews.left.projection === 'isometric' ? 'checked' : '') +
      '><i aria-hidden="true"></i><span>3D</span></label></div><div data-shade-left class="shade-map">' +
      (r ? '' : shadeSkeleton(prepared || state.scenePreparation?.prepared)) +
      '</div></article><article><div class="shade-view-title"><b>02 / Combined view</b><label class="shade-coverage-toggle"><input type="checkbox" data-shade-coverage aria-label="Show at least 2 hours of shade coverage outline" ' +
      (view.coverageOutline ? 'checked' : '') +
      '>≥2 h coverage outline</label><label class="switch-field shade-map-switch"><span>2D</span><input type="checkbox" role="switch" data-shade-projection="right" aria-label="Combined view in 3D" ' +
      (mapViews.right.projection === 'isometric' ? 'checked' : '') +
      '><i aria-hidden="true"></i><span>3D</span></label></div><div data-shade-right class="shade-map">' +
      (r ? '' : shadeSkeleton(prepared || state.scenePreparation?.prepared)) +
      '</div></article></div><div class="shade-timeline" ' +
      (!r ? 'hidden' : '') +
      '><button data-shade="play" aria-pressed="false">▶ Play</button><output data-shade-time></output><input type="range" min="0" max="' +
      (r ? r.frames.length - 1 : 0) +
      '" step="1" value="' +
      index +
      '" data-shade="timeline" aria-label="Selected shadow time"><span>Time</span><div class="shade-time-chips" data-shade-chips></div></div><div class="shade-reading" data-shade-reading></div><nav class="shade-result-tabs" aria-label="Shade results"><button data-shade-result="maps" class="selected">Maps</button><button data-shade-result="routes">Route Exposure</button><button data-shade-result="seasons">Seasons</button><button data-shade-result="thermal">Thermal exposure</button></nav><section class="shade-results" data-shade-results></section></div>';
    q('.shade-site')?.remove();
    q('.shade-intro')?.remove();
    root.querySelectorAll('.shade-settings>.shade-note').forEach((n) => n.remove());
    const controls = document.createElement('div');
    controls.className = 'shade-primary-controls';
    for (const node of root.querySelectorAll('[data-setting=interval],[data-setting=network]'))
      controls.append(node.closest('label'));
    controls.append(q('[data-shade-run]'));
    q('.shade-settings h1').after(controls);
    const methods = q('.shade-details');
    if (methods) {
      const sourceControl = q('[data-setting=shadeSources]')?.closest('label');
      if (sourceControl) sourceControl.remove();
      const gpu = q('[data-gpu-preview]');
      if (gpu) methods.append(gpu);
    }
    if (q('[data-gpu-preview]')) q('[data-gpu-preview]').onclick = runGPU;
    q('[data-shade="back"]').onclick = exit;
    q('[data-shade="date"]').onchange = (e) => chooseDate(e.target.value);
    root
      .querySelectorAll('[data-shade-date]')
      .forEach((b) => (b.onclick = () => chooseDate(b.dataset.shadeDate)));
    for (const input of root.querySelectorAll('[data-setting]')) {
      input.value = settings[input.dataset.setting];
      input.onchange = () => {
        const name = input.dataset.setting,
          value = typeof settings[name] === 'string' ? input.value : Number(input.value);
        settings[name] = value;
        if (['interval', 'network'].includes(name)) {
          workflow(state).assumptions[name] = value;
          invalidateWorkflow(state, 'Shared shade sampling changed');
        }
        invalidate();
        key = null;
        run();
      };
    }
    q('[data-shade-coverage]').onchange = (e) => {
      view.coverageOutline = e.target.checked;
      error = '';
      coreKey = null;
      drawViews();
    };
    root.querySelectorAll('[data-shade-projection]').forEach(
      (input) =>
        (input.onchange = (e) => {
          mapViews[input.dataset.shadeProjection].projection = e.target.checked
            ? 'isometric'
            : 'plan';
          drawViews();
        }),
    );
    for (const input of root.querySelectorAll('[data-view]')) {
      const name = input.dataset.view;
      if (input.type !== 'checkbox') input.value = view[name];
      input.onchange = input.oninput = () => {
        view[name] =
          input.type === 'checkbox'
            ? input.checked
            : ['threshold', 'bearing', 'durationHours'].includes(name)
              ? Number(input.value)
              : input.value;
        coreKey = null;
        drawViews();
      };
    }
    q('[data-shade="run"]').onclick = () => {
      invalidate();
      key = null;
      run();
    };
    q('[data-shade="cancel"]').onclick = () => {
      worker?.terminate();
      worker = null;
      generation++;
      busy = false;
      progress = '';
      render();
    };
    q('[data-shade="export"]').onclick = exportDrawing;
    const scrub = q('[data-shade="timeline"]');
    scrub.onpointerdown = () => (scrubbing = true);
    scrub.oninput = (e) => {
      stop();
      index = Number(e.target.value);
      if (!scrubFrame)
        scrubFrame = requestAnimationFrame(() => {
          scrubFrame = 0;
          drawViews();
        });
    };
    const settle = () => {
      scrubbing = false;
      if (scrubFrame) cancelAnimationFrame(scrubFrame);
      scrubFrame = 0;
      drawViews();
    };
    scrub.onpointerup = scrub.onchange = scrub.onpointercancel = settle;
    q('[data-shade="play"]').onclick = () => {
      if (timer) {
        stop();
        return;
      }
      if (matchMedia('(prefers-reduced-motion: reduce)').matches)
        return tell(
          'Automatic playback is disabled by your reduced-motion preference. Select a time manually.',
        );
      if (!selected()) return;
      index = restartPlayback(index, selected().frames.length - 1);
      drawViews();
      q('[data-shade="play"]').textContent = 'Ⅱ Pause';
      q('[data-shade="play"]').setAttribute('aria-pressed', 'true');
      timer = setInterval(() => {
        const next = advancePlayback(index, selected().frames.length - 1);
        index = next.value;
        drawViews();
        if (next.complete) stop();
      }, 900);
    };
    root.querySelectorAll('[data-shade-result]').forEach(
      (b) =>
        (b.onclick = () => {
          root
            .querySelectorAll('[data-shade-result]')
            .forEach((x) => x.classList.toggle('selected', x === b));
          showResults(b.dataset.shadeResult);
        }),
    );

    status();
    drawViews();
    showResults(resultTab);
    if (resultTab !== 'radiant') updateABExposure();
  }
  function selectRelationship(id) {
    if (resultTab === 'routes' && routePanel.selectRoute(id)) return;
    view.selectedRouteIds = [id];
    drawViews();
    for (const point of root.querySelectorAll('[data-shade-route]')) {
      point.style.stroke = point.dataset.shadeRoute === id ? '#ff5a5a' : 'none';
      point.style.strokeWidth = '2.5';
    }
    const reading = q('[data-shade-relationship-selection]'),
      route = selected()?.routes.find((r) => r.id === id);
    if (reading && route)
      reading.textContent =
        route.name +
        ' · ' +
        route.bucket +
        ' · H/W ' +
        n(route.hw, 2) +
        ' · daily shade ' +
        pct(route.fraction) +
        '. Highlighted on the linked maps.';
  }
  function bindMaps() {
    for (const host of root.querySelectorAll('.shade-map')) {
      bindShadeMapInteractions(
        host,
        host.hasAttribute('data-shade-left') ? mapViews.left : mapViews.right,
        drawViews,
        selectRelationship,
      );
      bindShadeEndpoints(
        host,
        host.hasAttribute('data-shade-left') ? lastDrawings?.left : lastDrawings?.right,
        prepared.study,
        abRoutes,
        tell,
        drawViews,
      );
    }
  }
  let pendingMaps = null,
    mapVisibilityObserver = null;
  function insertMapsWhenVisible(leftSVG, rightSVG) {
    const leftHost = q('[data-shade-left]'),
      rightHost = q('[data-shade-right]');
    const write = () => {
      leftHost.innerHTML = leftSVG;
      rightHost.innerHTML = rightSVG;
      pendingMaps = null;
      bindMaps();
    };
    if (leftHost.getClientRects().length || rightHost.getClientRects().length) {
      mapVisibilityObserver?.disconnect();
      mapVisibilityObserver = null;
      write();
      return;
    }
    pendingMaps = write;
    if (!mapVisibilityObserver && 'ResizeObserver' in window) {
      mapVisibilityObserver = new ResizeObserver(() => {
        if (pendingMaps && (leftHost.getClientRects().length || rightHost.getClientRects().length)) {
          mapVisibilityObserver.disconnect();
          mapVisibilityObserver = null;
          pendingMaps();
        }
      });
      mapVisibilityObserver.observe(leftHost);
      mapVisibilityObserver.observe(rightHost);
    }
  }
  async function drawViews() {
    const serial = ++drawSerial;
    const r = selected();
    if (!r || !prepared) return;
    if (
      state.researchArtifacts?.provenance?.shade?.date !== r.date ||
      state.researchArtifacts?.provenance?.shade?.intervalMinutes !== prepared.settings.interval
    )
      recordResearchArtifact(state, 'shade', r, prepared);
    if (!r.frames.length) {
      q('[data-shade-left]').textContent = 'No daylight on this date at this latitude.';
      q('[data-shade-right]').textContent = 'No daylight shadow overlap to display.';
      return;
    }
    index = Math.max(0, Math.min(r.frames.length - 1, index));
    const chosenRoutes = r.routes.filter((route) =>
        (view.selectedRouteIds || []).includes(route.id),
      ),
      routeGap = connectedSourceGapDetail(
        chosenRoutes,
        chosenRoutes.map((route) => ({ sun: route.sunIntervals?.[index] || [] })),
      ),
      overlap = consistent(),
      config = {
        ...view,
        abRoute: abRoutes?.get()?.a
          ? {
              points: ['a', 'b'].map((id) => ({
                id,
                point: project(abRoutes.get()[id], prepared.study.center),
              })),
              path:
                abRoutes
                  .get()
                  .geometry?.coordinates.map((p) => project(p, prepared.study.center)) || [],
            }
          : null,
        routeGapPieces: routeGap.pieces,
        displayStride: scrubbing ? 5 : 1,
        lowDetail: scrubbing,
        theme: window.UrbanTheme.get(),
        index,
        core: overlap,
      };
    let left, right;
    if (prepared.routes.length > 2000) {
      const rendered = await viewRenderer.draw(prepared, r, config, mapViews);
      if (!rendered || serial !== drawSerial || !active) return;
      if (rendered.error) {
        tell('Map drawing: ' + rendered.error);
        return;
      }
      ({ left, right } = rendered);
    } else {
      left = shadeDrawing(prepared, r, { ...config, ...mapViews.left, coverageOutline: false });
      right = shadeDrawing(prepared, r, { ...config, ...mapViews.right, combined: true });
    }
    lastDrawings = { left, right };
    lastRenderedState = currentKey() + ':' + date + ':' + window.UrbanTheme.get();
    state.researchDrawings = { ...(state.researchDrawings || {}), instant: left, combined: right };
    // Each drawing can hold ~50,000 SVG elements (7 MB). Inserting them while the map panes are
    // hidden (Orientation / MRT views) froze the app for ~1.5 s; insert only when they are shown.
    insertMapsWhenVisible(left.svg, right.svg);
    q('[data-shade="timeline"]').value = index;
    q('[data-shade-time]').textContent = r.timeBasis === 'Asia/Dubai'
      ? clockLabel(r.frames[index].hour) + ' GST'
      : clockLabel(r.frames[index].hour) + ' LAST · ' + civilLabel(date, r.frames[index].hour, state.study);
    q('[data-shade-chips]').innerHTML = r.frames
      .map(
        (f, i) =>
          '<button data-shadow-index="' +
          i +
          '" aria-pressed="' +
          (index === i) +
          '" class="' +
          (index === i ? 'selected' : '') +
          '">' +
          clockLabel(f.hour) +
          '</button>',
      )
      .join('');
    root.querySelectorAll('[data-shadow-index]').forEach(
      (b) =>
        (b.onclick = () => {
          index = Number(b.dataset.shadowIndex);
          drawViews();
        }),
    );
    const metrics = [
      ['Pedestrian shade', pct(r.meanFraction), 'Length × time, daylight only'],
      [
        view.coverageOutline ? 'At least 2 h shaded ground' : 'Consistent-shade ground',
        pendingCoreKey ? 'Calculating…' : n(multiArea(overlap)) + ' m²',
        view.coverageOutline
          ? 'Cumulative shade within this study window'
          : view.threshold === 100
            ? 'Every sampled daylight time'
            : view.threshold === -1
              ? 'Highest duration found'
              : view.threshold + '%+ of daylight study time',
      ],
      [
        'Modelled daylight',
        n(r.daylightHours) + ' h',
        clockLabel(r.window.start) + '–' + clockLabel(r.window.end) + (r.timeBasis === 'Asia/Dubai' ? ' Dubai time' : ' solar time'),
      ],
      [
        'Building heights',
        prepared.supported + ' / ' + prepared.buildings.length,
        prepared.levels + ' derived from floor count',
      ],
    ];
    q('[data-shade-kpis]').innerHTML =
      metrics
        .filter(
          ([label]) => label !== 'Consistent-shade ground' || view.showCore || view.coverageOutline,
        )
        .map(
          ([label, value, note]) =>
            '<div><span>' +
            label +
            '</span><strong>' +
            value +
            '</strong><small>' +
            note +
            '</small></div>',
        )
        .join('') + shadeSourceComparisonHTML(r);
    routePanel.setTime(index);
    q('[data-shade-quality]').innerHTML =
      '<p class="shade-note">Shade sources: ' +
      esc(prepared.settings.shadeSources || 'buildings') +
      '. Mapped overhead roofs with height and base-height support: ' +
      (prepared.sourceSupport?.overheadSupported || 0) +
      ' / ' +
      (prepared.sourceSupport?.overheadCandidates || 0) +
      '. Dimensioned crown envelopes: ' +
      (prepared.sourceSupport?.treeSupported || 0) +
      ' / ' +
      (prepared.sourceSupport?.treeCandidates || 0) +
      '. Missing dimensions are excluded; opaque crowns do not model foliage transmission or cooling.</p><p class="shade-note">' +
      prepared.tagged +
      ' reported heights · ' +
      (prepared.estimates || 0) +
      ' provider estimates · ' +
      prepared.levels +
      ' levels-derived · ' +
      prepared.missing +
      ' missing and excluded. Exact ground overlap; pedestrian samples ' +
      n(prepared.settings.spacing) +
      ' m. ' +
      n(r.totalLength) +
      ' m sampled network.</p>';
    q('[data-shade-reading]').innerHTML =
      '<b>' +
      clockLabel(r.frames[index].hour) +
      '</b><span>' +
      (r.frames[index].solar.altitude > 0
        ? pct(r.atTime[index]) + ' of the walking network is shaded at this time.'
        : 'Sun is below the horizon. This time is excluded from daylight percentages.') +
      '</span><span class="shade-outline-key">' +
      (view.coverageOutline
        ? 'Blue outline = at least 2 cumulative hours of shade'
        : 'Crimson outline = selected-time shadow') +
      '</span>';
  }
  function showResults(tab) {
    resultTab = tab;
    root.dataset.resultTab = tab;
    const tabs = q('.shade-result-tabs'),
      views = q('.shade-views');
    if (tabs && views) views.before(tabs);
    root
      .querySelectorAll('[data-shade-result]')
      .forEach((b) => b.classList.toggle('selected', b.dataset.shadeResult === tab));
    const container = q('[data-shade-results]'),
      r = selected();
    if (!container) return;
    if (!r || !prepared) {
      container.innerHTML =
        '<p class="shade-note">' +
        (error
          ? 'Correct the study settings or retry the calculation.'
          : 'Results appear after a study day has been calculated.') +
        '</p>';
      return;
    }
    if (tab !== 'routes') {
      routePanel.close();
      view.selectedRouteIds = [];
      drawViews();
    }
    if (tab === 'routes' && abRoutes && !routeExploration) {
      routePanel.close();
      const route = abRoutes.get();
      container.innerHTML =
        '<h3>A–B pedestrian exposure</h3><p>Move the same A and B points used in Walkability. The mapped route and its shade results update automatically.</p>' +
        (abExposure
          ? '<p><strong>' +
            n(route.length) +
            ' m · ' +
            n(route.minutes) +
            ' min · ' +
            n(abExposure.shadePercent) +
            '% shaded</strong> · ' +
            n(abExposure.shadeHours) +
            ' h shade · ' +
            n(abExposure.longestExposed) +
            ' m longest continuous exposed stretch</p><p>' +
            esc(abExposure.periodBasis) +
            ' · ' +
            n(abExposure.activeHours) +
            ' h · ' +
            esc(r.date) +
            '</p>' +
            assessmentHeatmap(abExposure)
          : '<p role="status">' +
            esc(route?.error || 'Preparing A–B route exposure from the existing shadow frames…') +
            '</p>') +
        '<div class="reference-actions"><button data-ab-maps>Move A / B on Maps</button><button data-ab-streets>Explore mapped streets</button></div>';
      container.querySelector('[data-ab-maps]').onclick = () => showResults('maps');
      container.querySelector('[data-ab-streets]').onclick = () => {
        routeExploration = true;
        showResults('routes');
      };
      return;
    }
    if (tab === 'maps') {
      container.innerHTML = '';
      return;
    }
    if (tab === 'thermal') {
      ensureRadiantClimate();
      const radiant = radiantClimate ? radiantExposure(prepared, r, radiantClimate) : null;
      const hasRows = radiant && radiant.frames.some(frame => Number.isFinite(frame.shadeUTCI));
      container.innerHTML = '<div class="shade-result-heading"><h3>Pedestrian thermal exposure</h3>' +
        (hasRows ? '<button data-thermal-csv>Download CSV</button>' : '') + '</div>' +
        thermalExposureHTML(r, radiant);
      container.querySelector('[data-thermal-csv]')?.addEventListener('click', () =>
        download(thermalExposureCSV({ ...r, studyName: prepared.study.name }, radiant),
          'urban-morphos-thermal-exposure.csv','text/csv;charset=utf-8'));
      return;
    }
    if (tab === 'seasons') {
      container.innerHTML =
        '<div class="shade-result-heading"><div><h3>Compare the seasonal extremes</h3><p>Same geometry and interval; each date uses its own sunrise–sunset.</p></div><div><button data-season-csv>Download CSV</button><button data-compare ' +
        (busy ? 'disabled' : '') +
        '>Calculate all four days</button></div></div><div class="shade-season-chart">' +
        days()
          .map((d) => {
            const value = results.get(d.date);
            return (
              '<button data-result-date="' +
              d.date +
              '"><span>' +
              d.label +
              '<small>' +
              d.date +
              '</small></span><div class="shade-bar"><i style="width:' +
              (value?.meanFraction ? value.meanFraction * 100 : 0) +
              '%;background:' +
              shadeColour(value?.meanFraction ?? null) +
              '"></i></div><b>' +
              pct(value?.meanFraction) +
              '</b></button>'
            );
          })
          .join('') +
        '</div><p class="shade-note">Percentages are length-weighted shade over the configured time window intersected with daylight. They do not measure thermal comfort.</p>';
      container.querySelector('[data-season-csv]').onclick = () => download(
        shadeCSV(prepared, [...results.values()]),
        'urban-morphos-seasonal-shade.csv', 'text/csv;charset=utf-8');
      container.querySelector('[data-compare]').onclick = () => run(true);
      container
        .querySelectorAll('[data-result-date]')
        .forEach((b) => (b.onclick = () => chooseDate(b.dataset.resultDate)));
    } else if (tab === 'radiant') {
      ensureRadiantClimate();
      if (radiantClimate) r.radiantExposure = radiantExposure(prepared, r, radiantClimate);
      container.innerHTML = radiantClimate
        ? '<button data-radiant-csv>Download thermal CSV</button>' +
          radiantExposureHTML(prepared, r, radiantClimate)
        : '<p role="status">' +
          esc(
            radiantError || 'Loading source weather and radiation for the sun/shade comparison…',
          ) +
          '</p>';
      container
        .querySelector('[data-radiant-csv]')
        ?.addEventListener('click', () =>
          download(
            radiantExposureCSV(prepared, r, radiantClimate),
            'urban-morphos-radiant-exposure.csv',
            'text/csv;charset=utf-8',
          ),
        );
    } else if (tab === 'orientation') {
      container.innerHTML =
        (prepared.skyView ? pedestrianSVFHTML(prepared.skyView, r) : '') +
        shadeResearchHTML(r) +
        '<div class="shade-result-heading"><div><h3>Street orientation × canyon proportions</h3><p>Observed associations in this site, not an optimal-design equation.</p></div><button data-shade-csv>Download CSV</button></div><div class="shade-table-scroll"><table><thead><tr><th>Street axis</th><th>H/W range</th><th>Median H/W</th><th>Pedestrian shade</th><th>H/W coverage</th></tr></thead><tbody>' +
        r.streetGroups
          .map(
            (g) =>
              '<tr><td>' +
              g.orientation +
              '</td><td>' +
              n(g.hwMin, 2) +
              '–' +
              n(g.hwMax, 2) +
              '</td><td>' +
              n(g.hwMedian, 2) +
              '</td><td>' +
              pct(g.fraction) +
              '</td><td>' +
              g.hwCount +
              '/' +
              g.count +
              ' segments</td></tr>',
          )
          .join('') +
        '</tbody></table></div><p class="shade-note">H/W uses perpendicular street sections: flanking building heights divided by façade-to-façade width. Blank values are unsupported.</p>';
      container.querySelector('[data-shade-csv]').onclick = () =>
        download(
          shadeCSV(prepared, [...results.values()]),
          'urban-morphos-shade-results.csv',
          'text/csv;charset=utf-8',
        );
      container.querySelectorAll('[data-shade-route]').forEach((node) => {
        node.onclick = () => selectRelationship(node.dataset.shadeRoute);
        node.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectRelationship(node.dataset.shadeRoute);
          }
        };
      });
    } else {
      const allRows = r.routes
        .filter((r) => r.sampledLength)
        .sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0));
      routePage = Math.max(0, Math.min(routePage, Math.max(0, Math.ceil(allRows.length / 50) - 1)));
      const rows = allRows.slice(routePage * 50, (routePage + 1) * 50);
      container.innerHTML =
        '<div class="shade-result-heading"><div><h3>Where is shade missing?</h3><p>Most exposed mapped segments first. ' +
        n(r.totalLength) +
        ' m of sampled network.</p></div><button data-shade-csv>Download CSV</button></div>' +
        (rows.length
          ? '<div class="shade-table-scroll"><table><thead><tr><th>Street / path</th><th>Axis</th><th>Shade duration</th><th>Shaded length-time</th><th>Temporal sun gap · h*</th><th>Spatial sun gap · m</th><th>Sampled length</th></tr></thead><tbody>' +
            rows
              .map(
                (route) =>
                  '<tr><td>' +
                  esc(route.name) +
                  '</td><td>' +
                  route.bucket +
                  '</td><td>' +
                  n(route.hours) +
                  ' h</td><td><span class="shade-dot" style="background:' +
                  shadeColour(route.fraction) +
                  '"></span>' +
                  pct(route.fraction) +
                  '</td><td>' +
                  n(route.longestSun) +
                  ' h</td><td>' +
                  n(route.longestGapMetres) +
                  ' m</td><td>' +
                  n(route.sampledLength) +
                  ' m</td></tr>',
              )
              .join('') +
            '</tbody></table></div>'
          : '<p>No eligible pedestrian lines are mapped in this boundary. Try the walkable-centreline option or import mapped paths; no pedestrian percentage has been invented.</p>') +
        '<p class="shade-note">*Maximum temporal sun-exposure run among display samples on this segment (time-weighted held samples); between-sample transitions may differ. Walkable street centrelines are proxies, not surveyed sidewalk areas. Grounds and roofs are not included in this percentage.</p>';
      if (allRows.length > 50) {
        const pager = document.createElement('div');
        pager.className = 'comparison-actions';
        pager.innerHTML =
          '<button data-route-prev ' +
          (!routePage ? 'disabled' : '') +
          '>Previous 50</button><span>Segments ' +
          (routePage * 50 + 1) +
          '–' +
          Math.min(allRows.length, (routePage + 1) * 50) +
          ' / ' +
          allRows.length +
          '</span><button data-route-next ' +
          ((routePage + 1) * 50 >= allRows.length ? 'disabled' : '') +
          '>Next 50</button>';
        container.append(pager);
        pager.querySelector('[data-route-prev]').onclick = () => {
          routePage--;
          showResults(resultTab);
        };
        pager.querySelector('[data-route-next]').onclick = () => {
          routePage++;
          showResults(resultTab);
        };
      }
      container.querySelector('[data-shade-csv]').onclick = () =>
        download(
          shadeCSV(prepared, [...results.values()]),
          'urban-morphos-shade-results.csv',
          'text/csv;charset=utf-8',
        );
      const details = document.createElement('details');
      details.className = 'route-records';
      details.innerHTML = '<summary>All mapped segment records</summary>';
      while (container.firstChild) details.append(container.firstChild);
      const host = document.createElement('div');
      container.append(host);
      routePanel.mount(host, prepared, r, index);
    }
  }
  const visibility = () => {
    if (document.hidden) stop();
  };
  document.addEventListener('visibilitychange', visibility);
  return {
    open(options = {}) {
      if (abRoutes && options?.resultTab !== 'radiant' && state.loaded)
        abRoutes
          .ensure()
          .then(() => {
            if (active && prepared && selected()) {
              drawViews();
              updateABExposure();
            }
          })
          .catch((e) => tell(e.message));
      resultTab = options?.resultTab || 'maps';
      const assumptions = state.workflow?.assumptions;
      if (assumptions) {
        settings.interval = assumptions.interval;
        settings.network = assumptions.network || 'all';
      }
      if (state.workflow?.heightPolicyConfigured) {
        settings.defaultHeight = assumptions.defaultHeight;
        settings.storeyHeight = assumptions.storeyHeight;
      } else {
        delete settings.defaultHeight;
        delete settings.storeyHeight;
      }
      const p = ensureStudyProtocol(state);
      settings.studyWindow = [...p.solarWindow];
      settings.sensitivity = p.sensitivity.enabled ? { ...p.sensitivity } : null;
      active = true;
      root.hidden = false;
      document.body.classList.add('shade-mode');
      if (key !== currentKey()) {
        invalidate();
        key = currentKey();
      }
      const cached = projectCache(state)?.shade;
      if (
        !prepared &&
        cached &&
        state.savedShadeMaps?.some((x) => x.date === date) &&
        cached.prepared.settings.interval === settings.interval &&
        cached.prepared.settings.network === settings.network &&
        JSON.stringify(cached.prepared.settings.studyWindow) ===
          JSON.stringify(settings.studyWindow)
      ) {
        prepared = cached.prepared;
        results = new Map(cached.results.map((r) => [r.date, { ...r, _savedMapPending: true }]));
      }
      if (
        !prepared &&
        state.latestShadeCacheKey === currentKey() &&
        state.latestShadeStudy?.result.date === date
      ) {
        prepared = state.latestShadeStudy.prepared;
        results.set(date, state.latestShadeStudy.result);
      }
      if (
        prepared &&
        lastDrawings &&
        root.childElementCount &&
        lastRenderedState === currentKey() + ':' + date + ':' + window.UrbanTheme.get()
      ) {
        showResults(resultTab);
        status();
        updateABExposure();
        return;
      }
      if (!prepared && state.loaded) run();
      else render();
    },
    close: exit,
    refresh() {
      if (active) {
        if (key !== currentKey()) run();
        else render();
      }
    },
    destroy() {
      invalidate();
      unsubscribeAB?.();
      routePanel.destroy();
      root.remove();
      css.remove();
      routeCSS.remove();
      document.removeEventListener('visibilitychange', visibility);
    },
  };
}
