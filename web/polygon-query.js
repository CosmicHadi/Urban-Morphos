import './vendor/flatbush.js';
const indexes = new WeakMap();
// Shapes are immutable after boolean operations. Queries only prune disjoint bounds.
export function polygonCandidates(shape, x0, y0, x1 = x0, y1 = y0) {
  if (!shape.length) return [];
  let index = indexes.get(shape);
  if (!index) {
    index = new globalThis.Flatbush(shape.length);
    for (const poly of shape) {
      let a = Infinity,
        b = Infinity,
        c = -Infinity,
        d = -Infinity;
      for (const p of poly[0]) {
        a = Math.min(a, p[0]);
        b = Math.min(b, p[1]);
        c = Math.max(c, p[0]);
        d = Math.max(d, p[1]);
      }
      index.add(a, b, c, d);
    }
    index.finish();
    indexes.set(shape, index);
  }
  return index
    .search(x0 - 1e-8, y0 - 1e-8, x1 + 1e-8, y1 + 1e-8)
    .sort((a, b) => a - b)
    .map((i) => shape[i]);
}

const holes = new WeakMap();
export function holeCandidates(poly, ...bounds) {
  let shape = holes.get(poly);
  if (!shape) {
    shape = poly.slice(1).map((r) => [r]);
    holes.set(poly, shape);
  }
  return polygonCandidates(shape, ...bounds).map((p) => p[0]);
}
