import { ResearchWorker } from './research-worker-pool.js';
import { workflow } from './workflow-model.js';
import { ensureStudyProtocol } from './research-contract.js';
import { seasonalDays } from './shade-engine.js';
import { orientationResults, orientationCSV, esc, number } from './orientation-results.js';
import { variableResults } from './variable-results.js';
import { orientationWorkbook } from './orientation-excel.js';
import { createOrientationMaps } from './orientation-maps.js';
import { download } from './map-export-ui.js';
import { projectCache } from './saved-project-data.js';

export function setupOrientationWorkspace({ state, onExit }) {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'orientation-workspace.css'; document.head.append(css);
  const root = document.createElement('section'); root.id = 'orientation-workspace'; root.hidden = true;
  root.setAttribute('aria-label', 'Solar and Shade · Orientation'); document.getElementById('workspace').append(root);
  const maps = createOrientationMaps(state);
  let active = false, worker, geometryWorker, geometryGeneration = 0, generation = 0, streets = [], settings, sourceKey, result, activeVariable = 'orientation',
    busy = false, ready = false, progress = '', done = 0, total = 1, runAfterCatalogue = false;
  const q = s => root.querySelector(s);
  const globalPeriod = () => {
    const protocol = ensureStudyProtocol(state), interval = state.workflow?.assumptions?.interval;
    return { date: state.date || '2026-03-20', window: [...protocol.solarWindow],
      interval: [60,120,180].includes(interval) ? interval : 60 };
  };
  const period = () => ({ date: settings.date, window: [...settings.window], interval: settings.interval });
  const key = () => JSON.stringify([state.boundaryId, state.revision, state.boundary,
    state.workflow?.heightPolicyConfigured, state.workflow?.assumptions?.defaultHeight,
    state.workflow?.assumptions?.storeyHeight, globalPeriod()]);
  const resultKey = () => JSON.stringify([sourceKey, settings]);
  function persist() { workflow(state).orientationStudy = { sourceKey, settings: structuredClone(settings), resultKey: result ? resultKey() : null, result }; }
  function ensureGeometry() {
    if (!active || !result || result.geometryMeasured || geometryWorker || activeVariable === 'orientation') return;
    const id = ++geometryGeneration, key = resultKey(), assumptions = state.workflow?.assumptions || {};
    progress = 'Measuring street geometry…'; status();
    geometryWorker = new ResearchWorker('./orientation-geometry-worker.js', { priority: 3 });
    geometryWorker.onerror = e => { geometryWorker = null; progress = e.message || 'Street geometry could not be measured.'; status(); };
    geometryWorker.onmessage = ({ data: m }) => {
      if (!active || m.id !== geometryGeneration || key !== resultKey()) return;
      if (m.type === 'progress') { progress = m.label; status(); }
      if (m.type === 'error') { geometryWorker?.terminate(); geometryWorker = null; progress = m.message; status(); }
      if (m.type === 'done') {
        const byId = new Map(m.rows.map(row => [row.id,row]));
        result = { ...result, rows: result.rows.map(row => ({ ...row, ...byId.get(row.id) })), geometryMeasured: true };
        geometryWorker?.terminate(); geometryWorker = null; progress = 'Street geometry measured.'; persist(); render();
      }
    };
    geometryWorker.postMessage({ id, selected: result.streets.map(s => s.id), input: { data: state.data,
      sourceData: state.raw?.features?.length ? state.raw : state.data, study: state.study, boundary: state.boundary, shadeSources: 'combined',
      ...(state.workflow?.heightPolicyConfigured ? { defaultHeight: assumptions.defaultHeight, storeyHeight: assumptions.storeyHeight } : {}) } });
  }
  function status() {
    root.setAttribute('aria-busy', String(busy));
    const label = q('[data-batch-status]'); if (label) label.textContent = progress;
    const bar = q('progress'); if (bar) { bar.max = total || 1; bar.value = done; bar.hidden = !busy; }
    const run = q('[data-action=run]'); if (run) run.disabled = busy || (!streets.length && !settings.selected.length);
    const cancel = q('[data-action=cancel]'); if (cancel) cancel.hidden = !busy;
    root.querySelectorAll('.orientation-settings select,.orientation-settings input').forEach(el => el.disabled = busy);
  }
  function render() {
    root.dataset.variable = activeVariable;
    const dates = seasonalDays(Number(settings.date.slice(0, 4)));
    root.innerHTML = `<aside class="orientation-settings"><button data-action="back">← Section overview</button><p class="orientation-eyebrow">Solar & Shade</p><h1>Building shade and orientation</h1><p>${esc(state.study?.name || 'Selected site')} · three-street sample</p>
      <h2>Study day and time</h2><div class="orientation-date-chips">${dates.map(d => `<button data-date="${d.date}" aria-pressed="${settings.date === d.date}">${esc(d.label)}</button>`).join('')}</div>
      <label>Date<input type="date" data-setting="date" value="${esc(settings.date)}"></label>
      <div class="orientation-time"><label>Start [${state.study?.tz === 4 ? 'GST' : 'LAST'}]<input type="number" min="0" max="24" step="0.5" data-setting="start" value="${settings.window[0]}"></label><label>End [${state.study?.tz === 4 ? 'GST' : 'LAST'}]<input type="number" min="0" max="24" step="0.5" data-setting="end" value="${settings.window[1]}"></label></div>
      <label>Shadow interval<select data-setting="interval">${[60,120,180].map(v => `<option value="${v}" ${settings.interval === v ? 'selected' : ''}>${v === 60 ? '1 hour' : v === 120 ? '2 hours' : '3 hours'}</option>`).join('')}</select></label>
      <h2>Selected streets</h2><p>Choose up to three connected streets. Segments follow changes in opposing building pairs and substantial street turns, located with 5 m probes. Open or unsupported frontages are labelled.</p>
      ${[0,1,2].map(i => `<label>Street ${'ABC'[i]}<select data-street="${i}"><option value="">Not selected</option>${streets.map(s => `<option value="${esc(s.id)}" ${settings.selected[i] === s.id ? 'selected' : ''}>${esc(s.name)} · ${number(s.length,0)} m · ${number(s.angle)}°</option>`).join('')}</select></label>`).join('')}
      <div class="orientation-actions"><button data-action="run">Run batch</button><button data-action="cancel" hidden>Cancel</button></div><progress max="1" value="0" hidden></progress><p data-batch-status role="status" aria-live="polite"></p></aside>
      <main class="orientation-content"><div class="orientation-maps-slot"></div><nav class="orientation-variable" aria-label="Choose primary variable"><strong>Select a primary variable</strong><div>${[['orientation','Orientation'],['hw','H/W ratio'],['coverage','Building coverage']].map(([id,label]) => `<button data-variable="${id}" aria-pressed="${activeVariable === id}">${label}</button>`).join('')}</div></nav><div class="orientation-output">${activeVariable === 'orientation' ? result ? orientationResults(result) : '<div class="orientation-empty"><h2>Orientation & pedestrian shade</h2><p>The charts and table appear here after the selected street batch finishes.</p></div>' : result?.geometryMeasured ? variableResults(result,activeVariable) : `<div class="orientation-empty"><h2>${activeVariable === 'hw' ? 'H/W ratio' : 'Building coverage'}</h2><p>${result ? 'Measuring the same street segments and building footprints…' : 'The charts and table appear here after the selected street batch finishes.'}</p></div>`}</div></main>`;
    q('.orientation-maps-slot').append(maps.element);
    status();
  }
  function fail(message) { busy = false; progress = message; worker?.release(); status(); }
  function init(force = false) {
    worker?.terminate(); ready = false; runAfterCatalogue = force; const id = ++generation;
    if (!state.loaded || !state.boundary?.length) { fail('Select and load a site first.'); return; }
    busy = true; progress = 'Finding connected streets…'; done = 0; total = 1; status();
    worker = new ResearchWorker('./orientation-worker.js', { priority: 3 });
    worker.onerror = e => { ready = false; fail(e.message || 'The batch could not start. Try Run batch again.'); };
    worker.onmessage = ({ data: m }) => {
      if (!active || m.id !== generation) return;
      if (m.type === 'catalogue') {
        streets = m.streets; ready = true; worker.release(); busy = false;
        const valid = settings.selected.filter(v => streets.some(s => s.id === v));
        settings.selected = valid.length ? valid : m.selected;
        render();
        if (!streets.length) { fail('No connected walking streets of at least 50 m were found inside this site.'); return; }
        if (result && !runAfterCatalogue) { progress = 'Loaded completed batch.'; status(); }
        else { runAfterCatalogue = false; run(); }
      } else if (m.type === 'progress') { progress = m.label; done = m.done; total = m.total; status(); }
      else if (m.type === 'done') {
        result = m.result; busy = false; worker.release(); progress = `Batch complete · ${result.rows.length} segments · ${number(result.hours)} daylight hours.`;
        persist(); render(); ensureGeometry();
      } else if (m.type === 'error') fail(m.message);
    };
    const assumptions = state.workflow?.assumptions || {};
    worker.postMessage({ id, type: 'init', input: { data: state.data, sourceData: state.raw?.features?.length ? state.raw : state.data,
      study: state.study, boundary: state.boundary, shadeSources: 'combined',
      ...(state.workflow?.heightPolicyConfigured ? { defaultHeight: assumptions.defaultHeight, storeyHeight: assumptions.storeyHeight } : {}) } });
  }
  function run() {
    if (busy) return;
    geometryWorker?.terminate(); geometryWorker = null; geometryGeneration++;
    if (!ready || !worker || worker.closed) { result = null; persist(); init(true); return; }
    settings.selected = settings.selected.filter(Boolean);
    if (!settings.selected.length || new Set(settings.selected).size !== settings.selected.length) { fail('Select one to three different streets.'); return; }
    busy = true; result = null; progress = 'Starting shared shadow batch…'; done = 0; total = 1; persist(); render();
    worker.postMessage({ id: generation, type: 'run', ...period(), selected: settings.selected });
  }
  function changePeriod() {
    result = null; persist(); render(); maps.load(period()); run();
  }
  function close() {
    const wasActive = active; active = false; busy = false; ready = false; generation++;
    worker?.terminate(); worker = null; geometryWorker?.terminate(); geometryWorker = null; geometryGeneration++; maps.close(); root.hidden = true;
    document.body.classList.remove('orientation-mode', 'shade-mode'); if (wasActive) onExit?.();
  }
  root.addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'back') close();
    if (action === 'run') run();
    if (action === 'cancel') { generation++; worker?.terminate(); worker = null; ready = false; busy = false; progress = 'Batch cancelled. Choose Run batch to restart.'; status(); }
    if (action === 'csv' && result) download(orientationCSV(result), 'orientation-shade.csv', 'text/csv;charset=utf-8');
    if (action === 'excel' && result) {
      const button = e.target.closest('button'); button.disabled = true;
      orientationWorkbook(result, activeVariable, q('.orientation-output').querySelectorAll('.orientation-charts svg'))
        .then(blob => download(blob, `urban-morphos-${activeVariable}-shade.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
        .catch(error => { progress = error.message || 'Excel export failed.'; status(); })
        .finally(() => { button.disabled = false; });
    }
    const date = e.target.closest('[data-date]')?.dataset.date;
    if (date && date !== settings.date && !busy) { settings.date = date; changePeriod(); }
    const variable = e.target.closest('[data-variable]')?.dataset.variable;
    if (variable && variable !== activeVariable) { activeVariable = variable; render(); ensureGeometry(); }
  });
  root.addEventListener('change', e => {
    if (busy) return;
    const el = e.target;
    if (el.dataset.street !== undefined) {
      settings.selected[Number(el.dataset.street)] = el.value;
      geometryWorker?.terminate(); geometryWorker = null; geometryGeneration++;
      result = null; persist(); q('.orientation-output').innerHTML = '<div class="orientation-empty">Street selection changed. Run the batch to update the charts and table.</div>';
      progress = 'Ready to calculate the selected streets.'; status(); return;
    }
    if (el.dataset.setting === 'date') settings.date = el.value;
    else if (el.dataset.setting === 'start') settings.window[0] = Number(el.value);
    else if (el.dataset.setting === 'end') settings.window[1] = Number(el.value);
    else if (el.dataset.setting === 'interval') settings.interval = Number(el.value);
    else return;
    changePeriod();
  });
  return {
    open() {
      active = true; root.hidden = false; document.body.classList.add('orientation-mode', 'shade-mode');
      sourceKey = key(); const saved = workflow(state).orientationStudy;
      settings = saved?.sourceKey === sourceKey ? structuredClone(saved.settings) : { ...globalPeriod(), selected: [] };
      result = saved?.resultKey === resultKey() ? saved.result : null;
      const pre = projectCache(state)?.orientation;
      if (!result && pre?.result && JSON.stringify(pre.period) === JSON.stringify(period()) &&
        (!settings.selected.length || JSON.stringify(settings.selected) === JSON.stringify(pre.selected))) {
        settings.selected = [...pre.selected]; streets = pre.streets; result = pre.result;
        progress = 'Loaded the saved batch for this site.'; persist(); render(); maps.load(period()); ensureGeometry(); return;
      }
      render(); maps.load(period()); init();
    }, close,
    refresh() { if (active && sourceKey !== key()) { worker?.terminate(); ready = false; busy = false; this.open(); } },
    destroy() { active = false; worker?.terminate(); geometryWorker?.terminate(); maps.destroy(); root.remove(); css.remove(); }
  };
}
