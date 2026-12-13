import { connectedSourceGapDetail, subtractIntervals, intervalLength } from './line-exposure.js';
export const escape = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const labelHour = (h) =>
  String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');
export function routeCohorts(routes = []) {
  const out = [];
  for (const route of routes) {
    if (!(route.sampledLength > 0)) continue;
    const parent = String(route.parentId || route.id),
      last = out.at(-1),
      end = last?.routes.at(-1)?.b,
      continuous = end && Math.hypot(end[0] - route.a[0], end[1] - route.a[1]) <= 0.05;
    if (last?.parent === parent && continuous) last.routes.push(route);
    else
      out.push({
        id: String(route.id) + '::' + out.length,
        parent,
        name: route.name,
        routes: [route],
      });
  }
  return out.map((g) => ({
    ...g,
    length: g.routes.reduce((s, r) => s + r.length, 0),
    eligibleLength: g.routes.reduce((s, r) => s + r.sampledLength, 0),
  }));
}
export function routeExposure(group, result, { speed = 1.2 } = {}) {
  if (!(speed >= 0.3 && speed <= 3)) throw Error('Walking speed must be between 0.3 and 3 m/s.');
  const total = group.routes.reduce((s, r) => s + r.sampledLength, 0),
    frames = result.frames.map((f, i) => {
      const shaded = group.routes.reduce(
          (s, r) => s + (Number.isFinite(r.atTime?.[i]) ? r.atTime[i] * r.sampledLength : 0),
          0,
        ),
        supported = group.routes.every((r) => Number.isFinite(r.atTime?.[i])),
        gap = connectedSourceGapDetail(
          group.routes,
          group.routes.map((r) => ({ sun: r.sunIntervals?.[i] || [] })),
        );
      return {
        hour: f.hour,
        start: f.start,
        end: f.end,
        weight: f.weight,
        eligibleLength: total,
        fraction: supported && total ? shaded / total : null,
        sunMetres: supported ? Math.max(0, total - shaded) : null,
        sunMinutes: supported ? (total - shaded) / speed / 60 : null,
        gapPieces: supported ? gap.pieces : [],
        gapMetres: supported ? gap.length : null,
        gapMinutes: supported ? gap.length / speed / 60 : null,
      };
    }),
    valid = frames.filter((f) => Number.isFinite(f.fraction)),
    duration = valid.reduce((s, f) => s + f.weight, 0);
  return {
    group,
    speed,
    frames,
    timeBasis: result.timeBasis,
    length: total,
    chainageLength: group.length,
    walkingMinutes: total / speed / 60,
    meanFraction: duration ? valid.reduce((s, f) => s + f.fraction * f.weight, 0) / duration : null,
    longestGap: valid.length ? Math.max(...valid.map((f) => f.gapMetres)) : null,
    duration,
  };
}
export function routePlots(
  model,
  index = 0,
  { title = 'Pedestrian route exposure', prefix = 'route' } = {},
) {
  const width = 900,
    height = 525,
    left = 70,
    right = 850,
    top = 55,
    row = 20,
    g = model.group,
    max = g.length || 1,
    x = (v) => left + (v / max) * (right - left);
  let offset = 0,
    strips = '',
    cells = '';
  const active = model.frames[index];
  for (const r of g.routes) {
    for (const span of r.eligibleIntervals || [{ lo: 0, hi: 1 }])
      strips +=
        '<rect x="' +
        x(offset + span.lo * r.length) +
        '" y="55" width="' +
        Math.max(0, (((span.hi - span.lo) * r.length) / max) * (right - left)) +
        '" height="22" fill="#357f79"/>';
    for (const span of r.sunIntervals?.[index] || [])
      strips +=
        '<rect x="' +
        x(offset + span.lo * r.length) +
        '" y="55" width="' +
        (((span.hi - span.lo) * r.length) / max) * (right - left) +
        '" height="22" fill="#dda55d"/>';
    offset += r.length;
  }
  const n = model.frames.length,
    heatTop = 140,
    heatHeight = Math.max(90, Math.min(180, n * row)),
    dy = heatHeight / Math.max(1, n);
  for (let i = 0; i < n; i++) {
    let at = 0;
    for (const r of g.routes) {
      const eligible = r.eligibleIntervals || [{ lo: 0, hi: 1 }],
        sun = r.sunIntervals?.[i] || [];
      for (const [spans, colour] of [
        [subtractIntervals(eligible, sun), '#357f79'],
        [sun, '#dda55d'],
      ])
        for (const span of spans)
          cells +=
            '<rect data-route-time="' +
            i +
            '" tabindex="0" role="button" aria-label="Select ' +
            labelHour(model.frames[i].hour) +
            (model.timeBasis === 'Asia/Dubai' ? ' Dubai time' : ' solar time') + '" x="' +
            x(at + span.lo * r.length) +
            '" y="' +
            (heatTop + i * dy) +
            '" width="' +
            (((span.hi - span.lo) * r.length) / max) * (right - left) +
            '" height="' +
            dy +
            '" fill="' +
            colour +
            '"><title>' +
            labelHour(model.frames[i].hour) +
            (model.timeBasis === 'Asia/Dubai' ? ' GST · ' : ' LAST · ') +
            (colour === '#357f79' ? 'shade' : 'direct sun') +
            '</title></rect>';
      at += r.length;
    }
    cells +=
      '<text x="60" y="' +
      (heatTop + i * dy + dy * 0.75) +
      '" text-anchor="end" font-size="10">' +
      labelHour(model.frames[i].hour) +
      '</text>';
  }
  const curveTop = heatTop + heatHeight + 55,
    curveBottom = height - 42,
    t0 = model.frames[0]?.hour || 0,
    t1 = model.frames.at(-1)?.hour || 24,
    cx = (h) => left + ((h - t0) / (t1 - t0 || 1)) * (right - left),
    cy = (f) => curveBottom - f * (curveBottom - curveTop);
  const line = model.frames
    .filter((f) => Number.isFinite(f.fraction))
    .map((f, i) => (i ? 'L' : 'M') + cx(f.hour) + ',' + cy(f.fraction))
    .join(' ');
  let chain = 0;
  for (const r of g.routes) {
    for (const piece of active?.gapPieces || []) {
      if (piece.routeId !== r.id) continue;
      const dx = r.b[0] - r.a[0],
        dy = r.b[1] - r.a[1],
        distance = (p) => ((p[0] - r.a[0]) * dx + (p[1] - r.a[1]) * dy) / r.length;
      strips +=
        '<path data-route-gap d="M' +
        x(chain + distance(piece.a)) +
        ',83H' +
        x(chain + distance(piece.b)) +
        '" stroke="#ad603e" stroke-width="4"><title>Longest connected exposed stretch · ' +
        (active.gapMetres || 0).toFixed(1) +
        ' m</title></path>';
    }
    chain += r.length;
  }
  const ticks = [0, 0.25, 0.5, 0.75, 1]
    .map(
      (p) =>
        '<text x="' +
        x(max * p) +
        '" y="101" text-anchor="middle" font-size="10">' +
        Math.round(max * p) +
        ' m</text>',
    )
    .join('');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" width="' +
    width +
    '" height="' +
    height +
    '" role="img" aria-label="' +
    escape(title) +
    '"><g font-family="Arial,sans-serif" fill="currentColor"><text x="20" y="22" font-size="14" font-weight="600">' +
    escape(g.name) +
    ' · ' +
    escape(title) +
    '</text><text x="70" y="45" font-size="11">Snapshot at ' +
    labelHour(active?.hour || 0) +
    (model.timeBasis === 'Asia/Dubai' ? ' GST</text>' : ' LAST</text>') +
    strips +
    ticks +
    '<rect x="560" y="112" width="12" height="9" fill="#357f79"/><text x="578" y="120" font-size="10">Shade</text><rect x="640" y="112" width="12" height="9" fill="#dda55d"/><text x="658" y="120" font-size="10">Direct sun</text><text x="70" y="127" font-size="11">Distance × ' + (model.timeBasis === 'Asia/Dubai' ? 'Dubai time' : 'solar time') + ' · select a row for its shadow map</text>' +
    cells +
    '<rect data-route-active-row x="69" y="' +
    (heatTop + index * dy) +
    '" width="782" height="' +
    dy +
    '" fill="none" stroke="#ff5a5a" stroke-width="2" pointer-events="none"/><text x="70" y="' +
    (curveTop - 15) +
    '" font-size="11">Shaded share of this route through the study day</text><path d="M70 ' +
    curveTop +
    'V' +
    curveBottom +
    'H850" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map(
        (p) =>
          '<text x="60" y="' +
          (cy(p) + 3) +
          '" font-size="10" text-anchor="end">' +
          p * 100 +
          '%</text>',
      )
      .join('') +
    '<path d="' +
    line +
    '" fill="none" stroke="#357f79" stroke-width="2.5"/>' +
    model.frames
      .map(
        (f) =>
          '<text x="' +
          cx(f.hour) +
          '" y="' +
          (curveBottom + 18) +
          '" text-anchor="middle" font-size="10">' +
          labelHour(f.hour) +
          '</text>',
      )
      .join('') +
    '<text x="70" y="' +
    (height - 4) +
    '" font-size="10">Fixed-snapshot walking estimates; ' +
    model.speed.toFixed(1) +
    ' m/s specified. Daylight study.</text></g></svg>';
  return {
    svg,
    width,
    height,
    title,
    panels: [
      { title: 'Route exposure by time and distance', viewBox: [0, 0, 900, curveTop - 25] },
      { title: 'Daily shaded share', viewBox: [0, curveTop - 25, 900, height - curveTop + 25] },
    ],
    metricDenominator:
      'Eligible mapped centreline length (m) × daylight samples; walking speed is an explicit input setting',
    studyDate: model.date,
  };
}
export function routeCSV(model, date) {
  const quote = (v) =>
    '"' +
    String(typeof v === 'string' && /^[=+@\t\r-]/.test(v) ? "'" + v : (v ?? '')).replaceAll(
      '"',
      '""',
    ) +
    '"';
  return (
    '\uFEFF' +
    [
      [
        'date',
        'route_id',
        model.timeBasis === 'Asia/Dubai' ? 'hour_GST' : 'solar_hour_LAST',
        'eligible_length_m',
        'shaded_fraction',
        'sun_exposed_length_m',
        'longest_exposed_gap_m',
        'fixed_snapshot_sun_minutes',
        'walking_speed_ms',
      ],
      ...model.frames.map((f) => [
        date,
        model.group.id,
        f.hour,
        model.length,
        f.fraction,
        f.sunMetres,
        f.gapMetres,
        f.sunMinutes,
        model.speed,
      ]),
    ]
      .map((r) => r.map(quote).join(','))
      .join('\r\n')
  );
}
export function accessShadePlot(diagnostic, selectedId) {
  const rows = (diagnostic?.routes || []).filter(
      (r) => Number.isFinite(r.accessScore) && Number.isFinite(r.fraction),
    ),
    max = Math.max(1, ...rows.map((r) => r.accessScore));
  return (
    '<svg viewBox="0 0 900 280" role="img" aria-label="Reachable service categories versus pedestrian shade"><g fill="currentColor" font-family="Arial" font-size="11"><text x="20" y="22" font-weight="600">Which useful connections remain exposed?</text><path d="M60 40V225H860" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map(
        (p) => '<text x="50" y="' + (229 - p * 175) + '" text-anchor="end">' + p * 100 + '%</text>',
      )
      .join('') +
    rows
      .map(
        (r) =>
          '<circle data-access-route="' +
          escape(r.id) +
          '" tabindex="0" role="button" aria-label="Inspect ' +
          escape(r.name) +
          '" cx="' +
          (60 + (r.accessScore / max) * 780) +
          '" cy="' +
          (225 - r.fraction * 175) +
          '" r="' +
          (r.id === selectedId ? 6 : 4) +
          '" fill="' +
          r.diagnosticColor +
          '" stroke="' +
          (r.id === selectedId ? 'currentColor' : 'none') +
          '"><title>' +
          escape(r.name) +
          ' · ' +
          r.accessScore +
          ' service categories · ' +
          (r.fraction * 100).toFixed(1) +
          '% shade</title></circle>',
      )
      .join('') +
    '<text x="60" y="245">0</text><text x="840" y="245">' +
    max +
    '</text><text x="450" y="270" text-anchor="middle">Reachable mapped service categories · 15-minute network scenario, not observed footfall</text></g></svg>'
  );
}

export function routePanelSVG(plot, panel, index = 0) {
  const [x, y, w, h] = panel.viewBox,
    id = 'route-panel-clip-' + index,
    inner = plot.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" role="img" aria-label="' +
    escape(panel.title) +
    '"><defs><clipPath id="' +
    id +
    '"><rect width="' +
    w +
    '" height="' +
    h +
    '"/></clipPath></defs><g clip-path="url(#' +
    id +
    ')"><g transform="translate(' +
    -x +
    ' ' +
    -y +
    ')">' +
    inner +
    '</g></g></svg>'
  );
}
