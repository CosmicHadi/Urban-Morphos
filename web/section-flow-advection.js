// Independent particle display integration over the computed physical field.
// Bilinear sampling avoids cell jumps; midpoint integration reduces bent-path drift.
export function createSectionSampler(cells, buildings = []) {
  const valid = cells.filter((c) => [c.x, c.z, c.vx, c.vz].every(Number.isFinite)),
    xs = [...new Set(valid.map((c) => c.x))].sort((a, b) => a - b),
    zs = [...new Set(valid.map((c) => c.z))].sort((a, b) => a - b),
    h = valid[0]?.size || xs[1] - xs[0] || zs[1] - zs[0] || 1,
    x0 = xs[0] || 0,
    z0 = zs[0] || 0,
    bins = new Map();
  for (const c of valid) bins.set(Math.round((c.x - x0) / h) + ',' + Math.round((c.z - z0) / h), c);
  const blocked = (x, z) =>
    buildings.some(
      (b) =>
        Number.isFinite(b.height) &&
        x > b.lo &&
        x < b.hi &&
        z >= Math.max(0, b.baseHeight || 0) &&
        z < b.height,
    );
  return {
    cellSize: h,
    blocked,
    sample(x, z) {
      if (blocked(x, z)) return null;
      const gx = (x - x0) / h,
        gz = (z - z0) / h,
        ix = Math.floor(gx),
        iz = Math.floor(gz),
        fx = gx - ix,
        fz = gz - iz;
      let vx = 0,
        vz = 0,
        total = 0;
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++) {
          const c = bins.get(ix + a + ',' + (iz + b)),
            w = (a ? fx : 1 - fx) * (b ? fz : 1 - fz);
          if (c && w > 0) {
            vx += c.vx * w;
            vz += c.vz * w;
            total += w;
          }
        }
      return total > 0.01 ? { vx: vx / total, vz: vz / total } : null;
    },
  };
}
export function advectSectionParticle(sampler, p, dt, playbackRate = 2) {
  const a = sampler.sample(p.x, p.z);
  if (!a) return null;
  const speed = Math.hypot(a.vx, a.vz),
    step = Math.min(
      Math.max(0, dt) * playbackRate,
      (sampler.cellSize * 0.4) / Math.max(speed, 0.001),
    ),
    mid = { x: p.x + (a.vx * step) / 2, z: p.z + (a.vz * step) / 2 },
    b = sampler.sample(mid.x, mid.z);
  if (!b) return null;
  const next = { x: p.x + b.vx * step, z: p.z + b.vz * step };
  return sampler.blocked(next.x, next.z) ? null : next;
}
