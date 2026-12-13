import { projectCache } from './saved-project-data.js';
import { workflow } from './workflow-model.js';
import { comparisonGuidance } from './comparison-presentation.js';
import { ResearchWorker } from './research-worker-pool.js';
import { exportResearchBundle } from './research-bundle.js';
import { mountRelationships } from './relationship-panel.js';
import { spatialTiers } from './academic-protocol.js';
import { setupEvidenceRecords } from './evidence-record-panel.js';
import {
  ensureStudyProtocol,
  metricGroup,
  resultStatus,
  comparisonChecks,
  provenanceHTML,
  escapeHTML,
} from './research-contract.js';
import { availableResearchArtifacts } from './research-artifacts.js';
import { comparisonMetrics, comparisonCSV, CITY_COLOURS } from './comparison-engine.js';
import { comparisonDrawing } from './comparison-graphics.js';
import { comparisonVariableHTML, comparisonVariableCSV, comparisonVariableCases } from './comparison-variable.js';
import { conditionComparisonCSV } from './condition-comparison.js';
import { download } from './map-export-ui.js';
import { contains } from './boundary.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function setupComparisonPanel({ state, map, safeExport, tell }) {
  if (!document.querySelector('link[href="comparison-variable.css"]')) {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'comparison-variable.css'; document.head.append(css);
  }
  let evidencePanel = null;
  let deadline = null,
    container = null,
    current = null,
    worker = null,
    generation = 0,
    key = null,
    error = '',
    busy = false,
    metric = 'building_coverage',
    graph = 'bars',
    origin = null,
    variable = 'orientation',
    conditionDate = '2026-03-20',
    conditionHour = 12,
    sites = [];
  try {
    const saved = JSON.parse(localStorage.getItem('urban-comparison-v1') || '[]');
    sites = saved
      .filter(
        (s) =>
          CITY_COLOURS[s.cityId] &&
          s.schema === 'urban-morphos-comparison-1' &&
          s.values &&
          s.area > 0 &&
          s.origin?.length === 2 &&
          Array.isArray(s.boundary),
      )
      .slice(-20);
  } catch {}
  const active = () => (state.program || 'site') === 'site' && state.info === 'compare',
    rows = () => (current ? (sites.some(s => s.id === current.id)
      ? sites.map(s => s.id === current.id ? current : s)
      : [...sites, current]) : sites);
  const attachOrientation = record => {
    if (!record) return record;
    const batch = projectCache(state)?.orientation || workflow(state).orientationStudy;
    const sample = batch?.result ? {
      period: batch.period || batch.settings,
      streets: batch.result.streets.map(({ id, name }) => ({ id, name })),
      rows: batch.result.rows.map(({ streetIndex, segment, angle, hw, coverage, shade, eligibleLength, length, heightProvenance, sourceIds }) =>
        ({ streetIndex, segment, angle, hw, coverage, shade, eligibleLength, length, heightProvenance, sourceIds })),
    } : null;
    record.orientationSample = state.projectComparisons?.find(site => site.id === record.id)?.orientationSample ||
      sample || sites.find(site => site.id === record.id)?.orientationSample || null;
    record.conditionSeasons = state.projectComparisons?.find(site => site.id === record.id)?.conditionSeasons ||
      sites.find(site => site.id === record.id)?.conditionSeasons || null;
    record.selectedSiteLabel ||= state.projectComparisons?.find(site => site.id === record.id)?.selectedSiteLabel;
    return record;
  };
  function cancel() {
    evidencePanel?.destroy();
    evidencePanel = null;
    generation++;
    clearTimeout(deadline);
    deadline = null;
    worker?.terminate();
    worker = null;
    busy = false;
  }
  function calculate() {
    cancel();
    if (!active()) return;
    if (!state.loaded) {
      current = null;
      paint();
      return;
    }
    const saved = projectCache(state)?.comparison;
    if (saved && (!origin || origin.every((v, i) => Math.abs(v - saved.origin[i]) < 1e-8))) {
      current = attachOrientation(saved);
      sites = state.projectComparisons || sites;
      error = '';
      paint();
      return;
    }
    busy = true;
    current = null;
    error = '';
    const token = generation;
    worker = new ResearchWorker(new URL('./comparison-worker.js', import.meta.url), {
      priority: 2,
    });
    deadline = setTimeout(() => {
      if (token === generation) {
        cancel();
        error = 'Comparison exceeded 45 seconds. Choose a smaller study area.';
        paint();
      }
    }, 45000);
    worker.onmessage = ({ data }) => {
      if (token !== generation || !active()) return;
      clearTimeout(deadline);
      deadline = null;
      worker?.terminate();
      worker = null;
      busy = false;
      if (data.error) error = data.error;
      else current = attachOrientation(data.result);
      paint();
    };
    worker.onerror = (e) => {
      if (token !== generation) return;
      cancel();
      error = e.message;
      paint();
    };
    worker.postMessage({
      features: state.data.features,
      study: state.study,
      boundary: state.boundary,
      metadata: state.data.metadata,
      origin,
      protocol: structuredClone(ensureStudyProtocol(state)),
      artifacts: availableResearchArtifacts(state),
    });
    paint();
  }
  function paint() {
    if (!container || !active()) return;
    evidencePanel?.destroy();
    evidencePanel = null;
    const records = rows();
    state.comparisonRecords = records;
    const def = comparisonMetrics.find((d) => d.key === metric),
      drawing = comparisonDrawing(records, {
        metric,
        graph,
        dark: document.documentElement.dataset.theme === 'dark',
      }),
      areas = records.map((s) => s.area),
      areaWarning = areas.length > 1 && Math.max(...areas) > Math.min(...areas) * 1.1;
    container.innerHTML =
      '<div class="comparison-panel"><span class="research-kicker">SITE COMPARISON</span><h1>Compare sites</h1><p class="method-note">Compare selected areas, not entire cities. Use matched urban fabrics and boundary sizes. Colour identifies the city; values retain their units.</p><div class="comparison-controls"><label>Graph<select data-compare-graph>' +
      [
        ['bars', 'Numerical benchmark'],
        ['landuse', 'Land-use composition'],
        ['orientation', 'Street orientation'],
        ['access', '5 / 10 / 15 min network reach'],
        ['heights', 'Height distribution'],
      ]
        .map(
          ([v, l]) =>
            '<option value="' + v + '" ' + (graph === v ? 'selected' : '') + '>' + l + '</option>',
        )
        .join('') +
      '</select></label><label ' +
      (graph !== 'bars' ? 'hidden' : '') +
      '>Metric<select data-compare-metric>' +
      [...new Set(comparisonMetrics.map((d) => metricGroup(d.key)))]
        .map(
          (group) =>
            '<optgroup label="' +
            esc(group) +
            '">' +
            comparisonMetrics
              .filter((d) => metricGroup(d.key) === group)
              .map(
                (d) =>
                  '<option value="' +
                  d.key +
                  '" ' +
                  (d.key === metric ? 'selected' : '') +
                  '>' +
                  esc(d.label) +
                  ' · ' +
                  esc(d.unit) +
                  '</option>',
              )
              .join('') +
            '</optgroup>',
        )
        .join('') +
      '</select></label></div><p role="status" class="comparison-status">' +
      (busy ? 'Calculating this site only…' : esc(error)) +
      '</p><details class="comparison-protocol" open><summary>Comparison readiness</summary><ul>' +
      comparisonChecks(records, metric)
        .map((c) => '<li>' + esc(c.text) + '</li>')
        .join('') +
      '</ul></details><div class="comparison-chart">' +
      drawing.svg +
      '</div><div class="comparison-actions"><button data-compare-recalculate ' +
      (busy ? 'disabled' : '') +
      '>Recalculate site</button><button data-compare-add ' +
      (!current || busy ? 'disabled' : '') +
      '>Add this site to comparison</button><button data-compare-csv ' +
      (!records.length ? 'disabled' : '') +
      '>Download CSV</button><button data-compare-export ' +
      (!records.length ? 'disabled' : '') +
      '>Preview &amp; export chart</button></div>' +
      (areaWarning
        ? '<p class="method-note">Boundary areas differ by more than 10%. Compare normalized densities carefully; catchments are clipped at each boundary.</p>'
        : '') +
      '<div class="comparison-sites">' +
      sites
        .map(
          (s) =>
            '<div><i style="background:' +
            CITY_COLOURS[s.cityId] +
            '"></i><span>' +
            esc(s.label) +
            ' · ' +
            (s.area / 1e6).toFixed(2) +
            ' km²</span><button data-compare-remove="' +
            esc(s.id) +
            '" aria-label="Remove ' +
            esc(s.label) +
            '">×</button></div>',
        )
        .join('') +
      '</div>' +
      (current
        ? '<label class="comparison-label">Site / neighbourhood label<input data-compare-label value="' +
          esc(current.label) +
          '"></label><p class="method-note">Walking origin: ' +
          current.origin.map((n) => n.toFixed(5)).join(', ') +
          '. Click the selected-area map to change it. Fixed protocol: 80 m/min walking; 25 m corridor radius; partial edges included.</p><table class="comparison-values"><thead><tr><th>Current-site metric</th><th>Value</th><th>Loaded-field support</th></tr></thead><tbody>' +
          comparisonMetrics
            .map(
              (d) =>
                '<tr><td>' +
                esc(d.label) +
                '<details class="metric-definition"><summary>Definition</summary><p>' +
                esc(d.method) +
                '</p><small>' +
                esc(
                  d.status === 'mapped'
                    ? 'Mapped / derived geometry'
                    : 'Modelled / estimated inputs',
                ) +
                '</small></details></td><td>' +
                (Number.isFinite(current.values[d.key])
                  ? current.values[d.key].toLocaleString('en', { maximumFractionDigits: 2 })
                  : '<span class="research-missing">' +
                    esc(resultStatus(current, d.key)) +
                    '</span>') +
                ' <small>' +
                esc(d.unit) +
                '</small></td><td>' +
                Math.round(current.coverage[d.key] || 0) +
                '%</td></tr>',
            )
            .join('') +
          '</tbody></table><p class="method-note">Input support describes fields in loaded records, not completeness of the real city. Unsupported values are blank in CSV. Source: ' +
          esc(current.source) +
          ' · ' +
          esc(current.sourceDate?.slice(0, 10) || 'date not documented') +
          '</p>'
        : '') +
      '<details><summary>Completed study provenance</summary><p>Additional shade, climate and street-cut metrics appear after completing those studies for the current boundary. Blank values are not zero. Match study days, sampling and source support before comparing sites.</p><div class="comparison-provenance">' +
      provenanceHTML(current?.analysisProvenance) +
      '</div></details><details data-compare-methods><summary>Data & calculation methods</summary><p>Load one site in each city and add its metrics here. Comparison records remain in this browser; this does not save a project. CSV records boundaries, origin, formula, units, source/date, calculated time, field coverage and input settings. Same methods and categories are used for every site. No combined city score is produced.</p><p><a href="https://unhabitat.org/sites/default/files/2020/08/streets_as_public_spaces_and_drivers_of_urban_prosperity.pdf" target="_blank" rel="noopener noreferrer">UN-Habitat street indicators</a> · <a href="https://docs.qgis.org/3.10/en/docs/user_manual/processing_algs/qgis/networkanalysis.html" target="_blank" rel="noopener noreferrer">Network service-area methods</a> · <a href="https://wiki.openstreetmap.org/wiki/Key:building:levels" target="_blank" rel="noopener noreferrer">OSM floor-count definitions</a></p><p>Catchment corridor area is the union of 25 m buffers around reachable network portions, clipped to the site. It is not public-accessible land. Source gaps, unjoined crossings and boundary truncation affect results.</p></details></div>';
    const decision = container.querySelector('.analysis-decision');
    if (decision) container.querySelector('.comparison-panel h1').after(decision);
    const panel = container.querySelector('.comparison-panel'),
      guidance = comparisonGuidance({ loaded: state.loaded, busy, current, records, saved: sites });
    panel.setAttribute('aria-busy', String(busy));
    const start = document.createElement('section');
    start.className = 'comparison-start';
    start.setAttribute('aria-label', 'Comparison cases');
    start.innerHTML =
      '<span class="research-kicker">' +
      guidance.count +
      ' available ' +
      (guidance.count === 1 ? 'case' : 'cases') +
      '</span><h2>' +
      esc(guidance.heading) +
      '</h2><p>' +
      esc(guidance.description) +
      '</p><div class="comparison-task-actions"></div>';
    const intro = panel.querySelector('h1+p');
    intro.after(start);
    const taskActions = start.querySelector('.comparison-task-actions'),
      add = panel.querySelector('[data-compare-add]'),
      recalculate = panel.querySelector('[data-compare-recalculate]');
    if (guidance.action === 'add') add.classList.add('primary');
    add.hidden = !current || busy;
    add.textContent =
      current && sites.some((s) => s.id === current.id)
        ? 'Update saved site'
        : 'Add this site to comparison';
    taskActions.append(add);
    const setup = document.createElement('button');
    setup.type = 'button';
    setup.textContent = guidance.count ? 'Select another study area →' : 'Open Site Setup →';
    setup.className = 'primary';
    setup.hidden = guidance.action !== 'setup';
    setup.onclick = () => document.querySelector('[data-research-section="setup"]')?.click();
    taskActions.append(setup);
    recalculate.disabled = !state.loaded || busy;
    recalculate.hidden = !state.loaded;
    taskActions.append(recalculate);
    if (guidance.action === 'recalculate') recalculate.classList.add('primary');
    start.append(
      panel.querySelector('.comparison-status'),
      panel.querySelector('.comparison-sites'),
    );
    if (current && !sites.some((s) => s.id === current.id)) {
      const pending = document.createElement('p');
      pending.className = 'method-note';
      pending.textContent = 'Current site: ' + current.label + ' · not saved to comparison yet';
      start.querySelector('.comparison-sites').append(pending);
    }
    const currentLabel = panel.querySelector('.comparison-label');
    if (currentLabel) start.insertBefore(currentLabel, taskActions);
    panel.querySelector('.comparison-controls').hidden = records.length < 2;
    panel.querySelector('.comparison-chart').hidden = records.length < 2;
    const table = panel.querySelector('.comparison-values');
    if (table) {
      const details = document.createElement('details');
      details.className = 'comparison-current-details';
      const summary = document.createElement('summary');
      summary.textContent = 'Current site metrics & field support';
      details.append(summary);
      table.before(details);
      details.append(table);
    }
    const exportActions = panel.querySelector('.comparison-actions'),
      exports = document.createElement('details');
    exports.className = 'comparison-exports';
    exports.open = records.length >= 2;
    const exportTitle = document.createElement('summary');
    exportTitle.textContent = 'Exports';
    exportActions.before(exports);
    exports.append(exportTitle, exportActions);
    exports.hidden = !records.length && !state.loaded;
    const caution = document.createElement('p');
    caution.className = 'method-note';
    caution.textContent =
      'Sites are independent cases; streets and cuts are nested observations. Missing values are not zero.';
    start.after(caution);
    const tier = document.createElement('p');
    tier.className = 'academic-scale-caption';
    tier.textContent = spatialTiers(records).caption;
    panel.querySelector('[data-compare-methods]').prepend(tier);
    const relationships = mountRelationships(panel, records, safeExport);
    if (records.length < 2) {
      const details = document.createElement('details'),
        summary = document.createElement('summary');
      summary.textContent = 'Orientation relationships & requirements';
      details.append(summary);
      relationships.before(details);
      details.append(relationships);
    }
    const variableHost = document.createElement('div');
    variableHost.innerHTML = comparisonVariableHTML(records, variable, {date:conditionDate,hour:conditionHour});
    start.after(variableHost);
    variableHost.querySelectorAll('[data-comparison-variable]').forEach(button => button.onclick = () => {
      variable = button.dataset.comparisonVariable;
      paint();
    });
    variableHost.querySelector('[data-condition-date]')?.addEventListener('change', event => {
      conditionDate = event.target.value; paint();
    });
    variableHost.querySelector('[data-condition-hour]')?.addEventListener('change', event => {
      conditionHour = Number(event.target.value); paint();
    });
    variableHost.querySelector('[data-condition-csv]')?.addEventListener('click', () =>
      download(conditionComparisonCSV(records, { date: conditionDate, hour: conditionHour }),
        'urban-morphos-street-conditions.csv', 'text/csv;charset=utf-8'));
    variableHost.querySelector('[data-comparison-variable-csv]')?.addEventListener('click', () =>
      download(comparisonVariableCSV(comparisonVariableCases(records, variable), variable),
        `urban-morphos-${variable}-comparison.csv`, 'text/csv;charset=utf-8'));
    const legacy = document.createElement('details');
    legacy.className = 'comparison-other-analyses';
    const legacyTitle = document.createElement('summary');
    legacyTitle.textContent = 'Other comparison metrics and relationships';
    legacy.append(legacyTitle);
    for (const selector of ['.comparison-controls', '.comparison-protocol', '.comparison-chart']) {
      const element = panel.querySelector(selector);
      if (element) legacy.append(element);
    }
    if (relationships.isConnected) legacy.append(relationships);
    variableHost.after(legacy);
    if (records.length >= 2) {
      start.before(variableHost);
      const caseDetails = document.createElement('details');
      caseDetails.className = 'comparison-case-management';
      const caseTitle = document.createElement('summary');
      caseTitle.textContent = `Manage ${records.length} selected sites`;
      start.before(caseDetails);
      caseDetails.append(caseTitle, start);
    }
    const bundleButton = document.createElement('button');
    bundleButton.textContent = 'Export analysis package';
    bundleButton.disabled = !state.loaded || busy;
    bundleButton.onclick = async () => {
      bundleButton.disabled = true;
      try {
        await exportResearchBundle(
          state,
          {
            ...state,
            protocol: ensureStudyProtocol(state),
            layers: state.groups.flatMap((g) => g.leaves),
            theme: document.documentElement.dataset.theme,
          },
          (message) => {
            const status = container.querySelector('.comparison-status');
            if (status) status.textContent = message;
          },
        );
      } catch (e) {
        tell(e.message);
      } finally {
        if (bundleButton.isConnected) bundleButton.disabled = false;
      }
    };
    container.querySelector('.comparison-actions').append(bundleButton);
    evidencePanel = setupEvidenceRecords(
      container.querySelector('.comparison-panel'),
      state,
      current,
      tell,
    );
    // The variable comparison ends at Site results; the older metrics, case management and
    // evidence blocks stay in the DOM (their handlers expect them) but are not shown.
    if (records.length >= 2) {
      for (let next = variableHost.nextElementSibling; next; next = next.nextElementSibling) next.hidden = true;    }
    container.querySelector('[data-compare-graph]').onchange = (e) => {
      graph = e.target.value;
      paint();
    };
    container.querySelector('[data-compare-metric]').onchange = (e) => {
      metric = e.target.value;
      paint();
    };
    container.querySelector('[data-compare-recalculate]').onclick = calculate;
    container.querySelector('[data-compare-add]').onclick = () => {
      if (!current) return;
      const field = container.querySelector('[data-compare-label]');
      if (field) {
        current.label = field.value.trim().slice(0, 80) || current.city;
        ensureStudyProtocol(state).label = current.label;
        current.protocol = { ...ensureStudyProtocol(state) };
      }
      sites = [...sites.filter((s) => s.id !== current.id), structuredClone(current)].slice(-20);
      try {
        localStorage.setItem('urban-comparison-v1', JSON.stringify(sites));
      } catch {
        tell('Comparison storage is full. Export your CSV before leaving.');
      }
      paint();
      requestAnimationFrame(() =>
        container
          .querySelector('.comparison-task-actions button.primary:not([hidden]):not(:disabled)')
          ?.focus({ preventScroll: true }),
      );
    };
    container.querySelector('[data-compare-csv]').onclick = () =>
      download(comparisonCSV(records), 'urban-morphos-comparison.csv', 'text/csv;charset=utf-8');
    container.querySelector('[data-compare-export]').onclick = () => {
      safeExport(drawing);
      const preview = document.querySelector('#export-dialog .export-inspect');
      if (preview) preview.open = true;
    };
    container.querySelectorAll('[data-compare-remove]').forEach(
      (b) =>
        (b.onclick = () => {
          sites = sites.filter((s) => s.id !== b.dataset.compareRemove);
          localStorage.setItem('urban-comparison-v1', JSON.stringify(sites));
          paint();
        }),
    );
    const label = container.querySelector('[data-compare-label]');
    if (label)
      label.onchange = (e) => {
        current.label = e.target.value.trim().slice(0, 80) || current.city;
        ensureStudyProtocol(state).label = current.label;
        current.protocol = { ...ensureStudyProtocol(state) };
      };
  }
  map.on('click', (e) => {
    if (active() && contains([e.lngLat.lng, e.lngLat.lat], state.boundary)) {
      origin = [e.lngLat.lng, e.lngLat.lat];
      calculate();
    }
  });
  return {
    render(node) {
      container = node;
      document.body.classList.add('comparison-mode');
      const next =
        state.boundaryId +
        ':' +
        state.revision +
        ':' +
        (state.researchArtifacts?.updatedAt || 0) +
        ':' +
        (state.climate?.source || '');
      if (key !== next) {
        key = next;
        origin = null;
        calculate();
      } else if (!current && !worker) calculate();
      else paint();
    },
    suspend() {
      cancel();
      document.body.classList.remove('comparison-mode');
    },
  };
}
