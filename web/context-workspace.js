import { projectCache, savedContextResult } from './saved-project-data.js';
import { defaultOrigin } from './travel-origin.js';
import { ResearchWorker } from './research-worker-pool.js';
import { parseCountsCSV } from './movement-calibration.js';
import { csv as researchCSV } from './protocol-io.js';
import { evidenceHTML } from './research-contract.js';
import { advancePlayback, restartPlayback } from './playback.js';
import { loadWorldCover, loadPopulation, loadSurfaceTemperature } from './context-data.js';
import { interpretContext } from './context-interpretation.js';
import { contextCategories, contextTool, toolControls } from './context-catalogue.js';
import { setupContextMap, contextLegend } from './context-map.js';
import { loadDayWind } from './daily-wind.js';
import { loadTerrain } from './terrain.js';
import { contains } from './boundary.js';
import { download } from './map-export-ui.js';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const format = (v) =>
  typeof v === 'number'
    ? Number.isFinite(v)
      ? v.toLocaleString('en', { maximumFractionDigits: 2 })
      : '—'
    : v === null || v === undefined
      ? '—'
      : String(v);
const waitFor = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error('Data request timed out. Retry or use the available mapped data.')),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
export function setupContextWorkspace(api) {
  const { state, map, tell, safeExport, onExit, onShade, abRoutes } = api,
    renderer = setupContextMap(api),
    root = document.createElement('section');
  root.id = 'context-workspace';
  root.hidden = true;
  root.setAttribute('aria-label', 'Urban Context');
  document.getElementById('workspace').append(root);
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'context-workspace.css';
  document.head.append(css);
  let active = false,
    category = 'people',
    tool = 'program',
    result = null,
    busy = false,
    error = '',
    worker = null,
    idleWorker = null,
    generation = 0,
    siteKey = null,
    deadline = null,
    drawer = 'tools',
    playTimer = null,
    request = null,
    frameIndex = 0,
    simulationTimer = null,
    simulationPlaying = true;
  let scope = null;
  let originMarker = null;
  const options = {},
    cache = new Map(),
    view = {
      buildings: 'solid',
      trees: false,
      roads: true,
      roadWidth: false,
      landscape: true,
      animate: false,
      orbit: false,
      points: false,
      labels: false,
      streetLabels: false,
      notes: true,
      verticalScale: 1,
      is3d: true,
      flowAnimation: true,
      windTrailLength: 60,
    };
  const q = (s) => root.querySelector(s),
    defaults = (id) => Object.fromEntries(toolControls(id).map((c) => [c.id, c.value]));
  function opts() {
    if (!options[tool]) {
      options[tool] = { ...defaults(tool) };
      const saved = projectCache(state)?.context?.[tool];
      if (saved) options[tool] = { ...saved.options };
      if (tool === 'wind' && !projectCache(state)?.context?.wind) {
        const zone =
          {
            dubai: 'Asia/Dubai',
            doha: 'Asia/Qatar',
            riyadh: 'Asia/Riyadh',
            muscat: 'Asia/Muscat',
            manama: 'Asia/Bahrain',
          }[state.study.id] || 'UTC';
        options[tool].date = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(
          new Date(),
        );
      }
    }
    if (tool === 'cycling') {
      options[tool].mode = 'infrastructure';
      options[tool].showAll = false;
    }
    if (scope?.fixedMode) options[tool].mode = scope.fixedMode;
    return options[tool];
  }
  const key = () => state.boundaryId + ':' + state.revision;
  function clearWorker(reuse = false) {
    request?.abort();
    request = null;
    if (worker && reuse) {
      worker.release();
      idleWorker = worker;
    } else worker?.terminate();
    worker = null;
    clearTimeout(deadline);
    deadline = null;
  }
  function stopTime() {
    if (simulationTimer) clearInterval(simulationTimer);
    simulationTimer = null;
    if (playTimer) clearInterval(playTimer);
    playTimer = null;
    view.animate = false;
  }
  function changed() {
    if (projectCache(state)) for (const id of Object.keys(options)) delete options[id];
    for (const value of Object.values(options)) delete value.origin;
    stopTime();
    generation++;
    clearWorker();
    idleWorker?.terminate();
    idleWorker = null;
    cache.clear();
    result = null;
    busy = false;
    error = '';
    siteKey = key();
  }
  function close() {
    abRoutes?.hide();
    originMarker?.remove();
    originMarker = null;
    stopTime();
    const was = active;
    active = false;
    generation++;
    clearWorker();
    busy = false;
    root.hidden = true;
    document.body.classList.remove('context-mode');
    renderer.show(null, view);
    renderer.setVisible(false);
    result = null;
    if (was) onExit?.();
  }
  async function run(force = false, allowView = false) {
    if (!active) return;
    if (siteKey !== key()) changed();
    if (!state.loaded || !state.boundary) {
      render();
      return;
    }
    if(tool==='walkability'&&abRoutes){const intended=tool;try{const route=await abRoutes.ensure();if(!active||tool!==intended)return;if(route)opts().origin=route.a;}catch(e){error=e.message;render();return;}}
    if (category === 'view' && !allowView) {
      render();
      return;
    }
    if (
      (['isochrones', 'walkability'].includes(tool) ||
        (tool === 'transit' && opts().mode === 'access')) &&
      !opts().origin
    )
      opts().origin = defaultOrigin(state.boundary, state.study.center);
    clearWorker();
    const token = ++generation,
      toolId = tool,
      def = contextTool(toolId),
      settings = {
        ...opts(),
        ...(state.workflow?.assumptions?.walkingSpeed &&
        state.workflow.assumptions.walkingSpeed !== 80
          ? { walkingSpeed: state.workflow.assumptions.walkingSpeed }
          : {}),
      },
      cacheKey = key() + ':' + toolId + ':' + JSON.stringify(settings);
    const savedResult = savedContextResult(state, toolId, settings);
    if (!force && savedResult) cache.set(cacheKey, savedResult);
    if (!force && cache.has(cacheKey)) {
      result = cache.get(cacheKey);
      busy = false;
      error = '';
      render();
      startSimulation();
      return;
    }
    busy = true;
    error = '';
    result = null;
    request = new AbortController();
    const signal = request.signal;
    if (['insolation', 'wind'].includes(toolId)) settings.assumeMissingHeights = true;
    if (toolId === 'cycling') {
      settings.mode = 'infrastructure';
      settings.showAll = false;
    }
    if (toolId === 'wind') {
      settings.mode = 'flow';
      settings.climateDriven = true;
      settings.resolution = 'fine';
    }
    render();
    if (toolId === 'transit' && settings.mode === 'access' && !settings.origin)
      settings.origin = [...state.study.center];
    const input = {
      walkingSpeed: state.workflow?.assumptions?.walkingSpeed || 80,
      features: state.data.features,
      sourceFeatures: state.raw?.features,
      study: state.study,
      boundary: state.boundary,
      date: settings.date || state.date,
      hour: Number(settings.hour ?? state.hour),
      metadata: state.data.metadata,
      flowCalibration:
        state.flowCalibration?.boundaryId === state.boundaryId ? state.flowCalibration.rows : [],
    };
    try {
      if (
        toolId === 'noise' &&
        settings.mode === 'observed' &&
        !input.features.some((f) =>
          ['noise_db', 'noise_lden_db', 'noise_lnight_db', 'lden', 'lnight'].some(
            (k) => typeof f.properties?.[k] === 'number',
          ),
        )
      ) {
        settings.mode = 'proxy';
        opts().mode = 'proxy';
      }
      if (
        toolId === 'green' &&
        settings.mode === 'trees' &&
        !input.features.some(
          (f) => f.properties?.natural === 'tree' || f.properties?.kind === 'tree',
        )
      ) {
        settings.mode = 'cover';
        opts().mode = 'cover';
      }
      if (
        toolId === 'heat' &&
        settings.mode === 'observed' &&
        !input.features.some((f) =>
          [
            'surface_temperature_c',
            'surface_temperature',
            'lst_c',
            'land_surface_temperature_c',
          ].some((k) => typeof f.properties?.[k] === 'number'),
        )
      ) {
        input.surfaceTemperature = await waitFor(loadSurfaceTemperature(input, { signal }), 10000);
        if (!input.surfaceTemperature?.features?.length)
          throw Error('No supported satellite pixels for this extent.');
      }
      if (
        (toolId === 'program' && settings.mode === 'cover') ||
        (toolId === 'green' && settings.mode === 'cover')
      )
        input.landCover = await waitFor(loadWorldCover(input, { signal }), 20000);
      if (
        toolId === 'population' &&
        ['residents', 'density'].includes(settings.mode) &&
        !settings.scenario &&
        !input.features.some((f) =>
          ['population', 'residents', 'population:residents'].some(
            (k) =>
              Number.isFinite(Number(f.properties?.[k])) &&
              f.properties?.[k] !== null &&
              f.properties?.[k] !== undefined,
          ),
        )
      )
        input.populationEstimate = await waitFor(loadPopulation(input.boundary, { signal }), 20000);
      if (toolId === 'wind') {
        state.windDate = input.date;
        input.climate = await waitFor(loadDayWind(state.study, input.date, { signal }), 10000);
        if (token !== generation || signal.aborted) return;
      }
      if (toolId === 'rain') {
        if (!state.terrain) {
          const terrain = await waitFor(
            loadTerrain(state.study, state.boundary, { signal }),
            20000,
          );
          if (token !== generation || signal.aborted) return;
          state.terrain = terrain;
        }
        input.terrain = state.terrain;
      }
    } catch (e) {
      if (token !== generation || signal.aborted) return;
      request?.abort();
      input.dataWarning = e.message;
      if (toolId === 'heat') {
        settings.mode = 'proxy';
        input.dataWarning +=
          ' Showing the mapped surface-cover heat scenario; this is not measured temperature.';
      }
      if (toolId === 'wind') {
        settings.climateDriven = false;
        settings.direction = 0;
        settings.assumedInflow = true;
      }
    }
    if (token !== generation || !active) return;
    try {
      worker =
        idleWorker ||
        new ResearchWorker(new URL('./context-worker.js', import.meta.url), { priority: 2 });
      idleWorker = null;
      deadline = setTimeout(() => {
        if (token === generation) {
          generation++;
          clearWorker();
          busy = false;
          error =
            'The calculation exceeded 45 seconds. Try a smaller boundary or simpler settings.';
          render();
        }
      }, 45000);
      worker.onmessage = ({ data }) => {
        if (data.generation !== generation || !active) return;
        clearWorker(true);
        busy = false;
        if (data.error) error = data.error;
        else {
          result = data.result;
          if (settings.origin) result.origin = [...settings.origin];
          result.date = input.date;
          if (toolId === 'heat' && settings.mode === 'proxy') {
            result.assumptions = [
              'Surface-cover heat-potential scenario: roof 1, road 0.85, green 0.15, water 0, unclassified 0.5. Not a temperature or measured urban–rural anomaly.',
            ];
          }
          result.source =
            input.landCover?.source ||
            input.surfaceTemperature?.source ||
            input.populationEstimate?.source ||
            (toolId === 'rain' ? input.terrain?.source : null) ||
            (toolId === 'wind' ? input.climate?.source : null) ||
            state.data.metadata?.source;
          if (toolId === 'wind' && settings.assumedInflow)
            result.source = 'Specified north-wind scenario; mapped site geometry';
          result.displayMode = settings.style;
          if (toolId === 'cycling') {
            result.unit = 'category';
            result.displayMode = 'lines';
            result.features = result.features
              .filter((f) => f.properties.value === 1)
              .map((f) => ({
                ...f,
                properties: { ...f.properties, category: 'Mapped cycling route', color: '#8064a7' },
              }));
          }
          frameIndex = 0;
          simulationPlaying = !matchMedia('(prefers-reduced-motion: reduce)').matches;
          view.flowAnimation = simulationPlaying;
          if (result.animation?.frames) {
            let maximum = 0;
            for (const values of result.animation.frames)
              for (const value of values)
                if (Number.isFinite(value)) maximum = Math.max(maximum, value);
            result.range = [0, maximum || 1];
            result.animation.initialFrame =
              settings.view === 'anim' ? 0 : result.animation.frames.length - 1;
            if (settings.view === 'anim')
              for (let i = 0; i < result.features.length; i++)
                result.features[i].properties.value = result.animation.frames[0][i];
          }
          if (result.animation?.directions?.length > 1) {
            result.directionFeatures = result.features;
            result.features = result.features.filter((f) => !f.properties.directionIndex);
          }
          result.interpretation = interpretContext(result, settings);
          result.temporal = toolId === 'insolation' && settings.mode === 'shadows';
          if (input.dataWarning)
            result.limitations = [...(result.limitations || []), input.dataWarning];
          state.analysisEvidence = {
            ...(state.analysisEvidence || {}),
            [toolId + ':' + (settings.mode || 'default')]: {
              siteKey: state.boundaryId + ':' + state.revision,
              settings: { ...settings },
              date: input.date,
              source: result.source,
              status: result.status,
              legend: result.legend,
              stats: result.stats,
              features: result.features,
              limitations: result.limitations,
            },
          };
          cache.set(cacheKey, result);
          while (cache.size > 10) cache.delete(cache.keys().next().value);
          while (
            cache.size > 6 ||
            ([...cache.values()].reduce((n, r) => n + (r.features?.length || 0), 0) > 40000 &&
              cache.size > 1)
          )
            cache.delete(cache.keys().next().value);
        }
        render();
        startSimulation();
      };
      worker.onerror = (e) => {
        if (token !== generation) return;
        clearWorker();
        busy = false;
        error = e.message || 'The analysis worker could not start. Retry this tool.';
        render();
      };
      worker.postMessage({
        generation: token,
        tool: toolId,
        category: def.category,
        context: input,
        options: settings,
      });
    } catch (e) {
      clearWorker();
      busy = false;
      error = e.message;
      render();
    }
  }
  function fieldHTML(c) {
    const value = opts()[c.id];
    if (c.type === 'checkbox')
      return (
        '<label class="context-review"><input type="checkbox" data-context-option="' +
        c.id +
        '" ' +
        (value ? 'checked' : '') +
        '>' +
        esc(c.label) +
        '</label>'
      );
    return (
      '<label class="context-field">' +
      esc(c.label) +
      (c.type === 'select'
        ? '<select data-context-option="' +
          c.id +
          '">' +
          c.items
            .map(
              ([v, label]) =>
                '<option value="' +
                esc(v) +
                '" ' +
                (String(value) === String(v) ? 'selected' : '') +
                '>' +
                esc(label) +
                '</option>',
            )
            .join('') +
          '</select>'
        : '<input data-context-option="' +
          c.id +
          '" type="' +
          c.type +
          '" value="' +
          esc(value) +
          '"' +
          (c.type === 'number'
            ? ' min="' + c.min + '" max="' + c.max + '" step="' + c.step + '"'
            : '') +
          '>') +
      '</label>'
    );
  }
  function bindCounts() {
    if (!['pedflow', 'carflow'].includes(tool) || !result) return;
    const parent = root.querySelector('.context-result'),
      box = document.createElement('details');
    box.className = 'context-method';
    box.innerHTML =
      '<summary>Empirical count calibration</summary><p>Scenario movement is not observed foot traffic. Import matching segment counts with duration, date and source; fitted scaling remains unvalidated outside the uploaded sample.</p><button data-count-template>Download segment template</button><label>Import count CSV<input type="file" data-count-file accept=".csv"></label><p data-count-status></p>';
    parent?.prepend(box);
    const status = box.querySelector('[data-count-status]');
    status.textContent = result.calibration
      ? JSON.stringify(result.calibration, (k, v) => (k === 'observations' ? undefined : v))
      : 'No empirical calibration supplied.';
    box.querySelector('[data-count-template]').onclick = () =>
      download(
        researchCSV([
          ['segment_key', 'observed_count', 'duration_minutes', 'observation_date', 'source'],
          ...result.features.map((f) => [f.properties.segmentKey, '', '', '', '']),
        ]),
        'movement-count-template.csv',
        'text/csv',
      );
    box.querySelector('[data-count-file]').onchange = async (e) => {
      try {
        const file = e.target.files[0];
        if (file.size > 8e6) throw Error('Choose a CSV below8MB.');
        state.flowCalibration = {
          boundaryId: state.boundaryId,
          rows: parseCountsCSV(await file.text()),
        };
        run(true);
      } catch (e) {
        status.textContent = e.message;
      }
    };
  }
  function bindOverlayControls() {
    const controls = root.querySelector('.map-overlay-toggles'),
      header = root.querySelector('.context-map-header');
    if (controls && header) header.append(controls);
    root.querySelectorAll('[data-context-overlay]').forEach(
      (input) =>
        (input.onchange = () => {
          view[input.dataset.contextOverlay] = input.checked;
          renderer.show(result, view);
        }),
    );
  }
  function viewHTML() {
    const select = (id, label, items) =>
        '<label class="context-field">' +
        label +
        '<select data-context-view="' +
        id +
        '">' +
        items
          .map(
            ([v, text]) =>
              '<option value="' +
              v +
              '" ' +
              (String(view[id]) === String(v) ? 'selected' : '') +
              '>' +
              text +
              '</option>',
          )
          .join('') +
        '</select></label>',
      check = (id, label) =>
        '<label class="context-review"><input type="checkbox" data-context-view="' +
        id +
        '" ' +
        (view[id] ? 'checked' : '') +
        '>' +
        label +
        '</label>';
    return (
      '<h2>View</h2><p class="context-note">These controls change this section’s presentation. Your source data stays the same.</p>' +
      select('is3d', 'Projection', [
        [true, '3D / perspective'],
        [false, '2D / plan'],
      ]) +
      select('buildings', 'Buildings', [
        ['solid', 'Solid'],
        ['off', 'Off'],
      ]) +
      [
        ['roads', 'Roads'],
        ['roadWidth', 'Tagged road widths'],
        ['landscape', 'Water & green'],
        ['points', 'Analysis points'],
        ['labels', 'Place / feature labels'],
        ['streetLabels', 'Street labels'],
        ['notes', 'Analysis notes'],
        ['flowAnimation', 'Animate flow / trips'],
        ['animate', 'Animate shadow time'],
        ['orbit', 'Orbit camera'],
      ]
        .map(([id, label]) => check(id, label))
        .join('') +
      select('verticalScale', 'Vertical scale', [
        [1, '1×'],
        [1.5, '1.5×'],
        [2, '2×'],
        [3, '3×'],
      ]) +
      '<p class="context-note">Quantitative results use a smooth colour surface. Exact shadows and land-cover categories retain their geometry. Vertical exaggeration affects buildings only. Orbit pauses when this section is hidden or reduced motion is requested.</p>'
    );
  }

  function categoryHTML() {
    if (scope)
      return (
        (scope.supplementary
          ? '<details class="context-supplementary"><summary>Supplementary analyses · exploratory</summary>'
          : '') +
        '<nav class="context-categories" aria-label="Analysis tools"><div class="context-tool-list">' +
        scope.allowedTools
          .map(
            (id) =>
              '<button data-context-tool="' +
              id +
              '" class="' +
              (tool === id && category !== 'view' ? 'on' : '') +
              '" aria-pressed="' +
              (tool === id && category !== 'view') +
              '">' +
              esc(contextTool(id).name) +
              '</button>',
          )
          .join('') +
        '</div></nav>' +
        (scope.supplementary ? '</details>' : '')
      );
    return (
      '<nav class="context-categories" aria-label="Context categories">' +
      contextCategories
        .map(
          (c) =>
            '<section class="context-category-group ' +
            (category === c.id ? 'expanded' : '') +
            '"><button data-context-category="' +
            c.id +
            '" class="context-category-heading ' +
            (category === c.id ? 'on' : '') +
            '" aria-expanded="' +
            (category === c.id) +
            '" aria-controls="context-category-' +
            c.id +
            '"><strong>' +
            c.name +
            '</strong><span aria-hidden="true">' +
            (category === c.id ? '−' : '+') +
            '</span></button><div id="context-category-' +
            c.id +
            '" class="context-category-body" ' +
            (category === c.id ? '' : 'hidden') +
            '>' +
            (c.id === 'view'
              ? '<p class="context-note">Map presentation controls below.</p>'
              : '<div class="context-tool-list">' +
                c.tools
                  .map(
                    ([id, name]) =>
                      '<button data-context-tool="' +
                      id +
                      '" class="' +
                      (tool === id ? 'on' : '') +
                      '" aria-pressed="' +
                      (tool === id) +
                      '">' +
                      esc(name) +
                      '</button>',
                  )
                  .join('') +
                '</div>') +
            '</div></section>',
        )
        .join('') +
      '</nav>'
    );
  }
  function legendHTML() {
    const legend = contextLegend(result),
      categories = legend.categories
        .map((c) =>
          ['program', 'activity'].includes(tool)
            ? '<button class="context-category-key context-category-filter" data-use-category="' +
              esc(c.label) +
              '" aria-pressed="' +
              (view.category === c.label) +
              '"><i style="background:' +
              esc(c.color) +
              '"></i><span>' +
              esc(c.label) +
              '</span></button>'
            : '<div class="context-category-key"><i style="background:' +
              esc(c.color) +
              '"></i><span>' +
              esc(c.label) +
              '</span></div>',
        )
        .join(''),
      description =
        (result?.id === 'wind'
          ? '<div class="context-category-key"><i class="wind-flow-key"></i><span>Raised trails · wind-speed colours, accelerated playback</span></div>'
          : '') +
        (legend.missing
          ? '<div class="context-category-key"><i style="background:#b8b8b8"></i><span>No supported value</span></div>'
          : '');
    if (tool === 'walkability')
      return (
        '<p class="context-note">Street → daily services · ' +
        esc(opts().minutes || 15) +
        ' min walk</p>' +
        numericLegend()
      );
    return numericLegend();
    function numericLegend() {
      if (legend.min === null) return categories + description;
      if (legend.constant)
        return (
          '<div class="context-constant">' +
          esc(legend.constantLabel) +
          '</div>' +
          description +
          categories
        );
      return (
        '<div class="context-ramp" style="background:linear-gradient(90deg,' +
        legend.ramp.join(',') +
        ')" aria-hidden="true"></div><div class="context-range"><span>' +
        esc(
          format(legend.min) +
            ' ' +
            (result?.unit || '') +
            ' · ' +
            (legend.lowLabel || 'Lower value'),
        ) +
        '</span><span>' +
        esc(
          format(legend.max) +
            ' ' +
            (result?.unit || '') +
            ' · ' +
            (legend.highLabel || 'Higher value'),
        ) +
        '</span></div>' +
        description +
        categories
      );
    }
  }

  function render() {
    if (!active) return;
    syncOrigin();
    const def = contextTool(tool);
    const empty = !state.loaded || !state.boundary;
    root.classList.toggle('context-empty-state', empty);
    root.dataset.drawer = drawer;
    root.classList.toggle('context-single-tool', tool === 'program');
    root.innerHTML =
      '<aside class="context-tools"><button data-context="back" class="context-back">← Section overview</button><p class="context-note">' +
      (empty
        ? 'Choose a boundary and load site data in Site Setup.'
        : esc(state.study.name) + ' · same selected boundary') +
      '</p>' +
      (scope?.allowedTools?.length === 1 ? '' : categoryHTML()) +
      (category === 'view'
        ? viewHTML()
        : '<div class="context-options">' +
          (tool === 'wind'
            ? '<p class="context-note">Selected-day wind · raised trails follow local flow.</p>'
            : '') +
          toolControls(tool)
            .filter((c) => tool !== 'cycling')
            .filter((c) => !scope?.fixedMode || c.id !== 'mode')
            .filter(
              (c) =>
                tool !== 'syntax' ||
                ((c.id !== 'measure' || opts().mode === 'angular') &&
                  (c.id !== 'metricMeasure' || opts().mode === 'metric')),
            )
            .map(fieldHTML)
            .join('') +
          '</div>') +
      '<div class="context-dataset"><span>DATA SOURCE</span><p>' +
      esc(result?.source || state.data.metadata?.source || 'No site loaded') +
      '</p><small>' +
      esc(state.data.metadata?.acquiredAt?.slice(0, 10) || 'Date not provided') +
      '</small></div></aside><div class="context-map-header"><div><span class="context-eyebrow">' +
      esc(
        category === 'view'
          ? 'DISPLAY'
          : contextCategories.find((c) => c.id === category)?.name || '',
      ) +
      '</span><h2>' +
      esc(def.name) +
      '</h2></div><span class="context-badge">' +
      (busy
        ? 'Calculating…'
        : result
          ? esc(result.status || 'mapped')
          : empty
            ? 'Choose a site'
            : 'Ready') +
      '</span></div>' +
      (result
        ? '<div class="context-on-map"><div class="map-overlay-toggles">' +
          (['activity', 'transit', 'access', 'isochrones'].includes(tool) &&
          result.features?.some((f) => f.geometry.type === 'Point')
            ? [
                ['points', 'Points'],
                ['labels', 'Names'],
                ['is3d', '3D'],
              ]
            : ['publicspaces', 'transit', 'access', 'isochrones'].includes(tool)
              ? [
                  ['labels', 'Names'],
                  ['is3d', '3D'],
                ]
              : [['is3d', '3D']]
          )
            .map(
              ([id, name]) =>
                '<label class="switch-field"><span>' +
                name +
                '</span><input type="checkbox" role="switch" data-context-overlay="' +
                id +
                '" ' +
                (view[id] ? 'checked' : '') +
                '><i aria-hidden="true"></i></label>',
            )
            .join('') +
          '</div><b>' +
          esc(result.title) +
          '</b>' +
          legendHTML() +
          '<p>' +
          esc(result.unit || 'Mapped categories') +
          '</p></div>'
        : '') +
      '<aside class="context-result"><div class="context-export"><button data-context="export" ' +
      (!result ? 'disabled' : '') +
      '>Preview & export</button><button data-context="csv" ' +
      (!result ? 'disabled' : '') +
      '>CSV</button></div><div class="context-status" role="status" aria-live="polite">' +
      (busy ? 'Loading only this analysis…' : esc(error)) +
      '</div>' +
      (empty
        ? '<div class="context-empty"><h2>Start with a site.</h2><p>Load your area in Site Analysis, then return here. This section shares its buildings, streets and boundary.</p><button data-context="site">Open Site Setup</button></div>'
        : error
          ? '<p class="context-note">The previous study data has been retained. Retry the selected tool.</p>'
          : result
            ? (result.assumptions?.length
                ? '<p class="context-scenario-note"><strong>Scenario scenario</strong><br>' +
                  result.assumptions.map(esc).join('<br>') +
                  '</p>'
                : '') +
              '<div class="context-legend">' +
              legendHTML() +
              '</div><div class="context-stats">' +
              (result.stats || [])
                .filter(
                  (s) =>
                    s.label &&
                    s.value !== null &&
                    s.value !== undefined &&
                    s.value !== '—' &&
                    !/(maximum route labels|origins reaching safety cap)/i.test(s.label),
                )
                .map(
                  (s) =>
                    '<div><span>' +
                    esc(s.label) +
                    '</span><strong>' +
                    esc(/year/i.test(s.label) ? s.value : format(s.value)) +
                    ' <small>' +
                    esc(s.unit || '') +
                    '</small></strong></div>',
                )
                .join('') +
              '</div>' +
              (!['program', 'activity'].includes(tool) &&
              result.rows?.some((row) => row.label && row.value !== null && row.value !== undefined)
                ? '<div class="context-results-table">' +
                  result.rows
                    .filter(
                      (row) =>
                        row.label &&
                        row.value !== null &&
                        row.value !== undefined &&
                        row.value !== '—',
                    )
                    .slice(0, 40)
                    .map(
                      (row) =>
                        '<div><span>' +
                        esc(row.label) +
                        '</span><b>' +
                        esc(format(row.value)) +
                        ' ' +
                        esc(row.unit || '') +
                        '</b></div>',
                    )
                    .join('') +
                  '</div>'
                : '') +
              '<details class="context-method"><summary>Method & coverage</summary><p>' +
              esc(result.method || '') +
              '</p>' +
              (result.limitations || []).map((note) => '<p>' + esc(note) + '</p>').join('') +
              '</details>'
            : '<p class="context-note">Select an origin on the map to calculate network reach.</p>') +
      ((['isochrones', 'walkability'].includes(tool) ||
        (tool === 'transit' && opts().mode === 'access')) &&
      !empty
        ? '<div class="context-origin"><b>Travel origin</b><p>The origin starts at the site centre. Click inside the map boundary to move it and update network reach. Reach follows mapped connected streets; it is not a circular buffer.</p><button data-context="reset-origin">Reset to site centre</button></div>'
        : '') +
      (tool === 'insolation' && !empty
        ? '<button data-context="shade" class="context-link">Open detailed pedestrian shade study ↗</button>'
        : '') +
      '</aside>' +
      simulationHTML() +
      '<nav class="context-mobile" aria-label="Context panels"><button data-context-drawer="tools">Tools & View</button><button data-context-drawer="map">Map</button><button data-context-drawer="results">Results & export</button></nav>';
    if(tool==='walkability'&&abRoutes){const route=abRoutes.get(),summary=document.createElement('section');summary.className='ab-route-summary';summary.innerHTML='<h3>A–B walking route</h3><p>Drag either point on the map. The route and walking access update automatically.</p>'+(route?.status==='Complete'?'<p><strong>'+format(route.length)+' m · '+format(route.minutes)+' min</strong></p><small>Shortest mapped walking route; the service catchment is measured from A.</small>':'<p role="status">'+esc(route?.error||'Preparing default A and B…')+'</p>');root.querySelector('.context-result')?.prepend(summary);}
    q('[data-context="back"]').onclick = close;
    if (q('[data-context="site"]')) q('[data-context="site"]').onclick = close;
    root.querySelectorAll('[data-context-category]').forEach(
      (b) =>
        (b.onclick = () => {
          if (b.dataset.contextCategory !== 'view') stopTime();
          category = b.dataset.contextCategory;
          if (category !== 'view') {
            renderer.show(null, view);
            tool = contextCategories.find((c) => c.id === category).tools[0][0];
            run();
          } else render();
        }),
    );
    root.querySelectorAll('[data-context-tool]').forEach(
      (b) =>
        (b.onclick = () => {
          stopTime();
          view.category = null;
          tool = b.dataset.contextTool;
          category = contextTool(tool).category;
          renderer.show(null, view);
          run();
        }),
    );
    for (const input of root.querySelectorAll('[data-context-option]'))
      input.onchange = () => {
        const field = toolControls(tool).find((c) => c.id === input.dataset.contextOption);
        if (input.type === 'number' && !input.reportValidity()) return;
        opts()[field.id] =
          input.type === 'checkbox'
            ? input.checked
            : typeof field.value === 'number'
              ? Number(input.value)
              : input.value;
        run();
      };
    bindOverlayControls();
    root.querySelectorAll('[data-use-category]').forEach(
      (b) =>
        (b.onclick = () => {
          view.category = view.category === b.dataset.useCategory ? null : b.dataset.useCategory;
          renderer.show(result, view);
          render();
        }),
    );
    bindCounts();
    for (const input of root.querySelectorAll('[data-context-view]'))
      input.onchange = () => {
        const name = input.dataset.contextView;
        view[name] =
          input.type === 'checkbox'
            ? input.checked
            : name === 'is3d'
              ? input.value === 'true'
              : typeof view[name] === 'number'
                ? Number(input.value)
                : input.value;
        if (name === 'flowAnimation') simulationPlaying = view.flowAnimation;
        if (name === 'animate') {
          if (playTimer) clearInterval(playTimer);
          playTimer = null;
          if (view.animate) {
            if (
              tool !== 'insolation' ||
              opts().mode !== 'shadows' ||
              matchMedia('(prefers-reduced-motion: reduce)').matches
            ) {
              view.animate = false;
              input.checked = false;
              tell(
                'Choose Environment → Insolation → Selected-time shadows to animate. Playback respects reduced motion.',
              );
            } else startSunPlayback(1500);
          }
        }
        renderer.show(result, view);
        renderer.setPlaying(simulationPlaying);
      };
    if (q('[data-context="run"]')) q('[data-context="run"]').onclick = () => run(true);
    q('[data-context="export"]').onclick = () => {
      const drawing = renderer.drawing(result, view);
      if (!drawing) return tell('A map drawing is not available for this result.');
      safeExport(drawing);
      document.querySelector('#export-dialog .export-inspect').open = true;
    };
    q('[data-context="csv"]').onclick = csv;
    root.querySelectorAll('[data-context-drawer]').forEach(
      (b) =>
        (b.onclick = () => {
          drawer = b.dataset.contextDrawer;
          root.dataset.drawer = drawer;
        }),
    );
    if (q('[data-context="reset-origin"]'))
      q('[data-context="reset-origin"]').onclick = () => {
        opts().origin = defaultOrigin(state.boundary, state.study.center);
        run();
      };
    if (q('[data-context="shade"]'))
      q('[data-context="shade"]').onclick = () => {
        close();
        onShade?.();
      };
    renderer.setVisible(!empty);
    if (!empty) {
      renderer.show(result, view);
      if (frameIndex) renderer.setTime(frameIndex);
    }
    const play = q('[data-context-play]');
    if (play)
      play.onclick = () => {
        simulationPlaying = !simulationPlaying;
        if (simulationPlaying && result?.animation?.frames) {
          frameIndex = restartPlayback(frameIndex, result.animation.frames.length - 1);
          applyFrame();
        }
        view.flowAnimation = simulationPlaying;
        renderer.setPlaying(simulationPlaying, { explicit: true });
        play.textContent = simulationPlaying ? 'Ⅱ Pause' : '▶ Play';
        startSimulation();
      };
    const trail = q('[data-wind-trail-length]');
    if (trail)
      trail.oninput = () => {
        view.windTrailLength = Number(trail.value);
        q('[data-wind-trail-output]').textContent = trail.value + ' m';
        renderer.setTrailLength(view.windTrailLength);
      };
    const direction = q('[data-flow-direction]');
    if (direction)
      direction.onchange = () => {
        const index = Number(direction.value);
        result = {
          ...result,
          activeDirection: index,
          features: result.directionFeatures.filter((f) => f.properties.directionIndex === index),
          animation: { ...result.animation, cells: result.animation.directions[index].cells },
        };
        render();
      };
    const sunPlay = q('[data-context-sun]');
    if (sunPlay)
      sunPlay.onclick = () => {
        if (playTimer) {
          stopTime();
          render();
          return;
        }
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        view.animate = true;
        startSunPlayback(900);
        render();
      };
    const sunHour = q('[data-sun-hour]');
    if (sunHour)
      sunHour.onchange = () => {
        opts().hour = Number(sunHour.value);
        run();
      };
    const timeline = q('[data-context-time]');
    if (timeline)
      timeline.oninput = () => {
        frameIndex = Number(timeline.value);
        applyFrame();
      };
  }
  function simulationHTML() {
    if (result && tool === 'insolation' && opts().mode === 'shadows')
      return (
        '<div class="context-simulation-controls"><button data-context-sun>' +
        (playTimer ? 'Ⅱ Pause' : '▶ Play shadows') +
        '</button><input data-sun-hour type="range" min="0" max="23.5" step=".5" value="' +
        opts().hour +
        '" aria-label="Solar time"><output>' +
        format(opts().hour) +
        ' solar h</output></div>'
      );
    if (!result?.animation) return '';
    const animation = result.animation,
      frames = opts().view === 'anim' ? animation.frames : null;
    return (
      '<div class="context-simulation-controls"><button data-context-play aria-label="Play or pause simulation">' +
      (simulationPlaying ? 'Ⅱ Pause' : '▶ Play') +
      '</button>' +
      (frames
        ? '<input data-context-time type="range" min="0" max="' +
          (frames.length - 1) +
          '" value="' +
          frameIndex +
          '" aria-label="Simulation time"><output data-context-elapsed>' +
          format((animation.times[frameIndex] || 0) / 60) +
          ' min</output>'
        : animation.type === 'field'
          ? ''
          : '<span>Calculated ' +
            (animation.type === 'agents' ? 'street paths' : 'wind vectors') +
            ' · accelerated playback</span>') +
      (animation.type === 'field'
        ? '<label class="wind-trail-control">Trail length <input data-wind-trail-length type="range" min="10" max="200" step="5" value="' +
          view.windTrailLength +
          '" aria-label="Wind trail length"><output data-wind-trail-output>' +
          view.windTrailLength +
          ' m</output></label>'
        : '') +
      (animation.directions?.length > 1
        ? '<select data-flow-direction aria-label="Displayed wind direction">' +
          animation.directions
            .map(
              (d, i) =>
                '<option value="' +
                i +
                '" ' +
                (result.activeDirection === i ? 'selected' : '') +
                '>Wind from ' +
                d.direction +
                '°</option>',
            )
            .join('') +
          '</select>'
        : '') +
      (animation.type === 'field' ? '' : '<small>Hover the map for values</small>') +
      '</div>'
    );
  }
  function applyFrame() {
    result.frameTime = result.animation.times[frameIndex];
    renderer.setTime(frameIndex);
    const output = q('[data-context-elapsed]'),
      timeline = q('[data-context-time]');
    if (output)
      output.textContent = format((result.animation.times[frameIndex] || 0) / 60) + ' min';
    if (timeline) timeline.value = frameIndex;
  }
  function startSunPlayback(delay) {
    const current = Number(opts().hour) || 0;
    opts().hour = restartPlayback(current, 23.5);
    if (opts().hour !== current) run(false, true);
    playTimer = setInterval(() => {
      if (!busy && !document.hidden) {
        const next = advancePlayback(Number(opts().hour) || 0, 23.5, 0.5);
        opts().hour = next.value;
        if (next.complete) stopTime();
        run(false, true);
      }
    }, delay);
  }
  function startSimulation() {
    if (simulationTimer) clearInterval(simulationTimer);
    simulationTimer = null;
    if (
      !result?.animation?.frames ||
      opts().view !== 'anim' ||
      !simulationPlaying ||
      !active ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    simulationTimer = setInterval(() => {
      if (!document.hidden) {
        const next = advancePlayback(frameIndex, result.animation.frames.length - 1);
        frameIndex = next.value;
        applyFrame();
        if (next.complete) {
          clearInterval(simulationTimer);
          simulationTimer = null;
          simulationPlaying = false;
          view.flowAnimation = false;
          renderer.setPlaying(false);
          const play = q('[data-context-play]');
          if (play) play.textContent = '▶ Play';
        }
      }
    }, 250);
  }
  function csv() {
    if (!result) return;
    const quote = (v) =>
      '"' +
      String(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : (v ?? '')).replaceAll(
        '"',
        '""',
      ) +
      '"';
    const rows = [
      ['city', 'analysis', 'status', 'date', 'record_type', 'label', 'value', 'unit', 'source'],
      ...(result.stats || [])
        .filter(
          (s) =>
            s.label &&
            s.value !== null &&
            s.value !== undefined &&
            s.value !== '—' &&
            !/(maximum route labels|origins reaching safety cap)/i.test(s.label),
        )
        .map((s) => [
          state.study.name,
          result.title,
          result.status,
          result.date || state.date,
          'summary',
          s.label,
          s.value,
          s.unit || '',
          result.source || state.data.metadata?.source || '',
        ]),
      ...(result.rows || []).map((s) => [
        state.study.name,
        result.title,
        result.status,
        result.date || state.date,
        'table',
        s.label,
        s.value,
        s.unit || '',
        result.source || state.data.metadata?.source || '',
      ]),
      ...(result.features || []).map((f) => [
        state.study.name,
        result.title,
        result.status,
        result.date || state.date,
        'feature',
        f.properties.label || f.properties.name || f.id || '',
        f.properties.value ?? '',
        result.unit || '',
        f.properties.source || result.source || state.data.metadata?.source || '',
      ]),
      ['', '', '', '', 'interpretation', result.interpretation?.summary || '', '', '', ''],
      ['', '', '', '', 'meaning', result.interpretation?.meaning || '', '', '', ''],
      ['', '', '', '', 'method', result.method || '', '', '', ''],
    ];
    download(
      '\uFEFF' + rows.map((row) => row.map(quote).join(',')).join('\r\n'),
      'urban-morphos-' + tool + '.csv',
      'text/csv;charset=utf-8',
    );
  }
  function syncOrigin() {
    if(tool==='walkability'&&active&&abRoutes){originMarker?.remove();originMarker=null;abRoutes.show();return;}abRoutes?.hide();
    if (!['isochrones', 'walkability'].includes(tool) || !active) {
      originMarker?.remove();
      originMarker = null;
      return;
    }
    const point = opts().origin;
    if (!point || !globalThis.maplibregl?.Marker) return;
    if (!originMarker) {
      const el = document.createElement('button');
      el.className = 'section-endpoint';
      el.textContent = 'O';
      el.setAttribute('aria-label', 'Drag travel origin');
      originMarker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat(point)
        .addTo(map);
      originMarker.on('dragend', () => {
        const p = originMarker.getLngLat(),
          next = [p.lng, p.lat];
        if (!contains(next, state.boundary)) {
          originMarker.setLngLat(opts().origin);
          return tell('Keep the origin inside the selected site.');
        }
        opts().origin = next;
        run();
      });
    }
    originMarker.setLngLat(point);
  }
  function onClick(event) {
    if (
      !active ||
      !(
        ['isochrones', 'walkability'].includes(tool) ||
        (tool === 'transit' && opts().mode === 'access')
      ) ||
      category === 'view'
    )
      return;
    const point = [event.lngLat.lng, event.lngLat.lat];
    if (!contains(point, state.boundary))
      return tell('Choose an origin inside the selected site boundary.');
    if(tool==='walkability'&&abRoutes){abRoutes.setEndpoint('a',point).catch(e=>tell(e.message));return;}
    opts().origin = point;
    run();
  }
  const unsubscribeAB=abRoutes?.subscribe(route=>{if(!active||tool!=='walkability')return;if(route.status!=='Complete'){error=route.error;render();return;}const changed=JSON.stringify(opts().origin)!==JSON.stringify(route.a);opts().origin=route.a;if(changed)run();else render();});
  const onDimension = (e) => {
    if (active) {
      view.is3d = !!e.detail;
      renderer.show(result, view);
      render();
    }
  };
  document.addEventListener('urban-dimension', onDimension);
  map.on('click', onClick);
  const onVisibility = () => {
    if (document.hidden) {
      if (busy) {
        generation++;
        clearWorker();
        busy = false;
      }
      stopTime();
      const input = q('[data-context-view="animate"]');
      if (input) input.checked = false;
    } else if (active && !result) run();
  };
  document.addEventListener('visibilitychange', onVisibility);
  return {
    open(config) {
      scope = config || null;
      view.category = null;
      view.buildings = 'solid';
      view.is3d = true;
      view.points = ['activity', 'transit', 'access', 'isochrones'].includes(config?.toolId);
      if (config?.toolId) {
        tool = config.toolId;
        category = contextTool(tool).category;
      }
      if (config?.presentation) {
        const saved = config.presentation;
        if ((config.allowedTools || []).includes(saved.tool)) {
          tool = saved.tool;
          category = contextTool(tool).category;
        }
        Object.assign(view, saved.view);
      }
      active = true;
      root.hidden = false;
      document.body.classList.add('context-mode');
      if (siteKey !== key()) changed();
      run();
    },
    snapshot() {
      return {
        tool,
        category,
        view: { ...view, flowAnimation: false, animate: false, orbit: false },
      };
    },
    close,
    refresh() {
      if (!active) return;
      if (siteKey !== key()) {
        changed();
        run();
      } else render();
    },
    destroy() {
      close();
      unsubscribeAB?.();
      renderer.destroy();
      root.remove();
      css.remove();
      map.off('click', onClick);
      document.removeEventListener('urban-dimension', onDimension);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
