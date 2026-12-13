import { clipSegment, contains } from './boundary.js';
const finite = Number.isFinite,
  EPS = 1e-8;
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
function spans(a, b, rings) {
  let out = clipSegment(a, b, rings[0]).map((s) => [s.lo, s.hi]);
  for (const hole of rings.slice(1))
    for (const s of clipSegment(a, b, hole))
      out = out.flatMap(([lo, hi]) =>
        s.hi <= lo || s.lo >= hi
          ? [[lo, hi]]
          : [
              [lo, Math.min(hi, s.lo)],
              [Math.max(lo, s.hi), hi],
            ].filter(([a, b]) => b - a > EPS),
      );
  return out;
}
function union(intervals) {
  const result = [];
  for (const [lo, hi] of intervals.sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && lo <= last[1] + EPS) last[1] = Math.max(last[1], hi);
    else result.push([lo, hi]);
  }
  return result;
}
/** Isotropic-sky horizontal view factor. Integrates solid elevation bands, including raised slabs. */
export function pointSkyView(
  point,
  buildings,
  { directions = 72, radius = 150, eyeHeight = 1.6 } = {},
) {
  if (
    !point?.every(finite) ||
    !Number.isInteger(directions) ||
    directions < 8 ||
    directions > 360 ||
    !(radius > 0 && radius <= 500) ||
    !(eyeHeight > 0)
  )
    throw Error('Invalid bounded sky-view sampling parameters.');
  const candidates = buildings.filter(
    (b) =>
      b.height > eyeHeight &&
      b.height > (b.baseHeight || 0) &&
      b.rings?.length &&
      (!b.bounds ||
        (b.bounds[0] <= point[0] + radius &&
          b.bounds[2] >= point[0] - radius &&
          b.bounds[1] <= point[1] + radius &&
          b.bounds[3] >= point[1] - radius)),
  );
  if (
    candidates.some(
      (b) =>
        (b.baseHeight || 0) <= eyeHeight &&
        contains(point, b.rings[0]) &&
        !b.rings.slice(1).some((h) => contains(point, h)),
    )
  )
    return null;
  let blocked = 0;
  for (let d = 0; d < directions; d++) {
    const theta = ((d + 0.5) * 2 * Math.PI) / directions,
      end = [point[0] + Math.cos(theta) * radius, point[1] + Math.sin(theta) * radius],
      bands = [];
    for (const b of candidates)
      for (const [lo, hi] of spans(point, end, b.rings)) {
        const near = Math.max(0, lo * radius),
          far = hi * radius,
          base = Math.max(0, (b.baseHeight || 0) - eyeHeight),
          top = b.height - eyeHeight;
        const low = base > 0 ? Math.atan2(base, Math.max(far, EPS)) : 0,
          high = Math.atan2(top, Math.max(near, EPS));
        if (high > low) bands.push([low, high]);
      }
    blocked += union(bands).reduce((s, [lo, hi]) => s + Math.sin(hi) ** 2 - Math.sin(lo) ** 2, 0);
  }
  return Math.max(0, Math.min(1, 1 - blocked / directions));
}
export function computePedestrianSVF(
  prepared,
  { maxRoutes = 240, directions = 72, radius = 150, eyeHeight = 1.6 } = {},
) {
  if (!Number.isInteger(maxRoutes) || maxRoutes < 1 || maxRoutes > 500)
    throw Error('Sky-view route cap must be 1–500.');
  const routes = (prepared.routes || []).filter(
      (r) => r.length > 0 && (r.eligibleIntervals || [{ lo: 0, hi: 1 }]).some((s) => s.hi > s.lo),
    ),
    stride = Math.max(1, Math.ceil(routes.length / maxRoutes)),
    rows = [];
  for (let i = 0; i < routes.length; i += stride) {
    const r = routes[i],
      span = [...(r.eligibleIntervals || [{ lo: 0, hi: 1 }])].sort(
        (a, b) => b.hi - b.lo - (a.hi - a.lo),
      )[0],
      t = (span.lo + span.hi) / 2,
      point = [r.a[0] + (r.b[0] - r.a[0]) * t, r.a[1] + (r.b[1] - r.a[1]) * t],
      svf = pointSkyView(point, prepared.buildings || [], { directions, radius, eyeHeight }),
      coarse = pointSkyView(point, prepared.buildings || [], {
        directions: Math.max(8, Math.floor(directions / 2)),
        radius,
        eyeHeight,
      });
    rows.push({
      id: r.id,
      name: r.name,
      point,
      a: r.a,
      b: r.b,
      hw: finite(r.hw) ? r.hw : null,
      orientation: r.orientation,
      svf,
      directionalDifference: finite(svf) && finite(coarse) ? Math.abs(svf - coarse) : null,
    });
  }
  return {
    rows,
    eligibleRoutes: routes.length,
    sampledRoutes: rows.length,
    missingHeightBuildings: (prepared.buildings || []).filter((b) => !(b.height > 0)).length,
    directions,
    radius,
    eyeHeight,
    method:
      'Isotropic-sky horizontal view factor at 1 eligible point per sampled segment. Solid vertical-prism elevation bands integrated over equally spaced azimuths; courtyard holes and raised occluder bases retained. Fine/coarse direction difference is a numerical sensitivity, not a confidence interval.',
    limitations:
      'Truncated ' +
      radius +
      ' m search; no terrain, leaf transmission or sub-footprint facade details. Missing heights omit sky obstruction. One point does not represent every metre of a route; unselected routes are not imputed.',
  };
}
const colour = (v) =>
  !finite(v)
    ? '#b8bdc1'
    : v < 0.2
      ? '#253494'
      : v < 0.4
        ? '#2c7fb8'
        : v < 0.6
          ? '#41b6c4'
          : v < 0.8
            ? '#a1dab4'
            : '#ffffcc';
export function pedestrianSVFHTML(diagnostic, result) {
  if (!diagnostic) return '<p>Sky-view calculation is pending.</p>';
  const rows = diagnostic.rows || [],
    values = rows.filter((r) => finite(r.svf)),
    shade = new Map((result?.routes || []).map((r) => [r.id, r.fraction])),
    points = values.filter((r) => finite(r.hw)),
    maxHW = Math.max(1, ...points.map((r) => r.hw)),
    all = rows.flatMap((r) => [r.a, r.b]),
    xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys),
    s = Math.min(390 / (x1 - x0 || 1), 230 / (y1 - y0 || 1)),
    xy = (p) => [225 + (p[0] - (x0 + x1) / 2) * s, 145 - (p[1] - (y0 + y1) / 2) * s],
    mean = values.length ? values.reduce((s, r) => s + r.svf, 0) / values.length : null;
  const map =
    '<svg viewBox="0 0 450 300" role="img" aria-label="Sampled pedestrian sky-view map"><g font-family="Arial" fill="currentColor" font-size="11"><text x="20" y="20">Pedestrian sky view · sampled segments</text>' +
    rows
      .map(
        (r) =>
          '<path d="M' +
          xy(r.a) +
          'L' +
          xy(r.b) +
          '" fill="none" stroke="' +
          colour(r.svf) +
          '" stroke-width="3"><title>' +
          esc(r.name) +
          ' · SVF ' +
          (finite(r.svf) ? r.svf.toFixed(2) : 'undefined') +
          '</title></path>',
      )
      .join('') +
    '<text x="20" y="285">North up · one point / sampled segment · no interpolation</text></g></svg>';
  const chart =
    '<svg viewBox="0 0 450 300" role="img" aria-label="H/W versus sky-view factor coloured by daily shade"><g font-family="Arial" fill="currentColor" font-size="11"><text x="15" y="20">Canyon H/W × sky view</text><path d="M50 45V245H425" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map((v) => '<text x="40" y="' + (249 - v * 200) + '" text-anchor="end">' + v + '</text>')
      .join('') +
    points
      .map(
        (r) =>
          '<circle cx="' +
          (50 + (r.hw / maxHW) * 365) +
          '" cy="' +
          (245 - r.svf * 200) +
          '" r="4" fill="' +
          colour(shade.get(r.id)) +
          '" stroke="currentColor" stroke-width=".3"><title>' +
          esc(r.name) +
          ' · H/W ' +
          r.hw.toFixed(2) +
          ' · SVF ' +
          r.svf.toFixed(2) +
          ' · daily shade ' +
          (finite(shade.get(r.id)) ? (shade.get(r.id) * 100).toFixed(1) + '%' : 'not supported') +
          '</title></circle>',
      )
      .join('') +
    '<text x="50" y="263">0</text><text x="415" y="263">' +
    maxHW.toFixed(1) +
    '</text><text x="225" y="285" text-anchor="middle">H/W · point colours = daily shade fraction</text></g></svg>';
  return (
    '<section class="reference-card pedestrian-svf"><h3>Sky view & canyon geometry</h3><p>Mean sampled SVF: <strong>' +
    (mean === null ? '—' : mean.toFixed(2)) +
    '</strong> · ' +
    values.length +
    ' valid / ' +
    diagnostic.eligibleRoutes +
    ' eligible segments · ' +
    diagnostic.missingHeightBuildings +
    ' missing-height obstacles.</p><div class="route-comparison-plans">' +
    map +
    chart +
    '</div><p>SVF 0 = no visible isotropic sky; 1 = unobstructed sky. Colour bins: ' +
    [0, 0.2, 0.4, 0.6, 0.8]
      .map(
        (v, i) =>
          '<span style="display:inline-block;background:' +
          colour(v + 0.01) +
          ';color:#111;border:1px solid #777;padding:3px">' +
          v.toFixed(1) +
          '–' +
          (v + 0.2).toFixed(1) +
          '</span>',
      )
      .join('') +
    '. Map colours encode SVF; chart colours encode daily shade using the same 0–1 bins. Grey means unsupported shade.</p><p class="shade-note">' +
    esc(diagnostic.method) +
    ' ' +
    esc(diagnostic.limitations) +
    ' ' +
    diagnostic.directions +
    ' azimuths; ' +
    diagnostic.eyeHeight +
    ' m eye height. Maximum fine/coarse difference: ' +
    (values.length
      ? Math.max(...values.map((r) => r.directionalDifference || 0)).toFixed(3)
      : '—') +
    '.</p><p class="shade-note">Lower sky view indicates enclosure, not automatically better comfort: daytime solar protection can accompany reduced night-time sky cooling. Interpret alongside orientation, season and shade.</p></section>'
  );
}
