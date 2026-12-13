import { ResearchWorker } from './research-worker-pool.js';
import { ensureStudyProtocol, escapeHTML as esc } from './research-contract.js';
import { streetAnalysisDrawing } from './section-sim-drawing.js';
export function setupDesignTests({ state, safeExport }) {
  let node = null,
    worker = null,
    token = 0,
    busy = false,
    error = '',
    resultKey = null,
    result = null,
    cut = 0,
    season = 'Summer',
    index = 0;
  const options = {
    type: 'height',
    targetHW: 1.5,
    canopyWidth: 3,
    canopyHeight: 3,
    openingWidth: 15,
    assumedPedWidth: null,
  };
  function stop() {
    token++;
    worker?.terminate();
    worker = null;
    busy = false;
  }
  function draw() {
    if (!node || !result) return;
    const frames = result.frames.filter(
        (f) => f.cut === cut && f.season === season && f.version === 0,
      ),
      hour = frames[Math.min(index, frames.length - 1)]?.hour;
    if (hour === undefined) return;
    const pairs = [0, 1].map((version) =>
      result.frames.find(
        (f) => f.cut === cut && f.season === season && f.version === version && f.hour === hour,
      ),
    );
    const maxHeight =
      Math.max(
        40,
        ...pairs.flatMap((p) => (p?.section.profile.buildings || []).map((b) => b.height || 0)),
      ) * 1.15;
    node.querySelector('[data-sandbox-figures]').innerHTML = pairs
      .map((p, i) => {
        if (!p) return '';
        const d = streetAnalysisDrawing(p.section, p.frame, {
          kind: 'shade',
          theme: 'light',
          fullHeight: true,
          physicalHeightLimit: maxHeight,
          source: i
            ? 'Controlled geometric alternative; not existing survey'
            : state.data.metadata?.source,
        });
        state.researchDrawings = { ...(state.researchDrawings || {}), ['designTest' + i]: d };
        return (
          '<article><h3>' +
          (i ? 'Controlled alternative' : 'Existing baseline') +
          '</h3>' +
          d.svg +
          '</article>'
        );
      })
      .join('');
    node.querySelector('[data-sandbox-time]').textContent = hour.toFixed(1) + ' LAST';
  }
  function render(target) {
    node = target;
    const currentKey = state.boundaryId + ':' + state.revision;
    if (resultKey !== currentKey) result = null;
    node.classList.add('academic-design-panel');
    const ready =
      !!state.researchStreet?.sections?.length && state.researchStreetSiteKey === currentKey;
    node.innerHTML =
      '<span class="research-kicker">CONTROLLED TEST / FIXED ASSESSMENT COHORT</span><h1>Test a design option</h1>' +
      (!ready
        ? '<p>First complete a three-cut street study for this selected site. These tests use those actual cut coordinates and source geometry.</p>'
        : '') +
      '<div class="research-form"><label>Geometric test<select data-test-option="type">' +
      [
        ['height', 'Change supported flank height'],
        ['canopy', 'Add three local raised canopies'],
        ['opening', 'Introduce a mid-block opening'],
      ]
        .map(
          ([v, l]) =>
            '<option value="' +
            v +
            '" ' +
            (options.type === v ? 'selected' : '') +
            '>' +
            l +
            '</option>',
        )
        .join('') +
      '</select></label>' +
      [
        ['targetHW', 'First-cut target H/W', 0.1, 5, 0.1],
        ['canopyWidth', 'Canopy projection · m', 0.5, 10, 0.5],
        ['canopyHeight', 'Canopy top height · m', 2, 8, 0.1],
        ['openingWidth', 'Opening length along street · m', 3, 50, 1],
        ['assumedPedWidth', 'Optional specified frontage assessment width · m', 0.5, 8, 0.5],
      ]
        .map(
          ([key, label, min, max, step]) =>
            '<label>' +
            label +
            '<input type="number" data-test-option="' +
            key +
            '" min="' +
            min +
            '" max="' +
            max +
            '" step="' +
            step +
            '" value="' +
            (options[key] ?? '') +
            '"></label>',
        )
        .join('') +
      '</div><p>Supplied pedestrian clear-width intervals take priority. If absent, an explicitly entered assessment width defines a hypothetical left-frontage strip; it does not become an observed sidewalk measurement.</p><div class="comparison-actions"><button data-test-run ' +
      (!ready || busy ? 'disabled' : '') +
      '>Run controlled test</button><button data-test-cancel ' +
      (!busy ? 'disabled' : '') +
      '>Cancel</button></div><p data-test-status role="status">' +
      esc(busy ? 'Computing only this test…' : error) +
      '</p>' +
      (result
        ? '<p>' +
          esc(result.assumptions) +
          '</p><div class="sandbox-display-controls"><label>Cut<select data-sandbox-cut>' +
          [0, 1, 2]
            .map(
              (i) =>
                '<option value="' +
                i +
                '" ' +
                (cut === i ? 'selected' : '') +
                '>Cut ' +
                (i + 1) +
                '</option>',
            )
            .join('') +
          '</select></label><label>Reference day<select data-sandbox-season>' +
          ['Summer', 'Equinox', 'Winter']
            .map((v) => '<option ' + (season === v ? 'selected' : '') + '>' + v + '</option>')
            .join('') +
          '</select></label><label>Solar time<input data-sandbox-hour type="range" min="0" max="' +
          Math.max(
            0,
            result.frames.filter((f) => f.version === 0 && f.cut === cut && f.season === season)
              .length - 1,
          ) +
          '" value="' +
          index +
          '" step="1"></label><output data-sandbox-time></output></div><div data-sandbox-figures class="sandbox-figures"></div><table><thead><tr><th>Reference day / cut</th><th>Baseline shade</th><th>Test shade</th><th>Δ shade · pp</th><th>Δ winter sun · pp</th><th>Baseline → test regime</th></tr></thead><tbody>' +
          result.results
            .map(
              (r) =>
                '<tr><td>' +
                r.season +
                ' / ' +
                r.cut +
                '</td><td>' +
                percent(r.baselineShade) +
                '</td><td>' +
                percent(r.proposalShade) +
                '</td><td>' +
                number(r.shadeDelta) +
                '</td><td>' +
                number(r.winterSolarAccessDelta) +
                '</td><td>' +
                esc(r.baselineRegime + ' → ' + r.proposalRegime) +
                '</td></tr>',
            )
            .join('') +
          '</tbody></table><p>Empirical Site N=' +
          (result.syntheticBenchmark ? '0 (synthetic reference)' : '1') +
          '; one street; three repeated cuts. Missing assessment width leaves pedestrian percentages undefined. Negative winter-sun delta indicates reduced direct-sun access within the same window.</p><button data-test-export>Preview selected section</button>'
        : '');
    node.querySelectorAll('[data-test-option]').forEach(
      (input) =>
        (input.onchange = () => {
          options[input.dataset.testOption] =
            input.type === 'number'
              ? input.value === ''
                ? null
                : Number(input.value)
              : input.value;
          if (input.dataset.testOption === 'type') render(node);
        }),
    );
    node.querySelectorAll('[data-test-option]').forEach((input) => {
      const key = input.dataset.testOption;
      input.closest('label').hidden =
        key !== 'type' &&
        key !== 'assumedPedWidth' &&
        !(
          {
            height: ['targetHW'],
            canopy: ['canopyWidth', 'canopyHeight'],
            opening: ['openingWidth'],
          }[options.type] || []
        ).includes(key);
    });
    node.querySelector('[data-test-run]').onclick = run;
    node.querySelector('[data-test-cancel]').onclick = () => {
      stop();
      render(node);
    };
    if (result) {
      node.querySelector('[data-sandbox-cut]').onchange = (e) => {
        cut = Number(e.target.value);
        index = 0;
        render(node);
      };
      node.querySelector('[data-sandbox-season]').onchange = (e) => {
        season = e.target.value;
        index = 0;
        render(node);
      };
      node.querySelector('[data-sandbox-hour]').oninput = (e) => {
        index = Number(e.target.value);
        draw();
      };
      node.querySelector('[data-test-export]').onclick = () =>
        safeExport(state.researchDrawings.designTest1);
      draw();
    }
  }
  function run() {
    stop();
    const id = token;
    busy = true;
    error = '';
    render(node);
    worker = new ResearchWorker(new URL('./academic-worker.js', import.meta.url), { priority: 2 });
    worker.onmessage = ({ data }) => {
      if (data.id !== token || !node?.isConnected) return;
      if (data.type === 'progress') {
        node.querySelector('[data-test-status]').textContent =
          'Reference cases ' + data.done + ' / ' + data.total;
        return;
      }
      busy = false;
      worker.terminate();
      worker = null;
      if (data.type === 'error') error = data.error;
      else {
        result = data.result;
        resultKey = state.boundaryId + ':' + state.revision;
        state.designTestResult = result;
        cut = 0;
        index = 0;
      }
      render(node);
    };
    worker.onerror = (e) => {
      stop();
      error = e.message;
      render(node);
    };
    const s = state.researchStreet,
      streetStudy = { date: s.date, sections: s.sections.map(({ frames, ...section }) => section) };
    worker.postMessage({
      id,
      action: 'design-test',
      context: {
        study: state.study,
        features: state.data.features,
        sourceFeatures: state.raw?.features,
        boundary: state.boundary,
      },
      streetStudy,
      options,
      protocol: ensureStudyProtocol(state),
    });
  }
  const number = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'Not supported'),
    percent = (n) => (Number.isFinite(n) ? (n * 100).toFixed(1) + '%' : 'Assessment width unknown');
  return {
    render,
    suspend() {
      stop();
      node?.classList.remove('academic-design-panel');
      node = null;
    },
  };
}
