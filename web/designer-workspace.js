import { layerLegend } from './map-output.js';
import { matchesLayer, numericAttribute } from './map-layers.js';

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const paths = {
  fit: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
  north: 'm12 3 6 17-6-4-6 4Z',
  layers: 'm3 7 9-4 9 4-9 4Zm0 5 9 4 9-4m-18 5 9 4 9-4',
  export: 'M12 16V3m-4 4 4-4 4 4M4 14v7h16v-7',
};
const presetLayers = {
  building: 'building-building',
  height: 'building-info-height',
  use: 'building-info-use',
  'use-details': 'building-info-use',
  area: 'building-info-area',
  green: 'green-park',
  trees: 'green-tree',
  traffic: 'traffic-hierarchy',
  contour: 'contour-lines',
  business: 'businesses-restaurants',
  facilities: 'facilities-transit',
};

/** Presentation only: uses existing selections, legends, data and export controllers. */
export function setupDesignerWorkspace({ state, map, fit, renderMap }) {
  const workspace = document.getElementById('workspace');
  document.body.classList.add('designer-ui');
  const inspector = document.createElement('aside');
  inspector.id = 'designer-inspector';
  inspector.className = 'designer-inspector';
  inspector.setAttribute('aria-label', 'Selected map details');
  inspector.hidden = true;
  workspace.append(inspector);
  const toolbar = document.createElement('div');
  toolbar.className = 'designer-map-toolbar';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Map view');
  toolbar.innerHTML =
    '<button data-designer-view="plan" aria-pressed="false">Plan</button><button data-designer-view="model" aria-pressed="true">3D</button><span></span>' +
    `<button data-designer-fit aria-label="Fit selected site" title="Fit selected site">${icon(paths.fit)}</button><button data-designer-north aria-label="Reset north" title="Reset north">${icon(paths.north)}</button>`;
  document.getElementById('map-stage').append(toolbar);
  toolbar.querySelector('[data-designer-fit]').onclick = () => fit();
  toolbar.querySelector('[data-designer-north]').onclick = () =>
    map.easeTo({
      bearing: 0,
      duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 200,
    });
  for (const button of toolbar.querySelectorAll('[data-designer-view]'))
    button.onclick = () => {
      document
        .getElementById(button.dataset.designerView === 'plan' ? 'view-2d' : 'view-3d')
        .click();
      document.dispatchEvent(new CustomEvent('urban-dimension', { detail: state.is3d }));
      refresh();
    };
  const exportButton = document.createElement('button');
  exportButton.className = 'designer-global-export';
  exportButton.innerHTML = icon(paths.export) + '<span>Export</span>';
  exportButton.onclick = () => {
    const selectors = [
      '#diagram-export',
      '#analysis-panel-export',
      '.context-export button',
      '.shade-export button',
      '.street-study-toolbar [data-export]',
      '#info-content button',
    ];
    const action = selectors
      .flatMap((s) => [...workspace.querySelectorAll(s)])
      .find((b) => !b.disabled && b.getClientRects().length && /export/i.test(b.textContent));
    if (action) action.click();
  };
  document.querySelector('.top-right').append(exportButton);
  let last = '',
    queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      exportButton.disabled = !state.loaded;
      const gallery = state.program === 'site' && state.info === 'diagram' && state.loaded;
      const climate = state.program === 'site' && state.info === 'analysis' && state.loaded;
      workspace.classList.toggle('designer-gallery-mode', !!gallery);
      workspace.classList.toggle('designer-climate-mode', !!climate);
      inspector.hidden = !gallery;
      toolbar.hidden =
        !state.cityChosen ||
        ['shade', 'street', 'context'].includes(state.program) ||
        state.info === 'explode';
      toolbar
        .querySelectorAll('[data-designer-view]')
        .forEach((b) =>
          b.setAttribute(
            'aria-pressed',
            String((b.dataset.designerView === 'model') === !!state.is3d),
          ),
        );
      const diagram = state.diagrams?.find((d) => d.id === state.activeDiagram);
      const layer = state.groups
        .flatMap((g) => g.leaves)
        .find((l) => l.id === (presetLayers[diagram?.preset] || 'environment-' + diagram?.preset));
      const key = [
        gallery,
        state.activeDiagram,
        state.revision,
        state.is3d,
        layer?.id,
        JSON.stringify(layer?.ramp),
        document.documentElement.dataset.theme,
      ].join(':');
      if (!gallery || last === key) return;
      last = key;
      const features = state.data?.features || [];
      const rows =
        diagram?.preset === 'use-details' && state.statisticsMap?.rows
          ? state.statisticsMap.rows
          : layer
            ? layerLegend(
                layer,
                features,
                state.groups.flatMap((g) => g.leaves).filter((l) => l.group === layer.group),
              )
            : [];
      const values = layer?.ramp
        ? features
            .filter((f) => matchesLayer(layer, f))
            .map((f) => numericAttribute(f.properties, layer.key))
            .filter(Number.isFinite)
        : [];
      let histogram = '';
      if (values.length) {
        const low = values.reduce((a, b) => Math.min(a, b), Infinity),
          high = values.reduce((a, b) => Math.max(a, b), -Infinity),
          bins = Array(12).fill(0);
        for (const value of values)
          bins[Math.min(11, Math.floor(((value - low) / (high - low || 1)) * 12))]++;
        const peak = Math.max(...bins, 1);
        histogram =
          '<section class="designer-distribution"><h3>Distribution</h3><svg viewBox="0 0 240 105" role="img" aria-label="Distribution of selected building values">' +
          bins
            .map(
              (count, i) =>
                `<rect x="${i * 20 + 2}" y="${84 - (count / peak) * 68}" width="15" height="${(count / peak) * 68}" fill="${esc(layer.ramp[Math.min(layer.ramp.length - 1, Math.floor((i / 12) * layer.ramp.length))])}"><title>${count} buildings</title></rect>`,
            )
            .join('') +
          `<path d="M0 85H240" stroke="currentColor" opacity=".25"/><text x="0" y="102">${low.toFixed(1)}</text><text x="240" y="102" text-anchor="end">${high.toFixed(1)}</text></svg></section>`;
      }
      inspector.innerHTML = `<header>${icon(paths.layers)}<h2>${esc(diagram?.name || 'Map details')}</h2></header><section class="designer-legend"><h3>Legend</h3>${rows.length ? rows.map((r) => `<div><i style="background:${esc(r.color)}"></i><span>${esc(r.name.replace(/\s*·\s*\d+ mapped places/g, ''))}${Number.isFinite(r.count) ? ' · ' + r.count.toLocaleString('en') : ''}</span></div>`).join('') : '<p>Mapped site geometry</p>'}</section>${histogram}<section class="designer-display"><h3>Display</h3><span>View</span><div class="designer-view-pair"><button data-inspector-view="plan" aria-pressed="${!state.is3d}">2D</button><button data-inspector-view="model" aria-pressed="${!!state.is3d}">3D</button></div></section><details class="designer-source"><summary>Source & method</summary><p>${esc(diagram?.preset === 'use-details' ? state.statisticsMap?.method || 'Recorded tags and explicitly labelled contextual estimates.' : 'Mapped geometry and available attributes. Estimated heights remain distinct from reported values.')}</p></details><button class="designer-export-map">Export maps</button>`;
      inspector
        .querySelectorAll('[data-inspector-view]')
        .forEach(
          (b) =>
            (b.onclick = () =>
              toolbar.querySelector(`[data-designer-view="${b.dataset.inspectorView}"]`).click()),
        );
      inspector.querySelector('.designer-export-map').onclick = () =>
        document.getElementById('diagram-export')?.click();
    });
  }
  document.addEventListener('urban-research-update', refresh);
  document.addEventListener('urban-theme', refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(document.getElementById('info-content'), { childList: true });
  refresh();
  return {
    refresh,
    destroy() {
      observer.disconnect();
      inspector.remove();
      toolbar.remove();
      exportButton.remove();
      document.removeEventListener('urban-research-update', refresh);
      document.removeEventListener('urban-theme', refresh);
    },
  };
}
