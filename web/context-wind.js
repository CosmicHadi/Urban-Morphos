import {
  baseResult,
  buildingsOf,
  heightOf,
  project,
  unproject,
  contains,
  finite,
  mean,
  clamp,
  contextGrid,
  gridFeature,
} from './context-core.js';

// Standard isothermal D2Q9 BGK equations, independently implemented.
const X = [0, 1, 0, -1, 0, 1, -1, -1, 1],
  Y = [0, 0, 1, 0, -1, 1, 1, -1, -1],
  W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36],
  OP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
const U = 0.045,
  TAU = 0.85;
const equilibrium = (q, r, u, v) => {
  const d = X[q] * u + Y[q] * v;
  return W[q] * r * (1 + 3 * d + 4.5 * d * d - 1.5 * (u * u + v * v));
};
const item = (label, value, unit) => ({ label, value, ...(unit ? { unit } : {}) });
function unavailable(reason) {
  return baseResult('wind', 'Wind simulation', {
    status: 'unavailable',
    method: reason,
    limitations: [reason],
  });
}

export function prevailingWind(climate) {
  const rows = (climate?.rows || []).filter(
    (r) => finite(r.speed) && r.speed >= 0 && (finite(r.direction) || r.speed === 0),
  );
  if (!rows.length) return null;
  let moving = rows.filter((r) => r.speed >= 0.5 && finite(r.direction));
  const lightWind = !moving.length && rows.some((r) => r.speed > 0);
  if (lightWind) moving = rows.filter((r) => r.speed > 0 && finite(r.direction));
  const common = {
    records: rows.length,
    calmShare: (rows.filter((r) => r.speed < 0.5).length / rows.length) * 100,
    period: climate.period || climate.date || 'source period',
    source: climate.source || 'supplied regional wind records',
    date: climate.date || null,
  };
  if (!moving.length)
    return rows.every((r) => r.speed === 0)
      ? { ...common, direction: null, speed: 0, frequency: 0, calm: true }
      : null;
  const bins = Array.from({ length: 16 }, () => []);
  for (const row of moving) bins[Math.floor(((row.direction + 11.25) % 360) / 22.5)].push(row);
  const peak = bins.reduce((best, bin, i) => (bin.length > bins[best].length ? i : best), 0),
    selected = bins[peak],
    x = selected.reduce((sum, r) => sum + Math.sin((r.direction * Math.PI) / 180), 0),
    y = selected.reduce((sum, r) => sum + Math.cos((r.direction * Math.PI) / 180), 0);
  return {
    ...common,
    direction: ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360,
    speed: mean(selected.map((r) => r.speed)),
    frequency: (selected.length / rows.length) * 100,
    calm: false,
    lightWind,
  };
}

function solve(context, options, degrees) {
  const origin = context.study.center,
    a = (degrees * Math.PI) / 180,
    dx = -Math.sin(a),
    dy = -Math.cos(a),
    toLocal = (p) => {
      const [x, y] = project(p, origin);
      return [x * dx + y * dy, -x * dy + y * dx];
    },
    toWorld = (p) => unproject([p[0] * dx - p[1] * dy, p[0] * dy + p[1] * dx], origin),
    ring = context.boundary.map(toLocal),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    cy = (Math.min(...ys) + Math.max(...ys)) / 2,
    span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.5;
  const n = 64,
    h = span / (n - 2),
    xmin = cx - span / 2 - h,
    ymin = cy - span / 2 - h,
    count = n * n,
    solid = new Uint8Array(count),
    ped = finite(Number(options.pedestrianHeight))
      ? clamp(Number(options.pedestrianHeight), 0.5, 3)
      : 1.5;
  const all = buildingsOf(context),
    supported = all.filter((f) => heightOf(f) !== null),
    assumed = options.climateDriven
      ? all.filter((f) => heightOf(f) === null && f.properties.building !== 'roof')
      : [],
    buildings = [...supported.filter((f) => heightOf(f) >= ped), ...assumed].map((f) =>
      f.geometry.coordinates.map((r) => r.map(toLocal)),
    );
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const p = [xmin + (x + 0.5) * h, ymin + (y + 0.5) * h];
      solid[y * n + x] = buildings.some(
        (r) => contains(p, r[0]) && !r.slice(1).some((hole) => contains(p, hole)),
      )
        ? 1
        : 0;
    }
  let f = new Float64Array(count * 9),
    next = new Float64Array(count * 9);
  for (let i = 0; i < count; i++)
    for (let q = 0; q < 9; q++) f[i * 9 + q] = equilibrium(q, 1, U, 0);
  const steps = clamp(Math.round(Number(options.steps) || n * 7), n * 3, 512),
    warm = Math.floor(steps * 0.7),
    sumX = new Float64Array(count),
    sumY = new Float64Array(count);
  let samples = 0,
    unstable = false;
  for (let t = 0; t < steps; t++) {
    next.fill(0);
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x;
        if (solid[i]) continue;
        const k = i * 9;
        let rho = 0,
          u = 0,
          v = 0;
        for (let q = 0; q < 9; q++) {
          const z = f[k + q];
          rho += z;
          u += z * X[q];
          v += z * Y[q];
        }
        u /= rho;
        v /= rho;
        if (!finite(rho) || rho < 0.5 || rho > 1.5 || Math.hypot(u, v) > 0.28) {
          unstable = true;
          break;
        }
        if (t >= warm) {
          sumX[i] += u;
          sumY[i] += v;
        }
        for (let q = 0; q < 9; q++) {
          const z = f[k + q] - (f[k + q] - equilibrium(q, rho, u, v)) / TAU,
            j = (y + Y[q]) * n + x + X[q];
          if (solid[j]) next[k + OP[q]] += z;
          else next[j * 9 + q] += z;
        }
      }
    if (unstable) break;
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const k = (y * n + x) * 9;
        if (solid[y * n + x]) continue;
        for (let q = 0; q < 9; q++) {
          const sx = x - X[q],
            sy = y - Y[q];
          if (sx === 0 || sy === 0 || sy === n - 1) next[k + q] = equilibrium(q, 1, U, 0);
          else if (sx === n - 1) next[k + q] = f[k + q];
        }
      }
    // Open reservoir boundaries: prescribed uniform equilibrium. Adjacent outlet
    // distributions use zero-gradient extrapolation, avoiding a reflected wall.
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (x === 0 || y === 0 || x === n - 1 || y === n - 1) {
          const k = (y * n + x) * 9;
          for (let q = 0; q < 9; q++)
            next[k + q] =
              x === n - 1 && y > 0 && y < n - 1
                ? next[(y * n + n - 2) * 9 + q]
                : equilibrium(q, 1, U, 0);
        }
    [f, next] = [next, f];
    if (t >= warm) samples++;
  }
  if (unstable || !samples) return { unstable: true };
  const cells = [],
    features = [];
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x,
        p = [xmin + (x + 0.5) * h, ymin + (y + 0.5) * h];
      if (solid[i] || !contains(p, ring)) continue;
      const u = sumX[i] / samples / U,
        v = sumY[i] / samples / U,
        value = Math.hypot(u, v),
        point = toWorld(p),
        square = [
          [p[0] - h / 2, p[1] - h / 2],
          [p[0] + h / 2, p[1] - h / 2],
          [p[0] + h / 2, p[1] + h / 2],
          [p[0] - h / 2, p[1] + h / 2],
          [p[0] - h / 2, p[1] - h / 2],
        ],
        clip = globalThis.polygonClipping.intersection([square], [ring]);
      if (!clip.length) continue;
      const polys = clip.map((poly) => poly.map((r) => r.map(toWorld)));
      cells.push({ point, vx: u * dx - v * dy, vy: u * dy + v * dx, value, size: h });
      features.push({
        type: 'Feature',
        geometry:
          polys.length === 1
            ? { type: 'Polygon', coordinates: polys[0] }
            : { type: 'MultiPolygon', coordinates: polys },
        properties: { kind: 'context-cell', value, size: h, windFrom: degrees },
      });
    }
  return {
    cells,
    features,
    n,
    steps,
    samples,
    missing: all.length - supported.length,
    assumed: assumed.length,
    obstacles: solid.reduce((s, v) => s + v, 0),
    derived: supported.filter(
      (f) =>
        f.properties.heightMethod?.includes('level') ||
        (!f.properties.height && !f.properties.height_m && f.properties['building:levels']),
    ).length,
  };
}

/** CPU-only synchronous solver; execute in the existing disposable worker.
 * Terminating that worker cancels computation without pending DOM/network state.
 */
export function computeWind(context, options = {}) {
  if (
    !context?.study?.center?.every(finite) ||
    context.boundary?.length < 4 ||
    !context.boundary?.every((p) => p?.length >= 2 && p.every(finite))
  )
    return unavailable('Select a valid site boundary first.');
  const extent = context.boundary.map((p) => project(p, context.study.center));
  if (
    Math.max(...extent.map((p) => p[0])) - Math.min(...extent.map((p) => p[0])) < 1 ||
    Math.max(...extent.map((p) => p[1])) - Math.min(...extent.map((p) => p[1])) < 1
  )
    return unavailable('The site boundary must have non-zero area and span at least one metre.');
  if (options.metric === 'lawson' || options.measure === 'lawson' || options.mode === 'comfort')
    return unavailable(
      'Validated comfort requires directional wind statistics and calibrated pedestrian wind predictions. This bounded 2D solver does not establish Lawson comfort.',
    );
  const date = options.date || context.date || context.climate?.date || null,
    dayClimate =
      options.climateDriven && date
        ? {
            ...context.climate,
            date,
            period: date,
            rows: (context.climate?.rows || []).filter((r) => r.date === date),
          }
        : context.climate;
  const climate = options.climateDriven ? prevailingWind(dayClimate) : null;
  if (options.climateDriven && !climate)
    return unavailable(
      'Wind records could not be loaded for ' +
        (date || 'the selected day') +
        '. Retry this weather date; no other day, typical year or arbitrary wind direction is substituted.',
    );
  if (climate?.calm)
    return baseResult('wind', 'Selected-day calm wind screening', {
      status: 'modelled',
      date,
      unit: 'm/s',
      features: contextGrid(context, 0, 225).map((c) =>
        gridFeature(c, 0, { measure: 'zero regional forced-flow screening', date }),
      ),
      stats: [
        item('Wind study day', date || climate.period),
        item('Regional wind speed', 0, 'm/s'),
        item('Valid regional hourly records', climate.records),
        item('Calm records', 100, '%'),
      ],
      method:
        'All supported regional hourly records for ' +
        climate.period +
        ' have zero wind speed. No arbitrary wind direction or moving particle field is generated.',
      limitations: [
        'Regional weather has zero resolved wind for this day. The screening displays zero externally forced flow, not measured pedestrian wind or absence of thermal convection.',
        'No local/inflow ratio is defined when inflow is zero.',
      ],
    });
  const direction = climate
      ? climate.direction
      : (((Number(options.direction) || 0) % 360) + 360) % 360,
    eight =
      options.directions === 8 || options.directions === 'all' || options.directionMode === 'eight',
    directions = eight ? Array.from({ length: 8 }, (_, i) => i * 45) : [direction],
    runs = directions.map((d) => solve(context, options, d));
  if (runs.some((r) => r.unstable))
    return unavailable(
      'The bounded lattice solver failed its numerical stability checks. Reduce obstacle blockage or choose a larger site. No unstable values are displayed.',
    );
  const first = runs[0],
    values = runs.flatMap((r) => r.cells.map((c) => c.value)),
    features = eight
      ? runs.flatMap((r, i) =>
          r.features.map((f) => ({ ...f, properties: { ...f.properties, directionIndex: i } })),
        )
      : first.features;
  return baseResult('wind', '2D pedestrian wind estimate', {
    status: 'modelled',
    date,
    unit: 'local / inflow speed',
    features,
    stats: [
      ...(climate
        ? [
            item('Prevailing wind from', climate.direction, '°'),
            item('Regional inflow for prevailing sector', climate.speed, 'm/s'),
            item('Prevailing-sector frequency', climate.frequency, '%'),
            item('Valid regional hourly records', climate.records),
            item('Wind source period', String(climate.period)),
          ]
        : []),
      item('Mean local / inflow speed', mean(values)),
      item('Wind-from directions', directions.length),
      item('Raster cells per direction', first.n * first.n),
      item('Solver steps per direction', first.steps),
      item('Missing-height footprints specified solid at pedestrian level', first.assumed),
      item('Missing-height buildings excluded', first.missing - first.assumed),
      item('Storey-derived heights', first.derived),
    ],
    rows: runs.map((r, i) =>
      item('Wind from ' + directions[i] + '° · mean ratio', mean(r.cells.map((c) => c.value))),
    ),
    animation: {
      type: 'field',
      pedestrianHeight: Math.max(0.5, Math.min(3, Number(options.pedestrianHeight) || 1.5)),
      cells: first.cells,
      direction,
      regionalWind: climate,
      referenceSpeed: climate?.speed ?? null,
      speedScale: climate ? Math.max(0.05, Math.min(3, climate.speed / 3)) : 1,
      velocityUnit: 'inflow-normalized east/north',
      directions: runs.map((r, i) => ({ direction: directions[i], cells: r.cells })),
      displayTime: 'Illustrative accelerated advection, not physical travel time',
    },
    method:
      (climate
        ? 'Automatic selected-day inflow from the most frequent ' +
          (climate.lightWind ? 'non-zero' : 'non-calm') +
          ' 22.5° sector in ' +
          climate.source +
          ' · ' +
          climate.period +
          '. Circular mean direction and sector-mean regional speed. '
        : '') +
      'Independent D2Q9 isothermal BGK lattice Boltzmann solver; bounce-back solid building slice at pedestrian height. Wind-from bearings convert to downstream motion. Uniform open reservoir boundaries, downstream zero-gradient outlet; domain padded 1.5× selected extent. Time-average final 30% of ' +
      first.steps +
      ' steps. Eight-direction mode returns separate fields, not a misleading vector average.',
    limitations: [
      ...(climate
        ? [
            'Regional wind records drive the inflow direction. Only the chosen local day and its supported hourly records are used, not an annual or typical-year wind rose. Past dates use reanalysis/archived model weather and current/future dates use forecast weather; this is not a live site measurement. Regional reference speed is not a calibrated pedestrian speed; heatmap remains a local/inflow ratio.',
          ]
        : []),
      'Modelled 2D horizontal flow estimate, not validated engineering CFD or certified Lawson comfort. No roof overtopping, tower downwash, turbulence closure, terrain or vegetation drag.',
      'Lattice inflow 0.045; relaxation time 0.85 (kinematic viscosity (tau−0.5)/3 in lattice units). Resolution-dependent numerical viscosity is not a calibrated atmospheric viscosity.',
      'Fine grid 64×64 cells; 96–512 steps per direction; no convergence claim. Ratios are relative to imposed inflow, not measured pedestrian m/s.',
      'Obstacle rasterization can omit narrow buildings. Clipped ground cells use centre sampling; facade boundaries remain raster approximations.',
      ...(first.assumed
        ? [
            first.assumed +
              ' footprints with unknown heights specified solid at pedestrian level only. This creates no invented roof height and excludes building=roof canopies. Porosity is not documented.',
          ]
        : first.missing
          ? [
              'Unknown building heights excluded; results can overestimate flow through unmapped obstacles.',
            ]
          : []),
      ...(first.derived ? ['Storey-derived heights use 3 metres per storey.'] : []),
    ],
  });
}
