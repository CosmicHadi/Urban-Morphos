import { boundaryArea } from './boundary.js';
export function setupSiteConsole({ state, map }) {
  const stage = document.getElementById('map-stage'),
    sidebar = document.getElementById('sidebar'),
    console = document.createElement('section');
  console.className = 'site-console';
  console.setAttribute('aria-label', 'Site selection console');
  const controls = document.createElement('div');
  controls.className = 'site-console-controls';
  for (const node of [
    sidebar.querySelector('.city-picker'),
    document.getElementById('search-form'),
    document.getElementById('search-results'),
    sidebar.querySelector('.area-card'),
  ])
    if (node) controls.append(node);
  const summary = document.createElement('div');
  summary.className = 'site-console-summary';
  console.append(controls, summary);
  stage.append(console);
  const layers = document.createElement('aside');
  layers.className = 'setup-layers';
  layers.setAttribute('aria-label', 'Site layers');
  layers.append(sidebar.querySelector('.layer-card'));
  stage.append(layers);
  let lastKey = null;
  const update = () => {
    // Called on every map move: rebuild only when the displayed state changes.
    const key = [!!state.loaded, !!state.siteLoading, !!state.siteLoadError, !!state.boundary].join('|');
    if (key === lastKey) return;
    lastKey = key;
    summary.replaceChildren();
    summary.hidden = !!state.loaded;
    if (state.loaded) return;
    const title = document.createElement('h2');
    title.textContent = state.siteLoading
      ? 'Loading site data…'
      : state.siteLoadError
        ? 'Site data unavailable'
        : state.loaded
          ? 'Selected site'
          : state.boundary
            ? 'Boundary ready'
            : 'Select your area';
    summary.append(title);
    const p = document.createElement('p');
    p.textContent = state.siteLoading
      ? 'Loading mapped features for this boundary. You can keep exploring sections.'
      : state.siteLoadError
        ? state.loaded
          ? 'Previous site data remains available. Review the loading message before retrying.'
          : 'Your boundary is retained. Choose Load info to retry.'
        : state.loaded
          ? state.study.name +
            ' · ' +
            (boundaryArea(state.boundary, state.study.center) / 1e4).toLocaleString('en', {
              maximumFractionDigits: 1,
            }) +
            ' ha · ' +
            state.data.features
              .filter((f) => f.properties.kind === 'building')
              .length.toLocaleString() +
            ' buildings'
          : state.boundary
            ? 'Your study boundary is selected. Choose Load info to prepare its analysis data.'
            : 'Choose a city, then draw a boundary up to 2 km across.';
    summary.append(p);
    if (state.loaded) {
      const button = document.createElement('button');
      button.className = 'primary';
      button.textContent = 'Explore maps →';
      button.onclick = () => document.querySelector('[data-research-section="form"]').click();
      summary.append(button);
    }
  };
  return { update };
}
