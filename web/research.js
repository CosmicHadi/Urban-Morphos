import { setupSavedProjects } from './saved-projects.js';
import {
  basemapColours,
  getBasemapColours,
  basemapPaint,
  basemapFeatureColour,
  referenceRoadPaint,
} from './basemap-palette.js';
import { basemapURL } from './basemap-url.js';
import { watchBasemap } from './basemap-health.js';
import { roadLineWeight, roadWidthExpression } from './road-styling.js';
import { loadSiteContours } from './terrain-contours.js';
import { decodeStudyLink } from './study-link.js';
import {
  variableTier,
  enforceScientificStyles,
  lockedScientificStyle,
} from './academic-workspace-ui.js';
import { setupAcademicOverlays } from './map-academic-overlays.js';
import { ensureStudyProtocol } from './research-contract.js';
import { restoreResearchProtocol } from './protocol-io.js';
import { placeGroundMask } from './map-visibility.js';
import { layerInSection } from './research-navigation.js';
import { advancePlayback, restartPlayback } from './playback.js';
import { studyCity, insideStudyCity, assertSiteScope, MAX_SITE_EXTENT } from './site-policy.js';
import { loadBuildingEnrichment, mergeBuildingEnrichment } from './building-enrichment.js';
import { setupAnalysisWorkspace } from './analysis-workspace.js';
import { rebaseRestoredRuns } from './workflow-model.js';
import { cities } from './cities.js';
import { convert, fromGeoJSON } from './osm.js';
import { acquireSite } from './site-data.js';
import { circle, bbox, validRing, restrictClipped } from './boundary.js';
import { project, unproject, measure, median } from './geometry.js';
import { assignHeights, visualHeight } from './heights.js';
import { geocode } from './geocode.js';
import { setupChartTools } from './chart-tools.js';
import {
  sourceCatalogue,
  sourceCategories,
  sourceState,
  SOURCE_REVIEW_DATE,
} from './source-catalogue.js';
import { sourcesForCity } from './sources.js';
import { prepareSite, exportGeometry } from './research-data.js';
import { siteOverview, primeSiteOverview } from './plates.js';
import {
  defaultLayerGroups,
  matchesLayer,
  layerHasFeatures,
  numericAttribute,
  layerRequirement,
  palettes,
  applyPalette,
} from './map-layers.js';
import { drawBoundary, solarAt, sceneBounds, siteLabel, validateProject } from './map-model.js';
import { layerColour, diagramSVG } from './map-output.js';
import { setupExportUI, download } from './map-export-ui.js';
import { sun, occluders, shadows } from './solar.js';
import { loadEPW, weatherHour } from './epw.js';
import { loadTerrain } from './terrain.js';
import { graph, nearest, search } from './network.js';
import { layerLegend } from './map-output.js';
import { buildingUse, useColors } from './classification.js';
import { Jobs } from './jobs.js';
const $ = (id) => document.getElementById(id),
  empty = () => ({ type: 'FeatureCollection', features: [], metadata: {} }),
  esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const fmt = (x, d = 0) =>
  Number.isFinite(x) ? x.toLocaleString('en', { maximumFractionDigits: d }) : '—';
const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  store = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
export async function setupResearch() {
  function resetResearchResults() {
    for (const key of [
      'latestShadeCacheKey',
      'analysisEvidence',
      'comparisonRecords',
      'exposureLookup',
      'researchStreet',
      'researchStreetSiteKey',
      'designTestResult',
      'latestShadeStudy',
      'academicShadeRecords',
      'researchArtifacts',
      'researchDrawings',
      'accessShadeDiagnostic',
      'flowCalibration',
      'savedAnalyses',
      'workflow',
      'localStudyId',
    ])
      delete state[key];
  }
  const state = {
    study: { id: null, name: '', center: [0, 0], tz: 0 },
    cityChosen: false,
    raw: empty(),
    data: empty(),
    context: empty(),
    boundary: null,
    boundaryId: null,
    mode: null,
    shape: null,
    drawStart: null,
    vertices: [],
    drawing: null,
    loaded: false,
    is3d: false,
    rightOpen: false,
    leftOpen: true,
    info: 'diagram',
    period: 'daily',
    date: $('study-date').value,
    hour: 12,
    units: read('urban-units', 'metric'),
    selected: null,
    environment: null,
    climate: null,
    terrain: null,
    walkshed: null,
    groups: defaultLayerGroups(),
    palette: palettes[0],
    sourceCategory: 'buildings',
    sourceCountry: '',
    providerFacts: null,
    diagrams: [],
    activeDiagram: null,
    projectName: 'New project',
    revision: 0,
  };
  const citySelect = $('study-city'),
    citySelectHome = citySelect.parentElement;
  $('workspace').dataset.citySelected = 'false';
  citySelect.disabled = true;
  $('city-choice-slot').append(citySelect);
  let fidelity = null;
  let renderAcademicOverlays = () => {};
  let messageTimer,
    environmentTimer,
    loadController = null,
    editorLayer = null,
    sourceMap = null,
    world = null,
    playTimer = null,
    analysisToken = 0,
    dragId = null,
    exportUI = null,
    explodeSelection = new Set(['building-building', 'traffic-road', 'water-lake', 'green-park']),
    sectionMode = false,
    sectionPoints = [],
    sectionSVG = null,
    layerRequest = null,
    layerGeneration = 0;
  const jobs = new Jobs(),
    mapLayers = new Set(),
    mapSources = new Set();
  const theme = () => window.UrbanTheme.get(),
    all = () => state.groups.flatMap((g) => g.leaves),
    leaf = (id) => all().find((l) => l.id === id),
    visible = () =>
      state.groups
        .filter((g) => g.visible !== false)
        .flatMap((g) => g.leaves.filter((l) => l.visible)),
    features = () => (state.loaded ? state.data.features : state.context.features),
    unitLength = (n) =>
      state.units === 'imperial' ? fmt(n * 3.28084, 1) + ' ft' : fmt(n, 1) + ' m';
  const scene = () => ({
    loaded: state.loaded,
    studyProtocol: ensureStudyProtocol(state),
    scenePreparation: state.scenePreparation
      ? {
          status: state.scenePreparation.status,
          index: { counts: state.scenePreparation.index?.counts },
        }
      : null,
    researchStreet: state.researchStreet,
    latestShadeStudy: state.latestShadeStudy,
    researchArtifacts: state.researchArtifacts,
    academicShadeRecords: state.academicShadeRecords,
    protocol: ensureStudyProtocol(state),
    researchSection: state.researchSection,
    researchTool: state.researchTool,
    statisticsMap: state.statisticsMap,
    showPoints: state.showPoints,
    showNames: state.showNames,
    data: state.data,
    boundary: state.boundary,
    boundaryId: state.boundaryId,
    revision: state.revision,
    study: state.study,
    layers: all().map((l) => ({
      ...l,
      visible: l.visible && layerInSection(state.researchSection || 'setup', l),
    })),
    groups: state.groups.map((g) => ({
      ...g,
      leaves: g.leaves.map((l) => ({
        ...l,
        visible: l.visible && layerInSection(state.researchSection || 'setup', l),
      })),
    })),
    is3d: state.is3d,
    theme: theme(),
    date: state.date,
    time: fmt(state.hour, 1) + ' solar hours',
    title: 'Site diagram',
    solar: solarAt(state.date, state.hour, state.study),
  });
  const map = new maplibregl.Map({
    container: 'map',
    transformRequest: (url) => ({ url: basemapURL(url, location.href) }),
    style: {
      version: 8,
      sources: {},
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#ffffff' } }],
    },
    center: state.study.center,
    zoom: 1.5,
    pitch: 0,
    bearing: 0,
    maxPitch: 65,
    antialias: true,
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    attributionControl: false,
  });
  renderAcademicOverlays = setupAcademicOverlays(map, state);
  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution: '© OpenStreetMap contributors / ODbL',
    }),
    'bottom-right',
  );
  map.addControl(
    new maplibregl.ScaleControl({
      maxWidth: 90,
      unit: state.units === 'imperial' ? 'imperial' : 'metric',
    }),
    'bottom-left',
  );
  new ResizeObserver(() => map.resize()).observe($('map'));
  function tell(text, sticky = false) {
    clearTimeout(messageTimer);
    $('map-message').textContent = text;
    $('map-message').hidden = false;
    if (!sticky) messageTimer = setTimeout(() => ($('map-message').hidden = true), 6500);
  }
  function busy(value, text, error = false) {
    state.siteLoading = !!value;
    state.siteLoadError = error;
    document.dispatchEvent(new Event('urban-research-update'));
    $('load-info').disabled = value || !state.boundary;
    $('refresh-info').disabled = value || !state.boundary;
    if (text) $('area-status').textContent = text;
  }
  function fit() {
    if (!state.boundary) return;
    const mobile = innerWidth <= 820,
      styles = getComputedStyle(workspace),
      left = parseFloat(styles.getPropertyValue('--ui-left-width')) || 0,
      right = parseFloat(styles.getPropertyValue('--ui-right-width')) || 0;
    const padding = {
      left: mobile ? 25 : left + 24,
      right: mobile ? 25 : right + 24,
      top: 70,
      bottom: mobile ? 230 : 60,
    };
    const bounds = sceneBounds(state.boundary);
    const camera =
      state.shape === 'circle' && state.is3d
        ? map.cameraForBounds(bounds, { padding, bearing: 0 })
        : null;
    if (camera)
      map.easeTo({
        ...camera,
        center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
        padding,
        pitch: 35.264,
        bearing: 45, // 3D: north top-left, east top-right
        duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 240,
      });
    else
      map.fitBounds(bounds, {
        padding,
        pitch: state.is3d ? 35.264 : 0,
        bearing: state.is3d ? 45 : 0, // plan north-up; 3D north top-left, east top-right
        duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 240,
      });
  }
  function updateModeButtons() {
    for (const x of ['light', 'dark']) {
      $('theme-' + x).classList.toggle('on', theme() === x);
      $('theme-' + x).setAttribute('aria-pressed', String(theme() === x));
    }
    $('appearance').value = theme();
    $('view-2d').classList.toggle('on', !state.is3d);
    $('view-3d').classList.toggle('on', state.is3d);
    $('projection-controls').hidden = !state.is3d;
  }
  function setRight(open = true) {
    state.rightOpen = open;
    $('info-panel').hidden = false;
    $('right-toggle').hidden = false;
    $('info-panel').classList.toggle('collapsed', !open);
    $('right-toggle').classList.toggle('collapsed', !open);
    $('right-toggle').textContent = open ? '›' : '‹';
    $('right-toggle').setAttribute('aria-expanded', String(open));
    if (innerWidth <= 820) {
      $('info-panel').classList.add('mobile-open');
      $('sidebar').classList.remove('mobile-open');
    }
    renderInfo();
  }
  function boundarySource() {
    if (state.boundary && !state.drawing && state.cityChosen) {
      clearTimeout(state.boundaryFitTimer);
      state.boundaryFitTimer = setTimeout(() => fit(), 100);
    }
    document.body.classList.toggle('site-selected', !!state.boundary);
    const ring = state.drawing || state.boundary;
    if (map.getSource('screen-mask'))
      map.getSource('screen-mask').setData(
        ring
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'MultiPolygon',
                    coordinates: globalThis.polygonClipping.difference(
                      [
                        [
                          [-180, -85],
                          [180, -85],
                          [180, 85],
                          [-180, 85],
                          [-180, -85],
                        ],
                      ],
                      [ring],
                    ),
                  },
                },
              ],
            }
          : empty(),
      );
    if (map.getLayer('screen-mask')) {
      map.setLayoutProperty('screen-mask', 'visibility', state.boundary ? 'visible' : 'none');
      map.setPaintProperty('screen-mask', 'fill-opacity', 1);
    }
    map.getSource('drawn-area').setData(
      ring
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Polygon', coordinates: [ring] },
              },
            ],
          }
        : empty(),
    );
    $('area-details').hidden = !state.boundary;
    if (state.boundary) {
      $('area-readout').textContent = siteLabel(
        state.boundary,
        state.study.center,
        state.units === 'imperial',
      );
      $('radius-wrap').hidden = state.shape !== 'circle';
      $('radius').value = Math.round((state.radius || 500) * 2);
    }
    $('load-info').disabled = !state.boundary;
    $('refresh-info').disabled = !state.boundary;
  }
  function stopDraw() {
    document.getElementById('boundary-dimension-tip')?.remove();
    state.mode = null;
    state.drawStart = null;
    state.vertices = [];
    state.drawing = null;
    map.dragPan.enable();
    map.doubleClickZoom.enable();
    map.getCanvas().style.cursor = '';
    document.querySelectorAll('[data-draw]').forEach((b) => {
      b.classList.remove('on');
      b.setAttribute('aria-pressed', 'false');
    });
    $('draw-instruction').hidden = true;
    boundarySource();
  }
  function startDraw(mode) {
    if (state.loaded) return tell('Unlock the area before changing its boundary.');
    if (state.mode === mode) {
      stopDraw();
      return;
    }
    stopDraw();
    state.mode = mode;
    map.dragPan.disable();
    map.doubleClickZoom.disable();
    map.getCanvas().style.cursor = 'crosshair';
    document.querySelector('[data-draw="' + mode + '"]').classList.add('on');
    document.querySelector('[data-draw="' + mode + '"]').setAttribute('aria-pressed', 'true');
    $('draw-instruction').textContent =
      mode === 'polygon'
        ? 'Click vertices; double-click to finish. Esc cancels.'
        : 'Drag on the map to draw a ' + mode + '.';
    $('draw-instruction').hidden = false;
    if (innerWidth <= 820) $('sidebar').classList.remove('mobile-open');
  }
  function installArea(result, shape) {
    if (shape === 'circle') {
      const radius = Math.max(500, Math.min(2000, result.radius || 500));
      result = { ...result, radius, ring: circle(result.center, radius) };
    }
    assertSiteScope(result.ring, (state.pendingStudy || state.study).id);
    loadController?.abort();
    resetResearchResults();
    state.revision++;
    state.boundary = result.ring;
    state.boundaryId = crypto.randomUUID();
    state.study = { ...(state.pendingStudy || state.study), center: result.center };
    state.pendingStudy = null;
    state.radius = result.radius;
    state.shape = shape;
    state.loaded = false;
    state.raw = empty();
    state.data = empty();
    state.environment = null;
    state.selected = null;
    sectionPoints = [];
    stopDraw();
    busy(false, 'Area ready. Choose Load info.');
    renderMap();
    renderTree();
    if (state.rightOpen) renderInfo();
  }
  const special = new Set(['base', 'text', 'background', 'environment']);
  const featureLists = new WeakMap(),
    sceneDataKeys = new Map(),
    scenePaintKeys = new Map(),
    emptyFeatures = [];
  let sceneOrderKey = '',
    statisticsSource = null;
  function displayFeatures(l) {
    if (!leaf('base-site')?.visible) return [];
    if (l.group === 'environment')
      return overlayFeatures(l.key).map((f) => ({
        ...f,
        properties: { ...f.properties, overlay: l.key },
      }));
    const source = features();
    let lists = featureLists.get(source);
    if (!lists) {
      lists = new Map();
      featureLists.set(source, lists);
    }
    if (!lists.has(l.id))
      lists.set(
        l.id,
        source.filter((f) => matchesLayer(l, f)),
      );
    return lists.get(l.id);
  }
  function ensureSceneLayer(l) {
    const id = 'scene-' + l.id;
    if (mapSources.has(id)) return;
    map.addSource(id, { type: 'geojson', data: empty() });
    mapSources.add(id);
    const building = l.group === 'building' || l.group === 'building-info';
    map.addLayer(
      {
        id: id + '-fill',
        type: building ? 'fill-extrusion' : 'fill',
        source: id,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: building
          ? {
              'fill-extrusion-color': ['get', 'drawColor'],
              'fill-extrusion-height': state.is3d ? ['get', 'drawHeight'] : 0,
              'fill-extrusion-base': state.is3d ? ['get', 'drawBase'] : 0,
              'fill-extrusion-opacity': 1,
              'fill-extrusion-vertical-gradient': true,
            }
          : { 'fill-color': ['get', 'drawColor'], 'fill-opacity': 1 },
      },
      'area-outline',
    );
    map.addLayer(
      {
        id: id + '-line',
        type: 'line',
        source: id,
        filter: ['match', ['geometry-type'], ['LineString', 'Polygon'], true, false],
        paint: {
          'line-color': [
            'case',
            ['==', ['geometry-type'], 'Polygon'],
            l.stroke,
            ['get', 'drawColor'],
          ],
          'line-width': l.key === 'hierarchy' ? roadWidthExpression : l.width,
          'line-opacity': building ? 0 : 1,
        },
      },
      'area-outline',
    );
    map.addLayer(
      {
        id: id + '-point',
        type: 'circle',
        source: id,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 3,
          'circle-color': l.color,
          'circle-stroke-color': l.stroke,
          'circle-stroke-width': 0.5,
        },
      },
      'area-outline',
    );
    for (const suffix of ['fill', 'line', 'point']) mapLayers.add(id + '-' + suffix);
  }
  function renderMap() {
    enforceScientificStyles(state.groups);
    map.setLight({
      anchor: 'viewport',
      position: [1.5, 210, 35],
      color: '#ffffff',
      intensity: theme() === 'dark' ? 0.32 : 0.26,
    });
    if (!map.getSource('drawn-area')) return;
    map.setPaintProperty('background', 'background-color', getBasemapColours(theme()).ground);
    const ls = all();
    for (const l of ls) {
      if (special.has(l.group) && l.group !== 'environment') continue;
      if (l.key === 'caption') continue;
      const isVisible =
          !state.statisticsMap &&
          layerInSection(state.researchSection || 'setup', l) &&
          l.visible &&
          state.groups.find((g) => g.id === l.group)?.visible !== false,
        fs = isVisible ? displayFeatures(l) : emptyFeatures;
      if (!fs.length && !mapSources.has('scene-' + l.id)) continue;
      ensureSceneLayer(l);
      const id = 'scene-' + l.id,
        sourceStyle = JSON.stringify([l.color, l.stroke, l.ramp, theme()]),
        previous = sceneDataKeys.get(id);
      if (!previous || previous.features !== fs || previous.style !== sourceStyle) {
        const data = {
          type: 'FeatureCollection',
          features: fs.map((f) => ({
            type: 'Feature',
            id: f.id,
            geometry: f.geometry,
            properties: {
              id: f.id,
              drawWeight: roadLineWeight(f.properties),
              drawColor:
                l.group === 'building'
                  ? getBasemapColours(theme()).building3d
                  : layerColour(l, f, l.group === 'environment' ? fs : features()),
              drawHeight: visualHeight(f.properties),
              drawBase: f.properties.displayBase || 0,
            },
          })),
        };
        map.getSource(id).setData(data);
        sceneDataKeys.set(id, { features: fs, style: sourceStyle });
      }
      const paintKey = JSON.stringify([
        l.color,
        l.stroke,
        l.width,
        l.opacity,
        l.pattern,
        state.is3d,
      ]);
      if (scenePaintKeys.get(id) !== paintKey) {
        const building = l.group === 'building' || l.group === 'building-info';
        map.setPaintProperty(id + '-fill', building ? 'fill-extrusion-color' : 'fill-color', [
          'get',
          'drawColor',
        ]);
        map.setPaintProperty(
          id + '-fill',
          building ? 'fill-extrusion-opacity' : 'fill-opacity',
          building ? 1 : 1,
        );
        if (building) {
          map.setPaintProperty(
            id + '-fill',
            'fill-extrusion-height',
            state.is3d ? ['get', 'drawHeight'] : 0,
          );
          map.setPaintProperty(
            id + '-fill',
            'fill-extrusion-base',
            state.is3d ? ['get', 'drawBase'] : 0,
          );
        }
        map.setPaintProperty(id + '-line', 'line-color', [
          'case',
          ['==', ['geometry-type'], 'Polygon'],
          l.stroke,
          ['get', 'drawColor'],
        ]);
        map.setPaintProperty(
          id + '-line',
          'line-width',
          l.key === 'hierarchy' ? roadWidthExpression : l.width,
        );
        map.setPaintProperty(id + '-line', 'line-opacity', building ? 0 : 1);
        if (l.pattern === 'solid') map.setPaintProperty(id + '-line', 'line-dasharray', null);
        else
          map.setPaintProperty(
            id + '-line',
            'line-dasharray',
            l.pattern === 'dash' ? [4, 3] : [1, 2],
          );
        map.setPaintProperty(id + '-point', 'circle-color', l.color);
        scenePaintKeys.set(id, paintKey);
      }
      for (const suffix of ['fill', 'line', 'point']) {
        const visibility =
          isVisible && (suffix !== 'point' || state.showPoints !== false) ? 'visible' : 'none';
        if (map.getLayoutProperty(id + '-' + suffix, 'visibility') !== visibility)
          map.setLayoutProperty(id + '-' + suffix, 'visibility', visibility);
      }
    }
    // Layer order follows the same top-to-bottom order as the tree.
    const orderKey = ls.map((l) => l.id).join('|') + ':' + mapSources.size;
    if (sceneOrderKey !== orderKey) {
      sceneOrderKey = orderKey;
      for (const l of [...ls].reverse())
        for (const suffix of ['fill', 'line', 'point']) {
          const id = 'scene-' + l.id + '-' + suffix;
          if (map.getLayer(id)) map.moveLayer(id, 'area-outline');
        }
    }
    map.setPaintProperty('area-outline', 'line-color', '#ff5a5a');
    map.setPaintProperty('area-outline', 'line-width', state.loaded ? 1.2 : 1.4);
    map.setPaintProperty('area-outline', 'line-dasharray', state.loaded ? null : [5, 3]);
    map.setPaintProperty('area-fill', 'fill-color', leaf('base-site').color);
    $('grid-overlay').hidden = true;
    if (map.getLayer('screen-mask'))
      map.setLayoutProperty('screen-mask', 'visibility', state.boundary ? 'visible' : 'none');
    map.setPaintProperty('screen-mask', 'fill-color', getBasemapColours(theme()).outside);
    map.setPaintProperty('screen-mask', 'fill-opacity', 1);
    if (map.getLayer('country-outlines'))
      map.setLayoutProperty(
        'country-outlines',
        'visibility',
        leaf('boundary-country').visible ? 'visible' : 'none',
      );
    map.setLayoutProperty(
      'area-fill',
      'visibility',
      leaf('base-area').visible ? 'visible' : 'none',
    );
    map.setLayoutProperty(
      'area-outline',
      'visibility',
      leaf('base-area').visible ? 'visible' : 'none',
    );
    // A labelled raster cannot satisfy the colour-only map contract. Retain
    // it for city selection; after loading, use label-free source geometry if
    // vector provider tiles are unavailable.
    if (state.loaded && !map.getSource('basemap-reference')) {
      map.addSource('basemap-reference', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      for (const [id, type, kind, paint] of [
        ['land', 'fill', 'landuse', { 'fill-color': ['get', '_baseColour'] }],
        ['water', 'fill', 'water', { 'fill-color': ['get', '_baseColour'] }],
        ['road-casing', 'line', 'road', referenceRoadPaint(true, theme())],
        ['roads', 'line', 'road', referenceRoadPaint(false, theme())],
        [
          'buildings',
          'fill',
          'building',
          {
            'fill-color': basemapColours.building,
            'fill-outline-color': basemapColours.buildingEdge,
          },
        ],
      ])
        map.addLayer(
          {
            id: 'basemap-reference-' + id,
            type,
            source: 'basemap-reference',
            filter: ['==', ['get', 'kind'], kind],
            paint,
          },
          'area-fill',
        );
    }
    if (map.getSource('basemap-reference')) {
      if (map._urbanBasemapData !== state.data || map._urbanBasemapTheme !== theme()) {
        map.getSource('basemap-reference').setData({
          type: 'FeatureCollection',
          features: (state.data?.features || []).map((f) => ({
            ...f,
            properties: {
              ...f.properties,
              _baseColour: basemapFeatureColour(f.properties, theme()),
            },
          })),
        });
        map._urbanBasemapData = state.data;
        map._urbanBasemapTheme = theme();
        for (const [id, paint] of [
          ['road-casing', referenceRoadPaint(true, theme())],
          ['roads', referenceRoadPaint(false, theme())],
          [
            'buildings',
            {
              'fill-color': getBasemapColours(theme()).building,
              'fill-outline-color': getBasemapColours(theme()).buildingEdge,
            },
          ],
        ])
          for (const [property, value] of Object.entries(paint))
            map.setPaintProperty('basemap-reference-' + id, property, value);
      }
      for (const id of ['land', 'water', 'road-casing', 'roads', 'buildings'])
        map.setLayoutProperty(
          'basemap-reference-' + id,
          'visibility',
          state.loaded && state.basemap !== 'OpenFreeMap' ? 'visible' : 'none',
        );
    }
    if (map.getLayer('osm-basemap'))
      map.setLayoutProperty(
        'osm-basemap',
        'visibility',
        state.cityChosen &&
          !state.loaded &&
          leaf('background-default').visible &&
          !state.basemapLoading &&
          state.basemap !== 'OpenFreeMap'
          ? 'visible'
          : 'none',
      );
    drawLabels();
    const thematic =
      ls
        .filter((l) => layerInSection(state.researchSection || 'setup', l))
        .find(
          (l) =>
            l.visible &&
            state.groups.find((g) => g.id === l.group)?.visible !== false &&
            l.group === 'building-info' &&
            l.key !== 'caption',
        ) ||
      ls
        .filter((l) => layerInSection(state.researchSection || 'setup', l))
        .find((l) => l.visible && l.group === 'environment' && l.key !== 'caption');
    const fallback =
      ls.find((l) => l.visible && l.group === 'contour' && l.key === 'lines') ||
      ls.find(
        (l) => l.visible && ['traffic', 'businesses', 'facilities', 'green'].includes(l.group),
      );
    if (state.loaded && (thematic || fallback)) showLegend(thematic || fallback);
    else $('legend-box').hidden = true;
    renderStatisticsMap();
    renderAcademicOverlays();
    document.dispatchEvent(new Event('urban-research-update'));
  }
  function renderStatisticsMap() {
    for (const original of state.freeLayers || []) {
      if (/building/.test(original['source-layer'] || '') && map.getLayer('free-' + original.id))
        map.setLayoutProperty(
          'free-' + original.id,
          'visibility',
          state.loaded ? 'none' : 'visible',
        );
    }
    if (state.statisticsMap && state.statisticsMap.boundaryId !== state.boundaryId)
      state.statisticsMap = null;
    const d = state.statisticsMap,
      features = d?.features || emptyFeatures;
    if (!map.getSource('stat-map')) {
      map.addSource('stat-map', { type: 'geojson', data: empty() });
      map.addLayer(
        {
          id: 'stat-map-fill',
          type: 'fill-extrusion',
          source: 'stat-map',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'fill-extrusion-color': ['get', 'statColor'],
            'fill-extrusion-height': 0,
            'fill-extrusion-opacity': 1,
          },
        },
        'area-outline',
      );
      map.addLayer(
        {
          id: 'stat-map-line',
          type: 'line',
          source: 'stat-map',
          filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': ['get', 'statColor'], 'line-width': 4 },
        },
        'area-outline',
      );
      map.addLayer(
        {
          id: 'stat-map-point',
          type: 'circle',
          source: 'stat-map',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-color': ['get', 'statColor'], 'circle-radius': 5 },
        },
        'area-outline',
      );
    }
    if (statisticsSource !== features) {
      statisticsSource = features;
      map.getSource('stat-map').setData({ type: 'FeatureCollection', features });
    }
    map.setPaintProperty(
      'stat-map-fill',
      'fill-extrusion-height',
      state.is3d ? ['get', 'statHeight'] : 0,
    );
    for (const id of ['stat-map-fill', 'stat-map-line', 'stat-map-point'])
      map.setLayoutProperty(
        id,
        'visibility',
        d && (id !== 'stat-map-point' || state.showPoints !== false) ? 'visible' : 'none',
      );
    if (d) {
      $('legend-box').hidden = false;
      // Counts drawn map shapes (a multi-part building is several shapes), not buildings.
      $('legend-box').textContent =
        d.title + ' · ' + features.length.toLocaleString('en') + ' map shapes shown';
    }
  }
  function overlayFeatures(key) {
    if (!state.loaded) return [];
    if (key === 'shadow') {
      const s = solarAt(state.date, state.hour, state.study);
      return restrictClipped(
        shadows(occluders(state.data.features, true), s, state.study.center),
        state.boundary,
        state.study.center,
      ).features;
    }
    if (key === 'sunpath') {
      const c = state.study.center,
        ring = [];
      for (let h = 0; h <= 24; h += 0.25) {
        const solar = solarAt(state.date, h, state.study);
        if (solar.altitude > 0)
          ring.push(
            unproject(
              [
                solar.vector[0] * (90 - solar.altitude) * 2,
                solar.vector[1] * (90 - solar.altitude) * 2,
              ],
              c,
            ),
          );
      }
      return ring.length > 1
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }]
        : [];
    }
    if (key === 'wind' && state.climate) {
      const w = weatherHour(state.climate, state.date, state.hour);
      if (!Number.isFinite(w?.direction)) return [];
      const angle = ((w.direction + 180) * Math.PI) / 180,
        length =
          Math.sqrt(
            Math.max(
              1,
              siteOverview({ study: state.study, boundary: state.boundary, data: state.data })
                .siteArea,
            ),
          ) * 0.12,
        tip = [Math.sin(angle) * length, Math.cos(angle) * length],
        base = [-Math.sin(angle) * length, -Math.cos(angle) * length],
        a = [
          tip[0] - Math.sin(angle + 0.45) * length * 0.4,
          tip[1] - Math.cos(angle + 0.45) * length * 0.4,
        ],
        b = [
          tip[0] - Math.sin(angle - 0.45) * length * 0.4,
          tip[1] - Math.cos(angle - 0.45) * length * 0.4,
        ];
      return [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [base, tip, a, tip, b].map((p) => unproject(p, state.study.center)),
          },
        },
      ];
    }
    if (key === 'trees') return state.data.features.filter((f) => f.properties.natural === 'tree');
    if (key === 'walkshed') return state.walkshed || [];
    if (['sunhours', 'sky'].includes(key) && state.environment)
      return state.environment.cells.map((c) => {
        const a = c.size / 2,
          ring = [
            [-a, -a],
            [a, -a],
            [a, a],
            [-a, a],
            [-a, -a],
          ].map((p) => unproject([c.x + p[0], c.y + p[1]], state.study.center));
        return {
          type: 'Feature',
          properties: { value: key === 'sky' ? c.sky : c.hours },
          geometry: { type: 'Polygon', coordinates: [ring] },
        };
      });
    if (key === 'slope' && state.terrain)
      return state.terrain.cells
        .filter((c) => Number.isFinite(c.slope))
        .map((c) => {
          const a = c.size / 2;
          return {
            type: 'Feature',
            properties: { value: c.slope },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-a, -a],
                  [a, -a],
                  [a, a],
                  [-a, a],
                  [-a, -a],
                ].map((p) => unproject([c.x + p[0], c.y + p[1]], state.study.center)),
              ],
            },
          };
        });
    return [];
  }
  function drawLabels() {
    const canvas = $('map-labels'),
      rect = $('map-stage').getBoundingClientRect(),
      ratio = Math.min(2, devicePixelRatio || 1);
    const width = Math.round(rect.width * ratio),
      height = Math.round(rect.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.font = '10px Geist, Arial';
    ctx.fillStyle = theme() === 'light' ? '#333' : '#ddd';
    ctx.strokeStyle = theme() === 'light' ? '#fff' : '#1e1e1e';
    ctx.lineWidth = 3;
    let count = 0;
    const wanted = false;
    const contour = all().find((l) => l.group === 'contour' && l.key === 'lines' && l.visible);
    if (contour && !state.statisticsMap) {
      const occupied = [];
      for (const f of displayFeatures(contour)) {
        const coords = f.geometry.coordinates;
        if (f.geometry.type !== 'LineString' || !Number.isFinite(f.properties.ele)) continue;
        for (const t of [0.5, 0.25, 0.75]) {
          const p = map.project(coords[Math.floor((coords.length - 1) * t)]);
          if (
            p.x < 25 ||
            p.x > rect.width - (innerWidth > 820 ? 390 : 30) ||
            p.y < 25 ||
            p.y > rect.height - 30 ||
            occupied.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 85)
          )
            continue;
          const label = Number(f.properties.ele).toFixed(0) + ' m';
          ctx.strokeText(label, p.x, p.y);
          ctx.fillText(label, p.x, p.y);
          occupied.push(p);
          break;
        }
        if (occupied.length >= 40) break;
      }
    }
    if (state.showNames !== true) return;
    for (const f of state.statisticsMap?.features || features()) {
      const name = f.properties.name;
      if (!name) continue;
      const g = f.geometry,
        p =
          g.type === 'Point'
            ? g.coordinates
            : g.type === 'LineString'
              ? g.coordinates[Math.floor(g.coordinates.length / 2)]
              : g.coordinates[0][0],
        screen = map.project(p);
      if (
        screen.x < 280 ||
        screen.x > rect.width - 30 ||
        screen.y < 15 ||
        screen.y > rect.height - 25
      )
        continue;
      ctx.strokeText(name, screen.x, screen.y);
      ctx.fillText(name, screen.x, screen.y);
      if (++count > 45) break;
    }
  }
  function renderTree() {
    enforceScientificStyles(state.groups);
    const fs = features();
    $('layer-tree').innerHTML = state.groups
      .map((g) => ({
        ...g,
        leaves: g.leaves.filter((l) => layerInSection(state.researchSection || 'setup', l)),
      }))
      .filter((g) => g.leaves.length)
      .map(
        (g) =>
          '<div class="layer-group" data-group="' +
          g.id +
          '"><div class="layer-row group" draggable="true" data-row="' +
          g.id +
          '"><button class="fold" data-fold="' +
          g.id +
          '" aria-label="' +
          (g.open ? 'Collapse ' : 'Expand ') +
          esc(g.title) +
          '">' +
          (g.open ? '▼' : '▶') +
          '</button><input type="checkbox" data-group-visible="' +
          g.id +
          '" aria-label="Show ' +
          esc(g.title) +
          '" ' +
          (g.visible !== false ? 'checked' : '') +
          '><span class="layer-name">' +
          esc(g.title) +
          '</span></div><div ' +
          (g.open ? '' : 'hidden') +
          '>' +
          g.leaves
            .map((l) => {
              const need =
                layerRequirement(l, fs) ||
                (!state.loaded && ['environment', 'building-info', 'cadastre'].includes(l.group)
                  ? 'Load info first.'
                  : null);
              return (
                '<div class="layer-row leaf ' +
                (need ? 'locked' : '') +
                '" draggable="true" data-variable-tier="' +
                variableTier(l) +
                '" data-row="' +
                l.id +
                '" title="' +
                esc(need || '') +
                '"><input type="checkbox" data-visible="' +
                l.id +
                '" aria-label="Show ' +
                esc(l.name) +
                '" ' +
                (l.visible ? 'checked' : '') +
                ' ' +
                (need ? 'disabled' : '') +
                '><span class="layer-drag" aria-hidden="true" title="Drag to reorder">⠿</span><span class="variable-tier">T' +
                variableTier(l) +
                '</span><span class="layer-name" data-rename="' +
                l.id +
                '">' +
                esc(l.name) +
                '</span><button data-rename-action="' +
                l.id +
                '" aria-label="Rename ' +
                esc(l.name) +
                '" title="Rename layer">✎</button><button class="swatch" data-style="' +
                l.id +
                '" title="Edit ' +
                esc(l.name) +
                ' style" aria-label="Edit ' +
                esc(l.name) +
                ' style" style="background:' +
                (l.swatch || l.color) +
                ';border:' +
                (l.swatchBorder || '1px solid ' + l.stroke) +
                '"></button></div>'
              );
            })
            .join('') +
          '</div></div>',
      )
      .join('');
    document
      .querySelectorAll('[data-rename-action]')
      .forEach(
        (b) =>
          (b.onclick = () =>
            document
              .querySelector('[data-rename="' + b.dataset.renameAction + '"]')
              .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))),
      );
    document.querySelectorAll('[data-group-visible]').forEach((e) => {
      const g = state.groups.find((g) => g.id === e.dataset.groupVisible),
        shown = g.leaves.filter((l) => layerInSection(state.researchSection || 'setup', l)),
        count = shown.filter((l) => l.visible).length;
      e.indeterminate = g.visible !== false && count > 0 && count < shown.length;
      e.checked = g.visible !== false && count > 0;
    });
    document.querySelectorAll('[data-fold]').forEach(
      (b) =>
        (b.onclick = () => {
          const g = state.groups.find((g) => g.id === b.dataset.fold);
          g.open = !g.open;
          renderTree();
        }),
    );
    document.querySelectorAll('[data-visible]').forEach(
      (e) =>
        (e.onchange = async () => {
          const l = leaf(e.dataset.visible);
          l.visible = e.checked;
          if (l.group === 'building-info' && l.key !== 'caption' && l.visible)
            for (const other of all().filter(
              (x) => x.group === 'building-info' && x !== l && x.key !== 'caption',
            ))
              other.visible = false;
          try {
            await ensureLayer(l);
            showLegend(l);
          } catch (err) {
            l.visible = false;
            tell(err.message);
          }
          renderMap();
          renderTree();
          if (state.rightOpen) renderInfo();
        }),
    );
    document
      .querySelectorAll('[data-rename-action]')
      .forEach(
        (b) =>
          (b.onclick = () =>
            document
              .querySelector('[data-rename="' + b.dataset.renameAction + '"]')
              .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))),
      );
    document.querySelectorAll('[data-group-visible]').forEach(
      (e) =>
        (e.onchange = () => {
          const g = state.groups.find((g) => g.id === e.dataset.groupVisible);
          g.visible = e.checked;
          renderMap();
          renderTree();
        }),
    );
    document
      .querySelectorAll('[data-style]')
      .forEach((b) => (b.onclick = () => editLayer(leaf(b.dataset.style))));
    document.querySelectorAll('[data-rename]').forEach(
      (name) =>
        (name.ondblclick = () => {
          const l = leaf(name.dataset.rename),
            input = document.createElement('input');
          input.value = l.name;
          input.maxLength = 60;
          name.replaceChildren(input);
          input.focus();
          input.select();
          const save = () => {
            l.name = input.value.trim() || l.name;
            renderTree();
          };
          input.onblur = save;
          input.onkeydown = (e) => {
            if (e.key === 'Enter') input.blur();
            if (e.key === 'Escape') {
              input.value = l.name;
              input.blur();
            }
          };
        }),
    );
    document.querySelectorAll('[data-row]').forEach((row) => {
      row.ondragstart = (e) => {
        dragId = row.dataset.row;
        e.dataTransfer.setData('text/plain', dragId);
      };
      row.ondragover = (e) => {
        e.preventDefault();
        row.classList.add('drag-over');
      };
      row.ondragleave = () => row.classList.remove('drag-over');
      row.ondrop = (e) => {
        e.preventDefault();
        const target = row.dataset.row,
          g0 = state.groups.find((g) => g.id === dragId),
          g1 = state.groups.find((g) => g.id === target);
        if (g0 && g1) {
          state.groups.splice(state.groups.indexOf(g0), 1);
          state.groups.splice(state.groups.indexOf(g1), 0, g0);
        } else {
          const from = leaf(dragId),
            to = leaf(target);
          if (from && to && from.group === to.group) {
            const g = state.groups.find((g) => g.id === from.group);
            g.leaves.splice(g.leaves.indexOf(from), 1);
            g.leaves.splice(g.leaves.indexOf(to), 0, from);
          }
        }
        renderTree();
        renderMap();
      };
    });
  }
  function editLayer(l) {
    editorLayer = l;
    for (const id of ['layer-fill', 'layer-stroke', 'layer-opacity']) {
      $(id).disabled = lockedScientificStyle(l) || id === 'layer-opacity';
      $(id).title =
        id === 'layer-opacity'
          ? 'Map elements are always fully opaque.'
          : lockedScientificStyle(l)
            ? 'Scientific encoding is fixed; quantity and category meanings are preserved.'
            : '';
    }
    $('editor-title').textContent = l.name.toUpperCase();
    $('layer-fill').value = l.color;
    $('layer-stroke').value = l.stroke;
    $('layer-width').value = l.width;
    $('layer-opacity').value = l.opacity;
    $('layer-pattern').value = l.pattern;
    $('layer-editor').hidden = false;
  }
  function showLegend(l) {
    if (!l.visible) {
      $('legend-box').hidden = true;
      return;
    }
    const rows = layerLegend(
      l,
      l.group === 'environment' ? displayFeatures(l) : features(),
      all().filter((x) => x.group === l.group),
    );
    $('legend-box').innerHTML =
      '<h4>' +
      esc(['businesses', 'facilities'].includes(l.group) ? 'Mapped places' : l.name) +
      '</h4>' +
      rows
        .map((r) => '<div><i style="background:' + r.color + '"></i>' + esc(r.name) + '</div>')
        .join('');
    $('legend-box').hidden = false;
  }

  function pauseBackground() {
    clearTimeout(environmentTimer);
    jobs.cancel();
    layerGeneration++;
    layerRequest?.abort();
    layerRequest = null;
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      $('play-time').textContent = '▶';
    }
  }
  async function ensureLayer(l) {
    if (!l.visible) return;
    if (!state.loaded) throw Error('Select and load a site first.');
    layerRequest?.abort();
    layerRequest = new AbortController();
    const signal = layerRequest.signal,
      token = ++layerGeneration;
    if (l.id === 'boundary-country' && !world) {
      world = await fetch('countries.geojson', { signal }).then((r) => r.json());
      map.getSource('country-context').setData(world);
    }
    if (l.group === 'contour' && ['lines', 'elevation'].includes(l.key) && !state.contours) {
      const rev = state.revision;
      const result = await loadSiteContours(state.study, state.boundary, { signal });
      if (token !== layerGeneration || rev !== state.revision) return;
      state.contours = result;
      state.terrain = { cells: result.cells, source: result.source, method: result.method };
      l.color = l.stroke = theme() === 'light' ? '#3b4943' : '#c4d2c7';
      l.width = 1.8;
      l.ramp = null;
      state.data = {
        ...state.data,
        features: [
          ...state.data.features.filter((f) => f.properties.kind !== 'contour'),
          ...result.features,
        ],
      };
    }
    const need = layerRequirement(l, features());
    if (need && !(l.group === 'contour' && state.contours)) throw Error(need);
    if (['sunhours', 'sky'].includes(l.key) && l.group === 'environment') {
      if (!state.environment) {
        tell('Calculating the selected diagram…', true);
        const rev = state.revision,
          date = state.date,
          result = await jobs.run('map-environment', scene());
        if (token !== layerGeneration || rev !== state.revision || date !== state.date) return;
        state.environment = result;
        $('map-message').hidden = true;
      }
    }
    if (['wind', 'radiation'].includes(l.key) && l.group === 'environment' && !state.climate) {
      const rev = state.revision,
        result = await loadEPW(state.study, { signal });
      if (token !== layerGeneration || rev !== state.revision) return;
      state.climate = result;
      tell('Station typical-year weather loaded.');
    }
    if (l.id === 'environment-slope' && !state.terrain) {
      tell('Loading terrain samples…', true);
      const rev = state.revision,
        result = await loadTerrain(state.study, state.boundary, { signal });
      if (token !== layerGeneration || rev !== state.revision) return;
      state.terrain = result;
      $('map-message').hidden = true;
    }
    if (l.id === 'environment-walkshed') {
      const g = graph(
          state.data.features,
          solarAt(state.date, state.hour, state.study),
          occluders(state.data.features, true),
          state.study.center,
          false,
        ),
        n = nearest(g, state.study.center);
      if (n.id === null) throw Error('No mapped walking network is available.');
      const result = search(g, n.id, null, 0, 800);
      state.walkshed = g.edges
        .filter((e) => result.dist.has(e.a) && result.dist.has(e.b))
        .map((e) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: e.coords },
        }));
    }
  }
  async function loadInfo(refresh = false) {
    if (!state.boundary) return tell('Draw an area first.');
    assertSiteScope(state.boundary, state.study.id);
    loadController?.abort();
    loadController = new AbortController();
    const rev = ++state.revision;
    busy(true, refresh ? 'Refreshing live data…' : 'Loading area information…');
    try {
      const target = { ...state.study, bbox: bbox(state.boundary) },
        enrichmentTask = loadBuildingEnrichment(state.study, state.boundary, {
          signal: loadController.signal,
        }).then(
          (value) => ({ value }),
          (error) => ({ error }),
        ),
        rawBase = await acquireSite(target, loadController.signal, { refresh, buffer: 250 });
      if (rev !== state.revision) return;
      let raw = rawBase;
      try {
        $('area-status').textContent = 'Loading building coverage for this site…';
        const enriched = await enrichmentTask;
        if (enriched.error) throw enriched.error;
        const enrichment = enriched.value;
        if (rev !== state.revision) return;
        raw = mergeBuildingEnrichment(rawBase, enrichment, state.study, state.boundary);
      } catch (error) {
        if (loadController.signal.aborted) return;
        raw = {
          ...rawBase,
          metadata: { ...rawBase.metadata, buildingSourceWarning: error.message },
        };
      }
      const data = prepareSite(raw, state.boundary, state.study);
      resetResearchResults();
      state.raw = raw;
      state.data = data;
      state.loaded = true;
      state.is3d = true;
      state.projection = 'isometric';
      state.environment = null;
      state.terrain = null;
      state.contours = null;
      state.climate = null;
      state.selected = null;
      state.diagrams = [];
      addDiagram(false);
      renderMap();
      renderTree();
      setRight(true);
      fit();
      busy(
        false,
        fmt(data.features.length) +
          ' features · ' +
          (data.metadata.acquiredAt?.slice(0, 10) || 'date not supplied'),
      );
      if (!data.features.length)
        tell('No mapped features returned. Try another area or upload GeoJSON.');
    } catch (e) {
      if (rev === state.revision) {
        busy(false, 'Load failed. Existing geometry retained.', true);
        tell(e.message);
      }
    }
  }
  function addDiagram(announce = true) {
    const id = crypto.randomUUID(),
      name = 'Diagram ' + (state.diagrams.length + 1),
      d = {
        id,
        name,
        date: new Date().toISOString(),
        groups: structuredClone(state.groups),
        studyDate: state.date,
        hour: state.hour,
        view: {
          center: map.getCenter().toArray(),
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        },
      };
    state.diagrams.push(d);
    state.activeDiagram = id;
    if (state.diagrams.length > 20) state.diagrams.shift();
    if (announce) tell(name + ' saved to this project.');
    return d;
  }
  function diagramScenes() {
    return state.diagrams.map((d) => ({
      name: d.name,
      scene: {
        ...scene(),
        groups: d.groups,
        layers: d.groups.flatMap((g) => g.leaves),
        date: d.studyDate,
        time: d.hour + ' solar hours',
      },
    }));
  }
  function renderDiagramList() {
    const d = state.diagrams.find((d) => d.id === state.activeDiagram);
    $('info-content').innerHTML =
      '<div class="file-tools"><button id="diagram-export" class="primary">Export</button><button id="diagram-export-all">Export all</button></div><div class="file-heading">PROJECT</div><div class="file-list"><div class="file-row on"><span class="file-name" id="project-name">' +
      esc(state.projectName) +
      '</span><span class="file-date">' +
      new Date().toLocaleDateString('en', { month: '2-digit', day: '2-digit' }) +
      '</span></div></div><div class="file-heading">DIAGRAM</div><div class="file-list">' +
      state.diagrams
        .map(
          (d) =>
            '<div class="file-row ' +
            (d.id === state.activeDiagram ? 'on' : '') +
            '" data-diagram="' +
            d.id +
            '" draggable="true"><span>▧</span><span class="file-name" data-diagram-name="' +
            d.id +
            '">' +
            esc(d.name) +
            '</span><span class="file-date">' +
            new Date(d.date).toLocaleTimeString('en', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }) +
            '</span><button data-delete-diagram="' +
            d.id +
            '" aria-label="Delete ' +
            esc(d.name) +
            '">×</button></div>',
        )
        .join('') +
      '</div><button id="add-diagram" class="diagram-add">+ Save current diagram</button>';
    $('diagram-export').onclick = () => safeExport();
    $('diagram-export-all').onclick = () => {
      try {
        exportUI.open(null, diagramScenes());
      } catch (e) {
        tell(e.message);
      }
    };
    $('add-diagram').onclick = () => {
      addDiagram();
      renderInfo();
    };
    $('project-name').ondblclick = (e) => {
      const input = document.createElement('input');
      input.value = state.projectName;
      input.maxLength = 80;
      e.currentTarget.replaceChildren(input);
      input.focus();
      input.select();
      input.onblur = () => {
        state.projectName = input.value.trim() || 'New project';
        renderInfo();
      };
      input.onkeydown = (e) => {
        if (e.key === 'Enter') input.blur();
      };
    };
    document.querySelectorAll('[data-diagram]').forEach((e) => {
      e.onclick = (event) => {
        if (event.target.closest('[data-delete-diagram]')) return;
        const d = state.diagrams.find((x) => x.id === e.dataset.diagram);
        state.activeDiagram = d.id;
        applyStyle(d.groups);
        state.date = d.studyDate;
        state.hour = d.hour;
        $('study-date').value = state.date;
        $('study-hour').value = state.hour;
        syncDateControls();
        map.jumpTo(d.view);
        state.is3d = d.view.pitch > 0;
        updateModeButtons();
        renderMap();
        renderInfo();
      };
      e.ondragstart = (event) =>
        event.dataTransfer.setData('application/urban-diagram', e.dataset.diagram);
      e.ondragover = (event) => event.preventDefault();
      e.ondrop = (event) => {
        event.preventDefault();
        const from = state.diagrams.find(
            (d) => d.id === event.dataTransfer.getData('application/urban-diagram'),
          ),
          to = state.diagrams.find((d) => d.id === e.dataset.diagram);
        if (from && to && from !== to) {
          state.diagrams.splice(state.diagrams.indexOf(from), 1);
          state.diagrams.splice(state.diagrams.indexOf(to), 0, from);
          renderInfo();
        }
      };
    });
    document.querySelectorAll('[data-diagram-name]').forEach(
      (e) =>
        (e.ondblclick = (event) => {
          event.stopPropagation();
          const d = state.diagrams.find((x) => x.id === e.dataset.diagramName),
            input = document.createElement('input');
          input.value = d.name;
          input.maxLength = 60;
          e.replaceChildren(input);
          input.focus();
          input.select();
          input.onclick = (event) => event.stopPropagation();
          input.onblur = () => {
            d.name = input.value.trim() || d.name;
            renderInfo();
          };
          input.onkeydown = (event) => {
            if (event.key === 'Enter') input.blur();
          };
        }),
    );
    document.querySelectorAll('[data-delete-diagram]').forEach(
      (b) =>
        (b.onclick = (e) => {
          e.stopPropagation();
          state.diagrams = state.diagrams.filter((d) => d.id !== b.dataset.deleteDiagram);
          state.activeDiagram = state.diagrams[0]?.id || null;
          renderInfo();
        }),
    );
  }
  function saveStyle() {
    download(
      JSON.stringify(
        { application: 'UrbanMorphosStyle', version: 1, groups: state.groups },
        null,
        2,
      ),
      'urban-morphos-style.json',
    );
  }
  function applyStyle(groups) {
    if (!Array.isArray(groups)) throw Error('Style layer data is invalid.');
    const ids = new Map(all().map((l) => [l.id, l]));
    for (const g of groups) {
      const targetGroup = state.groups.find((x) => x.id === g.id);
      if (targetGroup && typeof g.visible === 'boolean') targetGroup.visible = g.visible;
    }
    for (const g of groups)
      for (const l of g.leaves || []) {
        const target = ids.get(l.id);
        if (!target) continue;
        if (/^#[\da-f]{6}$/i.test(l.color || '')) target.color = l.color;
        if (/^#[\da-f]{6}$/i.test(l.stroke || '')) target.stroke = l.stroke;
        if (Number.isFinite(l.width)) target.width = Math.max(0.2, Math.min(8, l.width));
        if (Number.isFinite(l.opacity)) target.opacity = Math.max(0, Math.min(100, l.opacity));
        if (['solid', 'dash', 'dot'].includes(l.pattern)) target.pattern = l.pattern;
        if (typeof l.name === 'string') target.name = l.name.slice(0, 60);
        if (typeof l.visible === 'boolean' && !layerRequirement(target, features()))
          target.visible = l.visible;
      }
    renderMap();
    renderTree();
  }
  async function upload(file, saved = null) {
    if (!file && !saved) return;
    try {
      if (file && file.size > 40 * 1024 * 1024) throw Error('Choose a file smaller than 40 MB.');
      let value = saved || JSON.parse(await file.text());
      if (saved) {
        citySelect.value = value.study.parentCityId || value.study.id;
        enterSelectedCity();
      }
      if (value.schema === 'urban-morphos-protocol-1') value = await restoreResearchProtocol(value);
      if (value.application === 'UrbanMorphosStyle') {
        applyStyle(value.groups);
        tell('Style loaded.');
        return;
      }
      if (value.application === 'UrbanMorphos') {
        validateProject(value);
        const study = { ...studyCity(value.study?.id || state.study.id), ...value.study };
        assertSiteScope(value.boundary, study.id);
        const raw = value.researchProtocolImport
            ? structuredClone(value.data)
            : fromGeoJSON(value.data, study),
          data = saved?.preparedData || prepareSite(raw, value.boundary, study);
        resetResearchResults();
        state.revision++;
        state.study = study;
        state.raw = raw;
        state.data = data;
        state.workflow = value.workflow || null;
        if (state.workflow) rebaseRestoredRuns(state, value.workflowInputRevision);
        state.savedShadeMaps = value.savedShadeMaps || [];
        state.localStudyId = null;
        state.boundary = value.boundary;
        state.boundaryId = value.boundaryId || crypto.randomUUID();
        state.loaded = true;
        state.is3d = true;
        state.projection = 'isometric';
        state.date = /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? value.date : state.date;
        state.hour = Number.isFinite(value.hour) ? Math.max(0, Math.min(23.5, value.hour)) : 12;
        $('study-date').value = state.date;
        $('study-hour').value = state.hour;
        boundarySource();
        applyStyle(value.groups || []);
        state.diagrams = Array.isArray(value.diagrams)
          ? value.diagrams
              .filter(
                (d) =>
                  typeof d.name === 'string' &&
                  Array.isArray(d.groups) &&
                  d.view &&
                  typeof d.id === 'string',
              )
              .slice(0, 20)
          : [];
        if (value.countCalibration)
          state.flowCalibration = { boundaryId: state.boundaryId, rows: value.countCalibration };
        if (value.designTest) state.designTestResult = value.designTest;
        if (value.analysisEvidence)
          state.analysisEvidence = Object.fromEntries(
            Object.entries(value.analysisEvidence).map(([k, v]) => [
              k,
              { ...v, siteKey: state.boundaryId + ':' + state.revision },
            ]),
          );
        if (value.workspace) {
          state.windDate = /^\d{4}-\d{2}-\d{2}$/.test(value.workspace.windDate)
            ? value.workspace.windDate
            : null;
          state.selectedCut = Math.max(0, Math.min(2, Number(value.workspace.selectedCut) || 0));
          state.projection = ['plan', 'perspective', 'isometric'].includes(
            value.workspace.projection,
          )
            ? value.workspace.projection
            : 'plan';
        }
        if (value.studyProtocol)
          state.studyProtocol = { ...value.studyProtocol, boundaryId: state.boundaryId };
        if (value.researchArtifacts?.records)
          state.academicShadeRecords = value.researchArtifacts.records;
        if (value.researchArtifacts)
          state.researchArtifacts = {
            ...value.researchArtifacts,
            siteKey: state.boundaryId + ':' + state.revision,
          };
        state.projectName =
          typeof value.projectName === 'string' ? value.projectName.slice(0, 80) : 'New project';
        if (saved?.precomputed) {
          // Keep the decoded object itself: spreading it would read (and so parse) every
          // lazily stored result at once. It is freshly decoded and owned by this load.
          state.savedAnalyses = Object.defineProperty(value.precomputed, 'siteKey', {
            value: state.boundaryId + ':' + state.revision,
            writable: true,
            configurable: true,
            enumerable: true,
          });
          if (value.precomputed.overview) primeSiteOverview(state, value.precomputed.overview);
          state.shape = value.shape || 'circle';
          state.radius = Number.isFinite(value.radius) ? value.radius : 2000;
          state.climate = value.climate;
          state.windDate = value.precomputed.windDate;
          state.researchStreet = value.precomputed.street;
          state.researchStreetSiteKey = state.boundaryId + ':' + state.revision;
        }
        if (value.latestShadeStudy) state.latestShadeStudy = value.latestShadeStudy;
        if (!state.diagrams.length) addDiagram(false);
        state.activeDiagram = state.diagrams[0].id;
        if (value.view) map.jumpTo(value.view);
        setRight(true);
        tell('Project loaded.');
      } else {
        const raw = fromGeoJSON(value, state.study);
        resetResearchResults();
        state.revision++;
        if (!state.boundary) {
          const coords = raw.features.flatMap((f) =>
              f.geometry.type === 'Point'
                ? [f.geometry.coordinates]
                : f.geometry.type === 'LineString'
                  ? f.geometry.coordinates
                  : f.geometry.coordinates.flat(),
            ),
            xs = coords.map((p) => p[0]),
            ys = coords.map((p) => p[1]),
            minX = Math.min(...xs),
            maxX = Math.max(...xs),
            minY = Math.min(...ys),
            maxY = Math.max(...ys),
            dx = Math.max(0.001, (maxX - minX) * 0.05),
            dy = Math.max(0.001, (maxY - minY) * 0.05);
          const candidate = [
            [minX - dx, minY - dy],
            [maxX + dx, minY - dy],
            [maxX + dx, maxY + dy],
            [minX - dx, maxY + dy],
            [minX - dx, minY - dy],
          ];
          assertSiteScope(candidate, state.study.id);
          state.boundary = candidate;
          state.study = { ...state.study, center: [(minX + maxX) / 2, (minY + maxY) / 2] };
          state.boundaryId = crypto.randomUUID();
        }
        assertSiteScope(state.boundary, state.study.id);
        state.data = prepareSite(raw, state.boundary, state.study);
        state.raw = raw;
        state.loaded = true;
        state.is3d = true;
        state.projection = 'isometric';
        state.diagrams = [];
        addDiagram(false);
        boundarySource();
        renderMap();
        renderTree();
        setRight(true);
        fit();
        tell('Geometry uploaded.');
      }
    } catch (e) {
      tell(e.message);
      if (saved) throw e;
    }
  }
  function activateInfo(id) {
    state.info = id;
    setRight(true);
    document
      .querySelectorAll('[data-info]')
      .forEach((b) => b.classList.toggle('on', b.dataset.info === id));
  }
  const row = (label, value) =>
    '<div class="info-row"><span>' +
    esc(label) +
    '</span><strong>' +
    esc(value) +
    '</strong></div>';
  function renderInfo() {
    if (fidelity?.render()) return;
    const container = $('info-content');
    if (!state.loaded) {
      container.innerHTML = '<p>Draw an area and choose Load info.</p>';
      return;
    }
    const buildings = state.data.features.filter(
        (f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon',
      ),
      overview = siteOverview({ study: state.study, boundary: state.boundary, data: state.data }),
      heights = buildings
        .filter((f) => !f.properties.heightProxy)
        .map((f) => f.properties.displayHeight);
    const metrics =
      '<div class="info-section"><h3>Area information</h3>' +
      row('Site area', siteLabel(state.boundary, state.study.center, state.units === 'imperial')) +
      row('Building footprints / parts', fmt(buildings.length)) +
      row('Building coverage', fmt(overview.coverage, 1) + '%') +
      row('Median building height', unitLength(median(heights))) +
      row('Street length', unitLength(overview.roadLength)) +
      '</div>';
    let selected = '';
    if (state.selected) {
      const f = state.selected,
        p = f.properties;
      selected =
        '<div class="info-section"><h3>' +
        esc(p.name || p.highway || p.kind) +
        '</h3>' +
        row('Object', f.id) +
        row('Height', p.kind === 'building' && !p.heightProxy ? unitLength(p.displayHeight) : '—') +
        row('Footprint', p.metrics.area ? fmt(p.metrics.area.value) + ' m²' : '—') +
        row('Use', buildingUse(p)) +
        row('Last edited', p.sourceFeatureUpdatedAt || '—') +
        '</div>';
    }
    if (state.info === 'diagram') {
      renderDiagramList();
    } else if (state.info === 'ratios') {
      const counts = new Map();
      for (const f of buildings) {
        const use = buildingUse(f.properties);
        counts.set(use, (counts.get(use) || 0) + 1);
      }
      container.innerHTML =
        '<div class="info-section"><h3>Building use</h3><div class="ratio-bar">' +
        [...counts]
          .map(
            ([key, n]) =>
              '<i style="width:' +
              (n / (buildings.length || 1)) * 100 +
              '%;background:' +
              useColors[key] +
              '"></i>',
          )
          .join('') +
        '</div>' +
        [...counts]
          .map(([key, n]) =>
            row(key, fmt(n) + ' / ' + fmt((n / (buildings.length || 1)) * 100, 1) + '%'),
          )
          .join('') +
        '</div>' +
        metrics;
    } else if (state.info === 'analysis') {
      container.innerHTML =
        '<div class="info-section"><h3>ENVIRONMENT ANALYSIS</h3><div class="tool-list">' +
        state.groups
          .find((g) => g.id === 'environment')
          .leaves.filter((l) => l.key !== 'caption')
          .map((l) => {
            const need = layerRequirement(l, features());
            return (
              '<button data-analysis="' +
              l.id +
              '" ' +
              (need ? 'title="' + esc(need) + '"' : '') +
              '><span>' +
              esc(l.name) +
              '</span><small>' +
              (need ? 'Requires data / method' : l.visible ? 'On' : 'Calculate') +
              '</small></button>'
            );
          })
          .join('') +
        '</div></div>' +
        (state.environment
          ? '<div class="info-section"><h3>Solar / sky-view method</h3><p>' +
            esc(state.environment.method) +
            '</p></div>'
          : '') +
        (state.climate ? weatherSummary() : '');
      document.querySelectorAll('[data-analysis]').forEach(
        (b) =>
          (b.onclick = async () => {
            const l = leaf(b.dataset.analysis);
            try {
              const need = layerRequirement(l, features());
              if (need) throw Error(need);
              l.visible = !l.visible;
              await ensureLayer(l);
              showLegend(l);
              renderMap();
              renderTree();
              renderInfo();
            } catch (e) {
              l.visible = false;
              tell(e.message);
            }
          }),
      );
    } else if (state.info === 'explode') {
      const options = all().filter(
        (l) =>
          !['base', 'text', 'background', 'environment'].includes(l.group) &&
          l.key !== 'caption' &&
          layerHasFeatures(l, features()),
      );
      container.innerHTML =
        '<div class="info-section"><h3>EXPLODE</h3><div class="tool-list">' +
        options
          .map(
            (l) =>
              '<label><input type="checkbox" data-explode="' +
              l.id +
              '" ' +
              (explodeSelection.has(l.id) ? 'checked' : '') +
              '> ' +
              esc(l.name) +
              '</label>',
          )
          .join('') +
        '</div><div id="explode-preview" class="diagram-thumb"></div><button id="export-explode" class="wide">Export selected stack</button></div>';
      document.querySelectorAll('[data-explode]').forEach(
        (e) =>
          (e.onchange = () => {
            e.checked
              ? explodeSelection.add(e.dataset.explode)
              : explodeSelection.delete(e.dataset.explode);
            drawExplode();
          }),
      );
      $('export-explode').onclick = () => safeExport(explodeDiagram());
      drawExplode();
    } else if (state.info === 'section') {
      container.innerHTML =
        '<div class="info-section"><h3>SECTION</h3><p>Draw a line across the map. Building intersections are displayed along that line using available numeric heights.</p><button id="pick-section" class="primary wide">Draw section line</button><div id="section-preview" class="diagram-thumb">' +
        (sectionSVG?.svg || '') +
        '</div><button id="export-section" class="wide" ' +
        (sectionSVG ? '' : 'disabled') +
        '>Export section</button></div>';
      $('pick-section').onclick = () => {
        sectionMode = true;
        sectionPoints = [];
        tell('Click two map points to define the section.', true);
        if (innerWidth <= 820) $('info-panel').classList.remove('mobile-open');
      };
      $('export-section').onclick = () => safeExport(sectionSVG);
    } else if (state.info === 'report') {
      container.innerHTML =
        metrics +
        '<div class="info-section"><h3>Sources</h3>' +
        row('Source', state.data.metadata.source || 'Geometry input') +
        row('Acquired', state.data.metadata.acquiredAt?.slice(0, 19) || '—') +
        '<p>' +
        esc(state.data.metadata.sourceURL || '') +
        '</p><button id="report-download" class="primary wide">Download site report</button></div>';
      $('report-download').onclick = () =>
        download(
          JSON.stringify(
            {
              site: state.study,
              boundaryId: state.boundaryId,
              date: state.date,
              area_m2: overview.siteArea,
              building_units: buildings.length,
              coverage_percent: overview.coverage,
              median_height_m: median(heights),
              road_length_m: overview.roadLength,
              source: state.data.metadata,
            },
            null,
            2,
          ),
          state.study.id + '-site-report.json',
        );
    }
  }
  function weatherSummary() {
    const c = state.climate,
      rowData = weatherHour(c, state.date, state.hour);
    return (
      '<div class="info-section"><h3>' +
      esc(c.station) +
      '</h3>' +
      row('Temperature', fmt(rowData?.temperature, 1) + ' °C') +
      row('Wind', fmt(rowData?.speed, 1) + ' m/s') +
      row('Wind direction', fmt(rowData?.direction) + '°') +
      row('Relative humidity', fmt(rowData?.humidity) + '%') +
      '<p>EPW station typical-year weather. This is not a street-level airflow simulation.</p></div>'
    );
  }
  function explodeDiagram() {
    const ls = all().filter(
      (l) => explodeSelection.has(l.id) && layerHasFeatures(l, features()),
    );
    if (!ls.length) return diagramSVG(scene());
    const height = 230 + ls.length * 115,
      bg = theme() === 'light' ? '#fff' : '#1a1a1a',
      color = theme() === 'light' ? '#333' : '#ddd';
    const content = ls
      .map((l, i) => {
        const p = diagramSVG(scene(), l),
          inner = p.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
        return (
          '<g transform="translate(30 ' +
          (height - 190 - i * 115) +
          ') matrix(.65,-.18,.35,.18,0,0)">' +
          inner +
          '</g><text x="420" y="' +
          (height - 70 - i * 115) +
          '" font-family="Arial" font-size="11" fill="' +
          color +
          '">' +
          esc(l.name) +
          '</text>'
        );
      })
      .join('');
    return {
      width: 600,
      height,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="' +
        height +
        '" viewBox="0 0 600 ' +
        height +
        '"><rect width="600" height="' +
        height +
        '" fill="' +
        bg +
        '"/>' +
        content +
        '</svg>',
    };
  }
  function drawExplode() {
    if ($('explode-preview')) $('explode-preview').innerHTML = explodeDiagram().svg;
  }
  function safeExport(custom = null) {
    try {
      if (custom?.svg && !custom.svg.includes('viewBox='))
        custom = {
          ...custom,
          svg: custom.svg.replace(
            '<svg ',
            '<svg viewBox="0 0 ' + custom.width + ' ' + custom.height + '" ',
          ),
        };
      exportUI.open(custom);
    } catch (e) {
      tell(e.message);
    }
  }
  async function tryFreeMap() {
    try {
      const response = await fetch(
        basemapURL('https://tiles.openfreemap.org/styles/positron', location.href),
        {
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!response.ok) return;
      const style = await response.json();
      if (!Object.keys(style.sources || {}).length || !style.layers?.length) return;
      const usedSources = new Set(
        style.layers
          .filter((l) => ['fill', 'line'].includes(l.type) && l.source)
          .map((l) => l.source),
      );
      for (const [id, source] of Object.entries(style.sources || {}))
        if (usedSources.has(id) && !map.getSource('free-' + id))
          map.addSource('free-' + id, source);
      for (const original of style.layers || []) {
        if (!['fill', 'line'].includes(original.type) || !original.source) continue;
        const layer = structuredClone(original);
        layer.id = 'free-' + layer.id;
        layer.source = 'free-' + layer.source;
        map.addLayer(layer, 'area-fill');
      }
      state.freeLayers = (style.layers || []).filter(
        (l) => ['fill', 'line', 'fill-extrusion'].includes(l.type) && l.source,
      );
      applyBaseTheme();
      // Finish the primary map before enabling its coloured fallback.
      await new Promise((resolve) =>
        watchBasemap(
          map,
          [...usedSources].map((id) => 'free-' + id),
          {
            onReady() {
              state.basemap = 'OpenFreeMap';
              renderMap();
              resolve();
            },
            onFailure() {
              state.basemap = 'OpenStreetMap raster';
              for (const layer of style.layers || [])
                if (map.getLayer('free-' + layer.id))
                  map.setLayoutProperty('free-' + layer.id, 'visibility', 'none');
              renderMap();
              resolve();
            },
          },
        ),
      );
    } catch {
      state.basemap = 'OpenStreetMap raster';
    }
  }
  function providerCards() {
    if (!state.providerFacts) return '';
    const names = { 'United States of America': 'United States' },
      country = names[state.sourceCountry] || state.sourceCountry;
    const records = state.providerFacts.records.filter(
      (r) =>
        [r.country, r.geographicName].includes(country) ||
        [r.country, r.geographicName].includes(state.sourceCountry),
    );
    if (!records.length) return '';
    return (
      '<div class="provider-scope"><p>Country-specific building information comes from different sources. Select a jurisdiction below to review its providers.</p>' +
      records
        .map(
          (r) =>
            '<details ' +
            (records.length === 1 ? 'open' : '') +
            '><summary>' +
            esc(r.city || r.country) +
            '</summary>' +
            [...r.buildingProviders, ...r.parcelProviders]
              .map(
                (p) =>
                  '<article class="source-card">' +
                  (p.url
                    ? '<a href="' +
                      esc(p.url) +
                      '" target="_blank" rel="noopener">' +
                      esc(p.name) +
                      ' ↗</a>'
                    : '<b>' + esc(p.name) + '</b>') +
                  '<p>' +
                  esc(p.credit) +
                  '</p><small>' +
                  esc(p.licence || 'Review provider terms') +
                  '</small></article>',
              )
              .join('') +
            '</details>',
        )
        .join('') +
      '<p>Provider references do not mean those feeds are connected.</p></div>'
    );
  }
  function applyBaseTheme() {
    for (const original of state.freeLayers || []) {
      const id = 'free-' + original.id;
      if (!map.getLayer(id)) continue;
      for (const [property, value] of Object.entries(basemapPaint(original, theme())))
        map.setPaintProperty(
          id,
          property,
          property.endsWith('-opacity') && value !== 0 ? 1 : value,
        );
    }
  }
  function renderSources() {
    const matchedCity =
      state.sourceCountry === 'United Arab Emirates'
        ? 'dubai'
        : state.sourceCountry === 'Qatar'
          ? 'doha'
          : state.sourceCountry === 'Saudi Arabia'
            ? 'riyadh'
            : null;
    let list = sourceCatalogue.filter((s) => s.categories.includes(state.sourceCategory));
    list = list.filter(
      (s) =>
        s.integration !== 'out-of-coverage' &&
        (s.global ||
          s.cities.includes(state.study.id) ||
          [
            'osm',
            'nominatim',
            'terrarium',
            'openfreemap',
            'epw',
            'era5',
            'cams',
            'local-authorities',
          ].includes(s.id)),
    );
    $('source-country').textContent = state.sourceCountry;
    $('source-content').innerHTML =
      (state.sourceCategory === 'buildings' ? providerCards() : '') +
      list
        .map((s) => {
          const currentCountry = {
              dubai: 'United Arab Emirates',
              'abu-dhabi': 'United Arab Emirates',
              doha: 'Qatar',
              'lusail-city': 'Qatar',
              riyadh: 'Saudi Arabia',
            }[state.study.id],
            current = sourceState(s, {
              metadata: currentCountry === state.sourceCountry ? state.data.metadata : {},
            });
          return (
            '<article class="source-card"><a href="' +
            esc(s.url) +
            '" target="_blank" rel="noopener noreferrer">' +
            esc(s.title) +
            ' <span>↗</span></a><div class="provider-host">' +
            esc(new URL(s.url).hostname) +
            '</div><p>' +
            esc(s.description) +
            '</p><div class="source-status">' +
            esc(current.label) +
            '</div><details><summary>Coverage, dates & licence</summary><dl>' +
            [
              ['Coverage', s.coverage],
              ['Date / release', s.dataDate],
              ['Resolution', s.resolution],
              ['Licence', s.licence],
            ]
              .map(([label, value]) => '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>')
              .join('') +
            '</dl></details></article>'
          );
        })
        .join('') +
      (matchedCity && state.sourceCategory === 'buildings'
        ? (sourcesForCity[matchedCity] || [])
            .map(
              ([title, url, note]) =>
                '<article class="source-card"><a href="' +
                esc(url) +
                '" target="_blank" rel="noopener">' +
                esc(title) +
                ' ↗</a><p>' +
                esc(note) +
                '</p></article>',
            )
            .join('')
        : '');
    document
      .querySelectorAll('[data-source-category]')
      .forEach((b) => b.classList.toggle('on', b.dataset.sourceCategory === state.sourceCategory));
  }
  async function showSources() {
    state.sourceCountry = state.study.city;
    renderSources();
    $('source-map').innerHTML =
      '<div class="source-city-summary"><b>' +
      esc(state.study.name) +
      '</b><p>' +
      esc(state.study.city) +
      '</p><p>Only this city and your selected site are queried. Choose another study city from the map sidebar.</p></div>';
    $('source-dialog').showModal();
  }
  function previewStyle(p) {
    const colours = p.colors;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 150"><rect width="240" height="150" fill="' +
      colours[5] +
      '"/><path d="M0 110Q80 70 160 120L240 90V150H0Z" fill="' +
      colours[2] +
      '"/><path d="M20 0L100 150M0 50L240 85M150 0L170 150" stroke="' +
      colours[1] +
      '" stroke-width="6"/>' +
      [
        [30, 15, 35, 25],
        [80, 20, 45, 32],
        [130, 90, 20, 35],
        [177, 15, 48, 42],
        [15, 65, 32, 25],
        [70, 87, 35, 18],
        [105, 50, 40, 20],
      ]
        .map(
          ([x, y, w, h]) =>
            '<rect x="' +
            x +
            '" y="' +
            y +
            '" width="' +
            w +
            '" height="' +
            h +
            '" fill="' +
            colours[0] +
            '"/>',
        )
        .join('') +
      '<circle cx="180" cy="80" r="25" fill="' +
      colours[3] +
      '"/></svg>'
    );
  }
  function setupPalettes() {
    $('style-options').replaceChildren();
    $('palette-options').replaceChildren();
  }

  function syncDateControls() {
    const [year, month, day] = state.date.split('-').map(Number);
    $('study-month').innerHTML = Array.from(
      { length: 12 },
      (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>',
    ).join('');
    $('study-month').value = month;
    const max = new Date(Date.UTC(year, month, 0)).getUTCDate();
    $('study-day').innerHTML = Array.from(
      { length: max },
      (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>',
    ).join('');
    $('study-day').value = Math.min(day, max);
  }
  function syncTime() {
    const previous = state.date;
    state.date = $('study-date').value;
    state.hour = Number($('study-hour').value);
    const minutes = Math.round(state.hour * 60);
    $('hour-value').textContent =
      String(Math.floor(minutes / 60)).padStart(2, '0') +
      ':' +
      String(minutes % 60).padStart(2, '0');
    if (previous !== state.date) {
      state.environment = null;
      clearTimeout(environmentTimer);
      const active = visible().find(
        (l) => l.id === 'environment-sunhours' || l.id === 'environment-sky',
      );
      if (active)
        environmentTimer = setTimeout(async () => {
          try {
            await ensureLayer(active);
            renderMap();
            if (state.rightOpen) renderInfo();
          } catch (e) {
            tell(e.message);
          }
        }, 250);
    }
    renderMap();
    if (!$('night-overlay').hidden)
      $('night-overlay').style.opacity =
        solarAt(state.date, state.hour, state.study).altitude > 0 ? '0' : '.75';
    if (state.rightOpen && state.info === 'analysis') renderInfo();
  }
  function showDialog(id) {
    $('top-menus').classList.remove('open');
    $('menu-toggle').setAttribute('aria-expanded', 'false');
    if (id === 'source') {
      showSources();
      return;
    }
    const dialog = $(id + '-dialog');
    if (dialog) dialog.showModal();
  }
  document
    .querySelectorAll('[data-modal]')
    .forEach((b) => (b.onclick = () => showDialog(b.dataset.modal)));
  document
    .querySelectorAll('[data-close]')
    .forEach((b) => (b.onclick = () => b.closest('dialog,.editorial-drawer').close()));
  document.querySelectorAll('dialog').forEach((d) =>
    d.addEventListener('click', (e) => {
      if (e.target === d) {
        const r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          d.close();
      }
    }),
  );
  $('theme-light').onclick = () => window.UrbanTheme.set('light');
  $('theme-dark').onclick = () => window.UrbanTheme.set('dark');
  $('appearance').onchange = (e) => window.UrbanTheme.set(e.target.value);
  document.addEventListener('urban-theme', () => {
    updateModeButtons();
    applyBaseTheme();
    renderMap();
    if (state.rightOpen) renderInfo();
    if (sourceMap?.getLayer('world-bg')) {
      sourceMap.setPaintProperty(
        'world-bg',
        'background-color',
        theme() === 'light' ? '#f2f5f8' : '#191919',
      );
      sourceMap.setPaintProperty(
        'country-fill',
        'fill-color',
        theme() === 'light' ? '#dfdfdf' : '#444',
      );
    }
    if (editorLayer) editLayer(editorLayer);
  });
  $('view-2d').onclick = () => {
    state.is3d = false;
    map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    updateModeButtons();
    renderMap();
  };
  $('view-3d').onclick = () => {
    state.is3d = true;
    map.easeTo({ pitch: 45, duration: 500 });
    updateModeButtons();
    renderMap();
  };
  document.querySelectorAll('[data-projection]').forEach(
    (b) =>
      (b.onclick = () => {
        document
          .querySelectorAll('[data-projection]')
          .forEach((x) => x.classList.toggle('on', x === b));
        map.easeTo({
          pitch: b.dataset.projection === 'axonometric' ? 35.264 : 50,
          bearing:
            b.dataset.projection === 'one'
              ? 0
              : b.dataset.projection === 'two'
                ? 45
                : map.getBearing(),
          duration: 500,
        });
      }),
  );
  $('left-toggle').onclick = () => {
    state.leftOpen = !state.leftOpen;
    $('sidebar').classList.toggle('collapsed', !state.leftOpen);
    $('left-toggle').classList.toggle('collapsed', !state.leftOpen);
    $('left-toggle').textContent = state.leftOpen ? '‹' : '›';
    $('left-toggle').setAttribute('aria-expanded', String(state.leftOpen));
  };
  $('right-toggle').onclick = () => setRight(!state.rightOpen);
  $('menu-toggle').onclick = () => {
    const open = $('top-menus').classList.toggle('open');
    $('menu-toggle').setAttribute('aria-expanded', String(open));
  };
  $('compass').onclick = () => map.easeTo({ bearing: 0, duration: 400 });
  $('compass').ondblclick = () => {
    const value = prompt('Map bearing in degrees', fmt(map.getBearing(), 1));
    if (value !== null && Number.isFinite(Number(value))) map.easeTo({ bearing: Number(value) });
  };
  document
    .querySelectorAll('[data-draw]')
    .forEach((b) => (b.onclick = () => startDraw(b.dataset.draw)));
  $('cancel-area').onclick = () => {
    if (state.mode) {
      stopDraw();
      return;
    }
    loadController?.abort();
    state.revision++;
    state.boundary = null;
    state.loaded = false;
    state.data = empty();
    state.raw = empty();
    state.environment = null;
    state.selected = null;
    boundarySource();
    renderTree();
    renderMap();
    $('info-panel').hidden = true;
    $('right-toggle').hidden = true;
    state.rightOpen = false;
    busy(false, 'Draw an area to load its data.');
  };
  $('radius').onchange = () => {
    const radius = Math.max(500, Math.min(2000, (Number($('radius').value) || 1000) / 2));
    installArea(
      { ring: circle(state.study.center, radius), center: state.study.center, radius },
      'circle',
    );
  };
  const precise = document.createElement('details');
  precise.className = 'precise-area';
  precise.innerHTML =
    '<summary>Coordinate & radius input</summary><label>Latitude<input data-area-lat type="number" step="0.000001"></label><label>Longitude<input data-area-lon type="number" step="0.000001"></label><label>Radius · m<input data-area-radius type="number" min="500" max="2000" step="50" value="500"></label><button type="button">Set circular study area</button>';
  $('area-details').before(precise);
  precise.querySelector('button').onclick = () => {
    if (state.loaded) return tell('Unlock the study area before changing its boundary.');
    const center = [
        Number(precise.querySelector('[data-area-lon]').value),
        Number(precise.querySelector('[data-area-lat]').value),
      ],
      radius = Number(precise.querySelector('[data-area-radius]').value);
    if (
      !precise.querySelector('[data-area-lat]').value ||
      !precise.querySelector('[data-area-lon]').value ||
      !center.every(Number.isFinite) ||
      radius < 500 ||
      radius > 2000
    )
      return tell('Enter a city coordinate and a radius between 500 and 2000 m.');
    try {
      installArea({ ring: circle(center, radius), center, radius }, 'circle');
    } catch (e) {
      tell(e.message);
    }
  };
  $('load-info').onclick = () => loadInfo();
  $('refresh-info').onclick = () => loadInfo(true);
  $('date-fold').onclick = () => {
    const hidden = !$('date-controls').hidden;
    $('date-controls').hidden = hidden;
    $('date-fold').setAttribute('aria-expanded', String(!hidden));
  };
  $('study-date').onchange = () => {
    syncTime();
    syncDateControls();
  };
  $('study-month').onchange = () => {
    const year = state.date.slice(0, 4),
      month = Number($('study-month').value),
      max = new Date(Date.UTC(Number(year), month, 0)).getUTCDate(),
      day = Math.min(Number($('study-day').value), max);
    $('study-date').value =
      year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    syncTime();
    syncDateControls();
  };
  $('study-day').onchange = () => {
    $('study-date').value = state.date.slice(0, 8) + String($('study-day').value).padStart(2, '0');
    syncTime();
  };
  $('study-hour').oninput = syncTime;
  document.querySelectorAll('[data-period]').forEach(
    (b) =>
      (b.onclick = () => {
        state.period = b.dataset.period;
        document
          .querySelectorAll('[data-period]')
          .forEach((x) => x.classList.toggle('on', x === b));
        if (state.rightOpen) renderInfo();
      }),
  );
  document.querySelectorAll('[data-season]').forEach(
    (b) =>
      (b.onclick = () => {
        const year = state.date.slice(0, 4),
          south = state.study.center[1] < 0,
          key = b.dataset.season,
          day =
            key === 'spring'
              ? south
                ? '09-22'
                : '03-20'
              : key === 'autumn'
                ? south
                  ? '03-20'
                  : '09-22'
                : (key === 'winter') !== south
                  ? '12-21'
                  : '06-21';
        $('study-date').value = year + '-' + day;
        document
          .querySelectorAll('[data-season]')
          .forEach((x) => x.classList.toggle('on', x === b));
        syncTime();
        syncDateControls();
      }),
  );
  $('day-off').onclick = () => {
    $('night-overlay').hidden = true;
    $('day-off').classList.add('on');
    $('day-on').classList.remove('on');
  };
  $('day-on').onclick = () => {
    $('night-overlay').hidden = false;
    $('night-overlay').style.opacity =
      solarAt(state.date, state.hour, state.study).altitude > 0 ? '0' : '.75';
    $('day-on').classList.add('on');
    $('day-off').classList.remove('on');
  };
  $('play-time').onclick = () => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      $('play-time').textContent = '▶';
    } else {
      $('study-hour').value = restartPlayback(
        Number($('study-hour').value),
        Number($('study-hour').max),
      );
      syncTime();
      $('play-time').textContent = 'Ⅱ';
      playTimer = setInterval(() => {
        const next = advancePlayback(
          Number($('study-hour').value),
          Number($('study-hour').max),
          0.5,
        );
        $('study-hour').value = next.value;
        syncTime();
        if (next.complete) {
          clearInterval(playTimer);
          playTimer = null;
          $('play-time').textContent = '▶';
        }
      }, 1000);
    }
  };
  $('search-form').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('search').value.trim();
    if (!text) return;
    tell('Searching for “' + text + '”… this can take a few seconds.', true);
    try {
      const results = await geocode(text, state.study);
      $('map-message').hidden = true;
      $('search-results').replaceChildren();
      for (const place of results) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = place.name;
        b.onclick = () => {
          if (!insideStudyCity(place.center, state.study.id))
            return tell('Choose a location inside ' + state.study.name + '.');
          const next = { ...studyCity(state.study.id), center: place.center };
          if (state.boundary) state.pendingStudy = next;
          else state.study = next;
          map.flyTo({ center: place.center, zoom: 15, pitch: state.is3d ? 45 : 0 });
          $('search-results').hidden = true;
          $('search').value = place.name;
        };
        $('search-results').append(b);
      }
      $('search-results').hidden = !results.length;
      if (!results.length) tell('No matching place found. Enter latitude, longitude.');
    } catch (e) {
      tell(e.message);
    }
  };
  $('search').onkeydown = (e) => {
    if (e.key === 'Escape') $('search-results').hidden = true;
    if (['ArrowDown', 'ArrowUp'].includes(e.key) && !$('search-results').hidden) {
      const choices = [...$('search-results').querySelectorAll('button')];
      if (choices.length) {
        e.preventDefault();
        choices[e.key === 'ArrowDown' ? 0 : choices.length - 1].focus();
      }
    }
  };
  $('search-results').addEventListener('keydown', (e) => {
    const choices = [...$('search-results').querySelectorAll('button')],
      index = choices.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      $('search-results').hidden = true;
      $('search').focus();
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key) && choices.length) {
      e.preventDefault();
      choices[(index + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length].focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#search-form,#search-results')) $('search-results').hidden = true;
    if (!e.target.closest('#top-menus,#menu-toggle')) {
      $('top-menus').classList.remove('open');
      $('menu-toggle').setAttribute('aria-expanded', 'false');
    }
  });
  citySelect.innerHTML =
    '<option value="" disabled selected>Select a city</option>' +
    cities.map((c) => '<option value="' + c.id + '">' + c.name + '</option>').join('');
  citySelect.value = '';
  renderTree();
  function enterSelectedCity() {
    const c = studyCity(citySelect.value);
    if (!c) return;
    state.cityChosen = true;
    state.studyProtocol = null;
    resetResearchResults();
    citySelectHome.append(citySelect);
    $('workspace').dataset.citySelected = 'true';
    $('city-onboarding').hidden = true;
    pauseBackground();
    loadController?.abort();
    state.revision++;
    state.study = { ...c, center: [...c.center] };
    state.sourceCountry = c.city;
    state.pendingStudy = null;
    state.boundary = null;
    state.boundaryId = null;
    state.loaded = false;
    state.raw = empty();
    state.data = empty();
    state.context = empty();
    state.climate = null;
    state.terrain = null;
    state.contours = null;
    state.environment = null;
    state.diagrams = [];
    state.selected = null;
    state.rightOpen = false;
    $('info-panel').hidden = true;
    $('right-toggle').hidden = true;
    stopDraw();
    boundarySource();
    map.setMaxBounds(null);
    map.resize();
    map.fitBounds(
      [
        [c.bounds[0], c.bounds[1]],
        [c.bounds[2], c.bounds[3]],
      ],
      {
        padding: { left: innerWidth > 820 ? 320 : 40, right: 40, top: 90, bottom: 80 },
        pitch: 0,
        bearing: 0,
        duration: 0,
        essential: false,
      },
    );
    if (!state.freeLayers && !state.basemapLoading) {
      state.basemapLoading = true;
      tryFreeMap().finally(() => {
        state.basemapLoading = false;
        renderMap();
      });
    }
    renderMap();
    renderTree();
    busy(false, 'Select a site up to 4 km across in ' + c.name + '.');
  }
  citySelect.onchange = () => {
    if (!$('city-onboarding').hidden) {
      $('city-start-next').disabled = !studyCity(citySelect.value);
      return;
    }
    enterSelectedCity();
  };
  $('city-start-next').onclick = enterSelectedCity;
  $('upload-project').onclick = () => $('project-file').click();
  $('project-file').onchange = (e) => {
    upload(e.target.files[0]);
    e.target.value = '';
  };
  $('save-style-file').onclick = saveStyle;
  $('load-style-file').onclick = () => $('project-file').click();
  $('close-layer-editor').onclick = () => ($('layer-editor').hidden = true);
  for (const key of ['fill', 'stroke', 'width', 'opacity', 'pattern'])
    $('layer-' + key).oninput = (e) => {
      if (!editorLayer) return;
      editorLayer.swatch = null;
      editorLayer.swatchBorder = null;
      if (key === 'fill') editorLayer.ramp = null;
      editorLayer[key === 'fill' ? 'color' : key] = ['width', 'opacity'].includes(key)
        ? Number(e.target.value)
        : e.target.value;
      renderMap();
      if (state.rightOpen) renderInfo();
    };
  $('reset-style').onclick = () => {
    state.groups = defaultLayerGroups();
    renderTree();
    renderMap();
  };
  $('large-text').onclick = () => {
    $('layer-tree').classList.add('large-text');
    $('large-text').classList.add('on');
    $('normal-text').classList.remove('on');
  };
  $('normal-text').onclick = () => {
    $('layer-tree').classList.remove('large-text');
    $('normal-text').classList.add('on');
    $('large-text').classList.remove('on');
  };
  $('palette-dock').onclick = () => ($('palette-panel').hidden = !$('palette-panel').hidden);
  $('close-palette').onclick = () => ($('palette-panel').hidden = true);
  $('save-palette').onclick = () => {
    store(
      'urban-palette',
      state.groups.map((g) => ({
        id: g.id,
        leaves: g.leaves.map((l) => ({ id: l.id, color: l.color })),
      })),
    );
    tell('Palette saved in this browser.');
  };
  document
    .querySelectorAll('[data-info]')
    .forEach((b) => (b.onclick = () => activateInfo(b.dataset.info)));
  document.querySelectorAll('[data-source-category]').forEach(
    (b) =>
      (b.onclick = () => {
        state.sourceCategory = b.dataset.sourceCategory;
        renderSources();
      }),
  );
  $('download-register').onclick = () =>
    download(
      JSON.stringify(
        {
          reviewedOn: SOURCE_REVIEW_DATE,
          city: state.study.name,
          country: state.sourceCountry,
          activeInput: state.data.metadata,
          sources: sourceCatalogue,
        },
        null,
        2,
      ),
      'urban-morphos-sources.json',
    );
  $('units').value = state.units;
  $('units').onchange = (e) => {
    state.units = e.target.value;
    store('urban-units', state.units);
    boundarySource();
    renderInfo();
  };
  $('review-text').value = read('urban-study-note', '');
  $('save-review').onclick = () => {
    store('urban-study-note', $('review-text').value);
    $('review-status').textContent = 'Saved in this browser.';
  };
  document.querySelectorAll('[data-sheet]').forEach(
    (b) =>
      (b.onclick = () => {
        const key = b.dataset.sheet,
          open =
            key === 'info'
              ? $('info-panel').classList.contains('mobile-open')
              : $('sidebar').classList.contains('mobile-open') &&
                $('sidebar').dataset.sheet === key;
        $('sidebar').classList.remove('mobile-open');
        $('info-panel').classList.remove('mobile-open');
        document.querySelectorAll('[data-sheet]').forEach((x) => x.classList.remove('on'));
        if (open) return;
        b.classList.add('on');
        if (key === 'info') {
          if (!state.loaded) {
            tell('Draw an area and choose Load info first.');
            return;
          }
          setRight(true);
        } else {
          $('sidebar').dataset.sheet = key;
          $('sidebar').classList.add('mobile-open');
          if (key === 'layer') $('layer-tree').scrollIntoView({ block: 'start' });
          else $('sidebar').scrollTop = 0;
        }
      }),
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.mode) stopDraw();
      sectionMode = false;
      $('search-results').hidden = true;
      $('top-menus').classList.remove('open');
      $('menu-toggle').setAttribute('aria-expanded', 'false');
      $('layer-editor').hidden = true;
      $('palette-panel').hidden = true;
    }
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error('Map startup timed out. Review WebGL support.')),
      20000,
    );
    map.once('load', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  map.addSource('drawn-area', { type: 'geojson', data: empty() });
  map.addLayer({
    id: 'area-fill',
    type: 'fill',
    source: 'drawn-area',
    paint: { 'fill-color': '#888888', 'fill-opacity': 0 },
  });
  map.addLayer({
    id: 'area-outline',
    type: 'line',
    source: 'drawn-area',
    paint: { 'line-color': '#ff5a5a', 'line-width': 1.4, 'line-dasharray': [5, 3] },
  });
  map.addSource('screen-mask', { type: 'geojson', data: empty() });
  map.addLayer({
    id: 'screen-mask',
    type: 'fill',
    source: 'screen-mask',
    layout: { visibility: 'none' },
    paint: { 'fill-color': '#ffffff', 'fill-opacity': 1 },
  });
  map.addSource('country-context', { type: 'geojson', data: empty() });
  map.addLayer(
    {
      id: 'country-outlines',
      type: 'line',
      source: 'country-context',
      layout: { visibility: 'none' },
      paint: { 'line-color': theme() === 'light' ? '#999999' : '#888888', 'line-width': 0.8 },
    },
    'area-outline',
  );
  map.addSource('osm-raster', {
    type: 'raster',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 19,
    attribution: '© OpenStreetMap contributors',
  });
  map.addLayer(
    {
      id: 'osm-basemap',
      type: 'raster',
      source: 'osm-raster',
      layout: { visibility: 'none' },
      paint: {
        'raster-saturation': 0,
        'raster-brightness-min': 0,
        'raster-brightness-max': theme() === 'light' ? 1 : 0.32,
        'raster-opacity': 1,
      },
    },
    'area-fill',
  );
  map.on('mousedown', (e) => {
    if (!state.mode || state.mode === 'polygon') return;
    e.preventDefault();
    state.drawStart = [e.lngLat.lng, e.lngLat.lat];
  });
  map.on('mousemove', (e) => {
    $('map-coordinates').textContent =
      e.lngLat.lat.toFixed(5) + '° / ' + e.lngLat.lng.toFixed(5) + '°';
    if (state.drawStart && state.mode !== 'polygon') {
      try {
        state.drawing = drawBoundary(state.mode, state.drawStart, [
          e.lngLat.lng,
          e.lngLat.lat,
        ]).ring;
        boundarySource();
        let tip = $('boundary-dimension-tip');
        if (!tip) {
          tip = document.createElement('div');
          tip.id = 'boundary-dimension-tip';
          tip.className = 'boundary-dimension-tip';
          $('map-stage').append(tip);
        }
        const points = state.drawing.map((p) => project(p, state.study.center)),
          width = Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0])),
          height = Math.max(...points.map((p) => p[1])) - Math.min(...points.map((p) => p[1]));
        tip.textContent =
          (width / 1000).toFixed(2) + ' km × ' + (height / 1000).toFixed(2) + ' km — Valid';
        tip.style.left = Math.min(e.point.x + 18, map.getContainer().clientWidth - 230) + 'px';
        tip.style.top = Math.max(10, e.point.y - 40) + 'px';
      } catch {}
    }
  });
  map.on('mouseup', (e) => {
    if (!state.drawStart || !state.mode || state.mode === 'polygon') return;
    try {
      const mode = state.mode,
        result = drawBoundary(mode, state.drawStart, [e.lngLat.lng, e.lngLat.lat]);
      installArea(result, mode);
    } catch (e) {
      tell(e.message);
      stopDraw();
    }
  });
  map.on('touchstart', (e) => {
    if (!state.mode || state.mode === 'polygon' || !e.lngLats?.length) return;
    e.preventDefault();
    state.drawStart = [e.lngLats[0].lng, e.lngLats[0].lat];
    state.touchEnd = state.drawStart;
  });
  map.on('touchmove', (e) => {
    if (!state.drawStart || !state.mode || state.mode === 'polygon' || !e.lngLats?.length) return;
    e.preventDefault();
    state.touchEnd = [e.lngLats[0].lng, e.lngLats[0].lat];
    try {
      state.drawing = drawBoundary(state.mode, state.drawStart, state.touchEnd).ring;
      boundarySource();
    } catch {}
  });
  map.on('touchend', () => {
    if (!state.drawStart || !state.mode || state.mode === 'polygon') return;
    try {
      const mode = state.mode;
      installArea(drawBoundary(mode, state.drawStart, state.touchEnd), mode);
    } catch (e) {
      tell(e.message);
      stopDraw();
    }
  });
  map.on('click', (e) => {
    const point = [e.lngLat.lng, e.lngLat.lat];
    if (state.mode === 'polygon') {
      state.vertices.push(point);
      if (state.vertices.length >= 3) {
        state.drawing = [...state.vertices, state.vertices[0]];
        boundarySource();
      }
      return;
    }
    if (sectionMode) {
      sectionPoints.push(point);
      if (sectionPoints.length === 2) {
        sectionMode = false;
        drawSection();
        activateInfo('section');
      }
      return;
    }
    if (state.mode) return;
    const ids = [...mapLayers].filter((id) => map.getLayer(id));
    const hit = map.queryRenderedFeatures(e.point, { layers: ids })[0];
    if (!hit) return;
    state.selected = features().find(
      (f) => String(f.id) === String(hit.id) || f.id === hit.properties.id,
    );
    if (state.loaded) setRight(true);
  });
  map.on('dblclick', (e) => {
    if (state.mode !== 'polygon') return;
    e.preventDefault();
    try {
      let points = state.vertices;
      if (
        points.length > 1 &&
        points.at(-1)[0] === points.at(-2)[0] &&
        points.at(-1)[1] === points.at(-2)[1]
      )
        points = points.slice(0, -1);
      installArea(drawBoundary('polygon', null, null, points), 'polygon');
    } catch (e) {
      tell(e.message);
    }
  });
  map.on('move', drawLabels);
  map.on('styledata', () => {
    placeGroundMask(map);
  });
  map.on('resize', drawLabels);
  map.on('error', () => {});
  document.addEventListener('urban-theme', () => {
    if (map.getLayer('osm-basemap'))
      map.setPaintProperty('osm-basemap', 'raster-brightness-max', theme() === 'light' ? 1 : 0.32);
    if (map.getLayer('area-outline')) map.setPaintProperty('area-outline', 'line-color', '#ff5a5a');
  });
  function drawSection() {
    const [a, b] = sectionPoints,
      pa = project(a, state.study.center),
      pb = project(b, state.study.center),
      length = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    if (length < 1) return;
    const rects = [];
    import('./boundary.js').then(({ clipSegment }) => {
      for (const f of state.data.features.filter(
        (f) =>
          f.properties.kind === 'building' &&
          !f.properties.heightProxy &&
          f.geometry.type === 'Polygon',
      ))
        for (const seg of clipSegment(pa, pb, f.properties.ring)) {
          rects.push({ lo: seg.lo, hi: seg.hi, height: f.properties.displayHeight });
        }
      const scale = 500 / length,
        maxH = Math.max(20, ...rects.map((r) => r.height)),
        vscale = 200 / maxH,
        bg = theme() === 'light' ? '#fff' : '#1a1a1a',
        colour = theme() === 'light' ? '#777' : '#bbb';
      sectionSVG = {
        width: 600,
        height: 340,
        svg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340" viewBox="0 0 600 340"><rect width="600" height="340" fill="' +
          bg +
          '"/><text x="40" y="35" font-family="Arial" fill="' +
          colour +
          '" font-size="17">Building section</text>' +
          rects
            .map(
              (r) =>
                '<rect x="' +
                (50 + r.lo * 500) +
                '" y="' +
                (270 - r.height * vscale) +
                '" width="' +
                Math.max(0.4, (r.hi - r.lo) * 500) +
                '" height="' +
                r.height * vscale +
                '" fill="' +
                colour +
                '"/>',
            )
            .join('') +
          '<path d="M50 270H550" stroke="' +
          colour +
          '"/><text x="50" y="305" fill="' +
          colour +
          '" font-family="Arial" font-size="11">' +
          fmt(length, 1) +
          ' m section length / independent horizontal and vertical scales</text></svg>',
      };
      if (state.info === 'section') renderInfo();
    });
  }
  const exportScene = () => ({
    ...scene(),
    displayData: {
      ...state.data,
      features: [
        ...state.data.features,
        ...visible()
          .filter((l) => l.group === 'environment')
          .flatMap((l) => displayFeatures(l)),
      ],
    },
  });
  exportUI = setupExportUI(exportScene, {
    researchState: () => state,
    project: (p) => map.project(p),
    viewport: () => ({
      width: map.getContainer().clientWidth,
      height: map.getContainer().clientHeight,
    }),
    captureCanvas: async (quality) => {
      const ratio =
          typeof map.getPixelRatio === 'function' ? map.getPixelRatio() : devicePixelRatio || 1,
        w = map.getContainer().clientWidth,
        h = map.getContainer().clientHeight,
        target = Math.max(
          1,
          Math.min(
            quality * (devicePixelRatio || 1),
            8192 / Math.max(w, h),
            Math.sqrt(4e7 / (w * h)),
          ),
        );
      try {
        if (typeof map.setPixelRatio === 'function') map.setPixelRatio(target);
        const canvas = await new Promise((resolve) => {
          map.once('render', () => {
            const source = map.getCanvas(),
              copy = document.createElement('canvas');
            copy.width = source.width;
            copy.height = source.height;
            const ctx = copy.getContext('2d');
            ctx.drawImage(source, 0, 0);
            ctx.drawImage($('map-labels'), 0, 0, copy.width, copy.height);
            resolve(copy);
          });
          map.triggerRepaint();
        });
        return canvas;
      } finally {
        if (typeof map.setPixelRatio === 'function') map.setPixelRatio(ratio);
      }
    },
  });
  updateModeButtons();
  setupPalettes();
  syncDateControls();
  renderTree();
  map.setMaxBounds(null);

  document.addEventListener('urban-annotations', renderMap);
  window.UrbanMap = { map, getState: () => state };
  fidelity = setupAnalysisWorkspace({
    loadStudy: (value) => upload(null, value),
    state,
    map,
    scene,
    tell,
    renderMap,
    renderTree,
    applyStyle,
    safeExport,
    fit,
    pauseBackground,
    ensureLayer,
    activateInfo,
    displayFeatures,
    exportAll: (list) => exportUI.open(null, list),
    resizeCircle: (r) => {
      const radius = Math.max(500, Math.min(2000, Number(r) || 500));
      state.radius = radius;
      state.boundary = circle(state.study.center, radius);
      boundarySource();
    },
  });
  const savedProjects = setupSavedProjects({
    onLoad: async (value, manifest) => {
      await upload(null, value);
      state.projectComparisons = manifest.sites.filter((s) => s.role !== 'application').map((s) => s.comparison && {
        ...s.comparison,
        selectedSiteLabel: s.label,
        orientationSample: s.orientationSample || null,
        conditionSeasons: s.conditionSeasons || null,
      }).filter(Boolean);
      state.savedShadeMaps =
        manifest.sites.find((s) => s.cityId === state.study.id)?.shadeMaps || [];
      fidelity.navigate('form', 'form-ratios');
      renderMap();
      renderTree();
      fit();
      tell('Project 1 · ' + state.study.name + ' · saved analyses loaded.');
    },
  });
  // Share links: ?city=<id>&lat=<lat>&lon=<lon>&r=<radius m> restores a circular study area;
  // ?example=1 opens the Dubai example project.
  function shareURL() {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    if (!state.cityChosen) {
      u.searchParams.set('example', '1');
      return u.href;
    }
    u.searchParams.set('city', state.study.id);
    if (state.boundary && Number.isFinite(state.radius) && state.study.center) {
      u.searchParams.set('lat', state.study.center[1].toFixed(6));
      u.searchParams.set('lon', state.study.center[0].toFixed(6));
      u.searchParams.set('r', String(Math.round(state.radius)));
    }
    return u.href;
  }
  const shareButton = document.createElement('button');
  shareButton.type = 'button';
  shareButton.className = 'share-link-button';
  shareButton.textContent = 'Copy share link';
  shareButton.onclick = async () => {
    const link = shareURL();
    try {
      await navigator.clipboard.writeText(link);
      tell('Share link copied. Anyone with the link opens this city and study area.');
    } catch {
      prompt('Copy this share link:', link);
    }
  };
  document.querySelector('.top-right')?.prepend(shareButton);
  {
    const q = new URLSearchParams(location.search);
    if (q.get('example') === '1') setTimeout(() => savedProjects.open(), 300);
    const city = q.get('city');
    if (city && studyCity(city)) {
      citySelect.value = city;
      enterSelectedCity();
      const lat = Number(q.get('lat')),
        lon = Number(q.get('lon')),
        r = Number(q.get('r'));
      if (Number.isFinite(lat) && Number.isFinite(lon) && insideStudyCity([lon, lat], city)) {
        const center = [lon, lat],
          radius = Number.isFinite(r) ? r : 500;
        try {
          installArea({ ring: circle(center, radius), center, radius }, 'circle');
          map.flyTo({ center, zoom: 15, duration: 0 });
          tell('Shared study area opened. Press Load info to load its data.');
        } catch (e) {
          tell(e.message);
        }
      }
    }
  }
  setupChartTools();
  // Collapsible side panels for small screens and presentations.
  const panelToggle = document.createElement('button');
  panelToggle.type = 'button';
  panelToggle.className = 'um-panel-toggle';
  panelToggle.textContent = 'Hide panels';
  panelToggle.onclick = () => {
    const hidden = document.body.classList.toggle('panels-collapsed');
    document
      .querySelectorAll('#platform-left-pane, #platform-right-pane, .map-sidebar, #info-panel')
      .forEach((el) =>
        hidden ? el.style.setProperty('display', 'none', 'important') : el.style.removeProperty('display'),
      );
    panelToggle.textContent = hidden ? 'Show panels' : 'Hide panels';
    map.resize();
  };
  shareButton.after(panelToggle);
  citySelect.disabled = false;
  $('city-start-status').textContent = '';
  try {
    const link = decodeStudyLink(location.hash);
    if (link) {
      citySelect.value = link.city;
      enterSelectedCity();
      const bounds = link.boundary,
        center = [
          bounds.reduce((s, p) => s + p[0], 0) / bounds.length,
          bounds.reduce((s, p) => s + p[1], 0) / bounds.length,
        ];
      installArea({ ring: bounds, center }, 'polygon');
      state.date = link.date;
      state.studyProtocol = { ...link.protocol, boundaryId: state.boundaryId };
      $('study-date').value = link.date;
      fit();
      tell(
        'Study setup restored from link. Load source data or import the exact .morphos.json snapshot.',
      );
    }
  } catch (error) {
    tell(error.message);
  }
}
