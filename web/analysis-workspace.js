import {setupABRoutes} from './ab-route-controller.js';
import { buildingUseLayer } from './building-use-layer.js';
import { projectCache } from './saved-project-data.js';
import { setupDesignerWorkspace } from './designer-workspace.js';
import { setupWorkflowWorkspace } from './workflow-workspace.js';
import { basemapColours } from './basemap-palette.js';
import { ResearchWorker } from './research-worker-pool.js';
import { setupPlatformShell } from './platform-shell.js';
import { createWorkspaceMemory } from './platform-state.js';
import { setupSiteConsole } from './setup-console.js';
import { setupStudioWorkspace } from './studio-workspace.js';
import { setupDesignTests } from './design-test-panel.js';
import {
  researchSections,
  researchSection,
  researchRoute,
  legacyResearchRoute,
  contextScopes,
  diagramSection,
  ratioInSection,
} from './research-navigation.js';
import { setupAcademicDocks } from './academic-workspace-ui.js';
import { statisticMapFeatures } from './statistics-map.js';
import { setupPresentationControls, animateWorkspace } from './presentation-controls.js';
import { renderStudySetup } from './study-setup.js';
import { setupComparisonPanel } from './comparison-panel.js';
import { setupStreetSectionWorkspace } from './section-sim-workspace.js';
import { setupMapStack } from './map-stack-workspace.js';
import { setupShadeWorkspace } from './shade-workspace.js';
import { setupContextWorkspace } from './context-workspace.js';
import { setupAnalysisPanel } from './analysis-panel.js';
import { loadSiteClimate, climateKey } from './climate-data.js';
import { setupSectionWorkspace } from './section-workspace.js';
import { reportSections, composeReport } from './site-report.js';
import { diagramPresets, ratioSections } from './site-insights.js';
import { diagramSVG, diagramMapSVG } from './map-output.js';
import { loadEPW } from './epw.js';
import { siteOverview } from './plates.js';
import { layerRequirement, matchesLayer, numericAttribute, layerHasFeatures } from './map-layers.js';
const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  n = (x, d = 1) =>
    Number.isFinite(x) ? x.toLocaleString('en', { maximumFractionDigits: d }) : '—';
const icons = {
  diagram: 'M4 4h16v16H4zM4 4l16 16M20 4 4 20',
  explode: 'm3 7 9-4 9 4-9 4zm0 5 9 4 9-4M3 17l9 4 9-4',
  ratios: 'M12 3a9 9 0 1 0 9 9h-9zm0 0v9h9a9 9 0 0 0-9-9',
  analysis: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10',
  section: 'M3 21V12h4v9m3 0V4h4v17m3 0v-9h4v9',
  report: 'M6 2h9l4 4v16H6zM9 11h7M9 15h2m3 0h2M9 18h7',
};
const button = (label, id) => '<button id="' + id + '">' + label + '</button>';
const chart = (values, key, color = '#9aabab') => {
  let a = values.map((x) => x[key]),
    valid = a.filter(Number.isFinite);
  if (!valid.length) return '<p class="no-data">No data</p>';
  let lo = Math.min(0, ...valid),
    hi = Math.max(...valid, lo + 1),
    y = (v) => 115 - ((v - lo) / (hi - lo)) * 90;
  return (
    '<svg class="insight-chart" viewBox="0 0 300 145" role="img" aria-label="Monthly ' +
    esc(key) +
    '"><path d="M24 15V116H295" fill="none" stroke="currentColor" opacity=".2"/>' +
    a
      .map((v, i) =>
        Number.isFinite(v)
          ? '<rect x="' +
            (29 + i * 22) +
            '" y="' +
            y(v) +
            '" width="12" height="' +
            Math.max(1, 115 - y(v)) +
            '" fill="' +
            color +
            '"><title>' +
            ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
              i
            ] +
            ': ' +
            n(v) +
            '</title></rect>'
          : '',
      )
      .join('') +
    '<text x="2" y="18">' +
    n(hi, 0) +
    '</text><text x="2" y="116">' +
    n(lo, 0) +
    '</text>' +
    a
      .map(
        (_, i) =>
          '<text x="' +
          (30 + i * 22) +
          '" y="134">' +
          ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'][i] +
          '</text>',
      )
      .join('') +
    '</svg>'
  );
};
const card = (title, body, note = '') =>
  '<details class="reference-card" open><summary>' +
  esc(title) +
  '</summary>' +
  body +
  (note ? '<p class="method-note">' + esc(note) + '</p>' : '') +
  '</details>';
const metric = (title, value, unit = '') =>
  '<div class="reference-metric"><strong>' +
  n(value) +
  '</strong><small>' +
  esc(unit) +
  '</small><span>' +
  esc(title) +
  '</span></div>';
export function setupAnalysisWorkspace(api) {
  const { state, map, scene, tell, renderMap, renderTree, applyStyle, safeExport, fit } = api;
  const v3css = document.createElement('link');
  v3css.rel = 'stylesheet';
  v3css.href = 'research-v3.css';
  document.head.append(v3css);
  let reportSelection = new Set(['location', 'climate', 'overview', 'elevation', 'view']);
  let seeded = null,
    ratioMode = 'bar',
    windSeason = 'all',
    weatherLoading = false,
    weatherError = '',
    weatherKey = null,
    sectionPicking = false,
    sectionPoints = [],
    sectionDrawing = null,
    exaggeration = 1,
    rotateTimer = null,
    weatherRequest = null,
    weatherGeneration = 0,
    activePane = null;
  const layers = () => state.groups.flatMap((g) => g.leaves),
    current = () => $('info-content'),
    refresh = () => {
      renderMap();
      renderTree();
      render();
    };
  const memory = createWorkspaceMemory();
  const abRoutes=setupABRoutes(api);
  const workflowController = setupWorkflowWorkspace({...api,abRoutes});
  let platform = null;
  const siteConsole = setupSiteConsole(api);
  const sectionController = setupSectionWorkspace({
    ...api,
    onDrawing: (d) => (sectionDrawing = d),
  });
  const analysisController = setupAnalysisPanel(api);
  const comparisonController = setupComparisonPanel(api);
  const designController = setupDesignTests(api);
  const stackController = setupMapStack(api);
  let changingProgram = false;
  const exitProgram=()=>{if(changingProgram)return;const section=state.loaded?state.researchSection:'setup';navigate(section,researchRoute(section,state.researchTool).options?.parentTool||researchSection(section).tools[0][0]);};
  const shadeController = setupShadeWorkspace({
    abRoutes,
    onAssessments: () => navigate('access', 'periods'),
    ...api,
    getSection: () => sectionController.getProfile(),
    onExit: exitProgram,
  });
  const contextController = setupContextWorkspace({
    abRoutes,
    ...api,
    onExit: exitProgram,
    onShade: () => setProgram('shade'),
  });
  const streetController = setupStreetSectionWorkspace({ ...api, onExit: exitProgram });

  $('upload-project').setAttribute('aria-label', 'Import geometry');
  const graphics = {
    diagram:
      '<path class="shade" d="M3 4l5 2 8-3 5 2-3 6-6 1-4 8-5-2z"/><path class="light" d="m8 6 4 6-4 8M16 3l-4 9 6-1"/>',
    explode:
      '<path d="m3 6 9-4 9 4-9 4zm0 5 9 4 9-4M3 16l9 4 9-4"/><path class="shade light" d="m3 6 9-4 9 4-9 4z"/>',
    ratios:
      '<circle class="shade light" cx="12" cy="12" r="9"/><path class="shade" d="M12 3v9l6 6a9 9 0 0 0-6-15z"/>',
    analysis:
      '<circle class="shade light" cx="12" cy="12" r="10"/><circle class="shade" cx="12" cy="12" r="6" opacity=".5"/><circle class="shade" cx="12" cy="12" r="3"/>',
    section: '<path d="M2 21h20M3 21V11h4v10m2 0V3h4v18m2 0V8h4v13m1 0v-6h2v6"/>',
    report: '<path d="M5 2h10l4 4v16H5zM15 2v5h4M8 11h8M8 14h2m3 0h3M8 17h2m3 0h3"/>',
  };
  for (let [id, graphic] of Object.entries(graphics)) {
    let node = document.querySelector('[data-info="' + id + '"]>span');
    if (node) node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + graphic + '</svg>';
  }
  // Public research sections route to retained analytical controllers.
  const brand = document.querySelector('.map-brand');
  brand.href = '#study-setup';
  brand.title = 'Study setup';
  brand.onclick = (e) => {
    e.preventDefault();
    navigate('setup');
  };
  const programNav = document.createElement('nav');
  programNav.className = 'research-section-nav';
  programNav.setAttribute('aria-label', 'Workspace sections');
  brand.after(programNav);
  const localProjects = document.createElement('button');
  localProjects.textContent = 'Saved studies';
  localProjects.className = 'local-studies-open';
  localProjects.onclick = () => navigate('setup', 'projects');
  programNav.after(localProjects);
  const toolNav = document.createElement('nav');
  toolNav.id = 'research-tool-nav';
  toolNav.setAttribute('aria-label', 'Section tools');
  document.querySelector('.map-topbar').after(toolNav);
  $('info-tabs').hidden = true;
  state.researchSection = 'setup';
  state.researchTool = 'setup';
  state.program = 'site';
  state.info = 'setup';
  function syncProgram() {
    const section = researchSection(state.researchSection),
      activeTool =
        researchRoute(section.id, state.researchTool).options?.parentTool || state.researchTool;
    document.body.dataset.workspaceSection = section.id;
    programNav.innerHTML = researchSections
      .map(
        (s, i) =>
          '<button data-research-section="' +
          s.id +
          '" class="' +
          [
            section.id === s.id ? 'on' : '',
            s.id === 'setup' && state.loaded ? 'done' : '',
            !state.loaded && !['setup', 'comparison'].includes(s.id) ? 'waiting' : '',
          ]
            .filter(Boolean)
            .join(' ') +
          '" aria-current="' +
          (section.id === s.id ? 'page' : 'false') +
          '"' +
          (!state.loaded && !['setup', 'comparison'].includes(s.id)
            ? ' title="Load a study area in step 1 first"'
            : '') +
          '><small>' +
          (s.id === 'setup' && state.loaded ? '✓' : i + 1) +
          '</small> ' +
          s.name +
          '</button>',
      )
      .join('');
    const topTools = section.tools.filter((t) => !t[4]?.parentTool);
    toolNav.innerHTML =
      '<span class="research-purpose">' +
      esc(section.description) +
      '</span><div>' +
      // A section with a single view needs no sub-heading tab.
      (topTools.length < 2 ? [] : topTools)
        .map(
          (t) =>
            '<button data-research-tool="' +
            t[0] +
            '" class="' +
            (activeTool === t[0] ? 'on' : '') +
            '"' +
            (activeTool === t[0] ? ' aria-current="page"' : '') +
            '>' +
            esc(t[1]) +
            '</button>',
        )
        .join('') +
      '</div>';
    const family = section.tools.filter((t) => t[4]?.parentTool === activeTool);
    if (family.length)
      toolNav.innerHTML +=
        // The parent view is listed first as "Overview" so its name does not appear twice.
        '<div class="research-family-tools"><button data-research-tool="' +
        activeTool +
        '"' +
        (state.researchTool === activeTool ? ' aria-current="page"' : '') +
        '>Overview</button>' +
        family
          .map(
            (t) =>
              '<button data-research-tool="' +
              t[0] +
              '"' +
              (state.researchTool === t[0] ? ' aria-current="page"' : '') +
              '>' +
              esc(t[1]) +
              '</button>',
          )
          .join('') +
        '</div>';
    let projectContext = document.querySelector('.workflow-project-context');
    if (!projectContext) {
      projectContext = document.createElement('span');
      projectContext.className = 'workflow-project-context';
      programNav.after(projectContext);
    }
    projectContext.textContent = state.projectName || 'Unsaved study';
    projectContext.title =
      (state.projectName || 'Unsaved study') + ' · ' + (state.study?.name || 'Select location');
    programNav
      .querySelectorAll('[data-research-section]')
      .forEach((b) => (b.onclick = () => navigate(b.dataset.researchSection)));
    toolNav
      .querySelectorAll('[data-research-tool]')
      .forEach((b) => (b.onclick = () => navigate(section.id, b.dataset.researchTool)));
  }
  function navigate(section, tool) {
    memory.scope(state.boundaryId + ':' + state.revision);
    const route = researchRoute(section, tool || memory.last(section)),
      previous = { section: state.researchSection, tool: state.researchTool };
    if (platform && route.section === previous.section && route.tool === previous.tool) return;
    const camera = {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      padding: map.getPadding?.(),
    };
    memory.save(previous.section, previous.tool, {
      camera,
      groups: structuredClone(state.groups),
      statisticsMap: state.statisticsMap,
      activeDiagram: state.activeDiagram,
      is3d: state.is3d,
      showPoints: state.showPoints,
      showNames: state.showNames,
      context: state.program === 'context' ? contextController.snapshot() : null,
      scroll: platform?.scrollSnapshot(),
    });
    const retained = memory.get(route.section, route.tool);
    state.platformRestoreCamera = null;
    document.body.classList.remove('design-test-mode');
    state.statisticsMap = null;
    api.pauseBackground?.();
    analysisController.suspend();
    comparisonController.suspend();
    designController.suspend();
    weatherRequest?.abort();
    weatherGeneration++;
    weatherLoading = false;
    weatherKey = null;
    changingProgram = true;
    shadeController.close();
    contextController.close();
    streetController.close();
    workflowController.close();
    Object.assign(state, {
      researchSection: route.section,
      researchTool: route.tool,
      program: route.program,
      info: route.target || state.info,
    });
    if (!retained && state.loaded) {
      for (const g of state.groups) {
        g.visible = true;
        for (const l of g.leaves)
          if (!['base', 'background', 'boundary', 'text'].includes(l.group))
            l.visible = l.id === 'building-building';
      }
      state.activeDiagram = null;
      state.is3d = true;
    }
    if (retained) {
      state.groups = structuredClone(retained.groups);
      state.statisticsMap = retained.statisticsMap;
      state.activeDiagram = retained.activeDiagram;
      state.is3d = retained.is3d;
      state.showPoints = retained.showPoints;
      state.showNames = retained.showNames;
    }
    changingProgram = false;
    syncProgram();
    stackController.setVisible(false);
    sectionController.setVisible(false);
    const needsMainMap =
      ['site', 'context'].includes(route.program) ||
      (route.program === 'workflow' && route.target === 'routes-spaces');
    if (needsMainMap) renderMap();
    if (route.program === 'site') renderTree();
    if (route.program === 'workflow') workflowController.open(route.target, navigate);
    else if (route.program === 'shade') shadeController.open(route.options);
    else if (route.program === 'street') streetController.open();
    else if (route.program === 'context')
      contextController.open({
        toolId: route.target,
        allowedTools: route.options?.tools || contextScopes[route.section],
        supplementary: !!route.options?.supplementary,
        fixedMode: route.options?.mode,
        title: researchSection(route.section).name,
        presentation: retained?.context,
      });
    else {
      if (state.loaded || ['compare', 'setup'].includes(route.target))
        api.activateInfo(route.target);
      render();
    }
    const restore = state.platformRestoreCamera;
    if (restore) {
      map.stop?.();
      map.jumpTo(restore);
    }
    platform?.restoreScroll(retained?.scroll || { '#info-panel': 0 });
    document.dispatchEvent(new Event('urban-research-update'));
    platform?.refresh();
    animateWorkspace();
  }
  function setProgram(program) {
    const r = legacyResearchRoute(program);
    navigate(r.section, r.tool);
  }
  syncProgram();
  setupPresentationControls(api);
  setupAcademicDocks();
  const studio = setupStudioWorkspace({ ...api, navigate });
  const refinementCSS = document.createElement('link');
  refinementCSS.rel = 'stylesheet';
  refinementCSS.href = 'workspace-refinement.css';
  refinementCSS.onload = () => map.resize();
  document.head.append(refinementCSS);
  setupDesignerWorkspace(api);
  platform = setupPlatformShell({ ...api, navigate });
  const revealActive = () =>
    programNav
      .querySelector('[aria-current=page]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  new ResizeObserver(revealActive).observe(programNav);
  const siteSummary = document.createElement('section');
  siteSummary.className = 'research-site-summary';
  $('sidebar').prepend(siteSummary);
  const clock = document.createElement('input');
  clock.type = 'time';
  clock.id = 'solar-clock';
  clock.step = 60;
  clock.title = 'Local solar time; can differ from clock time';
  clock.setAttribute('aria-label', 'Solar time');
  $('hour-value').after(clock);
  $('hour-value').hidden = true;
  clock.onchange = () => {
    let [h, m] = clock.value.split(':').map(Number);
    $('study-hour').value = h + m / 60;
    $('study-hour').dispatchEvent(new Event('input'));
  };
  // Runs on every map moveend and status change: write only what changed, otherwise each call
  // rebuilt the summary and relabelled buttons (constant DOM churn and restyles).
  const setText = (el, v) => {
    if (el && el.textContent !== v) el.textContent = v;
  };
  const setProp = (el, k, v) => {
    if (el && el[k] !== v) el[k] = v;
  };
  let summaryKey = null;
  function syncControls() {
    siteConsole.update();
    const loaded = String(!!state.loaded);
    if (document.body.dataset.siteLoaded !== loaded) document.body.dataset.siteLoaded = loaded;
    setProp(siteSummary, 'hidden', !state.loaded);
    const key = state.loaded ? state.study.name + '|' + state.data.features.length : '';
    if (key !== summaryKey) {
      summaryKey = key;
      siteSummary.innerHTML = state.loaded
        ? '<span>SELECTED STUDY SITE</span><strong>' +
          esc(state.study.name) +
          '</strong><small>' +
          n(state.data.features.length, 0) +
          ' mapped records · same boundary across sections</small><button type="button">Change study area ↗</button>'
        : '';
      if (state.loaded) siteSummary.querySelector('button').onclick = () => navigate('setup');
    }
    setProp(
      clock,
      'value',
      String(Math.floor(state.hour)).padStart(2, '0') +
        ':' +
        String(Math.floor((state.hour % 1) * 60)).padStart(2, '0'),
    );
    setText($('load-info'), state.loaded ? 'Unlock area' : 'Load info');
    // Load info is the main action until the site is loaded; Unlock area is a secondary one.
    if ($('load-info').classList.contains('primary') !== !state.loaded)
      $('load-info').classList.toggle('primary', !state.loaded);
    setText($('cancel-area'), state.loaded ? 'Recenter' : 'Cancel');
    setProp($('cancel-area'), 'disabled', !state.boundary && !state.mode);
    for (let b of document.querySelectorAll('[data-draw]')) setProp(b, 'disabled', !!state.loaded);
    setProp($('radius'), 'disabled', !!state.loaded);
  }
  const oldLoad = $('load-info').onclick,
    oldCancel = $('cancel-area').onclick;
  $('load-info').onclick = () => {
    if (state.loaded) {
      state.loaded = false;
      stackController.reset();
      sectionController.reset();
      state.rightOpen = false;
      $('info-panel').hidden = true;
      $('right-toggle').hidden = true;
      state.locked = false;
      syncControls();
      tell('Area unlocked. Choose a shape to replace it, or Load info to reload.');
    } else oldLoad();
  };
  $('cancel-area').onclick = () => {
    if (state.loaded) fit();
    else oldCancel();
  };
  $('radius').onchange = (e) => {
    let diameter = Number(e.target.value);
    if (!Number.isFinite(diameter) || diameter <= 0) return;
    api.resizeCircle(diameter / 2);
  };
  $('compass').title = 'North — drag to rotate, double-click to enter an angle';
  $('compass').ondblclick = (e) => {
    e.preventDefault();
    const value = prompt('Map bearing in degrees', String(Math.round(map.getBearing())));
    if (value !== null && Number.isFinite(Number(value)))
      map.easeTo({ bearing: Number(value) % 360, duration: 300 });
  };
  let rotating = false,
    startX = 0,
    startBearing = 0;
  $('compass').addEventListener('pointerdown', (e) => {
    rotating = true;
    startX = e.clientX;
    startBearing = map.getBearing();
    $('compass').setPointerCapture(e.pointerId);
  });
  $('compass').addEventListener('pointermove', (e) => {
    if (rotating) map.setBearing(startBearing + (e.clientX - startX));
  });
  $('compass').addEventListener('pointerup', () => (rotating = false));
  const observer = new MutationObserver(syncControls);
  observer.observe($('area-status'), { childList: true, characterData: true, subtree: true });
  $('study-hour').addEventListener('input', syncControls);
  map.on('moveend', syncControls);
  function seed() {
    if (!state.loaded || seeded === state.boundaryId) return;
    seeded = state.boundaryId;
    state.diagrams = diagramPresets.map(([preset, name]) => ({
      id: crypto.randomUUID(),
      preset,
      name,
      date: new Date().toISOString(),
      include: preset === 'building',
      groups: structuredClone(state.groups),
      studyDate: state.date,
      hour: state.hour,
      view: {
        center: map.getCenter().toArray(),
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      },
    }));
    state.activeDiagram = state.diagrams[0].id;
    sectionPoints = [];
    sectionDrawing = null;
    sectionController.reset();
    stackController.reset();
  }
  const presetLayer = {
    building: 'building-building',
    use: 'building-info-use',
    'use-details': 'building-info-use',
    height: 'building-info-height',
    floors: 'building-info-floors',
    area: 'building-info-area',
    cadastre: 'cadastre-parcel',
    green: 'green-park',
    trees: 'green-tree',
    traffic: 'traffic-hierarchy',
    contour: 'contour-lines',
    business: 'businesses-restaurants',
    facilities: 'facilities-transit',
  };
  const useLayerCache = new WeakMap();
  let useLayerWorker = null,
    useLayerRequest = 0;
  async function chooseUseLayer(d) {
    const data = state.data,
      site = state.boundaryId + ':' + state.revision,
      id = ++useLayerRequest;
    useLayerWorker?.terminate();
    useLayerWorker = null;
    state.activeDiagram = d.id;
    tell('Loading building-use details…');
    let result = useLayerCache.get(data);
    if (!result) {
      const cached = projectCache(state)?.context?.program;
      if (cached && (!cached.options?.mode || cached.options.mode === 'use'))
        result = cached.result;
    }
    if (!result) {
      const worker = (useLayerWorker = new ResearchWorker(
        new URL('./building-use-worker.js', import.meta.url),
        { priority: 3 },
      ));
      try {
        result = await new Promise((resolve, reject) => {
          worker.onmessage = ({ data }) =>
            data.error ? reject(Error(data.error)) : resolve(data.result);
          worker.onerror = (e) => reject(Error(e.message));
          worker.postMessage({
            context: {
              features: data.features.map((f) => {
                const { nodes, metrics, ...properties } = f.properties || {};
                return { ...f, properties };
              }),
              study: state.study,
              boundary: state.boundary,
            },
          });
        });
      } finally {
        worker.terminate();
        if (useLayerWorker === worker) useLayerWorker = null;
      }
    }
    if (id !== useLayerRequest || site !== state.boundaryId + ':' + state.revision||state.program!=='site'||state.info!=='diagram'||state.activeDiagram!==d.id) return;
    useLayerCache.set(data, result);
    for (const l of layers())
      if (!['base', 'background', 'boundary', 'text'].includes(l.group)) l.visible = false;
    state.statisticsMap = buildingUseLayer(result, state.boundaryId);
    state.showNames = false;
    renderMap();
    renderTree();
    render();
    tell('Building-use details · recorded tags and labelled contextual estimates.');
  }
  async function chooseDiagram(d) {
    if (d.preset === 'use-details') {
      try {
        await chooseUseLayer(d);
      } catch (e) {
        tell(e.message);
      }
      return;
    }
    useLayerRequest++;
    useLayerWorker?.terminate();
    useLayerWorker = null;
    state.statisticsMap = null;
    if (d.preset === 'contour' && !state.contours && !contourLoading) {
      await requestContours();
      if (!state.contours) {
        tell(contourError || 'Contour data is unavailable.');
        return;
      }
    }
    if (d.preset === 'contour' && contourLoading) {
      try {
        await contourReady;
      } catch (e) {
        tell(e.message);
        return;
      }
    }
    state.showPoints = ['business', 'facilities', 'trees'].includes(d.preset);
    state.showNames = false;
    const id = presetLayer[d.preset] || 'environment-' + d.preset,
      l = layers().find((l) => l.id === id),
      previous = state.activeDiagram,
      visibility = layers().map((x) => [x, x.visible]);
    if (d.preset === 'basic') {
      applyStyle(d.groups);
      state.activeDiagram = d.id;
    } else if (l) {
      const need = layerRequirement(l, state.data.features);
      if (need && d.preset !== 'contour') {
        tell(need);
        return;
      }
      for (const x of layers())
        if (!['base', 'background', 'text', 'boundary'].includes(x.group)) x.visible = false;
      l.visible = true;
      state.groups.find((g) => g.id === l.group).visible = true;
      if (['business', 'facilities', 'green'].includes(d.preset))
        for (const x of layers().filter((x) => x.group === l.group && x.key !== 'caption'))
          x.visible = true;
      // Massing maps open in 3D; thematic and network maps open in plan so towers do not hide
      // the analysed categories or lines. The inspector's 2D/3D control still switches freely.
      state.is3d = ['building', 'height', 'floors'].includes(d.preset);
      const buildings = layers().find((x) => x.id === 'building-building');
      if (
        buildings &&
        !['building', 'use', 'use-details', 'height', 'area', 'contour'].includes(d.preset)
      )
        buildings.visible = true;
      try {
        await api.ensureLayer(l);
        state.activeDiagram = d.id;
      } catch (e) {
        for (const [layer, value] of visibility) layer.visible = value;
        state.activeDiagram = previous;
        tell(e.message);
      }
    } else {
      tell(
        'This diagram requires source-confirmed ' +
          d.name.toLowerCase() +
          ' data and a connected analytical method.',
      );
      return;
    }
    renderMap();
    renderTree();
    render();
  }

  let thumbnailObserver = null,
    contourLoading = false,
    contourAttempt = null,
    contourError = '',
    contourReady = null;
  const thumbnailCache = new Map();
  let thumbnailWorker = null,
    thumbnailIdle = null,
    thumbnailQueue = [],
    thumbnailVersion = 0,
    thumbnailSite = null;
  function cancelThumbnails() {
    thumbnailVersion++;
    thumbnailQueue = [];
    thumbnailWorker?.terminate();
    thumbnailWorker = null;
  }
  function thumbnailNode(node, entry) {
    if (!node.isConnected) return;
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.src = entry.url;
    img.style.cssText = 'display:block;width:100%;height:auto';
    node.style.aspectRatio = entry.width + ' / ' + entry.height;
    node.replaceChildren(img);
  }
  function nextThumbnail() {
    if (thumbnailWorker) return;
    let job;
    while (thumbnailQueue.length) {
      const next = thumbnailQueue.shift();
      if (next.node.isConnected && next.version === thumbnailVersion) {
        job = next;
        break;
      }
    }
    if (!job) return;
    const worker = (thumbnailWorker =
      thumbnailIdle ||
      new ResearchWorker(new URL('./diagram-preview-worker.js', import.meta.url), { priority: 0 }));
    thumbnailIdle = null;
    worker.onmessage = ({ data }) => {
      worker.release();
      if (thumbnailWorker !== worker) return;
      thumbnailIdle = worker;
      thumbnailWorker = null;
      if (data.drawing && job.version === thumbnailVersion) {
        const drawing = data.drawing,
          entry = {
            url: URL.createObjectURL(new Blob([drawing.svg], { type: 'image/svg+xml' })),
            width: drawing.width,
            height: drawing.height,
          };
        thumbnailCache.set(job.key, entry);
        while (thumbnailCache.size > 12) {
          const key = thumbnailCache.keys().next().value;
          URL.revokeObjectURL(thumbnailCache.get(key).url);
          thumbnailCache.delete(key);
        }
        thumbnailNode(job.node, entry);
      } else if (job.node.isConnected) job.node.textContent = 'Preview unavailable';
      nextThumbnail();
    };
    worker.onerror = () => {
      worker.terminate();
      if (thumbnailWorker === worker) thumbnailWorker = null;
      if (job.node.isConnected) job.node.textContent = 'Preview unavailable';
      nextThumbnail();
    };
    // Send the site's features only when this worker doesn't already hold the same data object.
    if (worker.previewData === job.scene.data)
      worker.postMessage({ scene: { ...job.scene, data: null }, reuseData: true });
    else {
      worker.previewData = job.scene.data;
      worker.postMessage({ scene: job.scene });
    }
  }

  function availableDiagram(d) {
    if (d.preset === 'use-details')
      return state.data.features.some((f) => f.properties?.kind === 'building');
    if (['basic', 'floors'].includes(d.preset)) return false;
    if (d.preset === 'basic' || d.preset === 'contour') return true;
    const l = layers().find((l) => l.id === (presetLayer[d.preset] || 'environment-' + d.preset));
    return (
      !!l &&
      !layerRequirement(l, state.data.features) &&
      layerHasFeatures(l, state.data.features)
    );
  }
  async function requestContours() {
    if (contourLoading || state.contours || contourAttempt === state.boundaryId) return;
    const boundaryId = state.boundaryId,
      l = layers().find((l) => l.id === 'contour-lines');
    if (!l) return;
    contourAttempt = boundaryId;
    contourLoading = true;
    contourError = '';
    const visible = l.visible;
    l.visible = true;
    state.groups.find((g) => g.id === l.group).visible = true;
    contourReady = api.ensureLayer(l);
    try {
      await contourReady;
    } catch (e) {
      if (boundaryId === state.boundaryId) contourError = e.message;
    } finally {
      l.visible = visible;
      contourLoading = false;
      if (boundaryId === state.boundaryId) {
        renderMap();
        if (state.info === 'diagram' && state.program === 'site') render();
      }
    }
  }
  function diagrams() {
    if (
      state.researchSection === 'form' &&
      !state.diagrams.some((d) => d.preset === 'use-details')
    ) {
      const source = state.diagrams.find((d) => d.preset === 'use');
      if (source) {
        const index = state.diagrams.indexOf(source);
        state.diagrams.splice(index + 1, 0, {
          ...source,
          id: crypto.randomUUID(),
          name: 'Building-use details',
          preset: 'use-details',
        });
      }
    }
    thumbnailObserver?.disconnect();
    cancelThumbnails();
    const site = state.boundaryId + ':' + state.revision;
    if (thumbnailSite !== site) {
      thumbnailSite = site;
      for (const entry of thumbnailCache.values()) URL.revokeObjectURL(entry.url);
      thumbnailCache.clear();
    }
    const thumbnailStyleKey = JSON.stringify(
      layers().map((l) => [l.id, l.color, l.stroke, l.width, l.opacity, l.ramp]),
    );
    const visible = state.diagrams.filter(
      (x) =>
        (diagramSection(x.preset) === state.researchSection ||
          (state.researchSection === 'form' &&
            ['traffic', 'business', 'facilities'].includes(x.preset))) &&
        availableDiagram(x),
    );
    let d = visible.find((x) => x.id === state.activeDiagram);
    if (!d && visible.length) {
      d = visible[0];
      state.activeDiagram = d.id;
      queueMicrotask(() => chooseDiagram(d));
    }
    current().innerHTML =
      '<header class="diagram-gallery-toolbar"><h2 class="diagram-gallery-heading">Maps</h2>' +
      button('Export maps', 'diagram-export') +
      '</header><div class="diagram-gallery">' +
      visible
        .map(
          (x) =>
            '<article class="diagram-map-card ' +
            (x.id === state.activeDiagram ? 'on' : '') +
            '"><button class="diagram-map-preview" data-select-diagram="' +
            x.id +
            '" aria-label="Explore ' +
            esc(x.name) +
            '"><span data-preview-diagram="' +
            x.id +
            '" class="diagram-preview-image">Preparing map…</span><strong>' +
            esc(x.name) +
            '</strong></button>' +
            (x.preset === 'contour'
              ? '<p class="method-note">' +
                esc(
                  state.contours
                    ? 'Elevation ' +
                        n(state.contours.min) +
                        '–' +
                        n(state.contours.max) +
                        ' m · ' +
                        state.contours.interval +
                        ' m contour interval. Mixed-resolution global DEM; not a survey.'
                    : contourLoading
                      ? 'Loading elevation tiles…'
                      : contourError || 'Ground elevation loads when this map is shown.',
                ) +
                '</p>'
              : '') +
            '</article>',
        )
        .join('') +
      '</div>' +
      (contourError && state.researchSection === 'form'
        ? '<button data-contour-retry>Retry contour data</button>'
        : '') +
      (visible.length
        ? ''
        : '<p>No supported diagrams in this section yet. Open Regional climate to inspect available environmental calculations and their data requirements.</p>');
    current()
      .querySelector('[data-contour-retry]')
      ?.addEventListener('click', () => {
        contourAttempt = null;
        requestContours();
      });
    if (d && ['business', 'facilities', 'trees'].includes(d.preset)) {
      const toggles = document.createElement('div');
      toggles.className = 'diagram-point-options';
      toggles.innerHTML = [
        ['showPoints', 'Points'],
        ['showNames', 'Names'],
      ]
        .map(
          ([key, name]) =>
            '<label class="switch-field"><span>' +
            name +
            '</span><input type="checkbox" role="switch" data-diagram-annotation="' +
            key +
            '" ' +
            (state[key] ? 'checked' : '') +
            '><i aria-hidden="true"></i></label>',
        )
        .join('');
      document.getElementById('map-stage').append(toggles);
      toggles.querySelectorAll('input').forEach(
        (input) =>
          (input.onchange = () => {
            state[input.dataset.diagramAnnotation] = input.checked;
            renderMap();
          }),
      );
    }
    $('diagram-export').disabled = !d;
    $('diagram-export').onclick = () =>
      d?.preset === 'use-details'
        ? safeExport()
        : api.exportAll(
            visible
              .filter(
                (x) =>
                  x.preset !== 'use-details' &&
                  (x.preset !== 'contour' || state.contours?.features.length),
              )
              .map((x) => ({
                name: x.name,
                scene: diagramScene(x),
                included: x.id === state.activeDiagram,
              })),
          );
    current()
      .querySelectorAll('[data-select-diagram]')
      .forEach(
        (b) =>
          (b.onclick = () =>
            chooseDiagram(state.diagrams.find((x) => x.id === b.dataset.selectDiagram))),
      );
    const paint = (node) => {
      const item = state.diagrams.find((x) => x.id === node.dataset.previewDiagram);
      if (!item) return;
      if (item.preset === 'contour' && !state.contours) {
        node.textContent = contourError
          ? 'Elevation tiles could not be loaded.'
          : 'Loading elevation…';
        if (!contourLoading && !contourError) queueMicrotask(requestContours);
        return;
      }
      if (item.preset === 'contour' && !state.contours.features.length) {
        node.innerHTML =
          '<span class="method-note">No contour crosses this extent at the ' +
          state.contours.interval +
          ' m interval.</span>';
        return;
      }
      const key = [
        item.id,
        state.revision,
        document.documentElement.dataset.theme,
        state.contours?.acquiredAt || '',
        thumbnailStyleKey,
      ].join(':');
      if (thumbnailCache.has(key)) {
        thumbnailNode(node, thumbnailCache.get(key));
        return;
      }
      const full = diagramScene(item),
        previewScene = {
          data: full.data,
          boundary: full.boundary,
          study: full.study,
          layers: full.layers,
          title: full.title,
          theme: full.theme,
        };
      thumbnailQueue.push({ key, node, scene: previewScene, version: thumbnailVersion });
      nextThumbnail();
    };
    if (typeof IntersectionObserver === 'function') {
      thumbnailObserver = new IntersectionObserver(
        (entries) => {
          for (const e of entries)
            if (e.isIntersecting) {
              paint(e.target);
              thumbnailObserver.unobserve(e.target);
            }
        },
        { root: current().closest('#info-panel') || current(), rootMargin: '120px' },
      );
      current()
        .querySelectorAll('[data-preview-diagram]')
        .forEach((node) => thumbnailObserver.observe(node));
    } else current().querySelectorAll('[data-preview-diagram]').forEach(paint);
  }
  function rename(id) {
    let d = state.diagrams.find((x) => x.id === id),
      name = prompt('Diagram name', d.name);
    if (name?.trim()) {
      d.name = name.trim().slice(0, 60);
      render();
    }
  }
  function diagramScene(d) {
    let s = scene(),
      groups = structuredClone(d.groups);
    for (const g of groups)
      for (const l of g.leaves) {
        const active = layers().find((x) => x.id === l.id);
        if (active)
          for (const key of [
            'color',
            'stroke',
            'width',
            'opacity',
            'pattern',
            'ramp',
            'swatch',
            'swatchBorder',
          ])
            l[key] = structuredClone(active[key]);
      }
    if (d.preset !== 'basic') {
      for (let g of groups)
        for (let l of g.leaves)
          l.visible =
            l.id === (presetLayer[d.preset] || 'environment-' + d.preset) ||
            ['base', 'background'].includes(l.group) ||
            (['business', 'facilities', 'green'].includes(d.preset) &&
              l.group ===
                { business: 'businesses', facilities: 'facilities', green: 'green' }[d.preset]) ||
            (!['building', 'use', 'use-details', 'height', 'area', 'contour'].includes(d.preset) &&
              l.id === 'building-building');
    }
    let l = layers().find((l) => l.id === (presetLayer[d.preset] || 'environment-' + d.preset));
    if (l?.group === 'environment')
      s = { ...s, data: { ...s.data, features: [...s.data.features, ...api.displayFeatures(l)] } };
    if (d.preset === 'contour')
      s = {
        ...s,
        data: {
          ...s.data,
          metadata: {
            ...s.data.metadata,
            source:
              'Mapzen; SRTM/GMTED USGS; ETOPO1 NOAA; © Environment Agency 2015; Copernicus EU-DEM',
            acquiredAt: state.contours?.acquiredAt,
          },
        },
      };
    return {
      ...s,
      title: d.name,
      groups,
      layers: groups.flatMap((g) => g.leaves),
      date: d.studyDate,
      time: d.hour + ' solar hours',
    };
  }
  function exportDiagram(d) {
    if (!d) return;
    let l = layers().find((l) => l.id === (presetLayer[d.preset] || 'environment-' + d.preset));
    if (l && layerRequirement(l, state.data.features))
      return tell(layerRequirement(l, state.data.features));
    if (d.preset === 'blocks') return tell('Block geometry is not connected.');
    let s = diagramScene(d);
    safeExport(diagramSVG(s));
  }
  function dragRows(selector, list, id) {
    for (let el of document.querySelectorAll(selector)) {
      el.ondragstart = (e) => e.dataTransfer.setData('text/urban-item', id(el));
      el.ondragover = (e) => e.preventDefault();
      el.ondrop = (e) => {
        e.preventDefault();
        let a = list.findIndex((x) => x.id === e.dataTransfer.getData('text/urban-item')),
          b = list.findIndex((x) => x.id === id(el));
        if (a >= 0 && b >= 0 && a !== b) {
          list.splice(b, 0, list.splice(a, 1)[0]);
          render();
        }
      };
    }
  }
  function coverageView() {
    const o = siteOverview(scene()),
      section = {
        name: 'Building footprints',
        rows: [
          { label: 'Building footprints', color: '#000000' },
          { label: 'Other site surface', color: basemapColours.ground },
        ],
      };
    state.statisticsMap = {
      boundaryId: state.boundaryId,
      title: 'Building footprints / figure-ground',
      features: statisticMapFeatures(state, section),
    };
    renderMap();
    current().innerHTML =
      '<h1>Building footprints</h1><p class="analysis-decision">Figure-ground separates mapped building footprints from other ground. It does not classify function, canopy, permeability, ownership or public access.</p><div class="reference-metrics">' +
      metric('Mapped footprint share', o.coverage, '%') +
      metric('Footprint union', o.footprintArea, 'm²') +
      metric('Study area', o.siteArea, 'm²') +
      '</div><p>White: building footprint. Warm ground: other site surface, including unclassified ground. Use the separate Building use and Land cover views to investigate functional and biophysical conditions.</p><button data-coverage-export>Preview map</button>';
    current().querySelector('button').onclick = () => safeExport();
  }
  function ratios() {
    let ss = ratioSections(scene()).filter((s) => ratioInSection(state.researchSection, s.name));
    if (!state.statisticsMap && ss.length) {
      state.statisticsMap = {
        boundaryId: state.boundaryId,
        title: ss[0].name,
        features: statisticMapFeatures(state, ss[0]),
      };
      renderMap();
    }
    current().innerHTML =
      '<div class="reference-actions">' +
      button('Export statistics', 'ratios-export') +
      '</div><p class="method-note">Select a graph title to map its full distribution, or a category to isolate matching geometry.</p>' +
      ss
        .map((s) => {
          let total = s.rows.reduce((a, r) => a + r.value, 0),
            start = 0;
          let pie =
            ratioMode === 'pie' && total
              ? '<svg class="ratio-pie" viewBox="0 0 100 100" role="img" aria-label="' +
                esc(s.name) +
                ' distribution">' +
                s.rows
                  .map((r) => {
                    let len = (r.value / total) * 100,
                      out =
                        '<circle cx="50" cy="50" r="32" pathLength="100" fill="none" stroke="' +
                        r.color +
                        '" stroke-width="22" stroke-dasharray="' +
                        len +
                        ' ' +
                        (100 - len) +
                        '" stroke-dashoffset="' +
                        -start +
                        '" transform="rotate(-90 50 50)"><title>' +
                        esc(r.label) +
                        ': ' +
                        n(len) +
                        '%</title></circle>';
                    start += len;
                    return out;
                  })
                  .join('') +
                '</svg>'
              : '';
          return (
            '<section data-stat-section="' +
            esc(s.name) +
            '">' +
            card(
              s.name,
              '<div class="reference-total"><span>Total</span> ' +
                n(total) +
                ' ' +
                esc(s.unit) +
                '</div>' +
                pie +
                (s.rows.length
                  ? s.rows
                      .map(
                        (r) =>
                          '<div class="reference-ratio" role="button" tabindex="0" data-stat-category="' +
                          esc(r.label) +
                          '"><div class="ratio-row-heading"><i class="ratio-key" style="background:' +
                          r.color +
                          '" aria-hidden="true"></i><span class="ratio-label">' +
                          esc(r.label) +
                          '</span><b class="ratio-percent">' +
                          n(total ? (r.value / total) * 100 : 0) +
                          '%</b><small class="ratio-value">' +
                          n(r.value) +
                          ' ' +
                          esc(s.unit) +
                          '</small></div>' +
                          (ratioMode === 'bar'
                            ? '<div class="ratio-track" role="img" aria-label="' +
                              esc(r.label) +
                              ': ' +
                              n(total ? (r.value / total) * 100 : 0) +
                              ' percent, ' +
                              n(r.value) +
                              ' ' +
                              esc(s.unit) +
                              '"><i style="width:' +
                              (total ? (r.value / total) * 100 : 0) +
                              '%;background:' +
                              r.color +
                              '"></i></div>'
                            : '') +
                          '</div>',
                      )
                      .join('')
                  : '<p class="no-data">No data</p>'),
              s.note,
            ) +
            '</section>'
          );
        })
        .join('');
    for (const node of current().querySelectorAll('[data-stat-section]')) {
      const s = ss.find((s) => s.name === node.dataset.statSection),
        show = (label) => {
          state.statisticsMap = {
            boundaryId: state.boundaryId,
            title: s.name + (label ? ' · ' + label : ''),
            features: statisticMapFeatures(state, s, label),
          };
          if (state.statisticsMap.features.some((f) => f.geometry.type === 'Point')) {
            state.showPoints = true;
            const pointToggle = document.querySelector('[data-site-annotation=showPoints]');
            if (pointToggle) pointToggle.checked = true;
          }
          renderMap();
        };
      node.querySelector('summary').onclick = (e) => {
        e.preventDefault();
        show(null);
      };
      node.querySelectorAll('[data-stat-category]').forEach((row) => {
        row.onclick = () => show(row.dataset.statCategory);
        row.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            show(row.dataset.statCategory);
          }
        };
      });
      const pie = node.querySelector('.ratio-pie');
      if (pie)
        pie.querySelectorAll('circle').forEach((circle, i) => {
          circle.setAttribute('role', 'button');
          circle.setAttribute('tabindex', '0');
          circle.onclick = () => show(s.rows[i].label);
          circle.onkeydown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              show(s.rows[i].label);
            }
          };
        });
    }
    $('ratios-export').onclick = () => {
      let y = 50,
        body = '';
      for (let s of ss) {
        body += '<text x="30" y="' + y + '" font-size="18">' + esc(s.name) + '</text>';
        y += 30;
        const total = s.rows.reduce((a, r) => a + r.value, 0);
        for (let r of s.rows) {
          body +=
            '<rect x="30" y="' +
            (y - 11) +
            '" width="10" height="10" fill="' +
            r.color +
            '"/><text x="48" y="' +
            y +
            '" font-size="13">' +
            esc(r.label) +
            ' — ' +
            n(r.value) +
            ' ' +
            esc(s.unit) +
            ' · ' +
            n(total ? (r.value / total) * 100 : 0) +
            '%</text>';
          y += 24;
        }
        if (!s.rows.length) {
          body += '<text x="40" y="' + y + '" font-size="13">No data</text>';
          y += 25;
        }
        y += 25;
      }
      safeExport({
        width: 650,
        height: y,
        svg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="650" height="' +
          y +
          '" viewBox="0 0 650 ' +
          y +
          '"><rect width="650" height="' +
          y +
          '" fill="white"/><g font-family="Geist, Arial, sans-serif" fill="#222">' +
          body +
          '</g></svg>',
      });
    };
  }
  async function weather() {
    if (
      state.climate?.climateKey === climateKey(state.study, state.date) ||
      weatherLoading ||
      weatherKey === climateKey(state.study, state.date)
    )
      return;
    weatherLoading = true;
    weatherKey = climateKey(state.study, state.date);
    weatherError = '';
    weatherRequest = new AbortController();
    const id = ++weatherGeneration;
    try {
      let revision = state.revision,
        c = await loadSiteClimate({ ...state.study }, state.date, {
          signal: weatherRequest.signal,
        });
      if (id === weatherGeneration && revision === state.revision) state.climate = c;
    } catch (e) {
      if (id === weatherGeneration && e.name !== 'AbortError') weatherError = e.message;
    } finally {
      if (id === weatherGeneration) {
        weatherLoading = false;
        if ((!state.program || state.program === 'site') && state.info === 'report') render();
      }
    }
  }
  function analysis() {
    analysisController.render(current());
  }
  function report() {
    let sections = reportSections({ ...scene(), climate: state.climate }, sectionDrawing);
    current().innerHTML =
      '<div class="reference-actions">' +
      button('Preview & export', 'report-preview') +
      '</div><p class="method-note">Choose the parts to include. Preview the selected report before downloading PNG or vector PDF.</p>' +
      sections
        .map(
          (s) =>
            '<details class="reference-card" open><summary>' +
            esc(s.name) +
            '</summary><label class="report-include"><input type="checkbox" data-report-part="' +
            s.id +
            '" ' +
            (reportSelection.has(s.id) ? 'checked' : '') +
            '> Include in report</label><div class="report-thumbnail">' +
            (s.drawing?.svg || '<p>Loading EPW weather…</p>') +
            '</div><p class="method-note">' +
            esc(s.note) +
            '</p></details>',
        )
        .join('');
    for (let c of document.querySelectorAll('[data-report-part]'))
      c.onchange = () =>
        c.checked
          ? reportSelection.add(c.dataset.reportPart)
          : reportSelection.delete(c.dataset.reportPart);
    $('report-preview').onclick = () => {
      try {
        safeExport(
          composeReport(
            sections.filter((s) => reportSelection.has(s.id)),
            scene(),
          ),
        );
      } catch (e) {
        tell(e.message);
      }
    };
    weather();
  }
  function explode() {
    stackController.render(current());
  }
  function section() {
    sectionController.render(current());
  }
  function render() {
    if (state.info !== 'diagram' || state.program !== 'site') cancelThumbnails();
    document.querySelector('.diagram-point-options')?.remove();
    const pane = (state.program || 'site') + ':' + state.info;
    if (pane !== activePane) {
      activePane = pane;
      api.pauseBackground?.();
      if (state.info !== 'compare' || state.program !== 'site') comparisonController.suspend();
      designController.suspend();
      if (state.program !== 'site' || state.info !== 'analysis') analysisController.suspend();
      if (state.program !== 'site' || state.info !== 'report') {
        weatherRequest?.abort();
        weatherGeneration++;
        weatherLoading = false;
        weatherKey = null;
      }
    }
    current().classList.remove('analysis-panel');
    syncControls();
    seed();
    platform?.refresh();
    if (['shade', 'context', 'street', 'workflow'].includes(state.program)) {
      stackController.setVisible(false);
      sectionController.setVisible(false);
      if (state.program === 'workflow') workflowController.refresh();
      else if (state.program === 'shade') shadeController.refresh();
      else if (state.program === 'street') streetController.refresh();
      else contextController.refresh();
      return true;
    }
    stackController.setVisible(state.info === 'explode');
    sectionController.setVisible(state.info === 'section');
    if (state.info === 'setup') {
      renderStudySetup(current(), state, navigate);
      return true;
    }
    if (!state.loaded && state.info !== 'compare') return false;
    const handler = {
      coverage: coverageView,
      diagram: diagrams,
      ratios,
      analysis,
      explode,
      section,
      report,
      sandbox: () => designController.render(current()),
      compare: () => comparisonController.render(current()),
    }[state.info];
    if (!handler) return false;
    handler();
    return true;
  }
  syncControls();
  return { render, navigate };
}
