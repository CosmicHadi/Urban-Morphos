import { inside, project, unproject, measure, area, distance } from './geometry.js';
import './vendor/polygon-clipping.js';
export function square(center, side) {
  const h = side / 2,
    ring = [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
      [-h, -h],
    ];
  return ring.map((p) => unproject(p, center));
}
export function circle(center, radius, n = 96) {
  let ring = [];
  for (let i = 0; i < n; i++) {
    let t = (i * 2 * Math.PI) / n;
    ring.push(unproject([Math.sin(t) * radius, Math.cos(t) * radius], center));
  }
  ring.push(ring[0]);
  return ring;
}
export function bbox(ring) {
  return [
    Math.min(...ring.map((p) => p[1])),
    Math.min(...ring.map((p) => p[0])),
    Math.max(...ring.map((p) => p[1])),
    Math.max(...ring.map((p) => p[0])),
  ];
}
function cross(a, b) {
  return a[0] * b[1] - a[1] * b[0];
}
function intersection(a, b, c, d) {
  let r = [b[0] - a[0], b[1] - a[1]],
    s = [d[0] - c[0], d[1] - c[1]],
    det = cross(r, s);
  if (Math.abs(det) < 1e-14) return null;
  let u = [c[0] - a[0], c[1] - a[1]],
    t = cross(u, s) / det,
    v = cross(u, r) / det;
  return t >= 0 && t <= 1 && v >= 0 && v <= 1 ? t : null;
}
export function contains(p, ring) {
  for (let i = 1; i < ring.length; i++) {
    let a = ring[i - 1],
      b = ring[i];
    if (
      Math.abs(cross([p[0] - a[0], p[1] - a[1]], [b[0] - a[0], b[1] - a[1]])) < 1e-12 &&
      p[0] >= Math.min(a[0], b[0]) - 1e-10 &&
      p[0] <= Math.max(a[0], b[0]) + 1e-10 &&
      p[1] >= Math.min(a[1], b[1]) - 1e-10 &&
      p[1] <= Math.max(a[1], b[1]) + 1e-10
    )
      return true;
  }
  return inside(p, ring);
}
export function validRing(ring) {
  if (ring.length < 4) return false;
  for (let i = 1; i < ring.length; i++)
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 1 && j === ring.length - 1) continue;
      if (intersection(ring[i - 1], ring[i], ring[j - 1], ring[j]) !== null) return false;
    }
  return area(ring) > 1e-12;
}
export function clipSegment(a, b, ring) {
  let cuts = [0, 1];
  for (let i = 1; i < ring.length; i++) {
    let t = intersection(a, b, ring[i - 1], ring[i]);
    if (t !== null) cuts.push(t);
  }
  cuts = [...new Set(cuts.map((x) => Math.round(x * 1e12) / 1e12))].sort((x, y) => x - y);
  let out = [];
  const point = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 1; i < cuts.length; i++) {
    let lo = cuts[i - 1],
      hi = cuts[i];
    if (hi - lo > 1e-10 && contains(point((lo + hi) / 2), ring))
      out.push({ a: point(lo), b: point(hi), lo, hi });
  }
  return out;
}
export function restrict(collection, ring, origin) {
  if (!ring)
    return {
      type: 'FeatureCollection',
      features: [],
      metadata: { ...collection.metadata, boundary: null },
    };
  let features = [],
    excluded = 0;
  for (let f of collection.features) {
    let g = f.geometry,
      p = f.properties;
    if (g.type === 'Point') {
      if (contains(g.coordinates, ring)) features.push(structuredClone(f));
    } else if (g.type === 'Polygon') {
      // Preserve complete morphology units; never mix partial footprint area with full-object height.
      let r = g.coordinates[0],
        complete = r.every((c) => contains(c, ring));
      if (complete)
        for (let i = 1; i < r.length; i++) {
          let c = clipSegment(r[i - 1], r[i], ring),
            sum = c.reduce((s, x) => s + x.hi - x.lo, 0);
          if (sum < 0.999999) {
            complete = false;
            break;
          }
        }
      if (complete) features.push(measure(structuredClone(f), origin));
      else excluded++;
    } else if (g.type === 'LineString') {
      let c = g.coordinates;
      for (let i = 1; i < c.length; i++)
        for (let [j, seg] of clipSegment(c[i - 1], c[i], ring).entries()) {
          let id = `${f.id}/site-${i}-${j}`,
            node = (end, t) =>
              t === 0
                ? p.nodes?.[i - 1]
                : t === 1
                  ? p.nodes?.[i]
                  : `cut:${f.id}:${end.map((x) => x.toFixed(9)).join(',')}`;
          features.push(
            measure(
              {
                type: 'Feature',
                id,
                properties: {
                  ...structuredClone(p),
                  id,
                  parentId: f.id,
                  nodes: [node(seg.a, seg.lo), node(seg.b, seg.hi)],
                },
                geometry: { type: 'LineString', coordinates: [seg.a, seg.b] },
              },
              origin,
            ),
          );
        }
    }
  }
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      ...collection.metadata,
      boundary: { type: 'Polygon', coordinates: [ring] },
      boundaryPolicy:
        'Roads clipped to boundary. Points inside. Polygon morphology units must be wholly inside; boundary-crossing polygons excluded.',
      excludedCrossingPolygons: excluded,
    },
  };
}
export function boundaryArea(ring, origin) {
  return area(ring.map((p) => project(p, origin)));
}
export function restrictClipped(collection, ring, origin) {
  if (!ring)
    return {
      type: 'FeatureCollection',
      features: [],
      metadata: { ...collection.metadata, boundary: null },
    };
  let source = restrict(
      { ...collection, features: collection.features.filter((f) => f.geometry.type !== 'Polygon') },
      ring,
      origin,
    ),
    crossing = 0;
  for (let f of collection.features) {
    if (f.geometry.type !== 'Polygon') continue;
    let clipped;
    try {
      clipped = globalThis.polygonClipping.intersection(f.geometry.coordinates, [ring]);
    } catch {
      continue;
    }
    for (let [i, coords] of clipped.entries()) {
      let out = measure(
        {
          type: 'Feature',
          id: i ? `${f.id}/clip-${i}` : f.id,
          properties: {
            ...structuredClone(f.properties),
            id: i ? `${f.id}/clip-${i}` : f.id,
            parentId: f.id,
          },
          geometry: { type: 'Polygon', coordinates: coords },
        },
        origin,
      );
      let originalArea = f.properties.metrics?.area?.value;
      out.properties.siteClipped =
        Number.isFinite(originalArea) &&
        Math.abs(out.properties.metrics.area.value - originalArea) > 0.1;
      out.properties.fullFootprintArea = originalArea ?? null;
      if (out.properties.siteClipped) crossing++;
      out.properties.metrics.area.method =
        'Footprint area clipped to selected site boundary, local metre projection';
      source.features.push(out);
    }
  }
  return {
    ...source,
    metadata: {
      ...source.metadata,
      boundaryPolicy:
        'All polygons and roads clipped to the circle or square. Metrics use inside geometry; full source footprints preserved in attributes.',
      clippedPolygons: crossing,
      excludedCrossingPolygons: 0,
    },
  };
}
