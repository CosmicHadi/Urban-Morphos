import { distance } from './geometry.js';
import { exposure } from './solar.js';
export function walkable(p) {
  return (
    p.foot !== 'no' &&
    p.access !== 'private' &&
    !(p.access === 'no' && !['yes', 'designated'].includes(p.foot)) &&
    !['motorway', 'motorway_link', 'construction', 'proposed'].includes(p.highway)
  );
}
export function graph(features, s, buildings, origin, withExposure = true) {
  let nodes = new Map(),
    edges = [];
  for (let f of features) {
    let p = f.properties;
    if (p.kind !== 'road' || f.geometry.type !== 'LineString' || !walkable(p)) continue;
    const c = f.geometry.coordinates;
    for (let i = 1; i < c.length; i++) {
      const key = (j) =>
        p.nodes?.[j] ? String(p.nodes[j]) : c[j].map((x) => x.toFixed(7)).join(',');
      let a = key(i - 1),
        b = key(i),
        length = distance(c[i - 1], c[i]);
      if (length < 0.01) continue;
      for (let [id, coord] of [
        [a, c[i - 1]],
        [b, c[i]],
      ])
        if (!nodes.has(id)) nodes.set(id, { id, coord, edges: [] });
      let e = {
        id: edges.length,
        a,
        b,
        length,
        feature: f.id,
        coords: [c[i - 1], c[i]],
        ...(withExposure
          ? exposure(c[i - 1], c[i], s, buildings, origin)
          : { shade: 0, exposure: 0 }),
      };
      edges.push(e);
      nodes.get(a).edges.push({ to: b, e });
      if (p['oneway:foot'] !== 'yes') nodes.get(b).edges.push({ to: a, e });
    }
  }
  return { nodes, edges };
}
export function nearest(g, p) {
  let best = null,
    d = Infinity;
  for (let n of g.nodes.values()) {
    let v = distance(p, n.coord);
    if (v < d) {
      d = v;
      best = n.id;
    }
  }
  return { id: best, distance: d };
}
export function search(g, start, end, penalty = 0, max = Infinity) {
  let dist = new Map([[start, 0]]),
    prev = new Map(),
    todo = new Set([start]);
  while (todo.size) {
    let u = null,
      v = Infinity;
    for (let t of todo)
      if (dist.get(t) < v) {
        u = t;
        v = dist.get(t);
      }
    todo.delete(u);
    if (v > max) break;
    if (u === end) break;
    for (let { to, e } of g.nodes.get(u)?.edges || []) {
      let n = v + e.length * (1 + penalty * e.exposure);
      if (n <= max && n < (dist.get(to) ?? Infinity)) {
        dist.set(to, n);
        prev.set(to, { node: u, e });
        todo.add(to);
      }
    }
  }
  if (end == null) return { dist };
  if (!dist.has(end)) return null;
  let path = [],
    u = end;
  while (u !== start) {
    let p = prev.get(u);
    if (!p) return null;
    path.unshift(p.e);
    u = p.node;
  }
  let length = path.reduce((a, e) => a + e.length, 0),
    shade = length ? path.reduce((a, e) => a + e.length * e.shade, 0) / length : 0,
    exposed = path.reduce((a, e) => a + e.length * e.exposure, 0);
  return { path, length, shade, exposed, cost: dist.get(end), minutes: length / 80 };
}
export function lineCollection(route, color) {
  return {
    type: 'FeatureCollection',
    features: route
      ? route.path.map((e) => ({
          type: 'Feature',
          properties: { color },
          geometry: { type: 'LineString', coordinates: e.coords },
        }))
      : [],
  };
}
