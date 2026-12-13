import { contains } from './boundary.js';
export function defaultOrigin(boundary, studyCenter) {
  if (!boundary?.length) return [...studyCenter];
  const xs = boundary.map((p) => p[0]),
    ys = boundary.map((p) => p[1]),
    center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  if (contains(center, boundary)) return center;
  // Concave sites can have their geometric centre outside. Choose the closest
  // supported interior sample instead of silently placing an origin off-site.
  const candidates = [];
  for (let y = 1; y < 20; y++)
    for (let x = 1; x < 20; x++) {
      const p = [
        Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * x) / 20,
        Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * y) / 20,
      ];
      if (contains(p, boundary)) candidates.push(p);
    }
  candidates.sort(
    (a, b) =>
      Math.hypot(a[0] - center[0], a[1] - center[1]) -
      Math.hypot(b[0] - center[0], b[1] - center[1]),
  );
  return candidates[0] || [...boundary[0]];
}
