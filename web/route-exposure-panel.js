import { areaShadeExposure, areaShadePlots } from './area-shade-graphs.js';
import { openChartDetail } from './chart-detail.js';
import { continuityHTML } from './route-continuity.js';
import { ResearchWorker } from './research-worker-pool.js';
import {
  routeCohorts,
  routeExposure,
  routePlots,
  routePanelSVG,
  routeCSV,
  accessShadePlot,
  escape as esc,
} from './route-exposure.js';
import { download } from './map-export-ui.js';
const n = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
export function setupRouteExposure({ state, safeExport, onTime, onSelection }) {
  let root = null,
    prepared = null,
    result = null,
    groups = [],
    selected = '__area__',
    speed = 1.2,
    index = 0,
    expanded = false,
    worker = null,
    token = 0,
    busy = false,
    error = '',
    alternative = null,
    contextKey = null,
    lastPlotKey = null;
  const options = { type: 'canopy', width: 3, height: 3, start: 0, length: 30 };
  const group = () =>
      selected === '__area__'
        ? {
            id: '__area__',
            name: 'Entire study area',
            routes: result.routes,
            length: result.routes.reduce((s, r) => s + (r.sampledLength || 0), 0),
          }
        : groups.find((g) => g.id === selected) || groups[0],
    stop = () => {
      token++;
      worker?.terminate();
      worker = null;
      busy = false;
    };
  const modelFor = () =>
    group()?.id === '__area__'
      ? areaShadeExposure(result.routes, result)
      : routeExposure(group(), result, { speed });
  const plotFor = (model) =>
    model.group.id === '__area__' ? areaShadePlots(model, index) : routePlots(model, index);
  function metrics(model) {
    const f = model.frames[index];
    if (model.group.id === '__area__')
      return [
        ['Mapped street groups', model.streetCount],
        ['Pedestrian network', n(model.length) + ' m'],
        [
          'Day-average shaded length',
          n(model.meanFraction === null ? null : model.meanFraction * 100) + '%',
        ],
        ['Shaded length at this time', n(f?.fraction === null ? null : f?.fraction * 100) + '%'],
      ]
        .map(
          ([label, value]) => '<div><span>' + label + '</span><strong>' + value + '</strong></div>',
        )
        .join('');
    return [
      ['Eligible route', n(model.length) + ' m'],
      ['Daily shade', n(model.meanFraction === null ? null : model.meanFraction * 100) + '%'],
      ['Direct-sun walking', n(f?.sunMinutes) + ' min'],
      ['Longest exposed gap', n(f?.gapMetres) + ' m'],
    ]
      .map(
        ([label, value]) => '<div><span>' + label + '</span><strong>' + value + '</strong></div>',
      )
      .join('');
  }
  function setTime(next) {
    index = Math.max(0, Math.min(next, (result?.frames.length || 1) - 1));
    if (!root?.isConnected || !group() || !root.querySelector('[data-route-plots]')) return;
    const plotKey = contextKey + ':' + group().id + ':' + speed + ':' + index;
    if (plotKey === lastPlotKey && root.querySelector('[data-route-plots]')?.childElementCount)
      return;
    lastPlotKey = plotKey;
    const model = modelFor(),
      plot = plotFor(model);
    root.querySelector('[data-route-plots]').innerHTML =
      '<div class="route-graph-pair">' +
      plot.panels
        .map(
          (p, i) =>
            '<div class="route-graph" data-route-graph="' +
            i +
            '">' +
            routePanelSVG(plot, p, i) +
            '</div>',
        )
        .join('') +
      '</div>';
    root.querySelector('[data-route-metrics]').innerHTML = metrics(model);
    root.querySelectorAll('[data-route-time]').forEach((node) => {
      const choose = () => onTime(Number(node.dataset.routeTime));
      node.onclick = choose;
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choose();
        }
      };
    });
    root.querySelectorAll('[data-route-graph] svg').forEach((svg, i) => {
      svg.tabIndex = 0;
      svg.setAttribute('role', 'button');
      svg.setAttribute('aria-label', 'Open ' + plot.panels[i].title + ' detail');
      svg.style.cursor = 'zoom-in';
      svg.style.overflow = 'hidden';
      const open = () => openChartDetail(svg, { title: plot.panels[i].title });
      svg.onclick = open;
      svg.onkeydown = (e) => {
        if (e.target === svg && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          open();
        }
      };
    });
    paintAlternative();
  }
  function plan(version) {
    const a = alternative.selected[version],
      frame = a.frames[Math.min(index, a.frames.length - 1)],
      g = a.group,
      ring = prepared.ring,
      points = g.routes.flatMap((r) => [r.a, r.b]),
      xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]),
      loX = Math.min(...xs) - 20,
      loY = Math.min(...ys) - 20,
      hiX = Math.max(...xs) + 20,
      hiY = Math.max(...ys) + 20,
      scale = Math.min(490 / (hiX - loX || 1), 260 / (hiY - loY || 1)),
      xy = (p) => [275 + (p[0] - (loX + hiX) / 2) * scale, 170 - (p[1] - (loY + hiY) / 2) * scale],
      path = (shape) =>
        shape
          .map((poly) =>
            poly
              .map((r) => r.map((p, i) => (i ? 'L' : 'M') + xy(p).join(' ')).join(' ') + 'Z')
              .join(' '),
          )
          .join(' '),
      clip = 'route-plan-' + version;
    return (
      '<svg viewBox="0 0 550 325" role="img" aria-label="' +
      (version ? 'Proposed' : 'Baseline') +
      ' route shadow plan"><defs><clipPath id="' +
      clip +
      '"><path d="' +
      path([[ring]]) +
      '"/></clipPath></defs><rect width="550" height="325" fill="#f8f7f4"/><g clip-path="url(#' +
      clip +
      ')"><path d="' +
      path([[ring]]) +
      '" fill="#edf0e9"/><path d="' +
      path(frame?.shadow || []) +
      '" fill="#323c9d" fill-opacity=".66"/>' +
      prepared.buildings
        .filter((b) => b.baseHeight === 0)
        .map(
          (b) =>
            '<path d="' + path([b.rings]) + '" fill="#c6cec8" stroke="#8d9b92" stroke-width=".5"/>',
        )
        .join('') +
      (version
        ? alternative.objects
            .map(
              (b) =>
                '<path d="' +
                path([b.rings]) +
                '" fill="#d3aa66" stroke="#78613d" stroke-width="1"/>',
            )
            .join('')
        : '') +
      g.routes
        .map((r) => {
          const a = xy(r.a),
            b = xy(r.b);
          return '<path d="M' + a + 'L' + b + '" stroke="#ff5a5a" stroke-width="1.5" fill="none"/>';
        })
        .join('') +
      '</g><path d="' +
      path([[ring]]) +
      '" fill="none" stroke="#63756c"/><rect width="550" height="31" fill="#f8f7f4"/><rect y="298" width="550" height="27" fill="#f8f7f4"/><text x="25" y="20" font-family="Arial" font-size="12" fill="#202c27">' +
      (version ? 'Proposed geometry' : 'Existing baseline') +
      ' · ' +
      esc(result.date) +
      ' · matched route window</text><path d="M25 306h' +
      50 * scale +
      '" stroke="#202c27"/><text x="25" y="320" font-family="Arial" font-size="10" fill="#202c27">50 m · north up · opaque crown/canopy scenario</text></svg>'
    );
  }
  function paintAlternative() {
    const box = root?.querySelector('[data-route-alternative]');
    if (!box) return;
    if (!alternative) {
      box.innerHTML = '';
      return;
    }
    const b = alternative.selected[0].model,
      p = alternative.selected[1].model,
      frame = Math.min(index, b.frames.length - 1),
      s = alternative.seasons;
    box.innerHTML =
      '<p class="analysis-decision"><strong>Design finding:</strong> Selected-day route shade changes from ' +
      n(b.meanFraction === null ? null : b.meanFraction * 100) +
      '% to ' +
      n(p.meanFraction === null ? null : p.meanFraction * 100) +
      '%. The longest sampled exposed gap changes from ' +
      n(b.longestGap) +
      ' m to ' +
      n(p.longestGap) +
      ' m. Review the seasonal consequences before selecting this proposal.</p><div class="route-comparison-plans">' +
      plan(0) +
      plan(1) +
      '</div><svg viewBox="0 0 900 235" role="img" aria-label="Baseline versus proposed seasonal route shade"><g font-family="Arial" font-size="12" fill="currentColor"><text x="15" y="20">Seasonal consequences · baseline and proposed daily pedestrian shade</text>' +
      s
        .map((r, i) => {
          const y = 50 + i * 34;
          return (
            '<text x="15" y="' +
            (y + 10) +
            '">' +
            esc(r.label) +
            '</text><rect x="210" y="' +
            y +
            '" width="' +
            (r.baselineShade || 0) * 400 +
            '" height="9" fill="#839691"/><rect x="210" y="' +
            (y + 11) +
            '" width="' +
            (r.proposalShade || 0) * 400 +
            '" height="9" fill="#357f79"/><text x="640" y="' +
            (y + 12) +
            '">' +
            n(r.baselineShade === null ? null : r.baselineShade * 100) +
            '% → ' +
            n(r.proposalShade === null ? null : r.proposalShade * 100) +
            '% · Δ ' +
            n(r.delta) +
            ' pp</text>'
          );
        })
        .join('') +
      '</g></svg><p class="shade-note">' +
      esc(alternative.method) +
      ' Added plan geometry is ochre; the selected route is red. Seasonal bars: grey baseline / teal proposal. Higher winter shade also means less direct-sun access.</p><button data-route-export-comparison>Export comparison</button>';
    box.querySelector('[data-route-export-comparison]').onclick = () => {
      const plans = [...box.querySelectorAll('.route-comparison-plans svg')],
        chart = box.querySelector(':scope>svg'),
        drawing = {
          width: 1200,
          height: 800,
          title: 'Route shade intervention comparison',
          studyDate: result.date,
          metricDenominator:
            'Same eligible mapped pedestrian centreline, ' + (result.timeBasis === 'Asia/Dubai' ? 'Dubai-time' : 'LAST') + ' window and source snapshot; scenario geometry, not measured thermal comfort',
          svg:
            '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="white"/><g font-family="Arial" fill="#202c27"><text x="25" y="30" font-size="22">' +
            esc(state.studyProtocol?.label || state.study.name) +
            ' · route proposal</text>' +
            plans
              .map(
                (p, i) =>
                  '<svg x="' +
                  (25 + i * 590) +
                  '" y="55" width="550" height="325" viewBox="0 0 550 325">' +
                  p.innerHTML +
                  '</svg>',
              )
              .join('') +
            '<svg x="25" y="400" width="1150" height="300" viewBox="0 0 900 235">' +
            chart.innerHTML +
            '</svg><text x="25" y="740" font-size="12">Selected route: ' +
            esc(group().name) +
            ' · ' +
            esc(result.date) +
            ' · ' +
            speed +
            ' m/s specified walking speed.</text><text x="25" y="765" font-size="11">Opaque canopy/crown geometry test. Same baseline denominator; no thermal comfort or wind benefit is inferred.</text></g></svg>',
        };
      state.researchDrawings = { ...(state.researchDrawings || {}), routeProposal: drawing };
      safeExport(drawing);
    };
    state.routeDesignComparison = alternative;
    state.routeDesignComparisonSiteKey = state.boundaryId + ':' + state.revision;
  }
  function paint() {
    if (!root || !group()) return;
    const g = group(),
      model = modelFor(),
      role = state.studyProtocol?.caseRole === 'design' ? 'Design application' : 'Reference site';
    root.innerHTML =
      '<section class="route-study"><header><div><span class="research-kicker">' +
      role +
      '</span><h3>Pedestrian shade across the study area</h3><p>The default graphs summarize the complete pedestrian network. The left shows shaded length by time; the right shows street-level scatter and an outlier-resistant average. Inspect an individual route only when needed.</p></div><button data-route-export>Export graphics</button></header><div class="route-study-controls"><label>Graph scope<select data-route-select><option value="__area__" ' +
      (selected === '__area__' ? 'selected' : '') +
      '>Entire study area · all mapped streets</option>' +
      groups
        .map(
          (g) =>
            '<option value="' +
            esc(g.id) +
            '" ' +
            (g.id === selected ? 'selected' : '') +
            '>' +
            esc(g.name) +
            ' · ' +
            n(g.eligibleLength) +
            ' m</option>',
        )
        .join('') +
      '</select></label><label ' +
      (selected === '__area__' ? 'hidden' : '') +
      '>Specified walking speed<select data-route-speed>' +
      [0.8, 1.2, 1.4]
        .map(
          (v) =>
            '<option value="' +
            v +
            '" ' +
            (v === speed ? 'selected' : '') +
            '>' +
            v +
            ' m/s</option>',
        )
        .join('') +
      '</select></label><button data-route-csv>CSV</button></div><div data-route-metrics class="route-study-metrics"></div><div data-route-plots class="route-study-plots"></div></section>';
    root.querySelector('[data-route-select]').onchange = (e) => {
      stop();
      selected = e.target.value;
      alternative = null;
      options.start = 0;
      options.length = Math.min(30, group().length);
      onSelection(selected === '__area__' ? [] : group().routes.map((r) => r.id));
      paint();
    };
    root.querySelector('[data-route-speed]').onchange = (e) => {
      stop();
      speed = Number(e.target.value);
      alternative = null;
      paint();
    };
    root.querySelector('[data-route-csv]').onclick = () =>
      download(
        routeCSV(modelFor(), result.date),
        'urban-morphos-route-exposure.csv',
        'text/csv;charset=utf-8',
      );
    root.querySelector('[data-route-export]').onclick = () =>
      safeExport({ ...plotFor(model), studyDate: result.date });
    root.querySelectorAll('[data-route-option]').forEach(
      (input) =>
        (input.onchange = () => {
          if (!input.reportValidity()) return;
          stop();
          error = '';
          options[input.dataset.routeOption] =
            input.type === 'number' ? Number(input.value) : input.value;
          alternative = null;
          if (input.dataset.routeOption === 'type') paint();
        }),
    );
    root.querySelectorAll('[data-access-route]').forEach((point) => {
      const choose = () => {
        const g = groups.find((g) => g.routes.some((r) => r.id === point.dataset.accessRoute));
        if (g) {
          selected = g.id;
          alternative = null;
          onSelection(g.routes.map((r) => r.id));
          paint();
        }
      };
      point.onclick = choose;
      point.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choose();
        }
      };
    });
    setTime(index);
  }
  function run() {
    if (root.querySelectorAll('[data-route-option]:invalid').length) return;
    stop();
    busy = true;
    error = '';
    const id = token;
    worker = new ResearchWorker(new URL('./route-proposal-worker.js', import.meta.url), {
      priority: 2,
    });
    worker.onmessage = ({ data }) => {
      if (data.id !== token || !root?.isConnected) return;
      if (data.type === 'progress') {
        root.querySelector('[data-route-status]').textContent =
          'Comparing matched study days · ' + data.done + '/' + data.total;
        return;
      }
      worker?.terminate();
      worker = null;
      busy = false;
      if (data.type === 'error') error = data.error;
      else alternative = data.result;
      paint();
    };
    worker.onerror = (e) => {
      stop();
      error = e.message;
      paint();
    };
    worker.postMessage({
      id,
      prepared,
      group: group(),
      date: result.date,
      options: { ...options, speed },
    });
    paint();
  }
  return {
    selectRoute(id) {
      if (!root?.isConnected) return false;
      const g = groups.find((g) => g.routes.some((r) => r.id === id));
      if (!g) return false;
      stop();
      selected = g.id;
      alternative = null;
      options.start = 0;
      options.length = Math.min(30, g.length);
      onSelection(g.routes.map((r) => r.id));
      paint();
      return true;
    },
    mount(container, p, r, time) {
      stop();
      root = container;
      prepared = p;
      result = r;
      index = time;
      groups = routeCohorts(r.routes);
      const next =
        state.boundaryId +
        ':' +
        state.revision +
        ':' +
        r.date +
        ':' +
        p.settings.interval +
        ':' +
        p.settings.shadeSources;
      if (contextKey !== next) {
        contextKey = next;
        selected = '__area__';
        alternative = null;
      }
      selected =
        selected === '__area__'
          ? '__area__'
          : groups.find((g) => g.id === selected)?.id || '__area__';
      if (!groups.length) {
        root.innerHTML =
          '<p>No connected pedestrian line is supported in this boundary. No route exposure is invented.</p>';
        return;
      }
      options.length = Math.min(options.length, group().length);
      onSelection(selected === '__area__' ? [] : group().routes.map((r) => r.id));
      paint();
    },
    setTime,
    close() {
      stop();
      root = null;
    },
    destroy() {
      stop();
      root = null;
    },
  };
}
