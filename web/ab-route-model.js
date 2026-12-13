import { nearestNetwork, shortestTree } from './context-network.js';
import { defaultOrigin } from './travel-origin.js';
import { distance } from './geometry.js';
const reverse = (g, e) => g.nodes.get(e.b).edges.some((l) => l.to === e.a && l.e.id === e.id);
export function defaultABPoints(g, boundary, center) {
  if (!g.edges.length) throw Error('No mapped walkable network is available in this boundary.');
  const middle = defaultOrigin(boundary, center),
    nodes = [...g.nodes.values()].filter((n) => n.edges.length);
  nodes.sort((a, b) => distance(a.coord, middle) - distance(b.coord, middle));
  const a = nodes[0];
  if (!a) throw Error('No connected walking route is available.');
  const tree = shortestTree(g, a.id),
    candidates = [...tree.dist].filter(([, d]) => d > 1);
  candidates.sort((a, b) => Math.abs(a[1] - 350) - Math.abs(b[1] - 350));
  if (!candidates.length) throw Error('The nearest mapped walking component has no valid route.');
  return { a: a.coord, b: g.nodes.get(candidates[0][0]).coord };
}
export function routeBetweenAB(g, a, b) {
  const start = nearestNetwork(g, a),
    end = nearestNetwork(g, b);
  if (!start.edge || !end.edge || start.distance > 150 || end.distance > 150)
    throw Error('Place A and B within 150 m of a mapped walkable segment.');
  const e = start.edge,
    seeds = new Map([[e.b, (1 - start.t) * e.length]]);
  if (reverse(g, e) || start.t < 1e-8) seeds.set(e.a, start.t * e.length);
  const target = end.edge,
    ends = new Map([[target.a, end.t * target.length]]);
  if (reverse(g, target) || end.t > 1 - 1e-8) ends.set(target.b, (1 - end.t) * target.length);
  const tree = shortestTree(g, seeds);
  let best = Infinity,
    last = null,
    direct = false;
  if (e.id === target.id && (end.t >= start.t || reverse(g, e))) {
    best = Math.abs(end.t - start.t) * e.length;
    direct = true;
  }
  for (const [id, extra] of ends) {
    const value = (tree.dist.get(id) ?? Infinity) + extra;
    if (value < best) {
      best = value;
      last = id;
      direct = false;
    }
  }
  if (!Number.isFinite(best))
    throw Error(
      'No connected walking route links A and B. Disconnected crossings are not joined automatically.',
    );
  if (best < 0.1) throw Error('Separate A and B to create a walking route.');
  let coordinates;
  if (direct) coordinates = [start.point, end.point];
  else {
    const path = [];
    let node = last;
    while (tree.prev.has(node)) {
      const previous = tree.prev.get(node);
      path.unshift(g.nodes.get(node).coord);
      node = previous.from;
    }
    coordinates = [start.point, g.nodes.get(node).coord, ...path, end.point];
  }
  coordinates = coordinates.filter((p, i) => !i || distance(p, coordinates[i - 1]) > 0.001);
  return {
    a: start.point,
    b: end.point,
    length: best,
    minutes: best / (g.speed || 80),
    snapDistances: [start.distance, end.distance],
    geometry: { type: 'LineString', coordinates },
    method:
      'Shortest mapped walking-network route. Foot access and one-way restrictions retained; no invented links at unjoined crossings. Endpoints snap within 150 m. Off-network connectors are excluded from distance.',
  };
}
