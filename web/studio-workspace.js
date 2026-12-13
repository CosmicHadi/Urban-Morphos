import { setupSolarRuler } from './solar-ruler.js';
import { encodeStudyLink } from './study-link.js';
import { ensureStudyProtocol, escapeHTML as esc } from './research-contract.js';
import { createScenePreparation } from './scene-preparation.js';
import { heightAudit } from './academic-protocol.js';
const fmt = (v, suffix = '') => (Number.isFinite(v) ? v.toFixed(1) + suffix : 'Not run');
export function passportSnapshot(state) {
  const p = ensureStudyProtocol(state),
    a = heightAudit(state.data?.features),
    street = state.researchStreet?.sections?.[state.selectedCut || 0],
    values = state.researchArtifacts?.values || {},
    audit = a.total
      ? `${a.percent.reported.toFixed(1)}% reported / ${a.percent.estimated.toFixed(1)}% estimated / ${a.percent.missing.toFixed(1)}% missing`
      : 'No building evidence yet',
    shade = state.latestShadeStudy?.result;
  return {
    caseId: state.loaded ? p.caseId : 'Select a ≤2 km study area',
    stages: [
      ['01', 'Height support', audit],
      [
        '02',
        'Selected street',
        street
          ? `${fmt(street.roadBearing, '°')} · H/W ${fmt(street.hw)}`
          : 'Select a street in the environmental study',
      ],
      [
        '03',
        'Network evidence',
        state.scenePreparation?.status === 'ready'
          ? state.scenePreparation.index.counts.streetEdges + ' mapped links · movement potential'
          : 'Network not indexed',
      ],
      [
        '04',
        'Pedestrian exposure',
        shade
          ? `${fmt(values.pedestrian_shade_percent, '%')} shade · gap ${fmt(shade.longestSpatialGapMetres, ' m')}`
          : 'Run the selected-day shade study',
      ],
      [
        '05',
        'Synthesis',
        state.accessShadeDiagnostic
          ? 'Access × shade diagnostic available'
          : 'Match sources, scales and reference days',
      ],
    ],
  };
}
export function setupStudioWorkspace({ state, map, renderMap, renderTree, navigate, tell }) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'studio-workspace.css';
  css.onload = () => map.resize();
  document.head.append(css);
  document.body.classList.add('editorial-studio');
  const passport = document.createElement('section');
  passport.className = 'case-passport';
  passport.setAttribute('aria-label', 'Corridor and case passport');
  document.getElementById('research-tool-nav').after(passport);
  const progress = document.createElement('div');
  progress.className = 'research-progress';
  progress.setAttribute('role', 'status');
  passport.after(progress);
  let last = '',
    pending = false,
    jobProgress = null;
  document.addEventListener('urban-computation-progress', (e) => {
    jobProgress = e.detail.active ? e.detail : null;
    refresh();
  });
  const preparation = createScenePreparation(state, () => {
    refresh();
    renderMap();
  });
  function refresh() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      passport.hidden = !state.cityChosen;
      progress.hidden =
        !state.cityChosen || (!jobProgress && state.scenePreparation?.status !== 'preparing');
      const prep = jobProgress || state.scenePreparation;
      if (!progress.hidden) {
        progress.textContent = `${prep.label} · ${prep.done}/${prep.total}`;
        progress.style.setProperty('--progress', (prep.done / prep.total) * 100 + '%');
      }
      if (!state.cityChosen) return;
      const data = passportSnapshot(state),
        key = JSON.stringify(data);
      if (last === key) return;
      last = key;
      passport.innerHTML =
        '<div class="passport-id"><span>CASE PASSPORT</span><strong>' +
        esc(data.caseId) +
        '</strong></div>' +
        data.stages
          .map(
            ([n, label, value]) =>
              '<button data-passport-stage="' +
              n +
              '"><small>' +
              n +
              ' / ' +
              esc(label) +
              '</small><span>' +
              esc(value) +
              '</span></button>',
          )
          .join('');
      passport
        .querySelectorAll('button')
        .forEach(
          (b) =>
            (b.onclick = () =>
              navigate(
                ['setup', 'form', 'access', 'environment', 'comparison'][
                  Number(b.dataset.passportStage) - 1
                ],
              )),
        );
    });
  }
  const solarRuler = setupSolarRuler(state);
  const originalUpdate = () => {
    preparation.refresh();
    refresh();
  };
  document.addEventListener('urban-research-update', originalUpdate);
  map.on('idle', originalUpdate);
  // Linked hover uses source feature IDs; case-specific points from other sites never brush this map.
  const brush = (id) => {
    state.brushedFeature = id;
    const fs = id
      ? (state.data?.features || []).filter(
          (f) => String(f.id) === String(id) || String(f.properties?.parentId) === String(id),
        )
      : [];
    if (map.getSource('research-brush'))
      map.getSource('research-brush').setData({ type: 'FeatureCollection', features: fs });
  };
  function ensureBrush() {
    if (!map.getSource('research-brush')) {
      map.addSource('research-brush', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'research-brush',
        type: 'line',
        source: 'research-brush',
        paint: { 'line-color': '#ff5a5a', 'line-width': 5, 'line-opacity': 1 },
      });
    }
  }
  map.on('load', ensureBrush);
  if (map.isStyleLoaded()) ensureBrush();
  document.addEventListener('pointerover', (e) => {
    const node = e.target.closest('[data-brush-street]');
    if (
      node &&
      (!node.dataset.brushCase || node.dataset.brushCase === ensureStudyProtocol(state).caseUID)
    )
      brush(node.dataset.brushStreet);
  });
  document.addEventListener('pointerout', (e) => {
    if (e.target.closest('[data-brush-street]')) brush(null);
  });
  document.addEventListener('urban-brush', (e) => brush(e.detail?.streetId || null));
  document.addEventListener('focusin', (e) => {
    const node = e.target.closest('[data-brush-street]');
    if (node) brush(node.dataset.brushStreet);
  });
  map.on('mousemove', (e) => {
    if (!state.loaded) return;
    const hit = map.queryRenderedFeatures(e.point).find((f) => f.properties?.kind === 'road');
    const id = String(hit?.properties?.parentId || hit?.id || '');
    for (const node of document.querySelectorAll('[data-brush-street]')) {
      const active = !!id && node.dataset.brushStreet === id;
      node.classList.toggle('brushed', active);
      if (node.tagName.toLowerCase() === 'circle')
        node.setAttribute('stroke', active ? '#ff5a5a' : 'none');
    }
  });
  document.addEventListener('urban-cut-brush', (e) => {
    const cut = e.detail?.cut;
    document.querySelectorAll('[data-survey-cut]').forEach((node) => {
      const active = Number(node.dataset.surveyCut) === cut && cut !== null;
      node.style.strokeWidth = active ? '5' : '';
      node.style.stroke = active ? '#ff5a5a' : '';
    });
    const c = state.researchStreet?.sections?.[cut];
    if (map.getSource('research-brush'))
      map.getSource('research-brush').setData({
        type: 'FeatureCollection',
        features: c
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: [c.start, c.end] },
              },
            ]
          : [],
      });
  });
  refresh();
  return {
    refresh: originalUpdate,
    destroy() {
      solarRuler.destroy();
      preparation.destroy();
      map.off('idle', originalUpdate);
      passport.remove();
      progress.remove();
      css.remove();
    },
  };
}
