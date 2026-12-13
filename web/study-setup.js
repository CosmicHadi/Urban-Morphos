import { ensureStudyProtocol, escapeHTML as esc } from './research-contract.js';
import { siteOverview } from './plates.js';
export function renderStudySetup(container, state, navigate) {
  ensureStudyProtocol(state);
  const o = state.loaded
    ? siteOverview({ data: state.data, boundary: state.boundary, study: state.study })
    : null;
  container.innerHTML =
    '<section class="study-setup-v3 simple-study"><h1>' +
    esc(state.loaded ? 'Your selected site' : 'Choose your site') +
    '</h1><p>' +
    (state.loaded
      ? 'Your site is ready. Open Urban Form to explore the maps.'
      : 'Select a city, draw an area up to 2 km across, then load its data.') +
    '</p>' +
    (state.loaded
      ? '<div class="setup-metrics"><div><strong>' +
        esc(state.study.name) +
        '</strong><span>City</span></div><div><strong>' +
        ((o?.siteArea || 0) / 1e4).toFixed(1) +
        '<small>ha</small></strong><span>Selected area</span></div><div><strong>' +
        state.data.features.filter((f) => f.properties.kind === 'building').length +
        '</strong><span>Mapped buildings</span></div></div><button data-study-continue class="primary">Explore site maps →</button>'
      : '') +
    '</section>';
  container
    .querySelector('[data-study-continue]')
    ?.addEventListener('click', () => navigate('form'));
}
