// Independent D2Q9 BGK screening in a vertical across-street (x,z) plane.
// This is separate from the horizontal site wind map and is not 3D CFD.
const X = [0, 1, 0, -1, 0, 1, -1, -1, 1],
  Z = [0, 0, 1, 0, -1, 1, 1, -1, -1],
  W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36],
  OP = [0, 3, 4, 1, 2, 7, 8, 5, 6],
  U = 0.035,
  TAU = 0.85;
const eq = (q, r, u, v) => {
  const d = X[q] * u + Z[q] * v;
  return W[q] * r * (1 + 3 * d + 4.5 * d * d - 1.5 * (u * u + v * v));
};
const magnitude = (c) => Math.hypot(c.vx, c.vz);
function domain(section) {
  const length = section.profile.length,
    buildings = section.profile.buildings.filter((b) => Number.isFinite(b.height) && b.height > 0),
    roof = Math.max(0, ...buildings.map((b) => b.height)),
    span = Math.max(30, length * 1.5),
    top = Math.max(30, roof * 1.5 + 15),
    h = Math.max(span / 52, top / 52, 0.5),
    nx = Math.ceil(span / h) + 2,
    nz = Math.ceil(top / h) + 2,
    x0 = length / 2 - ((nx - 2) * h) / 2,
    solid = new Uint8Array(nx * nz);
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const px = x0 + (x - 0.5) * h,
        pz = (z - 0.5) * h;
      solid[z * nx + x] =
        z === 0 ||
        buildings.some(
          (b) => px >= b.lo && px <= b.hi && pz >= Math.max(0, b.baseHeight || 0) && pz <= b.height,
        )
          ? 1
          : 0;
    }
  return { length, buildings, h, nx, nz, x0, solid, top };
}
export function solveSectionWind(section, sign = 1, { steps = 800 } = {}) {
  const d = domain(section),
    { length, h, nx, nz, x0, solid } = d,
    count = nx * nz,
    inflow = (sign < 0 ? -1 : 1) * U;
  let f = new Float64Array(count * 9),
    next = new Float64Array(count * 9);
  for (let i = 0; i < count; i++) for (let q = 0; q < 9; q++) f[i * 9 + q] = eq(q, 1, inflow, 0);
  const iterations = Math.max(100, Math.min(1400, Math.round(steps))),
    warm = Math.floor(iterations * 0.7),
    sx = new Float64Array(count),
    sz = new Float64Array(count);
  let samples = 0,
    unstable = false;
  for (let t = 0; t < iterations; t++) {
    next.fill(0);
    for (let z = 1; z < nz - 1; z++)
      for (let x = 1; x < nx - 1; x++) {
        const i = z * nx + x;
        if (solid[i]) continue;
        const k = i * 9;
        let rho = 0,
          u = 0,
          v = 0;
        for (let q = 0; q < 9; q++) {
          const n = f[k + q];
          rho += n;
          u += n * X[q];
          v += n * Z[q];
        }
        u /= rho;
        v /= rho;
        if (!Number.isFinite(rho) || rho < 0.5 || rho > 1.5 || Math.hypot(u, v) > 0.28) {
          unstable = true;
          break;
        }
        if (t >= warm) {
          sx[i] += u;
          sz[i] += v;
        }
        for (let q = 0; q < 9; q++) {
          const value = f[k + q] - (f[k + q] - eq(q, rho, u, v)) / TAU,
            j = (z + Z[q]) * nx + x + X[q];
          if (solid[j]) next[k + OP[q]] += value;
          else next[j * 9 + q] += value;
        }
      }
    if (unstable) break;
    for (let z = 1; z < nz - 1; z++)
      for (let x = 1; x < nx - 1; x++) {
        const i = z * nx + x;
        if (solid[i]) continue;
        const k = i * 9;
        for (let q = 0; q < 9; q++) {
          const fromX = x - X[q],
            fromZ = z - Z[q];
          if (fromZ === nz - 1 || fromX === (inflow > 0 ? 0 : nx - 1))
            next[k + q] = eq(q, 1, inflow, 0);
          else if (fromX === (inflow > 0 ? nx - 1 : 0)) next[k + q] = f[k + q];
        }
      }
    for (let z = 1; z < nz; z++)
      for (let x = 0; x < nx; x++)
        if (x === 0 || x === nx - 1 || z === nz - 1) {
          const i = z * nx + x;
          if (solid[i]) continue;
          const k = i * 9,
            outlet = x === (inflow > 0 ? nx - 1 : 0);
          for (let q = 0; q < 9; q++)
            next[k + q] = outlet
              ? next[(z * nx + (inflow > 0 ? nx - 2 : 1)) * 9 + q]
              : eq(q, 1, inflow, 0);
        }
    [f, next] = [next, f];
    if (t >= warm) samples++;
  }
  if (unstable || !samples)
    return {
      status: 'unavailable',
      cells: [],
      method: 'The vertical screening solver did not pass numerical stability checks.',
    };
  const cells = [];
  for (let z = 1; z < nz - 1; z++)
    for (let x = 1; x < nx - 1; x++) {
      const i = z * nx + x,
        px = x0 + (x - 0.5) * h,
        pz = (z - 0.5) * h;
      if (solid[i] || px < 0 || px > length) continue;
      const c = { x: px, z: pz, vx: sx[i] / samples / U, vz: sz[i] / samples / U, size: h };
      cells.push({ ...c, value: magnitude(c) });
    }
  return {
    status: 'modelled',
    cells,
    cellSize: h,
    steps: iterations,
    nx,
    nz,
    maxZ: (nz - 2) * h,
    maxRatio: Math.max(0, ...cells.map((c) => c.value)),
    method:
      'Vertical x–z D2Q9 BGK lattice screening, square physical cells; bounce-back ground and supported building rectangles, uniform regional cross-street inflow, open top and zero-gradient downstream outlet. Final 30% averaged. Not calibrated 3D CFD.',
  };
}
export function sectionWindFrame(section, row, cache = new Map()) {
  const speed = row?.speed,
    direction = row?.direction,
    base = {
      unit: 'm/s (2D cross-section estimate)',
      referenceSpeed: Number.isFinite(speed) ? speed : null,
      referenceDirection: Number.isFinite(direction) ? direction : null,
      cellSize: null,
      missingHeights: section.missingHeights || 0,
    };
  if (!Number.isFinite(speed) || speed < 0 || (speed > 0 && !Number.isFinite(direction)))
    return {
      ...base,
      status: 'unavailable',
      cells: [],
      maxSpeed: null,
      crossSpeed: null,
      alongSpeed: null,
      method: 'Hourly regional wind is missing; no direction or speed was invented.',
    };
  const a = ((direction || 0) * Math.PI) / 180,
    down = [-Math.sin(a), -Math.cos(a)],
    axis = section.axis,
    tangent = section.tangent || [axis[1], -axis[0]],
    crossSpeed = speed * (down[0] * axis[0] + down[1] * axis[1]),
    alongSpeed = speed * (down[0] * tangent[0] + down[1] * tangent[1]);
  if (Math.abs(crossSpeed) < 0.001) {
    const d = domain(section),
      cells = [];
    for (let z = 1; z < d.nz - 1; z++)
      for (let x = 1; x < d.nx - 1; x++) {
        const i = z * d.nx + x,
          px = d.x0 + (x - 0.5) * d.h;
        if (!d.solid[i] && px >= 0 && px <= d.length)
          cells.push({ x: px, z: (z - 0.5) * d.h, vx: 0, vz: 0, value: 0, size: d.h });
      }
    return {
      ...base,
      crossSpeed,
      alongSpeed,
      status: speed === 0 ? 'calm' : 'along-street',
      cells,
      maxSpeed: 0,
      cellSize: d.h,
      maxZ: (d.nz - 2) * d.h,
      method:
        speed === 0
          ? 'Regional hourly wind is calm; no moving cross-street field.'
          : 'Regional wind is along the street, outside this vertical plane. Near-zero cross-street forcing is shown; this does not mean the street has no along-street wind.',
    };
  }
  const sign = crossSpeed < 0 ? -1 : 1,
    key = String(sign);
  if (!cache.has(key)) cache.set(key, solveSectionWind(section, sign));
  const field = cache.get(key);
  if (field.status === 'unavailable')
    return { ...base, ...field, crossSpeed, alongSpeed, maxSpeed: null };
  const scale = Math.abs(crossSpeed),
    cells = field.cells.map((c) => ({
      ...c,
      vx: c.vx * scale,
      vz: c.vz * scale,
      value: c.value * scale,
    }));
  return {
    ...base,
    ...field,
    cells,
    crossSpeed,
    alongSpeed,
    maxSpeed: Math.max(0, ...cells.map((c) => c.value)),
    maxRatio: field.maxRatio,
    method:
      field.method +
      ' Hourly 10 m regional wind is projected onto the cross-street axis; the along-street component is reported separately. Fields for the two signs are reused and scaled by actual hourly crosswind.',
  };
}
export { domain as sectionWindDomain };
