import { project } from './geometry.js';
import { clipSegment } from './boundary.js';
import { walkable } from './network.js';

export const axisAngle = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI) % 180 + 180) % 180;
export const direction = (angle) => ['N–S', 'NE–SW', 'E–W', 'NW–SE'][Math.floor(((angle + 22.5) % 180) / 45)];
const STREET_CLASSES = new Set(['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link',
  'trunk', 'trunk_link', 'residential', 'living_street', 'pedestrian', 'unclassified']);
const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const key = (p) => p.map(x => x.toFixed(2)).join(',');
export function meanAxis(pieces) {
  let x = 0, y = 0, total = 0;
  for (const p of pieces) {
    const a = axisAngle(p.a, p.b) * Math.PI / 90;
    x += Math.cos(a) * p.length; y += Math.sin(a) * p.length; total += p.length;
  }
  const concentration = total ? Math.hypot(x, y) / total : 0;
  return { angle: concentration < 1e-8 ? null : ((Math.atan2(y, x) * 90 / Math.PI) + 180) % 180, concentration };
}

// Split at junctions and gaps: a repeated name must never bridge disconnected geometry.
export function streetCatalogue(data, study, boundary) {
  const ring = boundary.map(p => project(p, study.center)), groups = new Map();
  for (const f of data.features) {
    const p = f.properties || {}, g = f.geometry;
    // Major streets are often tagged foot=no on the carriageway while people walk on its sidewalk;
    // the street axis is still the observation, so keep any street class that has a sidewalk.
    const sidewalk = [p.sidewalk, p['sidewalk:both'], p['sidewalk:left'], p['sidewalk:right']]
      .some(v => ['both', 'left', 'right', 'yes', 'separate'].includes(v));
    const usable = (walkable(p) && !(['trunk', 'trunk_link'].includes(p.highway) && !['yes', 'designated'].includes(p.foot) && !sidewalk)) ||
      (STREET_CLASSES.has(p.highway) && sidewalk && p.access !== 'private');
    if (p.kind !== 'road' || g?.type !== 'LineString' || !usable) continue;
    const name = p['name:en'] || p.name || `Unnamed ${String(p.highway || 'street').replaceAll('_', ' ')} (way ${String(f.id).match(/\d{3,}/)?.[0] || f.id})`;
    const group = p.name || p['name:en'] ? name : String(f.id);
    if (!groups.has(group)) groups.set(group, { name, highway: p.highway, named: !!(p.name || p['name:en']), edges: [] });
    const points = g.coordinates.map(c => project(c, study.center));
    for (let i = 1; i < points.length; i++) for (const cut of clipSegment(points[i - 1], points[i], ring)) {
      const metres = length(cut.a, cut.b);
      if (metres > 0.01) groups.get(group).edges.push({ a: cut.a, b: cut.b, length: metres, sourceId: String(f.id),
        wayBearing: Math.atan2(cut.b[0] - cut.a[0], cut.b[1] - cut.a[1]) * 180 / Math.PI });
    }
  }
  const streets = [];
  for (const [group, item] of groups) {
    const adjacency = new Map(), edges = [], unique = new Set();
    for (const e of item.edges) {
      const id = [key(e.a), key(e.b)].sort().join('|');
      if (unique.has(id)) continue;
      unique.add(id); const index = edges.length; edges.push(e);
      for (const p of [e.a, e.b]) { const k = key(p); if (!adjacency.has(k)) adjacency.set(k, []); adjacency.get(k).push(index); }
    }
    const visited = new Set();
    function trace(index, start) {
      const pieces = []; let node = start;
      while (index !== undefined && !visited.has(index)) {
        visited.add(index); const edge = edges[index];
        const forward = key(edge.a) === node;
        const e = forward ? edge : { ...edge, a: edge.b, b: edge.a }; pieces.push(e);
        node = key(e.b); const next = adjacency.get(node);
        index = next.length === 2 ? next.find(i => !visited.has(i)) : undefined;
      }
      const metres = pieces.reduce((s, e) => s + e.length, 0);
      if (metres < 50 - 1e-6) return;
      const { angle } = meanAxis(pieces);
      streets.push({ id: `${group}:${key(pieces[0].a)}:${key(pieces.at(-1).b)}`, name: item.name,
        highway: item.highway, named: item.named, pieces, length: metres, angle });
    }
    for (const [node, list] of adjacency) if (list.length !== 2) for (const i of list) if (!visited.has(i)) trace(i, node);
    for (let i = 0; i < edges.length; i++) if (!visited.has(i)) trace(i, key(edges[i].a));
  }
  const rank = { primary: 5, secondary: 5, tertiary: 4, residential: 3, pedestrian: 3, living_street: 3, unclassified: 2 };
  // "Important streets" means the street network, not footways, corridors, service lanes or paths.
  // Those are only offered when the site has fewer than three real streets.
  const main = streets.filter(s => STREET_CLASSES.has(s.highway));
  return (main.length >= 3 ? main : streets).sort((a, b) => ((b.named ? 3 : 1) * (rank[b.highway] || 1) * Math.sqrt(b.length)) -
    ((a.named ? 3 : 1) * (rank[a.highway] || 1) * Math.sqrt(a.length)) || a.id.localeCompare(b.id));
}
// Three important streets, preferring different direction groups (N–S, NE–SW, E–W, NW–SE)
// among the most important candidates, then filling any gap by importance.
export function defaultStreets(streets) {
  const pool = [], names = new Set();
  for (const s of streets) if (!names.has(s.name)) { names.add(s.name); pool.push(s); }
  const selected = [], groups = new Set();
  // Direction variety only among important candidates (named, long enough for several segments),
  // so a tiny side street never displaces a main street just for being in another direction.
  for (const s of pool.filter(s => s.named && s.length >= 100).slice(0, 12)) {
    const group = Number.isFinite(s.angle) ? direction(s.angle) : 'Mixed';
    if (!groups.has(group)) { groups.add(group); selected.push(s); }
    if (selected.length === 3) break;
  }
  for (const s of pool) { if (selected.length === 3) break; if (!selected.includes(s)) selected.push(s); }
  return selected.map(s => s.id);
}
// Heights of the buildings that front a street: any footprint vertex within `reach` metres of the
// street axis. Buildings and streets must share the projection (metres from the study centre).
function pointToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function frontageHeights(street, buildings, reach = 40) {
  const xs = street.pieces.flatMap(p => [p.a[0], p.b[0]]), ys = street.pieces.flatMap(p => [p.a[1], p.b[1]]);
  const box = [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach];
  const heights = [];
  for (const b of buildings) {
    if (b.shadeKind !== 'building' || !(b.height > 0) || !b.bounds) continue;
    if (b.bounds[2] < box[0] || b.bounds[0] > box[2] || b.bounds[3] < box[1] || b.bounds[1] > box[3]) continue;
    if (b.rings[0].some(v => street.pieces.some(p => pointToSegment(v, p.a, p.b) <= reach))) heights.push(b.height);
  }
  heights.sort((a, c) => a - c);
  return { count: heights.length, median: heights.length ? quantile(heights, .5) : null };
}
// Three streets lined with mid- to high-rise buildings (median frontage height ≥ minHeight), long
// enough for a full 30-segment sample, preferring different direction groups like defaultStreets.
// Evidence first: buildings with a mapped height or storey count ("measured"); OSM height gaps are
// filled with one site-wide estimate, so estimate-only streets are used only when too few qualify.
const MEASURED = new Set(['tagged', 'levels']);
export function tallStreets(streets, buildings, { minHeight = 15, minLength = SEGMENT_METRES * MAX_SEGMENTS, minMeasured = 5, minBuildings = 15, count = 3 } = {}) {
  const pool = [], names = new Set();
  for (const s of streets) if (s.named && !names.has(s.name)) { names.add(s.name); pool.push(s); }
  const measuredBuildings = buildings.filter(b => MEASURED.has(b.method));
  const measured = [], estimated = [];
  for (const length of [minLength, minLength / 2]) {
    for (const s of pool) {
      if (s.length < length || [...measured, ...estimated].some(q => q.street === s)) continue;
      const m = frontageHeights(s, measuredBuildings);
      if (m.count >= minMeasured && m.median >= minHeight) { measured.push({ street: s, ...m, evidence: 'measured' }); continue; }
      const f = frontageHeights(s, buildings);
      if (f.count >= minBuildings && f.median >= minHeight) estimated.push({ street: s, ...f, evidence: 'estimated' });
    }
    if (measured.length >= 3) break;
  }
  const qualified = [...measured, ...estimated];
  const selected = [], groups = new Set();
  for (const q of qualified) {
    const group = Number.isFinite(q.street.angle) ? direction(q.street.angle) : 'Mixed';
    if (!groups.has(group)) { groups.add(group); selected.push(q); }
    if (selected.length === count) break;
  }
  for (const q of qualified) { if (selected.length === count) break; if (!selected.includes(q)) selected.push(q); }
  return selected.map(q => ({ id: q.street.id, name: q.street.name, length: q.street.length, frontageMedian: q.median, frontageCount: q.count, evidence: q.evidence }));
}
// Dense sampling (20 m pieces, capped at 30 per street) so each street's box plot rests on enough
// observations for quartiles and 1.5 × IQR outliers to mean something.
export const SEGMENT_METRES = 20, MAX_SEGMENTS = 30;
export function sampleStreet(street, streetIndex, options = {}) {
  const stepMetres = Number.isFinite(options?.stepMetres) ? options.stepMetres : SEGMENT_METRES;
  const maxSegments = Number.isFinite(options?.maxSegments) ? options.maxSegments : MAX_SEGMENTS;
  const count = Math.min(maxSegments, Math.floor((street.length + 1e-6) / stepMetres)), result = [];
  if (!count) return result;
  const step = street.length / count;
  for (let i = 0; i < count; i++) {
    const lo = i * step, hi = (i + 1) * step, pieces = []; let offset = 0;
    for (const p of street.pieces) {
      const start = Math.max(lo, offset), end = Math.min(hi, offset + p.length);
      if (end > start + 1e-8) {
        const at = (d) => p.a.map((v, j) => v + (p.b[j] - v) * (d - offset) / p.length);
        pieces.push({ a: at(start), b: at(end), length: end - start, sourceId: p.sourceId,
          ...(Number.isFinite(p.wayBearing) ? { wayBearing: p.wayBearing } : {}) });
      }
      offset += p.length;
    }
    const { angle, concentration } = meanAxis(pieces);
    result.push({ id: `${street.id}/${i + 1}`, streetId: street.id, street: street.name, streetIndex,
      segment: i + 1, from: lo, to: hi, length: hi - lo, pieces, angle, concentration,
      direction: angle === null ? 'Mixed' : direction(angle), sourceIds: [...new Set(pieces.map(p => p.sourceId))] });
  }
  return result;
}
const quantile = (a, q) => { const i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo); };
export function orientationSummary(rows, referenceCut = null) {
  const valid = rows.filter(r => Number.isFinite(r.angle) && Number.isFinite(r.shade) && r.eligibleLength > 0);
  if (!valid.length) return null;
  const sorted = valid.map(r => r.angle).sort((a, b) => a - b);
  let cut = referenceCut ?? sorted[0], largest = -1;
  if (referenceCut === null) for (let i = 0; i < sorted.length; i++) {
    const next = i === sorted.length - 1 ? sorted[0] + 180 : sorted[i + 1];
    if (next - sorted[i] > largest) { largest = next - sorted[i]; cut = next % 180; }
  }
  const unwrap = (a) => a < cut - 1e-8 ? a + 180 : a;
  const values = sorted.map(unwrap).sort((a, b) => a - b);
  const q1 = quantile(values, .25), q3 = quantile(values, .75), median = quantile(values, .5), iqr = q3 - q1;
  const central = valid.filter(r => unwrap(r.angle) >= q1 - 1e-8 && unwrap(r.angle) <= q3 + 1e-8);
  const total = central.reduce((s, r) => s + r.eligibleLength, 0);
  const inliers = values.filter(a => a >= q1 - 1.5 * iqr && a <= q3 + 1.5 * iqr);
  return { cut, q1, q3, median, low: inliers[0], high: inliers.at(-1), min: values[0], max: values.at(-1),
    n: valid.length, centralCount: central.length, shade: total ? central.reduce((s, r) => s + r.shade * r.eligibleLength, 0) / total : null,
    // The middle-50% range only crosses north when its two ends sit on different sides of 180°.
    wraps: Math.floor(q1 / 180) !== Math.floor(q3 / 180) && q3 % 180 > 1e-8, unwrapped: values.at(-1) >= 180,
    limited: valid.length < 8 || values.at(-1) - values[0] > 90 };
}
