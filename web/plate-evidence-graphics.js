import { heightAudit, orientationBin } from './academic-protocol.js';
const svg = (title, body) => ({
  title,
  width: 360,
  height: 170,
  svg:
    '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="170" viewBox="0 0 360 170"><g font-family="Arial,sans-serif" fill="#18181b"><text x="0" y="14" font-size="11" font-weight="bold">' +
    title +
    '</text>' +
    body +
    '</g></svg>',
});
export function plateEvidenceChart(stage, state) {
  if (stage === 1) {
    const a = heightAudit(state.data.features);
    return bars(
      'Height evidence · footprint count',
      [
        ['Reported', a.reported],
        ['Estimated', a.estimated],
        ['Missing', a.missing],
      ],
      ['#343b38', '#bd821c', '#a8aca7'],
    );
  }
  if (stage === 2) {
    const groups = new Map(['N–S', 'NE–SW', 'E–W', 'NW–SE'].map((k) => [k, 0]));
    for (const f of state.data.features)
      if (f.properties.kind === 'road') {
        const angle = f.properties.metrics?.orientation?.value,
          key = orientationBin(angle);
        if (key) groups.set(key, groups.get(key) + (f.properties.metrics?.length?.value || 0));
      }
    return bars(
      'Street orientation · mapped length (m)',
      [...groups],
      ['#477c68', '#6ba48d', '#94b6a3', '#becfbe'],
    );
  }
  if (stage === 3) {
    const r = state.scenePreparation?.index?.reach;
    if (!r?.supported)
      return svg(
        'Walking catchments',
        '<text y="50" font-size="11">Origin support unavailable; no curve invented.</text>',
      );
    return curve(
      'Cumulative walking reach · case links (m)',
      r.curves.map((v) => [v.budgetMetres, v.reachableCaseLengthMetres]),
      'Network budget · metres',
    );
  }
  if (stage === 4) {
    const r = state.latestShadeStudy?.result;
    if (!r)
      return svg(
        'Diurnal exposure',
        '<text y="50" font-size="11">Run the selected-day shade study.</text>',
      );
    return curve(
      'Sp(t) · shaded eligible length (%)',
      r.times.map((t, i) => [t.hour, (r.atTime[i] || 0) * 100]),
      'LAST hour',
    );
  }
  return null;
}
function bars(title, rows, colours) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return svg(
    title,
    rows
      .map(
        ([label, value], i) =>
          '<text x="0" y="' +
          (42 + i * 28) +
          '" font-size="10">' +
          label +
          '</text><rect x="75" y="' +
          (30 + i * 28) +
          '" width="' +
          (value / max) * 210 +
          '" height="16" fill="' +
          colours[i] +
          '"/><text x="295" y="' +
          (42 + i * 28) +
          '" font-size="10">' +
          value.toFixed(0) +
          '</text>',
      )
      .join(''),
  );
}
function curve(title, points, unit) {
  const maxX = Math.max(1, ...points.map((p) => p[0])),
    minX = Math.min(0, ...points.map((p) => p[0])),
    maxY = Math.max(1, ...points.map((p) => p[1]));
  return svg(
    title,
    '<path d="M30 30V140H350" fill="none" stroke="#8b9089"/><path d="' +
      points
        .map(
          (p, i) =>
            (i ? 'L' : 'M') +
            (30 + ((p[0] - minX) / (maxX - minX)) * 315) +
            ',' +
            (140 - (p[1] / maxY) * 100),
        )
        .join(' ') +
      '" stroke="#477c68" stroke-width="2" fill="none"/><text x="2" y="35" font-size="9">' +
      maxY.toFixed(0) +
      '</text><text x="30" y="157" font-size="9">' +
      minX +
      '</text><text x="350" y="157" text-anchor="end" font-size="9">' +
      maxX +
      ' ' +
      unit +
      '</text>',
  );
}
