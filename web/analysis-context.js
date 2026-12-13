import { studyCity } from './site-policy.js';
import { unproject, project } from './geometry.js';
import { clipSegment } from './boundary.js';
export function bufferBBox(bbox, study, metres = 250) {
  const [s, w, n, e] = bbox,
    c = [(w + e) / 2, (s + n) / 2],
    delta = unproject([metres, metres], c),
    bounds = studyCity(study.id).bounds;
  return [
    Math.max(bounds[1], s - (delta[1] - c[1])),
    Math.max(bounds[0], w - (delta[0] - c[0])),
    Math.min(bounds[3], n + (delta[1] - c[1])),
    Math.min(bounds[2], e + (delta[0] - c[0])),
  ];
}
export function bufferContextFeatures(state) {
  if (!state.boundary || !state.raw?.features?.length) return [];
  const b = state.boundary,
    box = [
      Math.min(...b.map((p) => p[1])),
      Math.min(...b.map((p) => p[0])),
      Math.max(...b.map((p) => p[1])),
      Math.max(...b.map((p) => p[0])),
    ],
    q = bufferBBox(box, state.study),
    outer = [
      [q[1], q[0]],
      [q[3], q[0]],
      [q[3], q[2]],
      [q[1], q[2]],
      [q[1], q[0]],
    ],
    band = globalThis.polygonClipping.difference([outer], [b]),
    result = [];
  for (const f of state.raw.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const clipped = globalThis.polygonClipping.intersection(
        g.type === 'Polygon' ? [g.coordinates] : g.coordinates,
        band,
      );
      if (clipped.length)
        result.push({ ...f, geometry: { type: 'MultiPolygon', coordinates: clipped } });
    } else if (g.type === 'LineString') {
      const aBand = band.map((poly) =>
        poly.map((r) => r.map((p) => project(p, state.study.center))),
      );
      for (let i = 1; i < g.coordinates.length; i++) {
        const a = project(g.coordinates[i - 1], state.study.center),
          z = project(g.coordinates[i], state.study.center);
        for (const poly of aBand) {
          let spans = clipSegment(a, z, poly[0]);
          for (const hole of poly.slice(1))
            for (const cut of clipSegment(a, z, hole))
              spans = spans.flatMap((p) =>
                cut.hi <= p.lo || cut.lo >= p.hi
                  ? [p]
                  : [
                      { lo: p.lo, hi: Math.min(p.hi, cut.lo) },
                      { lo: Math.max(p.lo, cut.hi), hi: p.hi },
                    ].filter((p) => p.hi - p.lo > 1e-9),
              );
          for (const p of spans)
            result.push({
              ...f,
              geometry: {
                type: 'LineString',
                coordinates: [p.lo, p.hi].map((t) =>
                  unproject(
                    [a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t],
                    state.study.center,
                  ),
                ),
              },
            });
        }
      }
    }
  }
  return result;
}
