import {
  baseResult,
  featuresOf,
  project,
  unproject,
  contains,
  area,
  finite,
  median,
  clamp,
} from './context-core.js';
import { clipSegment } from './boundary.js';

// Independent conservative raster surface-water model. All geometry is in local metres.
const num = (v, f, a, b) =>
  v !== null && v !== undefined && v !== '' && finite(Number(v)) ? clamp(Number(v), a, b) : f;
const total = (xs) => xs.reduce((s, x) => s + x, 0),
  stat = (label, value, unit) => ({ label, value, unit });
const polygonArea = (polys) =>
  total(polys.map((p) => Math.max(0, area(p[0]) - total(p.slice(1).map(area)))));
const pointIn = (p, rings) => contains(p, rings[0]) && !rings.slice(1).some((r) => contains(p, r));
const unavailable = (reason) =>
  baseResult('rain', 'Surface-water simulation', {
    status: 'unavailable',
    unit: 'cm',
    method: reason,
    limitations: [
      reason,
      'A valid public or supplied DEM is required; flat terrain is never invented.',
    ],
  });
function elevationAt(p, dem, spacing) {
  const near = [];
  for (const c of dem) {
    const d = Math.hypot(c.x - p[0], c.y - p[1]);
    if (d > spacing * 1.5) continue;
    near.push({ c, d });
    near.sort((a, b) => a.d - b.d);
    if (near.length > 4) near.pop();
  }
  if (!near.length || near[0].d > spacing * 1.5) return null;
  if (near[0].d < 1e-7) return near[0].c.elevation;
  const supported = near.filter((n) => n.d <= spacing * 1.5),
    weights = supported.map((n) => 1 / (n.d * n.d));
  return total(supported.map((n, i) => n.c.elevation * weights[i])) / total(weights);
}
function onBoundary(p, ring) {
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1],
      b = ring[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy);
    if (
      len &&
      Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len < 1e-5 &&
      p[0] >= Math.min(a[0], b[0]) - 1e-5 &&
      p[0] <= Math.max(a[0], b[0]) + 1e-5 &&
      p[1] >= Math.min(a[1], b[1]) - 1e-5 &&
      p[1] <= Math.max(a[1], b[1]) + 1e-5
    )
      return true;
  }
  return false;
}
function prepare(context, options) {
  const dem = (context.terrain?.cells || []).filter(
      (c) => finite(c.x) && finite(c.y) && finite(c.elevation),
    ),
    origin = context.study?.center;
  if (!dem.length || !origin || !context.boundary?.length) return null;
  const boundary = context.boundary.map((p) => project(p, origin)),
    xs = boundary.map((p) => p[0]),
    ys = boundary.map((p) => p[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  let spacing = median(dem.map((c) => c.size).filter((v) => finite(v) && v > 0));
  if (!spacing) {
    const distances = dem.slice(0, 128).map((c, i) =>
      Math.min(
        ...dem
          .filter((d) => d !== c)
          .map((d) => Math.hypot(d.x - c.x, d.y - c.y))
          .filter((d) => d > 1e-6),
      ),
    );
    spacing = median(distances.filter(finite));
  }
  if (!(spacing > 0) || !(x1 > x0) || !(y1 > y0)) return null;
  const size = Math.max(spacing, (x1 - x0) / 32, (y1 - y0) / 32),
    nx = Math.max(1, Math.ceil((x1 - x0) / size - 1e-9)),
    ny = Math.max(1, Math.ceil((y1 - y0) / size - 1e-9));
  const buildings = featuresOf(context)
    .filter((f) => f.properties?.kind === 'building')
    .flatMap((f) =>
      f.geometry.type === 'Polygon'
        ? [f.geometry.coordinates]
        : f.geometry.type === 'MultiPolygon'
          ? f.geometry.coordinates
          : [],
    )
    .map((poly) => {
      const rings = poly.map((r) => r.map((p) => project(p, origin))),
        xs = rings[0].map((p) => p[0]),
        ys = rings[0].map((p) => p[1]);
      return {
        rings,
        bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      };
    });
  const cells = [],
    byIndex = new Map();
  let missingArea = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const lx = x0 + i * size,
        ly = y0 + j * size,
        hx = Math.min(x1, lx + size),
        hy = Math.min(y1, ly + size),
        square = [
          [lx, ly],
          [hx, ly],
          [hx, hy],
          [lx, hy],
          [lx, ly],
        ],
        polys = globalThis.polygonClipping.intersection([square], [boundary]),
        cellArea = polygonArea(polys);
      if (cellArea < 1e-6) continue;
      const p = [(lx + hx) / 2, (ly + hy) / 2],
        z = elevationAt(p, dem, spacing);
      if (z === null) {
        missingArea += cellArea;
        continue;
      }
      let buildingArea = 0;
      if (buildings.length) {
        const candidates = buildings.filter(
            (b) => b.bounds[0] < hx && b.bounds[2] > lx && b.bounds[1] < hy && b.bounds[3] > ly,
          ),
          clipped = candidates
            .map((b) => globalThis.polygonClipping.intersection([square], [b.rings]))
            .filter((x) => x.length);
        if (clipped.length) {
          const union = globalThis.polygonClipping.union(...clipped);
          buildingArea = polygonArea(globalThis.polygonClipping.intersection(union, [boundary]));
        }
      }
      const solid = buildingArea > cellArea * 0.5;
      let perimeter = 0;
      for (const poly of polys)
        for (const ring of poly)
          for (let k = 1; k < ring.length; k++) {
            const a = ring[k - 1],
              b = ring[k],
              mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            if (onBoundary(mid, boundary)) perimeter += Math.hypot(a[0] - b[0], a[1] - b[1]);
          }
      const cell = { i, j, x: p[0], y: p[1], z, area: cellArea, solid, perimeter, polys };
      byIndex.set(j * nx + i, cells.length);
      cells.push(cell);
    }
  const edges = [];
  for (let n = 0; n < cells.length; n++) {
    const c = cells[n];
    if (c.solid) continue;
    for (const [di, dj] of [
      [1, 0],
      [0, 1],
    ]) {
      const k = byIndex.get((c.j + dj) * nx + c.i + di);
      if (k === undefined || c.i + di >= nx || c.j + dj >= ny || cells[k].solid) continue;
      const d = cells[k],
        face = di
          ? [
              [x0 + (c.i + 1) * size, y0 + c.j * size],
              [x0 + (c.i + 1) * size, Math.min(y1, y0 + (c.j + 1) * size)],
            ]
          : [
              [x0 + c.i * size, y0 + (c.j + 1) * size],
              [Math.min(x1, x0 + (c.i + 1) * size), y0 + (c.j + 1) * size],
            ],
        width = total(
          clipSegment(...face, boundary).map((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])),
        );
      if (width > 1e-6)
        edges.push({ a: n, b: k, width, length: Math.hypot(c.x - d.x, c.y - d.y), dx: di, dy: dj });
    }
  }
  const open = cells.map((c, i) => (c.solid ? -1 : i)).filter((i) => i >= 0);
  if (!open.length) return null;
  // Roof rain is routed to the nearest open representative cell, not absorbed by a solid mask.
  const rainArea = cells.map((c) => (c.solid ? 0 : c.area));
  for (const c of cells.filter((c) => c.solid)) {
    let best = -1,
      dist = Infinity;
    for (const n of open) {
      const d = (cells[n].x - c.x) ** 2 + (cells[n].y - c.y) ** 2;
      if (d < dist) {
        dist = d;
        best = n;
      }
    }
    rainArea[best] += c.area;
  }
  return { cells, edges, open, rainArea, size, nx, ny, missingArea, spacing, origin };
}

/**
 * Contract: feature indices correspond to animation.frames/depthFrames/field.ux/uy.
 * frames are cm (or m/s for view='flow'); times are seconds from storm start.
 * field.ux/uy are arrays of per-frame arrays, local east/north numerical velocities.
 * model budget is m³; rain/drain/infiltration controls are mm/h, duration is hours.
 */
export function computeRain(context, options = {}) {
  const grid = prepare(context, options);
  if (!grid)
    return unavailable(
      'No supported terrain cells or open surface cells inside the selected boundary.',
    );
  const { cells, edges, open, rainArea, size, nx, ny, missingArea, spacing, origin } = grid;
  const rain = num(options.rain, 30, 0, 200),
    hours = num(options.duration, 1, 0, 6),
    drain = num(options.drain, 0, 0, 200),
    infiltration = num(options.infiltration, 0, 0, 200),
    roughness = num(options.roughness, 0.04, 0.015, 0.2),
    duration = hours * 3600,
    steps = duration > 0 ? Math.max(48, Math.ceil(duration / 30)) : 0,
    dt = steps ? duration / steps : 0;
  const water = new Float64Array(cells.length),
    maxDepth = new Float64Array(cells.length),
    depthFrames = [],
    uxFrames = [],
    uyFrames = [],
    speedFrames = [],
    times = [];
  let fallen = 0,
    drained = 0,
    infiltrated = 0,
    outflow = 0,
    nextFrame = 0;
  const velocities = () => ({
    x: new Float64Array(cells.length),
    y: new Float64Array(cells.length),
  });
  let velocity = velocities();
  const save = (t) => {
    const depths = open.map((i) => (water[i] / cells[i].area) * 100),
      ux = open.map((i) => velocity.x[i]),
      uy = open.map((i) => velocity.y[i]);
    depthFrames.push(depths);
    uxFrames.push(ux);
    uyFrames.push(uy);
    speedFrames.push(ux.map((v, i) => Math.hypot(v, uy[i])));
    times.push(t);
  };
  save(0);
  for (let step = 0; step < steps; step++) {
    velocity = velocities();
    for (const i of open) {
      const c = cells[i],
        input = (rain / 1000 / 3600) * dt * rainArea[i];
      water[i] += input;
      fallen += input;
      // Simultaneous competing sinks avoid prioritising one identical-rate sink.
      const requested = ((drain + infiltration) / 1000 / 3600) * dt * c.area,
        removed = Math.min(water[i], requested);
      if (requested > 0) {
        drained += (removed * drain) / (drain + infiltration);
        infiltrated += (removed * infiltration) / (drain + infiltration);
      }
      water[i] -= removed;
    }
    const proposals = [],
      outgoing = new Float64Array(cells.length);
    for (const e of edges) {
      const ca = cells[e.a],
        cb = cells[e.b],
        ha = water[e.a] / ca.area,
        hb = water[e.b] / cb.area,
        delta = ca.z + ha - cb.z - hb;
      if (Math.abs(delta) < 1e-12) continue;
      const from = delta > 0 ? e.a : e.b,
        to = delta > 0 ? e.b : e.a,
        donor = cells[from],
        receiver = cells[to],
        depth = Math.max(0, donor.z + water[from] / donor.area - Math.max(donor.z, receiver.z));
      if (depth <= 0) continue;
      const discharge =
          (e.width / roughness) * depth ** (5 / 3) * Math.sqrt(Math.abs(delta) / e.length),
        equalise = (Math.abs(delta) / (1 / donor.area + 1 / receiver.area)) * 0.5,
        volume = Math.min(discharge * dt, equalise);
      if (volume > 0) {
        proposals.push({ from, to, volume, e, sign: delta > 0 ? 1 : -1 });
        outgoing[from] += volume;
      }
    }
    if (!options.closedBoundary)
      for (const i of open) {
        const c = cells[i],
          h = water[i] / c.area;
        if (c.perimeter > 0 && h > 0) {
          const volume = (c.perimeter / roughness) * h ** (5 / 3) * Math.sqrt(h / (size / 2)) * dt;
          proposals.push({ from: i, to: -1, volume });
          outgoing[i] += volume;
        }
      }
    const scales = water.map((v, i) =>
        outgoing[i] > 0 ? Math.min(1, (v * 0.45) / outgoing[i]) : 1,
      ),
      delta = new Float64Array(cells.length);
    for (const transfer of proposals) {
      const v = transfer.volume * scales[transfer.from];
      delta[transfer.from] -= v;
      if (transfer.to < 0) {
        outflow += v;
        continue;
      }
      delta[transfer.to] += v;
      const e = transfer.e,
        depth = Math.max(
          (water[transfer.from] / cells[transfer.from].area +
            water[transfer.to] / cells[transfer.to].area) /
            2,
          1e-9,
        ),
        speed = dt > 0 ? v / (dt * e.width * depth) : 0;
      for (const i of [transfer.from, transfer.to]) {
        velocity.x[i] += transfer.sign * e.dx * speed * 0.5;
        velocity.y[i] += transfer.sign * e.dy * speed * 0.5;
      }
    }
    for (const i of open) {
      water[i] = Math.max(0, water[i] + delta[i]);
      maxDepth[i] = Math.max(maxDepth[i], water[i] / cells[i].area);
    }
    const t = (step + 1) * dt;
    if (t + 1e-8 >= (duration * (nextFrame + 1)) / 48 || step === steps - 1) {
      save(t);
      nextFrame++;
    }
  }
  const stored = total([...water]),
    balance = fallen - drained - infiltrated - outflow - stored,
    view = options.view || options.mode || 'anim',
    flow = view === 'flow',
    values = open.map((i, j) =>
      flow
        ? Math.hypot(velocity.x[i], velocity.y[i])
        : (view === 'max' ? maxDepth[i] : water[i] / cells[i].area) * 100,
    ),
    features = open.map((i, j) => {
      const c = cells[i],
        coordinates = c.polys.map((poly) => poly.map((r) => r.map((p) => unproject(p, origin))));
      return {
        type: 'Feature',
        properties: {
          kind: 'rain-cell',
          value: values[j],
          elevation: c.z,
          maxDepthCm: maxDepth[i] * 100,
          endDepthCm: (water[i] / c.area) * 100,
          area: c.area,
        },
        geometry:
          coordinates.length === 1
            ? { type: 'Polygon', coordinates: coordinates[0] }
            : { type: 'MultiPolygon', coordinates },
      };
    });
  return baseResult('rain', 'Surface-water simulation', {
    status: 'modelled',
    unit: flow ? 'm/s' : 'cm',
    features,
    stats: [
      stat('Rainfall', rain * hours, 'mm'),
      stat('Storm duration', hours, 'h'),
      stat('Modelled surface area', total(cells.map((c) => c.area)), 'm²'),
      stat('Building-mask area', total(cells.filter((c) => c.solid).map((c) => c.area)), 'm²'),
      stat('Unsupported terrain area', missingArea, 'm²'),
      stat('Fallen volume', fallen, 'm³'),
      stat('Drained volume', drained, 'm³'),
      stat('Infiltrated volume', infiltrated, 'm³'),
      stat('Boundary outflow', outflow, 'm³'),
      stat('Stored volume', stored, 'm³'),
      stat('Mass-balance residual', balance, 'm³'),
      stat('Maximum ponded depth', Math.max(...maxDepth) * 100, 'cm'),
    ],
    method:
      'Conservative finite-volume surface-water screening on a clipped DEM grid. Rain sources and competing drainage/infiltration sinks advance at ≤30 s steps. Manning-type hydraulic-head-gradient neighbour fluxes are equalisation- and donor-volume-limited; paired transfers conserve water. Open study boundary drains to local ground elevation. Majority-overlap building cells block flow; their rain is routed to nearest open cell.',
    limitations: [
      `Grid ${nx} × ${ny}; cell size ${size.toFixed(1)} m, source support approximately ${spacing.toFixed(1)} m. Resampled public DEM cannot resolve kerbs, doors or gullies.`,
      'Independent uncalibrated diffusion-wave approximation, not a validated flood forecast or sewer hydraulic model. Uniform roughness and drainage; infiltration defaults to zero unless explicitly supplied.',
      'Roof runoff routing, majority-cell building barriers and local-ground open outfall are declared scenario input settings. Missing DEM interfaces are closed; unsupported area receives no simulated rain. No groundwater, pipe network, backwater outside boundary, evaporation or post-storm phase.',
      'Numerical positivity limiter may slow rapid runoff at the chosen timestep; flow vectors are model transport velocities, not measured flood velocities.',
    ],
    animation: {
      type: 'rain',
      unit: flow ? 'm/s' : 'cm',
      frames: flow ? speedFrames : depthFrames,
      depthFrames,
      times,
      field: {
        x: open.map((i) => cells[i].x),
        y: open.map((i) => cells[i].y),
        ux: uxFrames,
        uy: uyFrames,
        unit: 'm/s',
        origin,
        cellSize: size,
        columns: nx,
        rows: ny,
      },
      budget: { fallen, drained, infiltrated, outflow, stored, residual: balance },
      steps,
      stepSeconds: dt,
    },
  });
}
