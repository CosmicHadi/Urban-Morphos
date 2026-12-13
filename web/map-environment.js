import { project } from './geometry.js';
import { contains, clipSegment } from './boundary.js';
import { occluders, shadeAt } from './solar.js';
import { solarAt } from './map-model.js';
export function computeMapEnvironment(state) {
  const boundary = state.boundary,
    origin = state.study.center,
    ring = boundary.map((p) => project(p, origin)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    step = Math.max(maxX - minX, maxY - minY) / 12,
    buildings = occluders(state.data.features, true),
    suns = Array.from({ length: 13 }, (_, i) => solarAt(state.date, i + 6, state.study)),
    cells = [];
  for (let x = minX + step / 2; x < maxX; x += step)
    for (let y = minY + step / 2; y < maxY; y += step) {
      if (
        !contains([x, y], ring) ||
        buildings.some(
          (b) => contains([x, y], b.ring) && !(b.holes || []).some((h) => contains([x, y], h)),
        )
      )
        continue;
      const clear = suns.filter((s) => s.altitude > 0 && !shadeAt([x, y], s, buildings)).length;
      let sky = 0;
      for (let i = 0; i < 16; i++) {
        const dir = [Math.sin((i * Math.PI) / 8), Math.cos((i * Math.PI) / 8)];
        let horizon = 0;
        for (const b of buildings) {
          if (!b.height) continue;
          for (const hit of clipSegment([x, y], [x + dir[0] * 500, y + dir[1] * 500], b.ring)) {
            const d = Math.max(1, hit.lo * 500);
            horizon = Math.max(horizon, Math.atan2(b.height, d));
          }
        }
        sky += Math.cos(horizon) ** 2 / 16;
      }
      cells.push({ x, y, size: step, hours: clear, sky });
    }
  return {
    cells,
    date: state.date,
    method:
      '12 × 12 grid, hourly solar-time samples 06–18; building-prism geometry. Sunlight values count unshaded hourly samples, not continuous shade duration. Sky view uses 16 horizon directions over 500 m.',
  };
}
