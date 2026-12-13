import { clipSegment } from './boundary.js';
import './vendor/flatbush.js';
import { graph } from './network.js';
import { project } from './geometry.js';
import { heightAudit, heightEvidence } from './academic-protocol.js';
// Packed source index + directed half-edge topology. No fabricated street links or planar faces.
export function indexScene({ data, sourceData, study, boundary }, progress = () => {}) {
  const features = sourceData?.features || data.features,
    items = [];
  const coordinates = (g) =>
    g?.type === 'GeometryCollection'
      ? g.geometries.flatMap(coordinates)
      : g?.coordinates?.flat(Infinity) || [];
  for (let i = 0; i < features.length; i++) {
    const a = coordinates(features[i].geometry),
      points = [];
    for (let j = 0; j < a.length; j += 2)
      if (Number.isFinite(a[j]) && Number.isFinite(a[j + 1]))
        points.push(project([a[j], a[j + 1]], study.center));
    if (points.length)
      items.push({
        feature: i,
        bounds: [
          Math.min(...points.map((p) => p[0])),
          Math.min(...points.map((p) => p[1])),
          Math.max(...points.map((p) => p[0])),
          Math.max(...points.map((p) => p[1])),
        ],
      });
  }
  progress(1, 3, 'Indexing source bounds');
  const index = items.length ? new globalThis.Flatbush(items.length) : null;
  if (index) {
    for (const item of items) index.add(...item.bounds);
    index.finish();
  }
  const localRing = boundary?.map((p) => project(p, study.center));
  const g = graph(features, null, [], study.center, false),
    nodes = [...g.nodes.values()],
    byID = new Map(nodes.map((n, i) => [n.id, i])),
    xy = new Float32Array(nodes.length * 2);
  nodes.forEach((n, i) => xy.set(project(n.coord, study.center), i * 2));
  const edges = new Uint32Array(g.edges.length * 4),
    next = new Int32Array(g.edges.length * 2).fill(-1),
    outgoing = nodes.map(() => []),
    lengths = new Float32Array(g.edges.length),
    allowed = new Uint8Array(g.edges.length * 2),
    insideLengths = new Float32Array(g.edges.length);
  g.edges.forEach((e, i) => {
    const a = byID.get(e.a),
      b = byID.get(e.b);
    edges.set([a, b, b, a], i * 4);
    lengths[i] = e.length;
    allowed[i * 2] = 1;
    allowed[i * 2 + 1] = g.nodes.get(e.b).edges.some((v) => v.e === e && v.to === e.a) ? 1 : 0;
    const ring = localRing;
    insideLengths[i] = ring
      ? clipSegment(
          project(e.coords[0], study.center),
          project(e.coords[1], study.center),
          ring,
        ).reduce((n, s) => n + (s.hi - s.lo) * e.length, 0)
      : e.length;
    outgoing[a].push(i * 2);
    outgoing[b].push(i * 2 + 1);
  });
  for (const fan of outgoing)
    fan.sort((a, b) => {
      const angle = (h) =>
        Math.atan2(
          xy[edges[h * 2 + 1] * 2 + 1] - xy[edges[h * 2] * 2 + 1],
          xy[edges[h * 2 + 1] * 2] - xy[edges[h * 2] * 2],
        );
      return angle(a) - angle(b);
    });
  for (let h = 0; h < next.length; h++) {
    const fan = outgoing[edges[h * 2 + 1]],
      t = fan.indexOf(h ^ 1);
    next[h] = fan[(t - 1 + fan.length) % fan.length] ?? -1;
  }
  progress(2, 3, 'Building source-supported street topology');
  const heightStates = new Uint8Array(features.length);
  features.forEach(
    (f, i) =>
      (heightStates[i] =
        f.properties?.kind === 'building'
          ? { reported: 1, estimated: 2, missing: 3 }[heightEvidence(f.properties).state]
          : 0),
  );
  progress(3, 3, 'Transferring indexed evidence');
  const reach = networkCatchments(g, study.center, localRing);
  return {
    reach,
    spatialIndex: index?.data || null,
    featureIndices: new Uint32Array(items.map((i) => i.feature)),
    nodes: xy,
    halfEdges: edges,
    nextHalfEdge: next,
    edgeLengths: lengths,
    allowedHalfEdges: allowed,
    insideLengths,
    streetIDs: g.edges.map((e) => String(e.feature)),
    heightStates,
    audit: heightAudit(data.features),
    counts: {
      sourceFeatures: features.length,
      streetNodes: nodes.length,
      streetEdges: insideLengths.filter((v) => v > 0).length,
      contextEdges: g.edges.length,
    },
    method:
      'Flatbush packed R-tree; source-node/coordinate street topology with directed twin/next half-edges. Crossings without shared mapped nodes are not specified connected.',
  };
}

function networkCatchments(g, origin, ring) {
  const nodes = [...g.nodes.values()];
  let source = null,
    snap = Infinity;
  for (const n of nodes) {
    const p = project(n.coord, origin),
      d = Math.hypot(...p);
    if (d < snap) {
      snap = d;
      source = n.id;
    }
  }
  if (!source || snap > 150)
    return {
      supported: false,
      reason: 'No mapped walking node within 150m of the selected origin.',
    };
  const dist = new Map([[source, snap]]),
    heap = [[snap, source]],
    push = (item) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i) {
        const j = (i - 1) >> 1;
        if (heap[j][0] <= item[0]) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = item;
    },
    pop = () => {
      const first = heap[0],
        last = heap.pop();
      if (heap.length) {
        let i = 0;
        heap[0] = last;
        for (;;) {
          let j = i * 2 + 1;
          if (j >= heap.length) break;
          if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++;
          if (heap[j][0] >= last[0]) break;
          heap[i] = heap[j];
          i = j;
        }
        heap[i] = last;
      }
      return first;
    };
  while (heap.length) {
    const [d, id] = pop();
    if (d !== dist.get(id) || d > 1200) continue;
    for (const { to, e } of g.nodes.get(id).edges) {
      const next = d + e.length;
      if (next <= 1200 && next < (dist.get(to) ?? Infinity)) {
        dist.set(to, next);
        push([next, to]);
      }
    }
  }
  const curves = [];
  for (const budget of [0, 200, 400, 600, 800, 1000, 1200]) {
    let metres = 0;
    for (const e of g.edges) {
      const forward = Math.max(0, Math.min(1, (budget - (dist.get(e.a) ?? Infinity)) / e.length)),
        reverse = g.nodes.get(e.b).edges.some((v) => v.e === e && v.to === e.a)
          ? Math.max(0, Math.min(1, (budget - (dist.get(e.b) ?? Infinity)) / e.length))
          : 0,
        intervals =
          forward + reverse >= 1
            ? [{ lo: 0, hi: 1 }]
            : [
                { lo: 0, hi: forward },
                { lo: 1 - reverse, hi: 1 },
              ];
      const a = project(e.coords[0], origin),
        b = project(e.coords[1], origin),
        inside = ring ? clipSegment(a, b, ring) : [{ lo: 0, hi: 1 }];
      for (const x of intervals)
        for (const y of inside)
          metres += Math.max(0, Math.min(x.hi, y.hi) - Math.max(x.lo, y.lo)) * e.length;
    }
    curves.push({ budgetMetres: budget, reachableCaseLengthMetres: metres });
  }
  return {
    supported: true,
    snapMetres: snap,
    origin: origin.slice(),
    curves,
    method:
      'Mapped walking graph with buffered connectivity; centre-to-nearest-node connector ≤150m included in budget; exact reachable edge portions clipped to case boundary. 400/800m are network budgets, not circular area or measured journeys.',
  };
}
