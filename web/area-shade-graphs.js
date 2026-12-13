import { routeCohorts, escape, labelHour } from './route-exposure.js';
const finite = Number.isFinite;
const quantile = (sorted, q) => {
  const at = (sorted.length - 1) * q,
    lo = Math.floor(at);
  return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
};
export function shadeTrend(points) {
  const values = points
    .map((p) => p.value)
    .filter(finite)
    .sort((a, b) => a - b);
  if (!values.length) return { mean: null, points: [] };
  const q1 = quantile(values, 0.25),
    q3 = quantile(values, 0.75),
    iqr = q3 - q1,
    low = q1 - 1.5 * iqr,
    high = q3 + 1.5 * iqr;
  const marked = points
    .filter((p) => finite(p.value))
    .map((p) => ({
      ...p,
      outlier: values.length >= 4 && (p.value < low - 1e-9 || p.value > high + 1e-9),
    }));
  const kept = marked.filter((p) => !p.outlier),
    weight = kept.reduce((s, p) => s + p.weight, 0);
  return {
    mean: weight ? kept.reduce((s, p) => s + p.value * p.weight, 0) / weight : null,
    points: marked,
  };
}
export function areaShadeExposure(routes, result) {
  const groups = routeCohorts(routes),
    length = routes.reduce((s, r) => s + (r.sampledLength || 0), 0);
  const frames = result.frames.map((f, i) => {
    const points = groups.flatMap((g) => {
      const supported = g.routes.filter((r) => finite(r.atTime?.[i])),
        weight = supported.reduce((s, r) => s + r.sampledLength, 0);
      return weight
        ? [
            {
              id: g.id,
              name: g.name,
              value: supported.reduce((s, r) => s + r.atTime[i] * r.sampledLength, 0) / weight,
              weight,
            },
          ]
        : [];
    });
    const total = points.reduce((s, p) => s + p.weight, 0),
      fraction = total ? points.reduce((s, p) => s + p.value * p.weight, 0) / total : null;
    return {
      ...f,
      eligibleLength: total,
      fraction,
      sunMetres: finite(fraction) ? total * (1 - fraction) : null,
      trend: shadeTrend(points),
    };
  });
  const duration = frames.reduce((s, f) => s + (finite(f.fraction) ? f.weight : 0), 0);
  return {
    group: { id: '__area__', name: 'Entire study area', routes },
    frames,
    length,
    streetCount: groups.length,
    duration,
    meanFraction: duration
      ? frames.reduce((s, f) => s + (finite(f.fraction) ? f.fraction * f.weight : 0), 0) / duration
      : null,
  };
}
export function areaShadePlots(model, index = 0) {
  const active = model.frames[index],
    left = 76,
    right = 850,
    w = right - left,
    pct = (v) => (100 * v).toFixed(1) + '%',
    frames = model.frames,
    dy = Math.min(19, 155 / Math.max(1, frames.length));
  let body =
    '<text x="24" y="25" font-size="18" font-weight="600">How much of the whole pedestrian network is shaded?</text><text x="76" y="49" font-size="12">Each bar represents all mapped streets, weighted by their eligible length.</text>';
  const bar = (f, y, h, attrs = '') =>
    '<g ' +
    attrs +
    '><rect x="76" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" fill="#dda55d"/>' +
    (finite(f?.fraction)
      ? '<rect x="76" y="' +
        y +
        '" width="' +
        w * f.fraction +
        '" height="' +
        h +
        '" fill="#357f79"/>'
      : '') +
    '<title>' +
    labelHour(f?.hour || 0) +
    ': ' +
    (finite(f?.fraction)
      ? pct(f.fraction) + ' of the supported pedestrian network is shaded'
      : 'No supported data') +
    '</title></g>';
  body +=
    bar(active, 65, 23) +
    '<text x="850" y="60" text-anchor="end" font-size="12">' +
    labelHour(active?.hour || 0) +
    ' solar time · ' +
    (finite(active?.fraction) ? pct(active.fraction) + ' shaded' : 'No data') +
    '</text>';
  for (const t of [0, 0.25, 0.5, 0.75, 1])
    body +=
      '<text x="' +
      (left + t * w) +
      '" y="106" text-anchor="middle" font-size="11">' +
      100 * t +
      '%</text>';
  frames.forEach((f, i) => {
    const y = 126 + i * dy;
    body +=
      '<text x="64" y="' +
      (y + dy * 0.75) +
      '" text-anchor="end" font-size="10">' +
      labelHour(f.hour) +
      '</text>' +
      bar(
        f,
        y,
        dy - 2,
        'data-route-time="' +
          i +
          '" tabindex="0" role="button" aria-label="Inspect all streets at ' +
          labelHour(f.hour) +
          '"',
      );
    if (i === index)
      body +=
        '<rect x="75" y="' +
        (y - 1) +
        '" width="' +
        (w + 2) +
        '" height="' +
        dy +
        '" fill="none" stroke="#ff5a5a" stroke-width="1.5" pointer-events="none"/>';
  });
  body +=
    '<rect x="76" y="291" width="12" height="9" fill="#357f79"/><text x="94" y="300" font-size="11">Shaded street length</text><rect x="285" y="291" width="12" height="9" fill="#dda55d"/><text x="303" y="300" font-size="11">Direct-sun street length</text><text x="850" y="300" text-anchor="end" font-size="11">Click a time row to inspect the maps</text>';
  const first = frames[0]?.hour || 0,
    last = frames.at(-1)?.hour || first + 1,
    x = (h) => left + ((h - first) / (last - first || 1)) * w,
    y = (v) => 555 - v * 165;
  body +=
    '<text x="24" y="337" font-size="18" font-weight="600">How does street shade change through the day?</text><text x="76" y="362" font-size="12">Each dot = one mapped street at one time. Line = length-weighted trend without outliers.</text><text x="76" y="382" font-size="11">Shaded share of street (%)</text><path d="M76 390V555H850" fill="none" stroke="currentColor"/>';
  for (const v of [0, 0.5, 1])
    body +=
      '<path d="M76 ' +
      y(v) +
      'H850" stroke="currentColor" stroke-opacity=".12"/><text x="64" y="' +
      (y(v) + 4) +
      '" text-anchor="end" font-size="11">' +
      v * 100 +
      '%</text>';
  let line = '',
    previous = false;
  frames.forEach((f) => {
    for (let i = 0; i < f.trend.points.length; i++) {
      const p = f.trend.points[i],
        jitter = (((i * 0.61803398875) % 1) - 0.5) * 8;
      body +=
        '<circle data-shade-street-point="' +
        escape(p.id) +
        '" data-trend-outlier="' +
        p.outlier +
        '" cx="' +
        (x(f.hour) + jitter) +
        '" cy="' +
        y(p.value) +
        '" r="2.4" fill="' +
        (p.outlier ? 'none' : '#528ab0') +
        '" stroke="' +
        (p.outlier ? '#c47932' : '#528ab0') +
        '" fill-opacity=".5"><title>' +
        escape(p.name || 'Street') +
        ' · ' +
        labelHour(f.hour) +
        ' · ' +
        pct(p.value) +
        (p.outlier ? ' · visible, excluded from trend by 1.5×IQR rule' : '') +
        '</title></circle>';
    }
    if (finite(f.trend.mean)) {
      line += (previous ? 'L' : 'M') + x(f.hour) + ' ' + y(f.trend.mean) + ' ';
      previous = true;
    } else previous = false;
    body +=
      '<text x="' +
      x(f.hour) +
      '" y="574" text-anchor="middle" font-size="10">' +
      labelHour(f.hour) +
      '</text>';
  });
  body +=
    '<path data-area-shade-trend d="' +
    line +
    '" fill="none" stroke="#216b61" stroke-width="2.5"/><text x="463" y="595" text-anchor="middle" font-size="11">Time of day · local solar time</text><text x="76" y="616" font-size="11">Orange rings: outliers remain visible. Only the trend excludes values outside 1.5×IQR at each time.</text>';
  return {
    title: 'Whole-area pedestrian shade',
    width: 900,
    height: 630,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="630" viewBox="0 0 900 630" role="img" aria-label="Whole-area street shade summary and scatter trend"><g fill="currentColor" font-family="Geist,Arial,sans-serif">' +
      body +
      '</g></svg>',
    panels: [
      { title: 'Whole-area shaded street length by time', viewBox: [0, 0, 900, 315] },
      { title: 'Street shade scatter and outlier-resistant trend', viewBox: [0, 315, 900, 315] },
    ],
    metricDenominator:
      'Eligible mapped pedestrian centreline length; all streets shown. Trend uses 1.5×IQR filtering within each time sample.',
  };
}
