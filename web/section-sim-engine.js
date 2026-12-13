import { assignHeights } from './heights.js';
import { sectionShadowLayers, sectionBackgroundBuildings } from './section-shadow-volume.js';
import { streetDimensions } from './street-dimensions.js';
import { flowRegime } from './academic-protocol.js';
import { solarTimestamp, civilLabel } from './solar-time.js';
import {
  streetSurveyRoutes,
  stationOnStreet,
  surveyStationTriplets,
  nearestStreetStation,
} from './street-survey.js';
import { project, unproject, orientation, parseMetres, median } from './geometry.js';
import { contains, clipSegment, restrictClipped } from './boundary.js';
import { createSectionProfile } from './section-profile.js';
import { sourceBuildings } from './shade-engine.js';
import { sun } from './solar.js';
import { sectionWindFrame } from './section-sim-wind.js';
import { walkable } from './network.js';
import { streetReview } from './section-streetscape.js';

const finite = Number.isFinite,
  featuresOf = (c) => c.features || c.data?.features || [],
  pc = () => globalThis.polygonClipping;
const zones = {
  dubai: 'Asia/Dubai',
  doha: 'Asia/Qatar',
  riyadh: 'Asia/Riyadh',
  muscat: 'Asia/Muscat',
  manama: 'Asia/Bahrain',
  london: 'Europe/London',
  nyc: 'America/New_York',
};
function preparedFeatures(context) {
  const exploded = featuresOf(context).flatMap((f, i) => {
    const id = f.id ?? 'section-geometry-' + i;
    if (f.geometry?.type === 'MultiPolygon')
      return f.geometry.coordinates.map((coordinates, j) => ({
        ...f,
        id: id + '/polygon-' + j,
        geometry: { type: 'Polygon', coordinates },
      }));
    if (f.geometry?.type === 'MultiLineString')
      return f.geometry.coordinates.map((coordinates, j) => ({
        ...f,
        id: id + '/line-' + j,
        properties: { ...f.properties, parentId: f.properties?.parentId ?? id },
        geometry: { type: 'LineString', coordinates },
      }));
    return [{ ...f, id }];
  });
  const result = exploded.map((f) => {
    const p = f.properties || {},
      tag = parseMetres(p.height),
      levels = Number(p['building:levels']),
      height =
        finite(p.displayHeight) && !p.heightProxy
          ? p.displayHeight
          : (tag ?? (levels > 0 && levels <= 250 ? levels * 4 : null));
    return {
      ...f,
      properties: {
        ...p,
        ...(p.kind === 'building' && height > 0 && !p.heightProxy
          ? {
              displayHeight: height,
              displayBase: Math.max(0, parseMetres(p.min_height) ?? p.displayBase ?? 0),
              heightProxy: false,
            }
          : {}),
      },
    };
  });
  assignHeights(result, { useDefaults: true, ...(context.heightAssumptions || {}) });
  return result;
}

export function streetSolarHours(study, date) {
  const zone = zones[study.id];
  if (!zone) throw Error('Choose one of the five study cities.');
  const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
    base = Date.parse(date + 'T00:00:00Z'),
    rows = [];
  for (let i = -12; i <= 36; i++) {
    const timestamp = base + i * 3600000,
      p = Object.fromEntries(
        format.formatToParts(new Date(timestamp)).map((p) => [p.type, p.value]),
      ),
      day = p.year + '-' + p.month + '-' + p.day;
    if (day === date)
      rows.push({
        date,
        hour: Number(p.hour),
        time: date + 'T' + p.hour + ':' + p.minute,
        timestamp,
        speed: null,
        direction: null,
        weatherMissing: true,
      });
  }
  return rows;
}
function bounds(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const overlap = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const coords = (g) =>
  g.type === 'Point'
    ? [g.coordinates]
    : g.type === 'LineString'
      ? g.coordinates
      : g.type === 'Polygon'
        ? g.coordinates.flat()
        : g.type === 'MultiLineString'
          ? g.coordinates.flat()
          : g.type === 'MultiPolygon'
            ? g.coordinates.flat(2)
            : [];
const roadTypes = new Set([
  'residential',
  'living_street',
  'pedestrian',
  'footway',
  'path',
  'steps',
  'service',
  'unclassified',
  'tertiary',
  'tertiary_link',
  'secondary',
  'secondary_link',
  'primary',
  'primary_link',
  'trunk',
  'trunk_link',
  'motorway',
  'motorway_link',
  'cycleway',
]);
export function pedestrianPathEvidence(section, features = []) {
  const p = section.streetTags || {};
  if (!walkable(p) || ['trunk', 'trunk_link'].includes(p.highway)) return null;
  if (['footway', 'pedestrian', 'steps', 'path'].includes(p.highway))
    return 'Mapped ' + p.highway + ' pedestrian geometry';
  if (
    ['both', 'left', 'right', 'yes', 'separate'].includes(p.sidewalk) ||
    ['yes', 'separate'].includes(p['sidewalk:left']) ||
    ['yes', 'separate'].includes(p['sidewalk:right']) ||
    ['yes', 'separate'].includes(p['sidewalk:both'])
  )
    return 'Explicit mapped sidewalk tag';
  const review = streetReview(section);
  if (review?.observations.some((v) => /footpath|paved.*frontage/.test(v)))
    return 'Street View reviewed pedestrian frontage';
  if (!section.center || !section.tangent) return null;
  for (const f of features) {
    const t = f.properties || {};
    if (
      f.geometry?.type !== 'LineString' ||
      !['footway', 'pedestrian', 'path'].includes(t.highway) ||
      !walkable(t)
    )
      continue;
    const points = f.geometry.coordinates.map((p) => project(p, section.center));
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy);
      if (length < 2) continue;
      const u = -(a[0] * dx + a[1] * dy) / (length * length);
      if (u < 0 || u > 1) continue;
      if (
        Math.hypot(a[0] + u * dx, a[1] + u * dy) <= 15 &&
        Math.abs((dx * section.tangent[0] + dy * section.tangent[1]) / length) > 0.85
      )
        return 'Mapped parallel pedestrian path within 15 m';
    }
  }
  return null;
}
function mergeIntervals(values) {
  const sorted = values.filter((p) => p.hi - p.lo > 1e-7).sort((a, b) => a.lo - b.lo),
    out = [];
  for (const p of sorted) {
    const last = out.at(-1);
    if (last && p.lo <= last.hi + 1e-6) last.hi = Math.max(last.hi, p.hi);
    else out.push({ ...p });
  }
  return out;
}
function subtractIntervals(base, cuts) {
  let out = base.map((p) => ({ ...p }));
  for (const c of cuts)
    out = out.flatMap((p) =>
      c.hi <= p.lo || c.lo >= p.hi
        ? [p]
        : [
            { lo: p.lo, hi: Math.min(p.hi, c.lo) },
            { lo: Math.max(p.lo, c.hi), hi: p.hi },
          ].filter((x) => x.hi - x.lo > 1e-7),
    );
  return out;
}
function linePolygon(a, b, rings) {
  let out = clipSegment(a, b, rings[0]).map((p) => ({ lo: p.lo, hi: p.hi }));
  for (const hole of rings.slice(1)) out = subtractIntervals(out, clipSegment(a, b, hole));
  return out;
}
const sizeOf = (values) => values.reduce((s, p) => s + p.hi - p.lo, 0);

function candidateFor(road, index, context, indexed, focus = null) {
  const origin = context.study.center,
    { a, b, id, name, typology, properties } = road,
    tangent = [b[0] - a[0], b[1] - a[1]],
    length = Math.hypot(...tangent);
  tangent[0] /= length;
  tangent[1] /= length;
  const axis = [-tangent[1], tangent[0]],
    mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    site = context.boundary.map((p) => project(p, origin)),
    lo = focus?.lo ?? -125,
    hi = focus?.hi ?? 125,
    centerT = -lo / (hi - lo),
    rawA = [mid[0] + axis[0] * lo, mid[1] + axis[1] * lo],
    rawB = [mid[0] + axis[0] * hi, mid[1] + axis[1] * hi],
    pieces = clipSegment(rawA, rawB, site),
    piece = pieces.find((p) => p.lo <= centerT && p.hi >= centerT);
  if (!piece) return null;
  const start = unproject(piece.a, origin),
    end = unproject(piece.b, origin),
    sectionLength = Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]);
  if (sectionLength < 12) return null;
  const centerDistance = Math.hypot(mid[0] - piece.a[0], mid[1] - piece.a[1]),
    lineBounds = bounds([piece.a, piece.b]),
    near = indexed
      .filter((i) =>
        overlap(i.bounds, [
          lineBounds[0] - 2,
          lineBounds[1] - 2,
          lineBounds[2] + 2,
          lineBounds[3] + 2,
        ]),
      )
      .map((i) => i.f),
    raw = createSectionProfile({
      features: near,
      origin,
      start,
      end,
      boundary: context.boundary,
      sampleCount: 2,
    }),
    byId = new Map(near.map((f) => [f.id, f]));
  const profile = {
    ...raw,
    coordinateUnit: 'm',
    buildings: raw.buildings.map((b) => ({
      ...b,
      lo: b.lo * raw.length,
      hi: b.hi * raw.length,
      levels: Number(byId.get(b.id)?.properties['building:levels']) || null,
      architectureTags: Object.fromEntries(
        ['building', 'building:material', 'building:colour', 'roof:shape', 'material']
          .map((k) => [k, byId.get(b.id)?.properties[k]])
          .filter(([, v]) => v !== undefined),
      ),
    })),
    surfaces: raw.surfaces.map((s) => ({ ...s, lo: s.lo * raw.length, hi: s.hi * raw.length })),
    roads: raw.roads.map((r) => ({ ...r, distance: r.t * raw.length })),
    groundDatum: 'Relative flat ground; no terrain or road-crown inference',
  };
  const tagged =
      parseMetres(properties.width) ??
      (finite(properties.metrics?.width?.value) ? properties.metrics.width.value : null),
    occupied = mergeIntervals(
      near
        .filter(
          (f) =>
            f.properties?.kind === 'building' &&
            f.geometry?.type === 'Polygon' &&
            !(parseMetres(f.properties.min_height) > 0 || f.properties.displayBase > 0),
        )
        .flatMap((f) =>
          linePolygon(
            piece.a,
            piece.b,
            f.geometry.coordinates.map((r) => r.map((p) => project(p, origin))),
          ),
        )
        .map((p) => ({ lo: p.lo * raw.length, hi: p.hi * raw.length })),
    ),
    left = occupied.filter((b) => b.hi <= centerDistance + 0.01).sort((a, b) => b.hi - a.hi)[0],
    right = occupied.filter((b) => b.lo >= centerDistance - 0.01).sort((a, b) => a.lo - b.lo)[0],
    gap = left && right ? right.lo - left.hi : null,
    leftBuilding = left && profile.buildings.find((b) => Math.abs(b.hi - left.hi) < 0.01),
    rightBuilding = right && profile.buildings.find((b) => Math.abs(b.lo - right.lo) < 0.01),
    height =
      leftBuilding && rightBuilding ? median([leftBuilding.height, rightBuilding.height]) : null;
  if (!focus) {
    const fallback = Math.min(90, Math.max(35, (tagged || 30) / 2 + 25)),
      lo = left
        ? Math.max(-125, left.hi - centerDistance - Math.min(25, left.hi - left.lo) - 8)
        : -fallback,
      hi = right
        ? Math.min(125, right.lo - centerDistance + Math.min(25, right.hi - right.lo) + 8)
        : fallback;
    if (hi - lo < 249 && hi - lo >= 12)
      return candidateFor(road, index, context, indexed, { lo, hi });
  }
  const openIntervals = subtractIntervals([{ lo: 0, hi: raw.length }], occupied),
    streetInterval =
      gap > 0
        ? { lo: left.hi, hi: right.lo }
        : tagged > 0
          ? {
              lo: Math.max(0, centerDistance - tagged / 2),
              hi: Math.min(raw.length, centerDistance + tagged / 2),
            }
          : null;

  const window = [
      [-125, -60],
      [125, -60],
      [125, 60],
      [-125, 60],
      [-125, -60],
    ].map(([x, y]) => [
      mid[0] + axis[0] * x + tangent[0] * y,
      mid[1] + axis[1] * x + tangent[1] * y,
    ]),
    clipped = pc().intersection([window], [site]),
    localPoly = clipped.find((poly) => contains(mid, poly[0])) || clipped[0];
  if (!localPoly) return null;
  const localBoundary = localPoly[0].map((p) => unproject(p, origin)),
    windowBounds = bounds(localPoly[0]),
    localSource = indexed.filter((i) => overlap(i.bounds, windowBounds)).map((i) => i.f),
    localFeatures = restrictClipped(
      { type: 'FeatureCollection', features: localSource },
      localBoundary,
      origin,
    ).features,
    missingHeights = near.filter(
      (f) =>
        f.properties?.kind === 'building' &&
        f.geometry?.type === 'Polygon' &&
        !profile.buildings.some((b) => b.id === f.id),
    ).length;
  const bearing = orientation(unproject(a, origin), unproject(b, origin)),
    orientationLabel =
      bearing < 22.5 || bearing >= 157.5
        ? 'N–S'
        : bearing < 67.5
          ? 'NE–SW'
          : bearing < 112.5
            ? 'E–W'
            : 'NW–SE';
  return {
    id: 'street:' + id + ':' + index,
    orientationLabel,
    roadId: id,
    streetTags: properties,
    name: properties['name:en'] || name,
    city: context.study.name,
    typology,
    center: unproject(mid, origin),
    start,
    end,
    axis,
    tangent,
    roadBearing: orientation(unproject(a, origin), unproject(b, origin)),
    orientation: orientation(unproject(a, origin), unproject(b, origin)),
    profile,
    width: gap > 0 ? gap : tagged,
    widthMethod:
      gap > 0
        ? 'Mapped footprint façade-to-façade gap'
        : tagged > 0
          ? 'Tagged road width; façade gap unavailable'
          : 'Width unavailable',
    taggedWidth: tagged,
    height,
    hw: gap > 0 && height > 0 ? height / gap : null,
    centerDistance,
    streetInterval,
    openIntervals,
    occupiedIntervals: occupied,
    missingHeights,
    localFeatures,
    nearbyFeatures: localFeatures,
    boundary: localBoundary,
    window: localPoly[0],
    windowBounds,
    localStart: piece.a,
    localEnd: piece.b,
  };
}

export function selectStreetSections(
  context,
  { count = 3, spacing = 30, streetId = null, startChainage = null } = {},
) {
  if (!context?.study?.center || context.boundary?.length < 4) return [];
  count = Math.max(1, Math.min(3, Math.round(count)));
  const span = (count - 1) * (spacing === 50 ? 50 : 30);
  const interval = spacing === 50 ? 50 : 30,
    origin = context.study.center,
    features = preparedFeatures(context),
    indexed = features
      .filter((f) => f.geometry)
      .map((f) => ({ f, bounds: bounds(coords(f.geometry).map((p) => project(p, origin))) })),
    routes = streetSurveyRoutes(features, origin, context.boundary, interval, count),
    choices = streetId
      ? routes.filter((r) => r.id === streetId)
      : routes
          .slice()
          .sort(
            (a, b) =>
              Number(['footway', 'path', 'steps', 'pedestrian'].includes(a.properties.highway)) -
                Number(['footway', 'path', 'steps', 'pedestrian'].includes(b.properties.highway)) ||
              Number(a.name.startsWith('Mapped')) - Number(b.name.startsWith('Mapped')) ||
              b.length - a.length,
          )
          .slice(0, 64);
  let best = [],
    bestScore = -Infinity;
  for (const route of choices) {
    const nearBuildings = indexed
        .filter((i) => i.f.properties?.kind === 'building' && i.f.properties.displayHeight > 0)
        .map((i) =>
          nearestStreetStation(route, [
            (i.bounds[0] + i.bounds[2]) / 2,
            (i.bounds[1] + i.bounds[3]) / 2,
          ]),
        )
        .filter((p) => p && p.distance < 90)
        .sort((a, b) => a.distance - b.distance),
      starts = [
        (route.length - span) / 2,
        ...nearBuildings
          .slice(0, 12)
          .map((p) => Math.max(1, Math.min(route.length - span - 1, p.chainage - span / 2))),
      ],
      unique = [...new Map(starts.map((v) => [Math.round(v / 5), v])).values()],
      triplets =
        Number.isFinite(startChainage) && startChainage >= 0 && startChainage + span <= route.length
          ? [
              Array.from({ length: count }, (_, i) =>
                stationOnStreet(route, startChainage + i * interval, origin),
              ),
            ]
          : startChainage !== null
            ? []
            : unique.map((start) =>
                Array.from({ length: count }, (_, i) =>
                  stationOnStreet(route, start + i * interval, origin),
                ),
              );
    for (const points of triplets) {
      const cuts = points.map((station, i) => {
        const p = station.point,
          t = station.tangent,
          record = {
            a: [p[0] - t[0], p[1] - t[1]],
            b: [p[0] + t[0], p[1] + t[1]],
            id: route.ids[0],
            name: route.name,
            typology: route.properties.highway,
            properties: route.properties,
          };
        const c = candidateFor(record, i, context, indexed);
        if (!c) return null;
        const evidence = pedestrianPathEvidence(c, features);
        return evidence
          ? {
              ...c,
              id: route.id + ':cut-' + i,
              surveyId: route.id,
              surveyLength: route.length,
              surveyPath: route.points.map((p) => unproject(p, origin)),
              surveyRoadIds: route.ids,
              chainage: station.chainage,
              relativeChainage: i * interval,
              spacing: interval,
              cutNumber: i + 1,
              pedestrianEvidence: evidence,
            }
          : null;
      });
      if (cuts.some((c) => !c || !c.profile.buildings.some((b) => b.height > 0))) continue;
      const supported = cuts.map((c) => c.profile.buildings.filter((b) => b.height > 0).length),
        score =
          Math.min(...supported) * 100 +
          cuts.filter((c) => c.hw > 0).length * 50 +
          supported.reduce((a, b) => a + b, 0) +
          (route.name.startsWith('Mapped') ? 0 : 100) +
          (['footway', 'path', 'steps', 'pedestrian'].includes(route.properties.highway) ? 0 : 200);
      if (score > bestScore) {
        bestScore = score;
        best = cuts;
      }
    }
  }
  return best.slice(0, Math.min(3, count));
}

function solarInstant(timestamp, study) {
  const d = new Date(timestamp),
    date = d.toISOString().slice(0, 10),
    hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  return {
    ...sun(date, hour, { ...study, tz: 0 }),
    timestamp,
    method:
      'NOAA solar position at the actual UTC weather instant; local date/hour is a display label',
  };
}
function shadowPieces(buildings, solar, window) {
  if (solar.altitude <= 0) return [];
  const out = [],
    tan = Math.tan((solar.altitude * Math.PI) / 180);
  for (const b of buildings) {
    if (!(b.height > 0)) continue;
    const reach = b.height / tan,
      baseReach = (b.baseHeight || 0) / tan,
      dx = -solar.vector[0] * reach,
      dy = -solar.vector[1] * reach,
      bx = -solar.vector[0] * baseReach,
      by = -solar.vector[1] * baseReach,
      box = [
        b.bounds[0] + Math.min(bx, dx),
        b.bounds[1] + Math.min(by, dy),
        b.bounds[2] + Math.max(bx, dx),
        b.bounds[3] + Math.max(by, dy),
      ];
    if (!overlap(box, window)) continue;
    out.push(b.rings.map((r) => r.map((p) => [p[0] + bx, p[1] + by])));
    out.push(b.rings.map((r) => r.map((p) => [p[0] + dx, p[1] + dy])));
    for (const ring of b.rings)
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1],
          c = ring[i];
        if (Math.abs((c[0] - a[0]) * (dy - by) - (c[1] - a[1]) * (dx - bx)) < 1e-8) continue;
        const quad = [
          [
            [a[0] + bx, a[1] + by],
            [c[0] + bx, c[1] + by],
            [c[0] + dx, c[1] + dy],
            [a[0] + dx, a[1] + dy],
            [a[0] + bx, a[1] + by],
          ],
        ];
        if (overlap(bounds(quad[0]), window)) out.push(quad);
      }
  }
  return out;
}

// Sample actual vertical facade points against the loaded 3D building prisms.
// This is geometric building shade, independent of illustrative facade openings.
export function facadeShadowBands(section, solar, buildings) {
  if (!(solar.altitude > 0)) return [];
  const tan = Math.tan((solar.altitude * Math.PI) / 180),
    axis = section.axis,
    origin = section.localStart,
    out = [];
  for (const facade of section.profile.buildings) {
    if (!(facade.height > 0)) continue;
    const x = facade.hi <= section.centerDistance + 0.01 ? facade.hi : facade.lo,
      normal = x < section.centerDistance ? 1 : -1,
      p = [origin[0] + axis[0] * (x + normal * 0.025), origin[1] + axis[1] * (x + normal * 0.025)],
      base = Math.max(0, facade.baseHeight || 0),
      step = Math.max(0.25, (facade.height - base) / 60),
      bands = [];
    for (let z = base; z < facade.height; z += step) {
      const upper = Math.min(facade.height, z + step),
        height = (z + upper) / 2;
      let blocked = false;
      for (const b of buildings) {
        if (b.height <= height) continue;
        const reach = (b.height - height) / tan,
          end = [p[0] + solar.vector[0] * reach, p[1] + solar.vector[1] * reach];
        if (!overlap(bounds([p, end]), b.bounds)) continue;
        for (const hit of linePolygon(p, end, b.rings)) {
          const enter = Math.max(0, hit.lo * reach, (b.baseHeight - height) / tan),
            exit = Math.min(hit.hi * reach, (b.height - height) / tan);
          if (exit - enter > 1e-5) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (blocked) {
        const last = bands.at(-1);
        if (last && Math.abs(last.hi - z) < 1e-7) last.hi = upper;
        else bands.push({ lo: z, hi: upper });
      }
    }
    out.push({ id: facade.id, x, normal, bands, sampleStep: step });
  }
  return out;
}

export function computeStreetStudy(context, options = {}, weather = {}) {
  const date = options.date || weather.date || context.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw Error('Choose a study day.');
  let rows = (weather.rows || [])
    .filter((r) => r.date === date && finite(r.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  const weatherUnavailable = !rows.some(
    (r) => finite(r.speed) && (r.speed === 0 || finite(r.direction)),
  );
  const byTimestamp = new Map(rows.map((r) => [r.timestamp, r])),
    allHours = streetSolarHours(context.study, date);
  rows = allHours.map((r) => ({ ...r, ...byTimestamp.get(r.timestamp) }));
  const availableHours = rows.filter(
    (r) => finite(r.speed) && (r.speed === 0 || finite(r.direction)),
  ).length;
  let sections = options.sections;
  if (!sections?.length)
    sections = selectStreetSections(context, {
      count: options.count || 3,
      spacing: options.spacing,
      streetId: options.streetId,
      startChainage: options.startChainage,
    });
  else if (sections.some((s) => typeof s === 'string')) {
    const pool = selectStreetSections(context, { count: 48 });
    sections = sections
      .map((s) => (typeof s === 'string' ? pool.find((c) => c.id === s || c.roadId === s) : s))
      .filter(Boolean);
  }
  sections = sections.slice(0, 3);
  if (!sections.length)
    throw Error(
      'No valid pedestrian-supported section at these settings. Try fewer sections, closer spacing or another mapped street.',
    );
  if (options.timeBasis === 'LAST') {
    const observations = [...rows];
    rows = Array.from({ length: 24 }, (_, hour) => {
      const timestamp = solarTimestamp(date, hour, context.study),
        nearest = observations.reduce(
          (best, r) =>
            Math.abs(r.timestamp - timestamp) < Math.abs((best?.timestamp ?? Infinity) - timestamp)
              ? r
              : best,
          null,
        ),
        supported = nearest && Math.abs(nearest.timestamp - timestamp) <= 3600000;
      return {
        ...(supported ? nearest : {}),
        date,
        hour,
        timestamp,
        time: date + 'T' + String(hour).padStart(2, '0') + ':00',
        speed: supported ? nearest.speed : null,
        direction: supported ? nearest.direction : null,
        weatherMissing: !supported,
      };
    });
  }
  sections = sections.map((s) => ({ ...s, ...streetDimensions(s) }));
  if (options.assumeMissingWeather && weatherUnavailable)
    rows = rows.map((row) => ({
      ...row,
      speed: 3,
      direction: 0,
      weatherMissing: false,
      assumedWind: true,
    }));
  if (options.daylightOnly)
    rows = rows.filter((row) => solarInstant(row.timestamp, context.study).altitude > 0);
  const animationMinutes = options.animationMinutes === 10 ? 10 : 60;
  if (animationMinutes < 60)
    rows = rows.flatMap((row) =>
      Array.from({ length: 6 }, (_, i) => ({
        ...row,
        timestamp: row.timestamp + i * 600000,
        hour: row.hour + i / 6,
        time:
          date + 'T' + String(row.hour).padStart(2, '0') + ':' + String(i * 10).padStart(2, '0'),
        isHourly: i === 0,
        windSampleTimestamp: row.timestamp,
      })),
    );
  const duplicateHours = new Set(
    rows.filter((r, i) => rows.findIndex((x) => x.hour === r.hour) !== i).map((r) => r.hour),
  );
  const source = preparedFeatures({
      features: context.sourceFeatures || featuresOf(context),
      heightAssumptions: context.heightAssumptions,
    }),
    byId = new Map(source.map((f) => [f.id, f])),
    buildings = sourceBuildings(source, context.study.center).map((b) => ({
      ...b,
      height: byId.get(b.id)?.properties.heightProxy ? 0 : b.height,
      baseHeight: Math.max(
        0,
        parseMetres(byId.get(b.id)?.properties.min_height) ??
          byId.get(b.id)?.properties.displayBase ??
          0,
      ),
    })),
    hours = rows.map((row) => ({
      hour: row.hour,
      timestamp: row.timestamp,
      label:
        options.timeBasis === 'LAST'
          ? row.time.slice(11, 16) + ' LAST · ' + civilLabel(date, row.hour, context.study)
          : (row.time?.slice(11, 16) || String(row.hour).padStart(2, '0') + ':00') +
            (duplicateHours.has(row.hour)
              ? ' ' +
                new Intl.DateTimeFormat('en', {
                  timeZone: zones[context.study.id],
                  timeZoneName: 'shortOffset',
                })
                  .formatToParts(new Date(row.timestamp))
                  .find((p) => p.type === 'timeZoneName').value
              : ''),
      sun: solarInstant(row.timestamp, context.study),
    }));
  const output = sections.map((section) => {
    section.backgroundBuildings = sectionBackgroundBuildings(section, buildings);
    const cache = new Map(),
      hourlyFields = new Map(),
      windFor = (row) => {
        const key = row.windSampleTimestamp || row.timestamp;
        if (!hourlyFields.has(key)) hourlyFields.set(key, sectionWindFrame(section, row, cache));
        return hourlyFields.get(key);
      },
      frames = rows.map((row, index) => {
        const instant = hours[index],
          pieces = shadowPieces(buildings, instant.sun, section.windowBounds),
          shadow = mergeIntervals(
            pieces
              .flatMap((poly) => linePolygon(section.localStart, section.localEnd, poly))
              .map((p) => ({
                lo: p.lo * section.profile.length,
                hi: p.hi * section.profile.length,
              })),
          ),
          shadeIntervals = subtractIntervals(
            shadow,
            section.occupiedIntervals || section.profile.buildings,
          ),
          open = section.streetInterval
            ? subtractIntervals(
                [section.streetInterval],
                section.occupiedIntervals || section.profile.buildings,
              )
            : section.openIntervals,
          selectedShade = mergeIntervals(
            shadeIntervals.flatMap((a) =>
              open.map((b) => ({ lo: Math.max(a.lo, b.lo), hi: Math.min(a.hi, b.hi) })),
            ),
          ),
          total = sizeOf(open),
          shaded = instant.sun.altitude > 0 ? sizeOf(selectedShade) : null;
        const pedOpen = subtractIntervals(
            section.pedestrianIntervals || [],
            section.occupiedIntervals || [],
          ),
          pedShade = mergeIntervals(
            shadeIntervals.flatMap((a) =>
              pedOpen.map((b) => ({ lo: Math.max(a.lo, b.lo), hi: Math.min(a.hi, b.hi) })),
            ),
          ),
          pedTotal = sizeOf(pedOpen),
          shadowVolumes = sectionShadowLayers(section, instant.sun, buildings),
          wind = windFor(row),
          regime = flowRegime({
            hw: section.hw,
            crossSpeed: wind?.crossSpeed,
            heightLeft: section.profile.buildings
              .filter((b) => b.hi <= section.centerDistance)
              .at(-1)?.height,
            heightRight: section.profile.buildings.find((b) => b.lo >= section.centerDistance)
              ?.height,
          });
        return {
          date,
          ...instant,
          timeBasis: options.timeBasis || 'civil',
          shadowVolume: shadowVolumes.all,
          shadowVolumes,
          pedestrianShadedFraction:
            instant.sun.altitude > 0 && pedTotal ? sizeOf(pedShade) / pedTotal : null,
          pedestrianDenominator: pedTotal || null,
          regime,
          isHourly: row.isHourly !== false,
          windSampleTimestamp: row.windSampleTimestamp || row.timestamp,
          facadeShadows: facadeShadowBands(section, instant.sun, buildings),
          shadeIntervals: instant.sun.altitude > 0 ? shadeIntervals : [],
          shadeShape: {
            type: 'FeatureCollection',
            features: pieces.map((poly) => ({
              type: 'Feature',
              properties: { kind: 'projected-building-shadow' },
              geometry: {
                type: 'Polygon',
                coordinates: poly.map((r) => r.map((p) => unproject(p, context.study.center))),
              },
            })),
          },
          shadedFraction:
            shaded !== null && total > 0 ? Math.min(1, Math.max(0, shaded / total)) : null,
          shadedLength: shaded,
          studyGroundLength: total,
          shadeDenominator: section.streetInterval
            ? 'Open ground inside supported façade gap or tagged road-width interval'
            : 'Open section ground excluding supported building footprints; street width is not known',
          wind,
        };
      });
    return { ...section, frames };
  });
  return {
    presentationVersion: 2,
    timeBasis: options.timeBasis || 'civil',
    date,
    city: context.study.name,
    hours,
    sections: output,
    spacing: sections[0]?.spacing || 30,
    surveyId: sections[0]?.surveyId,
    surveyOptions: streetSurveyRoutes(
      preparedFeatures(context),
      context.study.center,
      context.boundary,
      options.spacing === 50 ? 50 : 30,
      options.count || 3,
    )
      .filter((r) => {
        const p = stationOnStreet(r, r.length / 2, context.study.center);
        return pedestrianPathEvidence(
          { streetTags: r.properties, center: p.center, tangent: p.tangent },
          preparedFeatures(context),
        );
      })
      .slice(0, 150)
      .map((r) => ({ id: r.id, name: r.name, length: r.length })),
    animationMinutes,
    availableWeatherHours: availableHours,
    weatherUnavailable,
    weatherWarning:
      options.assumeMissingWeather && weatherUnavailable
        ? 'Wind uses the north / 3 m/s default scenario.'
        : weather.error ||
          weather.warning ||
          (weatherUnavailable
            ? 'Selected-day wind is unavailable; solar geometry remains valid.'
            : availableHours < allHours.length
              ? 'Wind records cover ' +
                availableHours +
                ' of ' +
                allHours.length +
                ' local hourly instants. Unsupported hours retain shade but no invented wind.'
              : null),
    source:
      options.assumeMissingWeather && weatherUnavailable
        ? 'Specified north / 3 m/s wind scenario'
        : weather.source ||
          (weatherUnavailable
            ? 'Solar geometry; selected-day wind unavailable'
            : 'Supplied selected-day wind'),
    sourceURL: weather.sourceURL || null,
    weatherKind: weather.weatherKind || 'supplied',
    timezone: weather.timezoneName || null,
    methods: {
      selection:
        'Actual mapped road tangent; a perpendicular canyon-focused street cut, including the nearest façade pair and at most 25 m of each flanking footprint plus 8 m context; initial search at most 250 m, clipped to the selected site. Three perpendicular cuts on one continuous named/mapped street at 30 m or 50 m measured chainage spacing; explicit street selection, no synthetic links.',
      shade:
        'Full supported 3D vertical-prism footprint/wall ground projection, exactly intersected with the section line and unioned as 1D intervals. Oblique shadows from loaded buildings are included; no 2D-only sun-angle shortcut.',
      wind: 'Independent vertical x–z lattice flow screening with hourly regional wind projected onto the cross-street axis; two sign fields cached per street and scaled per hour.',
    },
    limitations: [
      'Three cuts are sampled along one connected mapped street at the selected chainage spacing. Distances follow the mapped polyline, not straight-line distances across bends. Sites without sufficient pedestrian-supported street length require a different street or spacing.',
      'Section ground is a relative flat datum. Terrain, roof shapes, porosity, vegetation drag, 3D end effects and measured thermal comfort are not modelled. No air temperature is invented.',
      'Source-derived heights and accepted default heights drive the shadow and wind model; defaults remain labelled estimates.',
      'Projected shadow pieces are viewport-culled; the drawing clips them to the local street window and selected boundary. Overlaps are unioned exactly for section length metrics.',
      'Outside unloaded source geometry can cast missing edge shadows. Hourly snapshots are time samples, not continuous-duration certification.',
      'Wind m/s values are an uncalibrated 2D screening response to 10 m regional forcing. Along-street wind is reported separately, not forced into a fake cross-section vortex.',
    ],
  };
}
