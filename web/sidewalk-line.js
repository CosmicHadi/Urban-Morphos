// Locates the walking line on each side of a mapped road axis.
// 1. Road edge: half the carriageway (width tag, else lanes x 3.5 m). On a divided street the
//    edge is the far side of the opposite carriageway, so the line never falls in the median.
// 2. A mapped footway running parallel just beyond that edge is used where one exists.
// 3. Elsewhere the line is constructed 2 m outside the road edge and kept 1 m clear of buildings.
import { project } from './geometry.js';
import { clipSegment } from './boundary.js';

export const LANE_METRES = 3.5, KERB_OFFSET = 2, FOOTWAY_REACH = 12, FACADE_CLEARANCE = 1, MAX_TURN = 20;
const DEFAULT_LANES = { trunk: 3, primary: 3, secondary: 3, tertiary: 2, residential: 2, unclassified: 2, living_street: 1, pedestrian: 1 };
const FOOT = new Set(['footway', 'pedestrian', 'path']);
const bearing = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
const axial = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
const opposed = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d) > 90; };
const number = v => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : null; };

export function halfCarriageway(p = {}) {
  const lanes = number(p.lanes) ?? DEFAULT_LANES[String(p.highway || '').replace('_link', '')] ?? 2;
  return (number(p.width) ?? lanes * LANE_METRES) / 2;
}
export function sidewalkContext(data, study) {
  const roads = [], foot = [], tags = new Map();
  for (const f of data.features) {
    const p = f.properties || {}, g = f.geometry;
    if (p.kind !== 'road' || g?.type !== 'LineString') continue;
    tags.set(String(f.id), p);
    const isFoot = FOOT.has(p.highway) && p.footway !== 'crossing';
    const isRoad = Object.hasOwn(DEFAULT_LANES, p.highway) && !FOOT.has(p.highway);
    if (!isFoot && !isRoad) continue;
    const points = g.coordinates.map(c => project(c, study.center));
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) continue;
      (isFoot ? foot : roads).push({ a, b, bearing: bearing(a, b), oneway: p.oneway === 'yes', half: halfCarriageway(p), id: String(f.id) });
    }
  }
  return { roads, foot, tags };
}
// Distance along the outward normal from `mid` to a line segment, or null.
function crossing(mid, n, e) {
  const ex = e.b[0] - e.a[0], ey = e.b[1] - e.a[1], den = n[0] * ey - n[1] * ex;
  if (Math.abs(den) < 1e-9) return null;
  const wx = e.a[0] - mid[0], wy = e.a[1] - mid[1];
  const t = (wx * ey - wy * ex) / den, v = (wx * n[1] - wy * n[0]) / den;
  return v >= 0 && v <= 1 && t > 0 ? t : null;
}
export function facadeDistance(mid, n, buildings, span = 150) {
  const end = [mid[0] + n[0] * span, mid[1] + n[1] * span];
  const x0 = Math.min(mid[0], end[0]), x1 = Math.max(mid[0], end[0]), y0 = Math.min(mid[1], end[1]), y1 = Math.max(mid[1], end[1]);
  let best = null;
  for (const b of buildings) {
    if (b.shadeKind !== 'building' || b.baseHeight > 0 || !b.bounds || b.bounds[0] > x1 || b.bounds[2] < x0 || b.bounds[1] > y1 || b.bounds[3] < y0) continue;
    for (const cut of clipSegment(mid, end, b.rings[0])) if (best === null || cut.lo * span < best) best = cut.lo * span;
  }
  return best;
}
function weightedMedian(items) {
  const sorted = [...items].sort((a, b) => a.offset - b.offset), half = sorted.reduce((s, i) => s + i.weight, 0) / 2;
  let sum = 0;
  for (const i of sorted) { sum += i.weight; if (sum >= half) return i.offset; }
  return sorted.at(-1)?.offset ?? null;
}
// sign 1 = left of the digitised street direction (side A), -1 = right (side B).
export function sidewalkOffset(pieces, context, buildings, sign) {
  const found = [], built = [], edges = [], facades = [];
  let divided = 0, total = 0;
  for (const p of pieces) {
    const length = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
    if (length < 0.5) continue;
    total += length;
    const mid = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], axis = bearing(p.a, p.b);
    const n = [-(p.b[1] - p.a[1]) / length * sign, (p.b[0] - p.a[0]) / length * sign];
    const tag = context.tags.get(String(p.sourceId)) || context.tags.get(String(p.sourceId).replace(/\/site-.*$/, '')) || {};
    const facade = facadeDistance(mid, n, buildings), limit = facade ?? Infinity;
    let edge = halfCarriageway(tag);
    if (tag.oneway === 'yes') {
      let opposite = null;
      for (const e of context.roads) {
        if (!e.oneway || e.id === String(p.sourceId) || axial(e.bearing, axis) > MAX_TURN) continue;
        const t = crossing(mid, n, e);
        if (t === null || t < 3 || t > 60 || t >= limit) continue;
        // `pieces` may be traced against the way direction, so compare with the tagged way itself.
        if (!opposed(e.bearing, p.wayBearing ?? axis)) continue;
        if (!opposite || t < opposite.t) opposite = { t, half: e.half };
      }
      if (opposite) { edge = opposite.t + opposite.half; divided += length; }
    }
    edges.push({ offset: edge, weight: length });
    if (facade !== null) facades.push({ offset: facade, weight: length });
    let walk = null;
    for (const e of context.foot) {
      if (axial(e.bearing, axis) > MAX_TURN) continue;
      const t = crossing(mid, n, e);
      if (t === null || t < edge - 1 || t > edge + FOOTWAY_REACH || t >= limit) continue;
      if (walk === null || t < walk) walk = t;
    }
    if (walk !== null) found.push({ offset: walk, weight: length });
    built.push({ offset: Math.max(1, Math.min(edge + KERB_OFFSET, limit - FACADE_CLEARANCE)), weight: length });
  }
  if (!total) return null;
  const mapped = found.reduce((s, i) => s + i.weight, 0) >= total / 2;
  return { offset: weightedMedian(mapped ? found : built), source: mapped ? 'mapped footway' : 'constructed from road edge',
    roadEdge: weightedMedian(edges), facade: facades.length ? weightedMedian(facades) : null, divided: divided >= total / 2 };
}