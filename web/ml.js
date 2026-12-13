import { median } from './geometry.js';
export function clusterProfiles(features, result) {
  const byId = new Map(features.map((f) => [f.id, f]));
  return result.counts.map((count, group) => {
    const members = result.ids
      .filter((_, i) => result.labels[i] === group)
      .map((id) => byId.get(id))
      .filter(Boolean);
    const angles = members
      .map((f) => f.properties.metrics.orientation?.value)
      .filter(Number.isFinite)
      .map((a) => (a * Math.PI) / 90);
    const sx = angles.reduce((s, a) => s + Math.sin(a), 0),
      cx = angles.reduce((s, a) => s + Math.cos(a), 0);
    const direction =
      angles.length && Math.hypot(sx, cx) / angles.length >= 0.1
        ? ((((Math.atan2(sx, cx) * 90) / Math.PI) % 180) + 180) % 180
        : null;
    return {
      count,
      share: result.ids.length ? (count / result.ids.length) * 100 : 0,
      medianArea: median(members.map((f) => f.properties.metrics.area?.value)),
      direction,
    };
  });
}
export function diagnostics(features) {
  const buildings = features.filter((f) => f.properties.kind === 'building');
  const vals = buildings
    .map((f) => f.properties.metrics.area?.value)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const q = (p) => vals[Math.floor((vals.length - 1) * p)] ?? 0,
    q1 = q(0.25),
    q3 = q(0.75),
    iqr = q3 - q1;
  return {
    n: buildings.length,
    missingHeight: buildings.filter((f) => f.properties.metrics.height.value === null).length,
    medianArea: median(vals),
    outliers: buildings
      .filter((f) => {
        let a = f.properties.metrics.area?.value;
        return a < q1 - 1.5 * iqr || a > q3 + 1.5 * iqr;
      })
      .map((f) => f.id),
    method: 'Tukey 1.5×IQR footprint-area flags; flags require geometry inspection',
  };
}
export function kmeans(features, k = 3, seed = 41) {
  const rows = features
    .filter(
      (f) => f.properties.kind === 'building' && Number.isFinite(f.properties.metrics.area?.value),
    )
    .map((f) => {
      let a = f.properties.metrics.area.value,
        o = (f.properties.metrics.orientation.value * Math.PI) / 180;
      return { id: f.id, x: [Math.log1p(a), Math.sin(2 * o), Math.cos(2 * o)] };
    });
  if (rows.length < k) return { error: 'No Data: fewer observations than requested clusters' };
  const mean = [0, 1, 2].map((j) => rows.reduce((s, r) => s + r.x[j], 0) / rows.length),
    sd = mean.map(
      (m, j) => Math.sqrt(rows.reduce((s, r) => s + (r.x[j] - m) ** 2, 0) / rows.length) || 1,
    ),
    xs = rows.map((r) => r.x.map((v, j) => (v - mean[j]) / sd[j]));
  let state = seed >>> 0,
    rand = () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 4294967296;
    };
  let best;
  for (let restart = 0; restart < 8; restart++) {
    let ids = [];
    while (ids.length < k) {
      let n = Math.floor(rand() * rows.length);
      if (!ids.includes(n)) ids.push(n);
    }
    let centers = ids.map((i) => [...xs[i]]),
      labels = [];
    for (let it = 0; it < 100; it++) {
      let next = xs.map((x) => {
        let ds = centers.map((c) => x.reduce((s, v, j) => s + (v - c[j]) ** 2, 0));
        return ds.indexOf(Math.min(...ds));
      });
      if (next.every((v, i) => v === labels[i])) break;
      labels = next;
      centers = centers.map((c, j) => {
        let m = xs.filter((_, i) => labels[i] === j);
        return m.length
          ? c.map((_, h) => m.reduce((s, x) => s + x[h], 0) / m.length)
          : [...xs[Math.floor(rand() * xs.length)]];
      });
    }
    let inertia = xs.reduce(
      (s, x, i) => s + x.reduce((v, a, j) => v + (a - centers[labels[i]][j]) ** 2, 0),
      0,
    );
    if (!best || inertia < best.inertia) best = { labels, centers, inertia };
  }
  return {
    ...best,
    ids: rows.map((r) => r.id),
    k,
    seed,
    features: ['log footprint area', 'sin(2×orientation)', 'cos(2×orientation)'],
    counts: Array.from({ length: k }, (_, j) => best.labels.filter((x) => x === j).length),
    method:
      'Standardised geometry features; seeded k-means, 8 restarts; buildings as observations. Not full nine-variable morphology clustering.',
  };
}
