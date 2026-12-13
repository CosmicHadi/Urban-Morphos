import { robustCoverageUnion } from '../web/shade-coverage-union.js';
import { shadeBoolean, multiArea } from '../web/shade-engine.js';
import { polygonCandidates, holeCandidates } from '../web/polygon-query.js';
function subset(shape, box) {
  return polygonCandidates(shape, ...box).map((poly) => [poly[0], ...holeCandidates(poly, ...box)]);
}
function merge(shapes) {
  return robustCoverageUnion(shapes);
}
export function cachedDurationZones(
  prepared,
  frames,
  { tileSize = 400, onProgress = () => {} } = {},
) {
  const xs = prepared.ring.map((p) => p[0]),
    ys = prepared.ring.map((p) => p[1]),
    x0 = Math.floor(Math.min(...xs) / tileSize) * tileSize,
    y0 = Math.floor(Math.min(...ys) / tileSize) * tileSize,
    x1 = Math.max(...xs),
    y1 = Math.max(...ys),
    parts = new Map();
  let done = 0;
  const total = Math.ceil((x1 - x0) / tileSize) * Math.ceil((y1 - y0) / tileSize);
  for (let y = y0; y < y1; y += tileSize)
    for (let x = x0; x < x1; x += tileSize) {
      const box = [x, y, x + tileSize, y + tileSize],
        rect = [
          [
            [
              [x, y],
              [x + tileSize, y],
              [x + tileSize, y + tileSize],
              [x, y + tileSize],
              [x, y],
            ],
          ],
        ],
        open = subset(prepared.open, box),
        ground = open.length ? shadeBoolean('intersection', open, rect) : [];
      let bands = new Map(ground.length ? [[0, ground]] : []);
      for (const frame of frames) {
        if (frame.solar.altitude <= 0 || !bands.size) continue;
        const source = subset(frame.shadow, box),
          shadow = source.length ? shadeBoolean('intersection', source, rect) : [];
        if (!shadow.length) continue;
        const next = new Map(),
          add = (hours, shape) => {
            if (!shape.length) return;
            const key = Math.round(hours * 1e9) / 1e9;
            next.set(key, next.has(key) ? merge([next.get(key), shape]) : shape);
          };
        for (const [hours, shape] of bands) {
          add(hours, shadeBoolean('difference', shape, shadow));
          add(hours + frame.weight, shadeBoolean('intersection', shape, shadow));
        }
        bands = next;
      }
      for (const [hours, shape] of bands) {
        if (!parts.has(hours)) parts.set(hours, []);
        parts.get(hours).push(shape);
      }
      onProgress(++done, total);
    }
  return [...parts]
    .sort((a, b) => a[0] - b[0])
    .map(([hours, shapes]) => {
      // Tiles have disjoint interiors. Retaining their polygons avoids a
      // redundant city-wide dissolve for every duration band. The coverage
      // outline is dissolved once separately; numerical route values are untouched.
      const shape = shapes.flat();
      return { hours, shape, area: multiArea(shape), mask: [] };
    });
}
