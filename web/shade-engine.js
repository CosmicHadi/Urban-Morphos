import { polygonCandidates, holeCandidates } from './polygon-query.js';
import { visualHeight, assignHeights } from './heights.js';
import './vendor/flatbush.js';
import { shadeSourceFeatures, shadeSourceAudit } from './shade-objects.js';
import { project, unproject, area, median, parseMetres, orientation } from './geometry.js';
import { contains, clipSegment } from './boundary.js';
import { solarAt, solarAtDubaiTime } from './map-model.js';
import { lineExposure, connectedSourceGapDetail, lineInMulti } from './line-exposure.js';
import { orientationBin } from './academic-protocol.js';
import { walkable } from './network.js';
import { createSectionProfile } from './section-profile.js';

const pc = () => globalThis.polygonClipping;
export function shadeCoverageShapes(result, minimumHours = 2) {
  return (result.zones || [])
    .filter((z) => Number.isFinite(z.hours) && z.hours >= minimumHours - 1e-8)
    .map((z) => z.shape);
}
const snap = (shape, precision) =>
  typeof shape[0] === 'number'
    ? shape.map((v) => Math.round(v * precision) / precision)
    : shape.map((v) => snap(v, precision));
/** Bounded metric snap-rounding avoids near-coincident polygon sweep endpoints. */
export function shadeBoolean(operation, ...shapes) {
  let error;
  for (const precision of [10000, 1000, 100]) {
    try {
      return snap(pc()[operation](...shapes.map((s) => snap(s, precision))), precision);
    } catch (e) {
      error = e;
    }
  }
  throw Error(
    'Ground polygon operation failed even after 0.1–10 mm snapping. Review imported geometry. ' +
      error.message,
  );
}
const insidePolygon = (p, polygon) =>
  contains(p, polygon[0]) && !holeCandidates(polygon, p[0], p[1]).some((h) => contains(p, h));
export const inMulti = (p, multi) =>
  polygonCandidates(multi, p[0], p[1]).some((poly) => insidePolygon(p, poly));
export const multiArea = (multi) =>
  multi.reduce(
    (total, poly) =>
      total + Math.max(0, area(poly[0]) - poly.slice(1).reduce((n, r) => n + area(r), 0)),
    0,
  );
const union = (polygons) => {
  let merged = [];
  for (let i = 0; i < polygons.length; i += 80) {
    const batch = shadeBoolean('union', ...polygons.slice(i, i + 80));
    merged = merged.length ? shadeBoolean('union', merged, batch) : batch;
  }
  return merged;
};
export function shadeTimes(start = 6, end = 18, minutes = 60) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end > 24 ||
    end < start ||
    ![60, 120, 180].includes(minutes)
  )
    throw Error('Use a 1, 2 or 3 hour interval.');
  if (end === start) return [];
  const step = minutes / 60,
    times = [],
    first = Math.round((start + Math.min(step, end - start) / 2) * 2) / 2;
  for (let hour = first; hour < end - 1e-8; hour += step)
    if (hour > start + 1e-8) times.push({ hour });
  // Only a sub-half-hour polar window lacks a clean interior clock sample.
  if (!times.length) times.push({ hour: (start + end) / 2 });
  return times.map((t, i) => {
    const a = i ? (times[i - 1].hour + t.hour) / 2 : start,
      b = i < times.length - 1 ? (t.hour + times[i + 1].hour) / 2 : end;
    return { ...t, start: a, end: b, weight: b - a };
  });
}
export function shadeDaylight(date, study, timeBasis = 'LAST') {
  const solar = timeBasis === 'Asia/Dubai' ? solarAtDubaiTime : solarAt;
  const altitude = (h) => solar(date, h, study).altitude,
    root = (a, b) => {
      for (let i = 0; i < 35; i++) {
        const m = (a + b) / 2;
        if (altitude(a) > 0 === altitude(m) > 0) a = m;
        else b = m;
      }
      return (a + b) / 2;
    };
  let start = altitude(0) > 0 ? 0 : null,
    end = null;
  for (let h = 0.25; h <= 24; h += 0.25) {
    const before = altitude(h - 0.25),
      after = altitude(h);
    if (before <= 0 && after > 0) start = root(h - 0.25, h);
    if (before > 0 && after <= 0) end = root(h - 0.25, h);
  }
  if (start === null) return { start: 12, end: 12, hours: 0, polar: 'night' };
  if (end === null) end = 24;
  return { start, end, hours: end - start, polar: start === 0 && end === 24 ? 'day' : null };
}
/** Exact spatial partition of discrete sampled shadow footprints, not a time-continuous solution. */
export function shadeOverlapZones(open, frames) {
  let zones = [{ shape: open, hours: 0, mask: [] }];
  for (const frame of frames) {
    if (frame.solar.altitude <= 0) continue;
    const next = [];
    for (const z of zones) {
      const yes = frame.shadow.length ? shadeBoolean('intersection', z.shape, frame.shadow) : [],
        no = frame.shadow.length ? shadeBoolean('difference', z.shape, frame.shadow) : z.shape;
      if (no.length) next.push({ shape: no, hours: z.hours, mask: [...z.mask, false] });
      if (yes.length)
        next.push({ shape: yes, hours: z.hours + frame.weight, mask: [...z.mask, true] });
    }
    zones = next;
  }
  return zones.map((z) => ({ ...z, area: multiArea(z.shape) }));
}
export function seasonalDays(year = 2026) {
  // Exact 2026 UTC event dates from USNO. Other years are explicitly representative dates.
  return [
    ['march', 'March equinox', '03-20'],
    ['june', 'June solstice', '06-21'],
    ['september', 'September equinox', year === 2026 ? '09-23' : '09-22'],
    ['december', 'December solstice', '12-21'],
  ].map(([id, label, day]) => ({ id, label, date: year + '-' + day, exact: year === 2026 }));
}
export function sourceBuildings(features, origin) {
  return features
    .filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon')
    .map((f) => {
      const p = f.properties,
        tagged =
          parseMetres(p.height) ?? (p.metrics?.height?.value > 0 ? p.metrics.height.value : null),
        levels = Number(p['building:levels']),
        height = tagged ?? (levels > 0 && levels <= 250 ? levels * 4 : p.calculationHeight || 0),
        rings = f.geometry.coordinates.map((r) => r.map((v) => project(v, origin))),
        r = rings[0];
      return {
        id: f.id,
        shadeKind: p.shadeKind || (p.building === 'roof' ? 'overhead' : 'building'),
        height,
        baseHeight: Math.max(0, parseMetres(p.min_height) || 0),
        levels: levels > 0 && levels <= 250 ? levels : null,
        method: p.heightEstimated
          ? 'estimate'
          : tagged
            ? p.sourceHeightEstimated
              ? 'estimate'
              : 'tagged'
            : height
              ? 'levels'
              : 'missing',
        rings,
        bounds: [
          Math.min(...r.map((p) => p[0])),
          Math.min(...r.map((p) => p[1])),
          Math.max(...r.map((p) => p[0])),
          Math.max(...r.map((p) => p[1])),
        ],
      };
    });
}
/** Ground projection of a solid vertical prism: footprint plus swept exterior/courtyard walls. */
export function shadowFootprint(buildings, solar, boundary) {
  if (solar.altitude <= 0) return [];
  const polygons = [],
    tan = Math.tan((solar.altitude * Math.PI) / 180),
    xs = boundary.map((p) => p[0]),
    ys = boundary.map((p) => p[1]),
    site = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  for (const b of buildings) {
    if (!(b.height > 0)) continue;
    const reach = b.height / tan,
      dx = -solar.vector[0] * reach,
      dy = -solar.vector[1] * reach,
      [x0, y0, x1, y1] = b.bounds;
    if (
      x1 + Math.max(0, dx) < site[0] ||
      x0 + Math.min(0, dx) > site[2] ||
      y1 + Math.max(0, dy) < site[1] ||
      y0 + Math.min(0, dy) > site[3]
    )
      continue;
    const base = Math.min(b.height, Math.max(0, b.baseHeight || 0)),
      baseDx = (-solar.vector[0] * base) / tan,
      baseDy = (-solar.vector[1] * base) / tan,
      shift = (p, x, y) => [p[0] + x, p[1] + y],
      pieces = [b.rings.map((r) => r.map((p) => shift(p, dx, dy)))];
    for (const ring of b.rings)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          c = ring[i];
        if (Math.abs((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) < 1e-8) continue;
        pieces.push([
          [
            shift(a, baseDx, baseDy),
            shift(c, baseDx, baseDy),
            shift(c, dx, dy),
            shift(a, dx, dy),
            shift(a, baseDx, baseDy),
          ],
        ]);
      }
    const swept = shadeBoolean('union', ...pieces),
      clipped = shadeBoolean('intersection', swept, [boundary]);
    if (clipped.length) polygons.push(clipped);
  }
  return union(polygons);
}
function representative(poly, excluded = []) {
  const r = poly[0],
    valid = (p) => insidePolygon(p, poly) && !inMulti(p, excluded),
    c = [
      r.slice(0, -1).reduce((s, p) => s + p[0], 0) / (r.length - 1),
      r.slice(0, -1).reduce((s, p) => s + p[1], 0) / (r.length - 1),
    ];
  if (valid(c)) return c;
  const ys = [...new Set(poly.flat().map((p) => p[1]))].sort((a, b) => a - b);
  let best = null,
    width = 0;
  for (let j = 1; j < ys.length; j++) {
    const y = (ys[j - 1] + ys[j]) / 2,
      xs = [];
    for (const ring of poly)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          b = ring[i];
        if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) {
      const p = [(xs[i - 1] + xs[i]) / 2, y],
        w = xs[i] - xs[i - 1];
      if (w > width && valid(p)) {
        width = w;
        best = p;
      }
    }
  }
  if (!best) throw Error('An open-ground sample could not be placed inside its clipped cell.');
  return best;
}
function longestRun(values, times, daylight) {
  let best = 0,
    run = 0;
  for (let i = 0; i < values.length; i++) {
    if (daylight[i] && values[i]) run += times[i].weight;
    else run = 0;
    best = Math.max(best, run);
  }
  return best;
}
export function weightedShade(values, times, daylight) {
  const total = times.reduce((n, t, i) => n + (daylight[i] ? t.weight : 0), 0),
    shaded = times.reduce((n, t, i) => n + (daylight[i] && values[i] ? t.weight : 0), 0);
  return {
    hours: shaded,
    fraction: total ? shaded / total : null,
    daylightHours: total,
    longestSun: longestRun(
      values.map((v) => !v),
      times,
      daylight,
    ),
  };
}
function canyonFor(a, b, features, study, boundary) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    length = Math.hypot(dx, dy),
    mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    perp = [-dy / length, dx / length],
    span = 150;
  const start = unproject([mid[0] - perp[0] * span, mid[1] - perp[1] * span], study.center),
    end = unproject([mid[0] + perp[0] * span, mid[1] + perp[1] * span], study.center);
  const profile = createSectionProfile({
    features,
    origin: study.center,
    start,
    end,
    boundary,
    sampleCount: 2,
  });
  const left = profile.buildings.filter((b) => b.hi <= 0.5).sort((a, b) => b.hi - a.hi)[0],
    right = profile.buildings.filter((b) => b.lo >= 0.5).sort((a, b) => a.lo - b.lo)[0];
  if (!left || !right || !(left.height > 0) || !(right.height > 0))
    return { height: null, canyonWidth: null, hw: null };
  const width = (right.lo - left.hi) * profile.length,
    h = median([left.height, right.height]);
  return { height: h, canyonWidth: width, hw: width > 0 ? h / width : null };
}
export function prepareShadeStudy({
  data,
  sourceData,
  study,
  boundary,
  interval = 60,
  gridSize = 10,
  network = 'all',
  shadeSources = 'buildings',
  protocol = null,
  studyWindow = null,
  sensitivity = null,
  defaultHeight = null,
  storeyHeight = 4,
}) {
  if (!boundary || boundary.length < 4)
    throw Error('Select a site boundary in Site Analysis first.');
  const corrected = new Map(
    data.features
      .filter((f) => f.properties?.correctionEvidence)
      .map((f) => [String(f.id), f.properties]),
  );
  const inputFeatures = (sourceData?.features || data.features).map((f) => ({
    ...f,
    properties: {
      ...f.properties,
      ...corrected.get(String(f.id)),
      metrics: { ...f.properties.metrics },
    },
  }));
  assignHeights(inputFeatures, { useDefaults: true, defaultHeight, storeyHeight });
  sourceData = { ...(sourceData || data), features: inputFeatures };
  const ring = boundary.map((p) => project(p, study.center)),
    buildings = sourceBuildings(
      shadeSourceFeatures(sourceData?.features || data.features, shadeSources),
      study.center,
    ),
    footprints = union(
      buildings.filter((b) => b.shadeKind === 'building' && b.baseHeight === 0).map((b) => b.rings),
    ),
    open = footprints.length ? shadeBoolean('difference', [ring], footprints) : [[ring]],
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    step = Math.max(
      gridSize,
      Math.sqrt(((bounds[2] - bounds[0]) * (bounds[3] - bounds[1])) / 1800),
    ),
    cells = [];
  const eligible = data.features.filter(
    (f) =>
      f.geometry.type === 'LineString' &&
      f.properties.kind === 'road' &&
      walkable(f.properties) &&
      (!['trunk', 'trunk_link'].includes(f.properties.highway) ||
        ['yes', 'designated'].includes(f.properties.foot)) &&
      (network !== 'paths' ||
        ['footway', 'pedestrian', 'path', 'steps', 'living_street'].includes(f.properties.highway)),
  );
  const sourceFeatures = sourceData?.features || data.features,
    bySourceId = new Map(sourceFeatures.map((f) => [f.id, f])),
    canyonFeatures = buildings
      .filter((b) => b.shadeKind === 'building')
      .map((b) => {
        const f = bySourceId.get(b.id);
        return f
          ? { ...f, properties: { ...f.properties, displayHeight: b.height, heightProxy: false } }
          : null;
      })
      .filter(Boolean),
    canyonBounds = new Map(buildings.map((b) => [b.id, b.bounds])),
    query = sourceData?.metadata?.contextQueryBBox,
    contextBoundary = query
      ? [
          [query[1], query[0]],
          [query[3], query[0]],
          [query[3], query[2]],
          [query[1], query[2]],
          [query[1], query[0]],
        ]
      : boundary;
  const canyonIndex = canyonFeatures.length ? new globalThis.Flatbush(canyonFeatures.length) : null;
  if (canyonIndex) {
    for (const f of canyonFeatures) canyonIndex.add(...canyonBounds.get(f.id));
    canyonIndex.finish();
  }
  const totalLength = eligible.reduce(
      (sum, f) =>
        sum +
        f.geometry.coordinates.slice(1).reduce((s, p, i) => {
          const a = project(f.geometry.coordinates[i], study.center),
            b = project(p, study.center);
          return s + Math.hypot(b[0] - a[0], b[1] - a[1]);
        }, 0),
      0,
    ),
    spacing = 1,
    routes = [],
    points = [];
  for (const f of eligible) {
    const p = f.properties,
      coords = f.geometry.coordinates;
    for (let i = 1; i < coords.length; i++) {
      const aa = project(coords[i - 1], study.center),
        bb = project(coords[i], study.center);
      for (const clipped of clipSegment(aa, bb, ring)) {
        const a = clipped.a,
          b = clipped.b,
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 0.1) continue;
        const routeIndex = routes.length,
          count = Math.ceil(length / spacing),
          pointIndices = [];
        for (let j = 0; j < count; j++) {
          const t = (j + 0.5) / count,
            point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          if (inMulti(point, footprints)) continue;
          pointIndices.push(points.length);
          points.push({ point, weight: length / count, route: routeIndex });
        }
        const angle = orientation(unproject(a, study.center), unproject(b, study.center)),
          bucket = ['N–S', 'NE–SW', 'E–W', 'NW–SE'][Math.floor(((angle + 22.5) % 180) / 45)];
        routes.push({
          parentId: String(f.properties.parentId || f.id),
          eligibleIntervals: lineInMulti(a, b, open),
          id: String(f.id) + '/' + i,
          name: p.name || p.highway || 'Unnamed route',
          typology: p.highway,
          a,
          b,
          length,
          orientation: angle,
          bucket,
          width: p.metrics?.width?.value ?? parseMetres(p.width),
          pointIndices,
          ...canyonFor(
            a,
            b,
            (
              canyonIndex?.search(
                (a[0] + b[0]) / 2 - 160,
                (a[1] + b[1]) / 2 - 160,
                (a[0] + b[0]) / 2 + 160,
                (a[1] + b[1]) / 2 + 160,
              ) || []
            ).map((i) => canyonFeatures[i]),
            study,
            contextBoundary,
          ),
        });
      }
    }
  }
  return {
    sourceSupport: shadeSourceAudit(sourceData?.features || data.features),
    protocol,
    study,
    boundary,
    ring,
    buildings,
    displayBuildings: (() => {
      const visual = shadeSourceFeatures(data.features, shadeSources).map((f) => ({
        ...f,
        properties: { ...f.properties, metrics: { ...f.properties.metrics } },
      }));
      assignHeights(visual);
      const byId = new Map(visual.map((f) => [f.id, f.properties]));
      return sourceBuildings(visual, study.center).map((b) => {
        const props = byId.get(b.id);
        return b.height > 0
          ? b
          : {
              ...b,
              height: visualHeight(props),
              method: 'Display-only estimated height; excluded from quantitative shadows',
              visualHeightEstimated: true,
            };
      });
    })(),
    footprints,
    open,
    cells,
    routes,
    points,
    times: [],
    settings: {
      interval,
      gridSize: step,
      spacing,
      network,
      shadeSources,
      studyWindow,
      sensitivity,
      timeBasis: study?.tz === 4 && study?.center?.[0] >= 54 && study?.center?.[0] <= 57 ? 'Asia/Dubai' : 'LAST',
      lengthMethod: 'Exact segment/polygon intersection; display samples are not the denominator',
    },
    openArea: multiArea(open),
    supported: buildings.filter((b) => b.height > 0).length,
    missing: buildings.filter((b) => !b.height).length,
    tagged: buildings.filter((b) => b.method === 'tagged').length,
    estimates: buildings.filter((b) => b.method === 'estimate').length,
    levels: buildings.filter((b) => b.method === 'levels').length,
    source: data.metadata || {},
  };
}
export function analyseShadeDay(
  prepared,
  date,
  onProgress = () => {},
  { durationZones = true } = {},
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
    new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date
  )
    throw Error('Choose a valid calendar date.');
  const p = prepared,
    dayWindow = shadeDaylight(date, p.study, p.settings.timeBasis),
    requested = p.settings.studyWindow,
    window = requested
      ? {
          ...dayWindow,
          start: Math.max(dayWindow.start, Number(requested[0])),
          end: Math.max(
            Math.max(dayWindow.start, Number(requested[0])),
            Math.min(dayWindow.end, Number(requested[1])),
          ),
        }
      : dayWindow;
  window.sourceDaylightHours = dayWindow.hours;
  window.hours = window.end - window.start;
  const times = shadeTimes(window.start, window.end, p.settings.interval),
    frames = times.map((t, i) => {
      const solar = p.settings.timeBasis === 'Asia/Dubai'
        ? solarAtDubaiTime(date, t.hour, p.study)
        : solarAt(date, t.hour, p.study),
        shadow = shadowFootprint(p.buildings, solar, p.ring),
        ground = shadow.length ? shadeBoolean('intersection', shadow, p.open) : [];
      onProgress(i + 1, times.length, t.hour);
      return { ...t, solar, shadow: ground, area: multiArea(ground) };
    }),
    daylight = frames.map((f) => f.solar.altitude > 0),
    duration = frames.reduce((s, f) => s + (f.solar.altitude > 0 ? f.weight : 0), 0);
  const cellValues = []; // Legacy result key retained; ground analysis is exact polygon partition, never cells.
  const pointValues = p.points.map((point) => {
    const mask = frames.map((f) => inMulti(point.point, f.shadow));
    return { ...weightedShade(mask, times, daylight), mask };
  });
  const exact = frames.map((f) => p.routes.map((route) => lineExposure(route, f.shadow, p.open))),
    totalLength = exact[0]?.reduce((s, e) => s + e.eligibleLength, 0) || 0,
    atTime = frames.map((_, i) =>
      totalLength ? exact[i].reduce((s, e) => s + e.shadedLength, 0) / totalLength : null,
    );
  const reporting = p.settings.timeBasis === 'Asia/Dubai'
    ? [9, 12, 15].map(hour => {
        const solar = solarAtDubaiTime(date, hour, p.study);
        if (solar.altitude <= 0) return { hour, shadePercent: null, altitude: solar.altitude };
        const shadows = shadowFootprint(p.buildings, solar, p.ring);
        const ground = shadows.length ? shadeBoolean('intersection', shadows, p.open) : [];
        const observations = p.routes.map(route => lineExposure(route, ground, p.open));
        const length = observations.reduce((sum, item) => sum + item.eligibleLength, 0);
        return { hour, shadePercent: length
          ? observations.reduce((sum, item) => sum + item.shadedLength, 0) / length * 100
          : null, altitude: solar.altitude };
      })
    : [];
  const routes = p.routes.map((route, j) => {
    const length = exact[0]?.[j].eligibleLength || 0,
      fractions = exact.map((es) => es[j].fraction),
      hours = duration ? frames.reduce((s, f, i) => s + (fractions[i] || 0) * f.weight, 0) : null;
    return {
      ...route,
      sampledLength: length,
      hours,
      fraction: duration && length ? hours / duration : null,
      longestSun: route.pointIndices.length
        ? Math.max(...route.pointIndices.map((i) => pointValues[i].longestSun))
        : null,
      longestGapMetres: Math.max(0, ...exact.map((es) => es[j].longestGap)),
      atTime: fractions,
      sunIntervals: exact.map((es) => es[j].sun),
    };
  });
  const streetGroups = ['N–S', 'NE–SW', 'E–W', 'NW–SE'].map((bucket) => {
    const rows = routes.filter((r) => r.bucket === bucket && r.sampledLength),
      length = rows.reduce((s, r) => s + r.sampledLength, 0),
      hw = rows.map((r) => r.hw).filter(Number.isFinite);
    return {
      orientation: bucket,
      length,
      hwMin: hw.length ? Math.min(...hw) : null,
      hwMax: hw.length ? Math.max(...hw) : null,
      hwMedian: median(hw),
      heightMedian: median(rows.map((r) => r.height)),
      widthMedian: median(rows.map((r) => r.width)),
      count: rows.length,
      hwCount: hw.length,
      fraction:
        length && duration
          ? rows.reduce((s, r) => s + r.fraction * r.sampledLength, 0) / length
          : null,
    };
  });
  const meanFraction =
    totalLength && duration
      ? frames.reduce((s, f, i) => s + (atTime[i] || 0) * f.weight, 0) / duration
      : null;
  const spatialGapByTime = frames.map((f, i) =>
      (() => {
        const gap = connectedSourceGapDetail(p.routes, exact[i]);
        return { hour: f.hour, metres: gap.length, pieces: gap.pieces };
      })(),
    ),
    peakGaps = spatialGapByTime.filter((f) => f.hour >= 10 && f.hour <= 14),
    longestSpatialGapMetres = Math.max(
      0,
      ...(peakGaps.length ? peakGaps : spatialGapByTime).map((f) => f.metres),
    );
  const common =
    duration && durationZones
      ? frames
          .filter((f) => f.solar.altitude > 0)
          .reduce(
            (shape, f) =>
              shape === null
                ? f.shadow
                : shape.length && f.shadow.length
                  ? shadeBoolean('intersection', shape, f.shadow)
                  : [],
            null,
          ) || []
      : [];
  const zones = durationZones ? shadeOverlapZones(p.open, frames) : [];
  return {
    timeBasis: p.settings.timeBasis,
    durationZonesComputed: durationZones,
    lengthMethod: p.settings.lengthMethod,
    longestSpatialGapMetres,
    spatialGapByTime,
    groundDenominator:
      'Site open ground excluding all mapped building footprints, including unknown-height footprints',
    pedestrianDenominator:
      'Exact eligible centreline length outside mapped footprints (m), not sidewalk area',
    date,
    window,
    times,
    zones,
    frames,
    daylightHours: duration,
    cellValues,
    pointValues,
    routes,
    streetGroups,
    totalLength,
    meanFraction,
    maxFraction:
      duration && zones.length ? Math.max(...zones.map((z) => z.hours / duration)) : null,
    common,
    commonArea: multiArea(common),
    atTime,
    reporting,
    areaMean:
      p.openArea && duration
        ? frames.reduce((s, f) => s + (f.solar.altitude > 0 ? f.area * f.weight : 0), 0) /
          duration /
          p.openArea
        : null,
  };
}
const csvCell = (value) =>
  '"' +
  String(
    typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : (value ?? ''),
  ).replaceAll('"', '""') +
  '"';
export function shadeCSV(prepared, results) {
  const columns = [
    'city',
    'case_id',
    'site_N',
    'unit_of_analysis',
    'date',
    'orientation',
    'h_w_min',
    'h_w_max',
    'h_w_median',
    'sampled_pedestrian_length_m',
    'shaded_length_time_percent',
    'h_w_supported_segments',
    'segments',
    'daylight_study_hours',
    'start_hour',
    'end_hour',
    'time_basis',
    'sample_minutes',
    'display_point_spacing_m',
    'height_method',
    'shade_method',
    'shade_sources',
    'supported_mapped_overhead',
    'supported_dimensioned_tree_crowns',
  ];
  return (
    '\uFEFF' +
    [
      columns,
      ...results.flatMap((r) =>
        r.streetGroups.map((g) => [
          prepared.study.name,
          prepared.protocol?.caseId || 'Unclassified case',
          1,
          'Orientation-stratified source links nested in one site',
          r.date,
          g.orientation,
          g.hwMin,
          g.hwMax,
          g.hwMedian,
          g.length,
          g.fraction === null ? '' : g.fraction * 100,
          g.hwCount,
          g.count,
          r.daylightHours,
          r.window.start,
          r.window.end,
          r.timeBasis || 'LAST',
          prepared.settings.interval,
          prepared.settings.spacing,
          'Tagged height or levels × 4 m; unknown excluded',
          'Solid vertical building prisms and explicitly selected opaque envelopes; exact eligible line intersection; weighted discrete time samples; display spacing is not the quantitative denominator',
          prepared.settings.shadeSources || 'buildings',
          prepared.sourceSupport?.overheadSupported || 0,
          prepared.sourceSupport?.treeSupported || 0,
        ]),
      ),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n')
  );
}

export function shadeSensitivity(prepared, date, baseline, onProgress = () => {}) {
  const rules = prepared.settings.sensitivity;
  if (!rules) return null;
  const low = Number(rules.storeyLow ?? 3.5),
    high = Number(rules.storeyHigh ?? 4.5),
    missingHigh = Number(rules.missingHigh ?? 30);
  if (
    !(
      low > 0 &&
      high >= low &&
      missingHigh > 0 &&
      missingHigh <= 300 &&
      (rules.providerLowFactor ?? 0.8) >= 0.1 &&
      (rules.providerLowFactor ?? 0.8) <= 1 &&
      (rules.providerHighFactor ?? 1.2) >= 1 &&
      (rules.providerHighFactor ?? 1.2) <= 3
    )
  )
    throw Error('Set a valid stated height sensitivity bracket.');
  const outputs = [],
    groundOutputs = [];
  for (const [index, upper] of [false, true].entries()) {
    const p = {
        ...prepared,
        buildings: prepared.buildings.map((b) => ({
          ...b,
          height:
            b.method === 'estimate'
              ? b.height *
                (upper
                  ? Number(rules.providerHighFactor ?? 1.2)
                  : Number(rules.providerLowFactor ?? 0.8))
              : b.method === 'levels'
                ? b.levels * (upper ? high : low)
                : b.method === 'missing'
                  ? upper
                    ? missingHigh
                    : 0
                  : b.height,
        })),
        settings: { ...prepared.settings, sensitivity: null },
      },
      daylight = shadeDaylight(date, p.study, p.settings.timeBasis),
      requested = p.settings.studyWindow,
      start = requested ? Math.max(daylight.start, requested[0]) : daylight.start,
      end = requested ? Math.min(daylight.end, requested[1]) : daylight.end,
      times = shadeTimes(start, Math.max(start, end), p.settings.interval);
    let numerator = 0,
      denominator = 0,
      ground = 0,
      duration = 0;
    for (const t of times) {
      const solar = p.settings.timeBasis === 'Asia/Dubai' ? solarAtDubaiTime(date, t.hour, p.study) : solarAt(date, t.hour, p.study);
      const shadow = shadowFootprint(p.buildings, solar, p.ring);
      for (const route of p.routes) {
        const e = lineExposure(route, shadow, p.open);
        numerator += e.shadedLength * t.weight;
        denominator += e.eligibleLength * t.weight;
      }
      ground += multiArea(shadeBoolean('intersection', shadow, p.open)) * t.weight;
      duration += t.weight;
      onProgress(index * times.length + times.indexOf(t) + 1, times.length * 2);
    }
    outputs.push(denominator ? numerator / denominator : null);
    groundOutputs.push(duration && p.openArea ? ground / (duration * p.openArea) : null);
  }
  const envelope = (values, base) => {
    const a = [...values, base].filter(Number.isFinite);
    return {
      lower: a.length ? Math.min(...a) : null,
      upper: a.length ? Math.max(...a) : null,
      epsilonPercentagePoints:
        a.length && Number.isFinite(base)
          ? Math.max(...a.map((v) => Math.abs(v - base))) * 100
          : null,
    };
  };
  return {
    kind: 'input setting sensitivity envelope, not confidence interval',
    ...envelope(outputs, baseline.meanFraction),
    ground: envelope(groundOutputs, baseline.areaMean),
    rules: {
      providerLowFactor: Number(rules.providerLowFactor ?? 0.8),
      providerHighFactor: Number(rules.providerHighFactor ?? 1.2),
      storeyLow: low,
      storeyHigh: high,
      missingLow: 0,
      missingHigh,
    },
    note: 'Unknown occluders bracketed between excluded and stated upper height. Bounds include baseline; epsilon is a symmetric maximum scenario departure, not a statistical confidence interval. Same mapped ground and pedestrian denominators; source geometry and sampled times remain conditional.',
  };
}
