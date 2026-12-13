import { polygonCandidates, holeCandidates } from './polygon-query.js';
import { clipSegment } from './boundary.js';
export function mergeIntervals(intervals) {
  const sorted = intervals.filter((i) => i.hi - i.lo > 1e-10).sort((a, b) => a.lo - b.lo),
    out = [];
  for (const p of sorted) {
    const last = out.at(-1);
    if (last && p.lo <= last.hi + 1e-9) last.hi = Math.max(last.hi, p.hi);
    else out.push({ ...p });
  }
  return out;
}
export function subtractIntervals(base, cuts) {
  let out = base.map((p) => ({ ...p }));
  for (const c of cuts)
    out = out.flatMap((p) =>
      c.hi <= p.lo || c.lo >= p.hi
        ? [p]
        : [
            { lo: p.lo, hi: Math.min(p.hi, c.lo) },
            { lo: Math.max(p.lo, c.hi), hi: p.hi },
          ].filter((p) => p.hi - p.lo > 1e-10),
    );
  return out;
}
export function lineInMulti(a, b, shape) {
  return mergeIntervals(
    polygonCandidates(
      shape,
      Math.min(a[0], b[0]),
      Math.min(a[1], b[1]),
      Math.max(a[0], b[0]),
      Math.max(a[1], b[1]),
    ).flatMap((poly) => {
      let spans = clipSegment(a, b, poly[0]).map(({ lo, hi }) => ({ lo, hi }));
      for (const hole of holeCandidates(
        poly,
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
      ))
        spans = subtractIntervals(spans, clipSegment(a, b, hole));
      return spans;
    }),
  );
}
export const intervalLength = (spans) => spans.reduce((s, p) => s + Math.max(0, p.hi - p.lo), 0);
export function intersectIntervals(a, b) {
  return mergeIntervals(
    a.flatMap((p) => b.map((q) => ({ lo: Math.max(p.lo, q.lo), hi: Math.min(p.hi, q.hi) }))),
  );
}
export function lineExposure(route, shadow, open) {
  const eligible = route.eligibleIntervals || lineInMulti(route.a, route.b, open),
    shaded = intersectIntervals(eligible, lineInMulti(route.a, route.b, shadow)),
    sun = subtractIntervals(eligible, shaded),
    length = route.length,
    denominator = intervalLength(eligible) * length;
  return {
    eligible,
    shaded,
    sun,
    eligibleLength: denominator,
    shadedLength: intervalLength(shaded) * length,
    fraction: denominator ? (intervalLength(shaded) * length) / denominator : null,
    longestGap: Math.max(0, ...sun.map((s) => (s.hi - s.lo) * length)),
  };
}
export function connectedSourceGapDetail(routes, exposures) {
  let best = 0,
    current = 0,
    last = null,
    lastParent = null,
    pieces = [],
    bestPieces = [];
  const reset = () => {
    current = 0;
    pieces = [];
  };
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i],
      e = exposures[i],
      parent = r.parentId || r.id.split('/')[0];
    if (parent !== lastParent || !last || Math.hypot(last[0] - r.a[0], last[1] - r.a[1]) > 0.05)
      reset();
    let end = 0;
    for (const s of e.sun) {
      if (s.lo > end + 1e-9) reset();
      current += (s.hi - s.lo) * r.length;
      const at = (t) => r.a.map((v, j) => v + (r.b[j] - v) * t);
      pieces.push({ routeId: r.id, a: at(s.lo), b: at(s.hi) });
      if (current > best) {
        best = current;
        bestPieces = pieces.slice();
      }
      end = s.hi;
      if (s.hi < 1 - 1e-9) reset();
    }
    if (!e.sun.length || end < 1 - 1e-9) reset();
    last = r.b;
    lastParent = parent;
  }
  return { length: best, pieces: bestPieces };
}
export function connectedSourceGap(routes, exposures) {
  return connectedSourceGapDetail(routes, exposures).length;
}
