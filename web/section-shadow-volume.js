import earcut from './vendor/earcut.js';
import { shadeBoolean } from './shade-engine.js';

// Cross-section of the actual downward solar extrusion of triangulated solid
// prisms. Intersecting every vertex pair includes all hull edges; their planar
// convex hull is the exact convex-volume/plane intersection for each triangle.
const triangles = new WeakMap();
function triangulate(building) {
  if (triangles.has(building)) return triangles.get(building);
  const points = [],
    holes = [];
  for (const [i, ring] of building.rings.entries()) {
    if (i) holes.push(points.length);
    points.push(...ring.slice(0, -1));
  }
  const indices = earcut(points.flat(), holes, 2),
    out = [];
  for (let i = 0; i < indices.length; i += 3)
    out.push(indices.slice(i, i + 3).map((j) => points[j]));
  triangles.set(building, out);
  return out;
}
function hull(points) {
  const sorted = points
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-8);
  if (sorted.length < 3) return [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    half = (rows) => {
      const h = [];
      for (const p of rows) {
        while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 1e-9) h.pop();
        h.push(p);
      }
      return h;
    },
    a = half(sorted),
    b = half([...sorted].reverse()),
    ring = [...a.slice(0, -1), ...b.slice(0, -1)];
  return ring.length >= 3 ? [...ring, ring[0]] : [];
}
export function sectionShadowVolume(section, solar, buildings) {
  if (!(solar?.altitude > 0) || !solar.vector) return [];
  const start = section.localStart,
    axis = section.axis,
    normal = section.tangent,
    length = section.profile.length,
    height = Math.max(1, ...buildings.map((b) => b.height || 0)),
    bounds = [
      [
        [0, 0],
        [length, 0],
        [length, height],
        [0, height],
        [0, 0],
      ],
    ],
    tan = Math.tan((solar.altitude * Math.PI) / 180),
    pieces = [];
  for (const building of buildings) {
    if (!(building.height > 0)) continue;
    const top = building.height,
      base = Math.max(0, building.baseHeight || 0),
      shift = [
        (-(solar.vector[0] * axis[0] + solar.vector[1] * axis[1]) * top) / tan,
        (-(solar.vector[0] * normal[0] + solar.vector[1] * normal[1]) * top) / tan,
        -top,
      ];
    for (const triangle of triangulate(building)) {
      const original = triangle.flatMap((p) => {
          const dx = p[0] - start[0],
            dy = p[1] - start[1],
            x = dx * axis[0] + dy * axis[1],
            y = dx * normal[0] + dy * normal[1];
          return [
            [x, y, base],
            [x, y, top],
          ];
        }),
        vertices = [...original, ...original.map((p) => p.map((v, i) => v + shift[i]))];
      if (
        Math.min(...vertices.map((p) => p[1])) > 1e-8 ||
        Math.max(...vertices.map((p) => p[1])) < -1e-8 ||
        Math.max(...vertices.map((p) => p[0])) < 0 ||
        Math.min(...vertices.map((p) => p[0])) > length
      )
        continue;
      const hits = vertices.filter((p) => Math.abs(p[1]) < 1e-8).map((p) => [p[0], p[2]]);
      for (let i = 0; i < vertices.length; i++)
        for (let j = i + 1; j < vertices.length; j++) {
          const a = vertices[i],
            b = vertices[j];
          if (a[1] * b[1] >= 0) continue;
          const t = -a[1] / (b[1] - a[1]);
          hits.push([a[0] + t * (b[0] - a[0]), a[2] + t * (b[2] - a[2])]);
        }
      const ring = hull(hits);
      if (ring.length) {
        const clipped = shadeBoolean('intersection', [ring], bounds);
        if (clipped.length) pieces.push(clipped);
      }
    }
  }
  let shape = [];
  for (let i = 0; i < pieces.length; i += 60) {
    const batch = shadeBoolean('union', ...pieces.slice(i, i + 60));
    shape = shape.length ? shadeBoolean('union', shape, batch) : batch;
  }
  const solids = (section.profile.buildings || [])
    .filter((b) => b.height > 0)
    .map((b) => [
      [
        [b.lo, Math.max(0, b.baseHeight || 0)],
        [b.hi, Math.max(0, b.baseHeight || 0)],
        [b.hi, b.height],
        [b.lo, b.height],
        [b.lo, Math.max(0, b.baseHeight || 0)],
      ],
    ]);
  return shape.length && solids.length ? shadeBoolean('difference', shape, ...solids) : shape;
}

// Preserve full calculated shade while separating its actual source prisms.
export function sectionShadowLayers(section, solar, buildings) {
  const cutIds = new Set(
    (section.profile.buildings || []).map((b) => b.id).filter((id) => id != null),
  );
  const all = sectionShadowVolume(section, solar, buildings);
  const cut = sectionShadowVolume(
    section,
    solar,
    buildings.filter((b) => cutIds.has(b.id)),
  );
  const surrounding = all.length && cut.length ? shadeBoolean('difference', all, cut) : all;
  return { all, cut, surrounding };
}
export { sectionBackgroundBuildings } from './section-context.js';
