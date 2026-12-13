import { projectCache } from './saved-project-data.js';
import { streetHourlyShadeSVG } from './street-hourly-graph.js';
import { sectionLocationMap } from './section-location-map.js';
import { openChartDetail } from './chart-detail.js';
import { ResearchWorker } from './research-worker-pool.js';
import { sectionFlowPlayer } from './section-flow-player.js';
import { recordResearchArtifact } from './research-artifacts.js';
import { advancePlayback, restartPlayback } from './playback.js';

import { streetStudyShell } from './section-survey-layout.js';

import { createSectionSampler, advectSectionParticle } from './section-flow-advection.js';

import { SECTION_PALETTE as P } from './section-palette.js';

import { streetViewURL, streetReview } from './section-streetscape.js';

import { loadDayWind } from './daily-wind.js';

import { streetSectionDrawing, streetAnalysisDrawing } from './section-sim-drawing.js';

import { selectedSiteSectionPlan } from './section-site-plan.js';

import { download } from './map-export-ui.js';

const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const localStudyDay = (study) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone:
      {
        dubai: 'Asia/Dubai',
        doha: 'Asia/Qatar',
        riyadh: 'Asia/Riyadh',
        muscat: 'Asia/Muscat',
        manama: 'Asia/Bahrain',
      }[study.id] || 'UTC',
  }).format(new Date());

const number = (v, d = 1) =>
  Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: d }) : '—';

export function sectionWindLegend(field, cutNumber = 1) {
  if (field?.referenceSpeed === 0) return 'Calm · no flow';
  if (!Number.isFinite(field?.referenceDirection)) return 'Wind direction unavailable';
  const bearing = ((field.referenceDirection % 360) + 360) % 360;
  const compass = [
    'N',
    'NNE',
    'NE',
    'ENE',
    'E',
    'ESE',
    'SE',
    'SSE',
    'S',
    'SSW',
    'SW',
    'WSW',
    'W',
    'WNW',
    'NW',
    'NNW',
  ][Math.round(bearing / 22.5) % 16];
  const a = String.fromCharCode(65 + (cutNumber - 1) * 2),
    b = String.fromCharCode(66 + (cutNumber - 1) * 2);
  const projected =
    Math.abs(field.crossSpeed || 0) < 0.001
      ? field.referenceSpeed === 0
        ? 'calm'
        : 'along street'
      : field.crossSpeed > 0
        ? a + ' → ' + b
        : b + ' → ' + a;
  return 'Wind from ' + compass + ' · ' + Math.round(bearing) + '° — ' + projected;
}

export function sectionTimeIndex(hours, wanted = 12) {
  if (!hours?.length) return 0;
  let index = 0,
    distance = Infinity;
  for (let i = 0; i < hours.length; i++) {
    const d = Math.abs(Number(hours[i].hour) - wanted);
    if (d < distance) {
      distance = d;
      index = i;
    }
  }
  return index;
}

export function sectionStudyCSV(study, city) {
  const quote = (v) =>
      '"' +
      String(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : (v ?? '')).replaceAll(
        '"',
        '""',
      ) +
      '"',
    rows = [
      [
        'city',
        'date',
        'section',
        'street',
        'typology',
        'orientation_deg',
        'width_m',
        'height_m',
        'height_width_ratio',
        'cut_number',
        'chainage_m',
        'cut_interval_m',
        'local_hour',
        'timestamp_utc',
        'ground_shaded_fraction',
        'regional_wind_ms',
        'cross_street_wind_ms',
        'along_street_wind_ms',
        'max_section_wind_ms',
        'status',
        'width_method',
      ],
    ];
  for (const s of study?.sections || [])
    for (const f of (s.frames || []).filter((f) => f.isHourly !== false))
      rows.push([
        city,
        study.date,
        s.id,
        s.name,
        s.typology,
        s.roadBearing,
        s.width,
        s.height,
        s.hw,
        s.cutNumber,
        s.chainage,
        s.spacing,
        f.label ?? f.hour,
        Number.isFinite(f.timestamp) ? new Date(f.timestamp).toISOString() : f.timestamp,
        f.shadedFraction,
        f.wind?.referenceSpeed,
        f.wind?.crossSpeed,
        f.wind?.alongSpeed,
        f.wind?.maxSpeed,
        f.wind?.status,
        s.widthMethod,
      ]);
  return '\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n');
}

export function setupStreetSectionWorkspace(api) {
  const { state, map, tell, safeExport, onExit } = api,
    root = document.createElement('section');
  root.id = 'street-section-workspace';
  root.hidden = true;
  root.setAttribute('aria-label', 'Street-section comparison');
  document.getElementById('workspace').append(root);
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'section-sim-workspace.css';
  document.head.append(css);

  let disposeLocationMap = null;
  let trayPlayers = [],
    trayKey = null;
  let active = false,
    busy = false,
    generation = 0,
    request = null,
    worker = null,
    deadline = null,
    key = null,
    study = null,
    error = '',
    warning = '',
    selected = 0,
    index = 0,
    view = 'paired',
    exportView = 'shade',
    fullHeight = true,
    spacing = 30,
    sectionCount = 3,
    streetId = null,
    startChainage = null,
    surveyOptions = [],
    siteContext = null,
    date = state.windDate || state.sectionStudyDate || localStudyDay(state.study),
    dateEdited = false,
    windScene = null,
    timer = null,
    animation = 0,
    last = 0,
    elapsed = 0,
    particles = [],
    currentDrawing = null,
    canvas = null,
    context = null,
    windField = null,
    plot = null,
    windMax = 1,
    windBins = new Map(),
    windCellSize = 1,
    preparedWind = null,
    flowSampler = null;

  const q = (s) => root.querySelector(s),
    siteKey = () =>
      state.boundaryId +
      ':' +
      state.revision +
      ':' +
      date +
      ':' +
      streetId +
      ':' +
      spacing +
      ':' +
      sectionCount +
      ':' +
      startChainage,
    theme = () => window.UrbanTheme?.get() || 'light',
    frame = () => study?.sections?.[selected]?.frames?.[index],
    section = () => study?.sections?.[selected],
    reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function cancel() {
    request?.abort();
    request = null;
    worker?.terminate();
    worker = null;
    clearTimeout(deadline);
    deadline = null;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    const play = q('[data-street="play"]');
    if (play) play.textContent = '▶ Play day';
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    last = 0;
  }

  function close() {
    disposeLocationMap?.();
    disposeLocationMap = null;
    trayPlayers.forEach((p) => p.destroy());
    trayPlayers = [];
    trayKey = null;
    const was = active;
    active = false;
    generation++;
    cancel();
    stop();
    busy = false;
    root.hidden = true;
    root.replaceChildren();
    canvas = null;
    context = null;
    windScene = null;
    preparedWind = null;
    document.body.classList.remove('street-section-mode');
    if (was) onExit?.();
  }

  async function run() {
    if (!active) return;
    const contextKey = state.boundaryId + ':' + state.revision;
    if (contextKey !== siteContext) {
      siteContext = contextKey;
      streetId = null;
      startChainage = null;
      surveyOptions = [];
    }
    generation++;
    const token = generation;
    cancel();
    stop();
    if (!state.loaded || !state.boundary) {
      study = null;
      busy = false;
      render();
      return;
    }
    busy = true;
    error = '';
    warning = '';
    study = null;
    currentDrawing = null;
    render();
    request = new AbortController();
    const signal = request.signal;

    try {
      let weather;
      try {
        weather = await loadDayWind(state.study, date, { signal });
      } catch (error) {
        if (signal.aborted) throw error;
        warning =
          'Wind unavailable for this exact day: ' +
          error.message +
          ' The selected-day shade study remains available.';
        weather = { rows: [], error: error.message, date };
      }
      if (token !== generation || !active) return;
      const correctedFeatures = new Map(state.data.features.map((f) => [f.id, f]));
      const input = {
        study: state.study,
        features: state.data.features,
        sourceFeatures: state.raw?.features?.map((f) => {
          const corrected = correctedFeatures.get(f.id);
          return corrected ? { ...f, properties: { ...f.properties, ...corrected.properties } } : f;
        }),
        heightAssumptions: state.workflow?.heightPolicyConfigured
          ? {
              defaultHeight: state.workflow.assumptions.defaultHeight,
              storeyHeight: state.workflow.assumptions.storeyHeight,
            }
          : null,
        boundary: state.boundary,
        date,
      };
      worker = new ResearchWorker(new URL('./section-sim-worker.js', import.meta.url), {
        priority: 2,
      });
      deadline = setTimeout(() => {
        if (token !== generation) return;
        generation++;
        cancel();
        busy = false;
        error = 'Section calculation exceeded 45 seconds. Try a smaller or less detailed site.';
        render();
      }, 45000);

      worker.onmessage = ({ data }) => {
        if (token !== generation || data.generation !== token || !active) return;
        cancel();
        busy = false;
        if (data.error) {
          error = data.error;
          study = null;
        } else {
          study = data.result;
          state.researchStreet = study;
          state.researchStreetSiteKey = state.boundaryId + ':' + state.revision;
          recordResearchArtifact(state, 'street', study);
          streetId = study.surveyId || streetId;
          surveyOptions = study.surveyOptions || surveyOptions;
          if (study.surveyId && !surveyOptions.some((r) => r.id === study.surveyId))
            surveyOptions.unshift({
              id: study.surveyId,
              name: study.sections[0].name,
              length: study.sections[0].surveyLength,
            });
          warning = study.weatherWarning || warning;
          windMax = Math.max(
            1,
            ...(study.sections || []).flatMap((s) =>
              (s.frames || []).map((f) => Number(f.wind?.maxSpeed) || 0),
            ),
          );
          selected = Math.min(selected, Math.max(0, (study.sections?.length || 1) - 1));
          index = sectionTimeIndex(study.hours);
          if (view === 'shade') {
            const visible = section()
              .frames.map((f, i) => ({ f, i }))
              .filter((p) => p.f.sun?.altitude > 0 && p.f.shadowVolume?.length)
              .sort((a, b) => Math.abs(a.f.hour - 9) - Math.abs(b.f.hour - 9));
            if (visible.length) index = visible[0].i;
          }
          key = siteKey();
          state.sectionStudyDate = date;
        }
        render();
      };
      worker.onerror = (e) => {
        if (token !== generation) return;
        cancel();
        busy = false;
        error = e.message || 'Street-section calculation failed.';
        render();
      };
      worker.postMessage({
        generation: token,
        context: input,
        options: {
          timeBasis: state.study?.tz === 4 ? 'Asia/Dubai' : 'LAST',
          date,
          count: sectionCount,
          animationMinutes: 60,
          daylightOnly: true,
          assumeMissingWeather: true,
          spacing,
          streetId,
          startChainage,
        },
        weather,
      });
    } catch (e) {
      if (token !== generation || signal.aborted || !active) return;
      cancel();
      busy = false;
      error = e.message || 'Weather could not be loaded for the selected day.';
      render();
    }
  }

  function sourceHTML() {
    return (
      '<details class="street-method"><summary>Method & source</summary><p>One, two or three valid perpendicular sections are positioned along one selected street at 30 m or 50 m intervals. Chainage follows the mapped street geometry. The plan shows the full selected area and the real cut locations.</p><p>Shadows use supplied building geometry/heights and the selected day’s sun. Wind uses that day’s regional hourly inflow in an independent two-dimensional section model. No pedestrian temperature or cooling value is invented.</p>' +
      (study
        ? '<p>' +
          esc(
            study.source?.source ||
              study.source?.name ||
              study.source ||
              'Selected-day wind source',
          ) +
          '</p>' +
          (study.limitations || []).map((t) => '<p>' + esc(t) + '</p>').join('')
        : '') +
      '</details>'
    );
  }

  function render() {
    if (!active) return;
    stop();
    root.dataset.view = view;
    root.setAttribute('aria-busy', String(busy));
    const s = section(),
      f = frame(),
      empty = !state.loaded || !state.boundary;

    disposeLocationMap?.();
    disposeLocationMap = null;
    root.innerHTML = streetStudyShell({
      surveyOptions,
      surveyId: streetId,
      spacing,
      sectionCount,
      analysis: view,
      fullHeight,
      sitePlan: selectedSiteSectionPlan({
        features: state.data?.features || [],
        boundary: state.boundary,
        study: state.study,
        sections: study?.sections || [],
        selected,
        compact: true,
        portrait: false,
        canvasOnly: true,
        dark: theme() === 'dark',
        metadata: state.data.metadata,
      }),
      city: state.study.name,
      date,
      sections: study?.sections || [],
      selected,
      street: s,
      frame: f,
      busy,
      empty,
      error,
      warning,
      methods: streetHourlyShadeSVG(s) + sourceHTML(),
      evidenceURL: s ? streetViewURL(s) : null,
      evidenceText: s
        ? streetReview(s)
          ? 'Street-level evidence reviewed: ' + streetReview(s).observations.join(', ') + '.'
          : 'Street details use mapped tags. Not documented façade/interior and scale figures are illustrative.'
        : null,
      hourCount: study?.hours?.length || 1,
      index,
      metrics: [
        ['Street axis', number(s?.roadBearing) + '°'],
        ['Façade gap', number(s?.width) + ' m'],
        ['Building height', number(s?.height) + ' m'],
        ['H/W ratio', number(s?.hw, 2)],
        [
          'Ground shaded',
          number(Number.isFinite(f?.shadedFraction) ? f.shadedFraction * 100 : null) + '%',
        ],
        ['Regional wind', number(f?.wind?.referenceSpeed) + ' m/s'],
      ],
    });

    disposeLocationMap = sectionLocationMap({
      host: q('.street-site-plan'),
      map,
      state,
      sections: study?.sections || [],
      selected,
      onSection: (i) => q('[data-street-case="' + i + '"]')?.click(),
      onStreet: (id) => {
        streetId = id;
        selected = 0;
        startChainage = null;
        run();
      },
    });
    const enlargePlan = () => {
      const svg = q('.street-site-plan svg');
      if (svg) openChartDetail(svg, { title: 'Site section locations · A–B / C–D / E–F' });
    };
    q('[data-street-plan-detail]')?.addEventListener('click', enlargePlan);
    q('.street-site-plan')?.addEventListener('click', (e) => {
      if (!e.target.closest('.street-location-live')) enlargePlan();
    });
    root.querySelectorAll('[data-plan-road]').forEach((node) => {
      const select = () => {
        streetId = node.dataset.planRoad;
        selected = 0;
        startChainage = null;
        run();
      };
      node.onclick = select;
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      };
    });
    q('[data-street="back"]').onclick = close;
    if (q('[data-street="site"]')) q('[data-street="site"]').onclick = close;
    q('[data-street-date]').onchange = (e) => {
      if (!e.target.reportValidity()) return;
      date = e.target.value;
      dateEdited = true;
      run();
    };
    root.querySelectorAll('[data-street-season]').forEach(
      (b) =>
        (b.onclick = () => {
          date = date.slice(0, 4) + '-' + b.dataset.streetSeason;
          run();
        }),
    );
    q('[data-street="recalculate"]').onclick = run;
    q('[data-street-route]').onchange = (e) => {
      streetId = e.target.value;
      startChainage = null;
      selected = 0;
      run();
    };
    q('[data-street-spacing]').onchange = (e) => {
      spacing = Number(e.target.value);
      startChainage = null;
      selected = 0;
      run();
    };
    q('[data-street-count]').onchange = (e) => {
      sectionCount = Number(e.target.value);
      startChainage = null;
      selected = 0;
      run();
    };
    q('[data-street-chainage]').onchange = (e) => {
      if (e.target.reportValidity()) {
        startChainage = Number(e.target.value);
        run();
      }
    };
    root.querySelectorAll('[data-street-analysis]').forEach(
      (b) =>
        (b.onclick = () => {
          view = b.dataset.streetAnalysis;
          exportView = view;
          render();
        }),
    );
    q('[data-street-full-height]').onchange = (e) => {
      fullHeight = e.target.checked;
      draw();
    };

    root.querySelectorAll('[data-street-case]').forEach((b) => {
      b.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          b.dispatchEvent(new Event('click'));
        }
      };
      b.onclick = () => {
        generation++;
        cancel();
        stop();
        selected = Number(b.dataset.streetCase);
        index = Math.min(index, (section()?.frames?.length || 1) - 1);
        if (busy) run();
        else render();
      };
    });
    root.querySelectorAll('[data-street-view]').forEach(
      (b) =>
        (b.onclick = () => {
          view = b.dataset.streetView;
          render();
        }),
    );
    q('[data-street="export"]').onclick = () => {
      if (!frame()) return;
      stop();
      q('.street-output-menu').open = false;
      safeExport(
        streetSectionDrawing(section(), frame(), {
          view: 'paired',
          theme: theme(),
          windMax,
          fullHeight,
          source: state.data.metadata?.source,
        }),
      );
      document.querySelector('#export-dialog .export-inspect').open = true;
    };
    q('[data-street="csv"]').onclick = () => {
      q('.street-output-menu').open = false;
      download(
        sectionStudyCSV(study, state.study.name),
        'urban-morphos-street-sections.csv',
        'text/csv;charset=utf-8',
      );
    };

    q('[data-street-hour]').oninput = (e) => {
      stop();
      index = Number(e.target.value);
      draw();
    };
    q('[data-street="play"]').onclick = () => {
      if (timer) {
        stop();
        q('[data-street="play"]').textContent = '▶ Play day';
        startFlow();
        return;
      }
      if (reduced())
        return tell(
          'Automatic playback respects your reduced-motion preference. Choose a time manually.',
        );
      index = restartPlayback(index, study.hours.length - 1);
      draw();
      q('[data-street="play"]').textContent = 'Ⅱ Pause day';
      timer = setInterval(() => {
        if (!active || document.hidden || !study) return;
        const next = advancePlayback(index, study.hours.length - 1);
        index = next.value;
        draw();
        if (next.complete) {
          clearInterval(timer);
          timer = null;
          q('[data-street="play"]').textContent = '▶ Play day';
        }
      }, 900);
      startFlow();
    };
    draw();
  }

  function draw() {
    const s = section(),
      f = frame(),
      host = q('[data-street-figure]');
    if (!host || !s || !f) return;
    const oldShadows = timer
      ? Array.from(host.querySelectorAll('[data-section-ground-shade]')).map((n) => ({
          x: Number(n.getAttribute('x')),
          width: Number(n.getAttribute('width')),
        }))
      : [];
    const sharedHeight = Math.max(
      15,
      ...s.profile.buildings.map((b) => (b.height || 0) * 1.25),
      ...(s.backgroundBuildings || []).map((b) => (b.height || 0) * 1.1),
    );
    const shadeDrawing = streetAnalysisDrawing(s, f, {
        kind: 'shade',
        live: true,
        theme: theme(),
        windMax,
        fullHeight,
        physicalHeightExtent: sharedHeight,
        source: state.data.metadata?.source,
      }),
      windHost = q('[data-street-wind-figure]'),
      renewWind =
        !windHost.querySelector('svg') ||
        windScene?.section !== s ||
        windScene?.fieldSignature !==
          [f.wind?.status, f.wind?.crossSpeed, f.wind?.alongSpeed, f.wind?.maxSpeed].join(':') ||
        windScene?.theme !== theme() ||
        windScene?.fullHeight !== fullHeight ||
        windScene?.sharedHeight !== sharedHeight;
    if (renewWind) {
      const rawDrawing = streetAnalysisDrawing(s, f, {
        kind: 'wind',
        live: true,
        theme: theme(),
        windMax,
        fullHeight,
        physicalHeightExtent: sharedHeight,
        source: state.data.metadata?.source,
      });
      currentDrawing = { ...rawDrawing, viewportOffsetY: 0 };
      windHost.closest('.street-figure-viewport').style.aspectRatio =
        rawDrawing.width / rawDrawing.height;
      windHost.innerHTML = currentDrawing.svg;
      windScene = {
        section: s,
        fieldSignature: [
          f.wind?.status,
          f.wind?.crossSpeed,
          f.wind?.alongSpeed,
          f.wind?.maxSpeed,
        ].join(':'),
        theme: theme(),
        fullHeight,
        sharedHeight,
      };
    } else {
      windHost.querySelector('svg').setAttribute('data-section-frame', f.timestamp);
      const stamp = windHost.querySelector('[data-section-timestamp]');
      if (stamp)
        stamp.textContent = (
          (s.name || 'Mapped street') +
          ' · section ' +
          ['A–B', 'C–D', 'E–F'][(s.cutNumber || 1) - 1] +
          ' · ' +
          f.date +
          ' ' +
          f.label
        ).slice(0, 95);
    }
    const retainedCanvas = canvas;
    host.closest('.street-figure-viewport').style.aspectRatio =
      shadeDrawing.width / shadeDrawing.height;
    host.innerHTML = shadeDrawing.svg;
    canvas = retainedCanvas || document.createElement('canvas');
    canvas.className = 'street-flow-canvas';
    canvas.setAttribute('aria-label', 'Calculated street-section wind playback');
    windHost.append(canvas);
    if (timer && !reduced()) {
      const nodes = host.querySelectorAll('[data-section-ground-shade]');
      if (nodes.length === oldShadows.length)
        nodes.forEach((node, i) => {
          const x = Number(node.getAttribute('x')),
            width = Number(node.getAttribute('width')),
            old = oldShadows[i],
            ratio = old.width / width;
          if (width > 0 && Number.isFinite(ratio)) {
            node.style.transformOrigin = '0 0';
            node.animate(
              [
                { transform: 'translate(' + (old.x - x * ratio) + 'px,0) scaleX(' + ratio + ')' },
                { transform: 'none' },
              ],
              { duration: 120, easing: 'linear' },
            );
          }
        });
    }
    context = canvas.getContext('2d');
    plot = currentDrawing.plots?.wind || currentDrawing.windPlot || currentDrawing.plot;
    windField = f.wind;
    if (!windField?.cells?.length) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (!timer) {
      particles = [];
      last = 0;
      elapsed = 0;
    }
    q('[data-street-hour]').value = index;
    q('[data-street-time]').textContent = f.label || String(f.hour);
    q('[data-wind-direction]').textContent = sectionWindLegend(f.wind, s.cutNumber || 1);
    q('[data-wind-conditions]').textContent =
      'Across street ' +
      number(Math.abs(f.wind?.crossSpeed)) +
      ' m/s · Along street ' +
      number(Math.abs(f.wind?.alongSpeed)) +
      ' m/s';
    q('[data-shade-conditions]').textContent =
      f.sun?.altitude > 0
        ? 'Sun ' + number(f.sun.altitude) + '° · Ground shadow ' + number(f.shadedLength) + ' m'
        : 'Sun below the horizon';
    q('[data-street-reading]').textContent =
      view === 'shade'
        ? f.sun?.altitude > 0
          ? 'Design use: compare how this cut’s façade gap and heights distribute actual ground shade. Test canopy or massing alternatives where the pedestrian span remains exposed.'
          : 'Design use: this is a night frame. Select daylight hours to compare direct-sun protection.'
        : f.wind?.status === 'unavailable'
          ? 'The selected-day wind is unsupported for this hour; do not infer ventilation performance.'
          : 'Design use: compare sheltered and accelerated regions across the three cuts. Test openings or setbacks as hypotheses, then review with calibrated CFD; along-street flow is not a cross-street vortex.';
    const values = [
      number(s.roadBearing) + '°',
      number(s.width) + ' m',
      number(s.height) + ' m',
      number(s.hw, 2),
      number(Number.isFinite(f.shadedFraction) ? f.shadedFraction * 100 : null) + '%',
      number(f.wind?.referenceSpeed) + ' m/s',
    ];
    root.querySelectorAll('.street-metrics strong').forEach((e, i) => (e.textContent = values[i]));
    renderCutTray();
    startFlow();
  }
  function renderCutTray() {
    const tray = q('[data-street-cut-tray]');
    if (!tray || !study) return;
    const nextKey = [
      view,
      theme(),
      selected,
      ...study.sections.map((s) => s.frames[index]?.wind?.crossSpeed),
    ].join(':');
    if (trayKey === nextKey && tray.children.length && view === 'wind') return;
    trayKey = nextKey;
    trayPlayers.forEach((p) => p.destroy());
    trayPlayers = [];
    const drawings = [];
    const maxHeight = Math.max(
        15,
        ...study.sections.flatMap((s) => s.profile.buildings.map((b) => (b.height || 0) * 1.3)),
      ),
      maxWidth = Math.max(...study.sections.map((s) => s.profile.length));
    tray.innerHTML = study.sections
      .map((s, i) => {
        const f = s.frames[Math.min(index, s.frames.length - 1)],
          d = streetAnalysisDrawing(s, f, {
            kind: view,
            theme: theme(),
            windMax,
            fullHeight: true,
            compact: true,
            physicalHeightExtent: maxHeight,
            physicalWidthExtent: maxWidth,
            source: state.data.metadata?.source,
          });
        drawings.push(d);
        return (
          '<button class="' +
          (i === selected ? 'on' : '') +
          '" data-tray-cut="' +
          i +
          '" aria-label="Inspect cut ' +
          String.fromCharCode(65 + i) +
          '"><b>Cut ' +
          String.fromCharCode(65 + i) +
          ' · chainage ' +
          Math.round(s.chainage) +
          ' m</b><div class="cut-tray-drawing">' +
          d.svg.replaceAll('street-detail-' + view, 'street-detail-' + view + '-tray-' + i) +
          '</div></button>'
        );
      })
      .join('');
    if (view === 'wind')
      study.sections.forEach((s, i) => {
        const host = tray.children[i].querySelector('.cut-tray-drawing');
        if (host) trayPlayers.push(sectionFlowPlayer(host, s, s.frames[index].wind, drawings[i]));
      });
    tray.querySelectorAll('[data-tray-cut]').forEach((b) => {
      b.onclick = () => {
        selected = Number(b.dataset.trayCut);
        state.selectedCut = selected;
        render();
      };
      b.onpointerenter = () =>
        document.dispatchEvent(
          new CustomEvent('urban-cut-brush', { detail: { cut: Number(b.dataset.trayCut) } }),
        );
      b.onpointerleave = () =>
        document.dispatchEvent(new CustomEvent('urban-cut-brush', { detail: { cut: null } }));
    });
  }

  function updateFlowStatus() {
    const label = q('[data-flow-status]');
    const moving = windField?.cells?.length && windField.maxSpeed >= 0.02;
    const empty = q('[data-wind-empty]');
    if (empty) {
      empty.hidden = !!moving;
      empty.textContent =
        windField?.status === 'along-street'
          ? 'Wind is along the street, outside this section plane.'
          : windField?.status === 'calm'
            ? 'Calm wind at this hour.'
            : windField?.method || 'Waiting for supported wind records…';
    }
    if (label)
      label.textContent = moving ? 'Continuous flow · regional wind' : 'No cross-section motion';
    canvas?.setAttribute('data-flow-state', moving ? 'playing' : 'unavailable');
  }
  function startFlow() {
    trayPlayers.forEach((p) => p.start());
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    if (
      !active ||
      document.hidden ||
      !plot ||
      !windField?.cells?.length ||
      !Number.isFinite(windField.maxSpeed) ||
      windField.maxSpeed < 0.02
    ) {
      updateFlowStatus();
      return;
    }
    const tick = (t) => {
      animation = 0;
      if (!active || document.hidden || !canvas?.isConnected || !plot) return;
      if (!last || t - last >= 16) {
        const dt = last ? Math.min(0.1, (t - last) / 1000) : 0.033;
        last = t;
        elapsed += dt;
        paintFlow(dt);
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    updateFlowStatus();
  }

  function paintFlow(dt) {
    if (!currentDrawing || !context) return;
    const host = canvas.parentElement,
      box = host.getBoundingClientRect(),
      dpr = Math.min(2, devicePixelRatio || 1),
      w = box.width,
      h = box.height;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, w, h);
    const scale = Math.min(w / currentDrawing.width, h / currentDrawing.height),
      offsetX = (w - currentDrawing.width * scale) / 2,
      offsetY =
        (h - currentDrawing.height * scale) / 2 + (currentDrawing.viewportOffsetY || 0) * scale,
      world = plot.world || {},
      x0 = world.xMin ?? 0,
      x1 = world.xMax ?? section().profile.length,
      z0 = world.zMin ?? 0,
      z1 = world.zMax ?? Math.max(20, section().height * 2),
      toPixel = (x, z) => [
        offsetX + (plot.x + ((x - x0) / (x1 - x0)) * plot.width) * scale,
        offsetY + (plot.y + plot.height - ((z - z0) / (z1 - z0)) * plot.height) * scale,
      ],
      cells = windField.cells.filter((c) => c.x >= x0 && c.x <= x1 && c.z >= z0 && c.z <= z1);
    if (!cells.length) return;

    if (preparedWind !== windField) {
      preparedWind = windField;
      flowSampler = createSectionSampler(cells, section().profile?.buildings || []);
    }

    if (!particles.length)
      particles = Array.from({ length: Math.min(900, Math.max(400, cells.length)) }, (_, i) => ({
        x: cells[i % cells.length].x,
        z: cells[i % cells.length].z,
        age: 999,
        trail: [],
      }));
    context.save();
    context.beginPath();
    context.rect(
      offsetX + plot.x * scale,
      offsetY + plot.y * scale,
      plot.width * scale,
      plot.height * scale,
    );
    context.clip();
    context.lineCap = 'round';

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.age > 10 || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) {
        const seed = cells[(i * 31 + Math.floor(elapsed * 7)) % cells.length];
        p.x = seed.x;
        p.z = seed.z;
        p.age = 0.4;
        p.trail = [];
        let back = { x: p.x, z: p.z };
        for (let j = 0; j < 28; j++) {
          const v = flowSampler.sample(back.x, back.z);
          if (!v) break;
          const backStep = Math.min(
              2,
              (flowSampler.cellSize * 0.24) / Math.max(0.001, Math.hypot(v.vx, v.vz)),
            ),
            nx = back.x - v.vx * backStep,
            nz = back.z - v.vz * backStep;
          if (nx < x0 || nx > x1 || nz < z0 || nz > z1 || flowSampler.blocked(nx, nz)) break;
          back = { x: nx, z: nz };
          p.trail.unshift(toPixel(nx, nz));
        }
      }
      const next = advectSectionParticle(
        flowSampler,
        p,
        dt,
        Math.min(40, Math.max(6, 6 / Math.max(windField.maxSpeed, 0.1))),
      );
      if (!next) {
        p.age = 999;
        p.trail = [];
        continue;
      }
      p.x = next.x;
      p.z = next.z;
      p.age += dt;
      context.globalAlpha = 1;
      p.trail.push(toPixel(p.x, p.z));
      if (p.trail.length > 100) p.trail.shift();
      context.beginPath();
      p.trail.forEach((q, j) => (j ? context.lineTo(...q) : context.moveTo(...q)));
      context.strokeStyle = theme() === 'dark' ? '#a1baa5' : P.windTrace;
      context.lineWidth = 1.0;
      context.stroke();
    }
    context.restore();
  }

  const onHidden = () => {
      stop();
      if (document.hidden && busy) {
        generation++;
        cancel();
        busy = false;
      }
      if (!document.hidden && active) {
        if (!study && !error) run();
        else startFlow();
      }
    },
    onTheme = () => {
      if (active) render();
    };
  document.addEventListener('visibilitychange', onHidden);
  document.addEventListener('urban-theme', onTheme);

  return {
    open() {
      const saved = projectCache(state)?.street;
      if (
        saved &&
        !dateEdited &&
        (!key || !key.startsWith(state.boundaryId + ':' + state.revision + ':'))
      ) {
        date = saved.date;
        streetId = saved.surveyId;
        spacing = saved.spacing;
        sectionCount = saved.sections.length;
        startChainage = saved.startChainage ?? null;
        study = saved;
        key = siteKey();
      }
      if (!dateEdited && !saved && state.windDate) date = state.windDate;
      active = true;
      root.hidden = false;
      document.body.classList.add('street-section-mode');
      map.stop?.();
      const cached = state.researchStreet;
      if (
        state.researchStreetSiteKey === state.boundaryId + ':' + state.revision &&
        cached?.presentationVersion === 2 &&
        cached?.date === date &&
        cached.spacing === spacing &&
        cached.sections.length === sectionCount &&
        cached.surveyId === streetId
      ) {
        study = cached;
        key = siteKey();
      }
      // A saved or cached study arrives without a live run, so fill the street list from it too
      // (otherwise the selector stays on "Selecting eligible street…").
      if (study && key === siteKey()) {
        if (study.surveyOptions?.length) surveyOptions = [...study.surveyOptions];
        if (study.surveyId && !surveyOptions.some((r) => r.id === study.surveyId))
          surveyOptions.unshift({ id: study.surveyId, name: study.sections[0].name, length: study.sections[0].surveyLength });
      }
      if (key !== siteKey()) run();
      else render();
    },
    close,
    refresh() {
      if (!active) return;
      if (key !== siteKey()) run();
      else render();
    },
    destroy() {
      close();
      document.removeEventListener('visibilitychange', onHidden);
      document.removeEventListener('urban-theme', onTheme);
      root.remove();
      css.remove();
    },
  };
}
