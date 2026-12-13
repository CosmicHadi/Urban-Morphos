import { orientationStatistics } from './research-statistics.js';
import { CITY_COLOURS } from './comparison-engine.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function orientationPlot(
  rows,
  { title = 'Orientation-stratified H/W and pedestrian shade' } = {},
) {
  const groups = orientationStatistics(rows),
    w = 920,
    h = 650;
  let body = '';
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i],
      x0 = 55 + (i % 2) * 450,
      y0 = 55 + Math.floor(i / 2) * 285,
      pw = 360,
      ph = 180,
      maxX = Math.max(1, ...g.data.map((r) => r.hw)),
      x = (v) => x0 + (v / maxX) * pw,
      y = (v) => y0 + ph - (v / 100) * ph;
    body +=
      '<text x="' +
      x0 +
      '" y="' +
      (y0 - 12) +
      '" font-size="14" font-weight="bold">' +
      g.id +
      ' · n=' +
      g.n +
      ' links; site N=' +
      g.siteN +
      '</text><path d="M' +
      x0 +
      ' ' +
      y0 +
      'V' +
      (y0 + ph) +
      'H' +
      (x0 + pw) +
      '" fill="none" stroke="#6b7280"/>';
    for (const v of [0, 20, 40, 60, 80, 100])
      body +=
        '<path d="M' +
        x0 +
        ' ' +
        y(v) +
        'H' +
        (x0 + pw) +
        '" stroke="#d9dee3"/><text x="' +
        (x0 - 7) +
        '" y="' +
        (y(v) + 3) +
        '" text-anchor="end" font-size="9">' +
        v +
        '</text>';
    for (const r of g.data.filter((_, j) => j % Math.max(1, Math.ceil(g.data.length / 1200)) === 0))
      body +=
        '<circle tabindex="0" data-brush-street="' +
        esc(r.streetId) +
        '" data-brush-case="' +
        esc(r.caseUID) +
        '" cx="' +
        x(r.hw) +
        '" cy="' +
        y(r.shadePercent) +
        '" r="3.2" fill="' +
        (CITY_COLOURS[r.cityId] || '#336b87') +
        '"><title>' +
        esc(
          r.caseId +
            ' · ' +
            r.date +
            ' · H/W ' +
            r.hw.toFixed(2) +
            ' · ' +
            r.shadePercent.toFixed(1) +
            '%',
        ) +
        '</title></circle>';
    for (const f of g.piecewise.length ? g.piecewise : g.fit ? [g.fit] : [])
      body +=
        '<path d="M' +
        x(f.min) +
        ' ' +
        y(Math.max(0, Math.min(100, f.intercept + f.slope * f.min))) +
        'L' +
        x(f.max) +
        ' ' +
        y(Math.max(0, Math.min(100, f.intercept + f.slope * f.max))) +
        '" stroke="#273b50" stroke-width="2" stroke-dasharray="5 3" fill="none"/>';
    body +=
      '<text x="' +
      x0 +
      '" y="' +
      (y0 + ph + 20) +
      '" font-size="10">H/W ·0–' +
      maxX.toFixed(2) +
      '; shade0–100% · ρ=' +
      (g.rho === null ? 'undefined' : g.rho.toFixed(3)) +
      '</text><text x="' +
      x0 +
      '" y="' +
      (y0 + ph + 38) +
      '" font-size="10">Shade IQR: ' +
      (g.q1 === null ? 'not calculated' : g.q1.toFixed(1) + '–' + g.q3.toFixed(1) + '%') +
      ' · ' +
      g.streetN +
      ' source streets</text>';
  }
  return {
    title,
    width: w,
    height: h,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="920" height="650" viewBox="0 0 920 650"><rect width="920" height="650" fill="white"/><g font-family="Arial,sans-serif" fill="#243746"><text x="28" y="23" font-size="16">' +
      esc(title) +
      '</text>' +
      body +
      '<text x="28" y="625" font-size="10">All rows enter descriptive statistics; point marks may be display-subsampled. Dashed curves: fitted within observed H/W only. No causal optimum or naive p-value.</text><text x="28" y="641" font-size="10">N–S wraps through180°. Fit ≥6 supported links; piecewise ≥12. Match solar windows, source support and seasonal protocol.</text></g></svg>',
  };
}
export function relationshipRows(records) {
  return records.flatMap((site) =>
    (site.relationshipRecords || []).flatMap((r) =>
      (r.routes || []).map((route) => ({
        caseId: site.caseId || r.caseId,
        caseUID: site.caseUID || r.caseUID,
        cityId: site.cityId,
        syntheticBenchmark: !!site.protocol?.syntheticBenchmark,
        date: r.date,
        window: JSON.stringify(r.window),
        streetId: route.parentId,
        orientation: route.orientation,
        hw: route.hw,
        shadePercent: Number.isFinite(route.fraction) ? route.fraction * 100 : null,
      })),
    ),
  );
}
