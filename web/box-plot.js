// Reference-style box plot (filled Q1–Q3 box, bold median, plain whiskers to the last value
// within 1.5 × IQR, solid outlier dots, mean printed above each box, framed panel, legend at right).
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const quantile = (sorted, q) => { const at = (sorted.length - 1) * q, a = Math.floor(at); return sorted[a] + (sorted[Math.ceil(at)] - sorted[a]) * (at - a); };

export function boxStats(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const q1 = quantile(v, .25), q3 = quantile(v, .75), iqr = q3 - q1;
  const inliers = v.filter(x => x >= q1 - 1.5 * iqr - 1e-8 && x <= q3 + 1.5 * iqr + 1e-8);
  return { n: v.length, q1, q3, median: quantile(v, .5), mean: v.reduce((s, x) => s + x, 0) / v.length, low: inliers[0], high: inliers.at(-1), min: v[0], max: v.at(-1) };
}

function niceStep(span) {
  const raw = Math.max(span, 1e-9) / 5, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
}

/**
 * groups: [{ label, colour, values:[number], tips?:[string], stats? }]
 * options: { title, yTitle, xTitle, legendTitle, legend:[{label,colour}], format(v), tick(v), domain:[lo,hi], step }
 */
export function boxPlotSVG(groups, options = {}) {
  const fmt = options.format || (v => (Math.round(v * 10) / 10).toLocaleString('en'));
  const tickFmt = options.tick || fmt;
  const legend = options.legend?.length ? options.legend : null;
  const L = 62, T = 22, B = 286, R = legend ? 418 : 530, W = 550, H = 340;
  const ready = groups.map(g => ({ ...g, s: g.stats || boxStats(g.values) })).filter(g => g.s);
  if (!ready.length) return '';
  let lo = Math.min(...ready.map(g => g.s.min)), hi = Math.max(...ready.map(g => g.s.max));
  if (options.domain) [lo, hi] = options.domain;
  const pad = Math.max((hi - lo) * .08, hi === lo ? Math.max(1, Math.abs(hi) * .1) : 0);
  const step = options.step || niceStep(hi - lo + 2 * pad);
  let y0 = Math.floor((lo - pad) / step) * step, y1 = Math.ceil((hi + pad) / step) * step;
  if (options.floor != null) y0 = Math.max(options.floor, y0);
  if (options.ceil != null) y1 = Math.min(options.ceil, y1);
  // Leave headroom for the mean label above the highest box.
  const y = v => B - (v - y0) / Math.max(1e-9, y1 - y0) * (B - T - 18);
  let svg = `<svg class="box-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(options.title || 'Box plot')}"><title>${esc(options.title || 'Box plot')}</title>`;
  svg += `<rect class="box-plot-panel" x="${L}" y="${T}" width="${R - L}" height="${B - T}"/>`;
  for (let v = y0; v <= y1 + 1e-9; v += step) {
    const yy = y(v);
    if (yy < T - .5) break;
    svg += `<path class="box-plot-grid" d="M${L} ${yy}H${R}"/><path class="box-plot-tick" d="M${L - 4} ${yy}H${L}"/><text x="${L - 7}" y="${yy + 4}" text-anchor="end">${esc(tickFmt(v))}</text>`;
  }
  const slot = (R - L) / ready.length, half = Math.min(26, slot * .3);
  ready.forEach((g, i) => {
    const s = g.s, cx = L + slot * (i + .5);
    svg += `<path class="box-plot-grid" d="M${cx} ${T}V${B}"/>`;
    svg += `<path class="box-plot-whisker" d="M${cx} ${y(s.low)}V${y(s.q1)}M${cx} ${y(s.q3)}V${y(s.high)}"/>`;
    svg += `<rect class="box-plot-box" x="${cx - half}" y="${y(s.q3)}" width="${half * 2}" height="${Math.max(1.5, y(s.q1) - y(s.q3))}" fill="${g.colour}"><title>${esc(`${g.label}\nQ1 ${fmt(s.q1)} · Q3 ${fmt(s.q3)}\nMedian ${fmt(s.median)} · Mean ${fmt(s.mean)}\nn = ${s.n}`)}</title></rect>`;
    svg += `<path class="box-plot-median" d="M${cx - half} ${y(s.median)}H${cx + half}"/>`;
    (g.values || []).forEach((v, j) => {
      if (!Number.isFinite(v) || (v >= s.low - 1e-8 && v <= s.high + 1e-8)) return;
      svg += `<circle class="box-plot-outlier" cx="${cx}" cy="${y(v)}" r="2.8" data-outlier="true" tabindex="0"><title>${esc((g.tips?.[j] ? g.tips[j] + '\n' : '') + 'Potential outlier (beyond 1.5 × IQR)')}</title></circle>`;
    });
    const top = Math.min(y(s.high), y(s.max), y(s.q3));
    svg += `<text class="box-plot-mean" x="${cx}" y="${top - 6}" text-anchor="middle">${esc(fmt(s.mean))}<title>Mean</title></text>`;
    svg += `<path class="box-plot-tick" d="M${cx} ${B}V${B + 4}"/><text class="box-plot-category" x="${cx}" y="${B + 17}" text-anchor="middle">${esc(g.label)}</text>`;
    if (g.sublabel) svg += `<text x="${cx}" y="${B + 30}" text-anchor="middle">${esc(g.sublabel)}</text>`;
  });
  if (options.yTitle) svg += `<text class="box-plot-axis-title" transform="translate(16 ${(T + B) / 2}) rotate(-90)" text-anchor="middle">${esc(options.yTitle)}</text>`;
  if (options.xTitle) svg += `<text class="box-plot-axis-title" x="${(L + R) / 2}" y="${H - 6}" text-anchor="middle">${esc(options.xTitle)}</text>`;
  if (legend) {
    const lx = R + 18, ly = (T + B) / 2 - (legend.length * 22 + 18) / 2;
    svg += `<g class="orientation-legend box-plot-legend"><text class="box-plot-legend-title" x="${lx}" y="${ly + 10}">${esc(options.legendTitle || '')}</text>`;
    legend.forEach((item, i) => {
      const yy = ly + 22 + i * 22;
      svg += `<rect class="box-plot-box" x="${lx}" y="${yy}" width="15" height="13" fill="${item.colour}"/><path class="box-plot-median" d="M${lx} ${yy + 6.5}H${lx + 15}"/><text x="${lx + 22}" y="${yy + 11}">${esc(item.label)}</text>`;
    });
    svg += '</g>';
  }
  return svg + '</svg>';
}

/**
 * Small multiples like the reference figure (Ta / Tr / RH): one framed panel per group, each with
 * its own y-axis zoomed to that group's data (minSpan keeps very tight groups readable).
 */
export function boxPanelsSVG(groups, options = {}) {
  const fmt = options.format || (v => (Math.round(v * 10) / 10).toLocaleString('en'));
  const tickFmt = options.tick || fmt;
  const ready = groups.map(g => ({ ...g, s: g.stats || boxStats(g.values) })).filter(g => g.s);
  if (!ready.length) return '';
  const W = 550, H = 340, T = 30, B = 290, left = 8, gap = 12, axisW = 40;
  const panelW = (W - left - gap * (ready.length - 1)) / ready.length;
  let svg = `<svg class="box-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(options.title || 'Box plots')}"><title>${esc(options.title || 'Box plots')}</title>`;
  ready.forEach((g, i) => {
    const s = g.s, x0 = left + i * (panelW + gap), L = x0 + axisW, R = x0 + panelW, cx = (L + R) / 2, half = Math.min(24, (R - L) * .26);
    const span = Math.max(s.max - s.min, options.minSpan || 0), mid = (s.max + s.min) / 2;
    let lo = mid - span / 2, hi = mid + span / 2; const pad = span * .12;
    // options.steps: allowed tick steps (bearings use divisors of 180 so a wrapped axis reads …150°, 180°/0°, 30°…).
    const rawStep = (hi - lo + 2 * pad) * 1.25 / 5;
    const step = options.steps ? (options.steps.find(s => s >= rawStep) ?? options.steps.at(-1)) : niceStep((hi - lo + 2 * pad) * 1.25);
    let y0 = Math.floor((lo - pad) / step) * step, y1 = Math.ceil((hi + pad) / step) * step;
    if (options.floor != null) y0 = Math.max(options.floor, y0);
    if (options.ceil != null) y1 = Math.min(options.ceil, y1);
    // Keep the axis inside a natural range (e.g. 0–180°) when the data does not cross it.
    if (options.bounds) { if (s.min >= options.bounds[0]) y0 = Math.max(options.bounds[0], y0); if (s.max <= options.bounds[1]) y1 = Math.min(options.bounds[1], y1); }
    const y = v => B - (v - y0) / Math.max(1e-9, y1 - y0) * (B - T - 16);
    svg += `<text class="box-plot-legend-title" x="${x0 + 2}" y="${T - 12}">${esc(g.label)}</text>`;
    svg += `<rect class="box-plot-panel" x="${L}" y="${T}" width="${R - L}" height="${B - T}"/>`;
    for (let v = y0; v <= y1 + 1e-9; v += step) {
      const yy = y(v); if (yy < T - .5) break;
      svg += `<path class="box-plot-grid" d="M${L} ${yy}H${R}"/><path class="box-plot-tick" d="M${L - 4} ${yy}H${L}"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${esc(tickFmt(v))}</text>`;
    }
    svg += `<path class="box-plot-whisker" d="M${cx} ${y(s.low)}V${y(s.q1)}M${cx} ${y(s.q3)}V${y(s.high)}"/>`;
    svg += `<rect class="box-plot-box" x="${cx - half}" y="${y(s.q3)}" width="${half * 2}" height="${Math.max(1.5, y(s.q1) - y(s.q3))}" fill="${g.colour}"><title>${esc(`${g.label}\nQ1 ${fmt(s.q1)} · Q3 ${fmt(s.q3)}\nMedian ${fmt(s.median)} · Mean ${fmt(s.mean)}\nn = ${s.n}`)}</title></rect>`;
    svg += `<path class="box-plot-median" d="M${cx - half} ${y(s.median)}H${cx + half}"/>`;
    (g.values || []).forEach((v, j) => {
      if (!Number.isFinite(v) || (v >= s.low - 1e-8 && v <= s.high + 1e-8)) return;
      svg += `<circle class="box-plot-outlier" cx="${cx}" cy="${y(v)}" r="2.8" data-outlier="true" tabindex="0"><title>${esc((g.tips?.[j] ? g.tips[j] + '\n' : '') + 'Potential outlier (beyond 1.5 × IQR)')}</title></circle>`;
    });
    const top = Math.min(y(s.high), y(s.max), y(s.q3));
    // As in the reference figure: the mean is printed centred above the highest point of its box.
    svg += `<text class="box-plot-mean" x="${cx}" y="${Math.max(T + 12, top - 7)}" text-anchor="middle">${esc(fmt(s.mean))}<title>Mean</title></text>`;
    svg += `<text class="box-plot-category" x="${cx}" y="${B + 16}" text-anchor="middle">n = ${s.n}</text>`;
  });
  if (options.xTitle) svg += `<text class="box-plot-axis-title" x="${W / 2}" y="${H - 8}" text-anchor="middle">${esc(options.xTitle)}</text>`;
  return svg + '</svg>';
}
