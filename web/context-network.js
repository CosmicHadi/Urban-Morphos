import {
  roadsOf,
  featuresOf,
  buildingsOf,
  pointOf,
  observed,
  featureLength,
  featureArea,
  baseResult,
  valueFeature,
  mean,
  finite,
  contains,
  project,
  unproject,
} from './context-core.js';
import { graph, nearest, search, walkable } from './network.js';

const speeds = { walking: 80, cycling: 250, driving: 500 };
const modeName = (m) =>
  ({ walk: 'walking', drive: 'driving', bike: 'cycling' })[m] || m || 'walking';
const lim =
  'Graph uses supplied road vertices/shared node IDs only; unjoined crossings are not invented. Boundary truncation and missing mapped paths affect results. No live traffic or timetable data.';
export function movementGraph(context, options = {}) {
  const requested = modeName(options.network || options.travel || options.mode),
    mode = speeds[requested] ? requested : 'walking',
    includePrivate = options.includePrivate === true;
  let segments = 0;
  const roads = roadsOf({
    ...context,
    features: context.sourceFeatures?.length ? context.sourceFeatures : context.features,
  })
    .filter((f) => {
      const p = f.properties,
        footOverride = mode === 'walking' && ['yes', 'designated'].includes(p.foot);
      if (!p.highway) return false;
      if (!includePrivate && !footOverride && ['private', 'no'].includes(p.access)) return false;
      if (mode === 'walking')
        return walkable({ ...p, ...(includePrivate || footOverride ? { access: 'yes' } : {}) });
      if (mode === 'cycling')
        return (
          p.bicycle !== 'no' &&
          !['motorway', 'motorway_link', 'steps', 'construction', 'proposed'].includes(p.highway)
        );
      return (
        !['no', 'private'].includes(p.motor_vehicle || p.motorcar) &&
        ![
          'footway',
          'pedestrian',
          'path',
          'cycleway',
          'steps',
          'bridleway',
          'construction',
          'proposed',
        ].includes(p.highway)
      );
    })
    .map((f) => {
      const p = { ...f.properties, foot: 'yes', access: 'yes' };
      if (mode !== 'walking' && ['motorway', 'motorway_link'].includes(p.highway))
        p.highway = 'primary';
      let coords = f.geometry.coordinates,
        nodes = p.nodes;
      if (mode !== 'walking') {
        if (p.oneway === '-1') {
          coords = [...coords].reverse();
          if (nodes) nodes = [...nodes].reverse();
        }
        p['oneway:foot'] =
          p.oneway === 'yes' || p.oneway === '1' || p.oneway === '-1' || p.junction === 'roundabout'
            ? 'yes'
            : 'no';
        if (mode === 'cycling' && p['oneway:bicycle'] === 'no') p['oneway:foot'] = 'no';
      }
      return {
        ...f,
        properties: { ...p, nodes },
        geometry: { ...f.geometry, coordinates: coords },
      };
    });
  const g = graph(roads, null, [], context.study.center, false);
  g.origin = context.study.center;
  g.mode = mode;
  g.speed =
    mode === 'walking' && Number.isFinite(context.walkingSpeed)
      ? Math.max(10, Math.min(200, context.walkingSpeed))
      : speeds[mode] || 80;
  g.sourceRoads = roads;
  g.truncated = false;
  return g;
}
export function nearestNetwork(g, point) {
  if (!g.origin) return { ...nearest(g, point), edge: null };
  const p = project(point, g.origin);
  let best = { edge: null, distance: Infinity, t: 0 };
  for (const edge of g.edges) {
    const a = project(edge.coords[0], g.origin),
      b = project(edge.coords[1], g.origin),
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))),
      q = [a[0] + t * dx, a[1] + t * dy],
      distance = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (distance < best.distance)
      best = { edge, t, distance, point: unproject(q, g.origin), id: t < 0.5 ? edge.a : edge.b };
  }
  return best;
}
const reverseEdge = (g, e) =>
  g.nodes.get(e.b).edges.some((link) => link.to === e.a && link.e.id === e.id);
export function graphReach(g, origin, minutes = 15) {
  const snap = nearestNetwork(g, origin),
    budget = Math.max(0, Number(minutes) || 0) * g.speed;
  if (!snap.edge || snap.distance > 150 || snap.distance > budget)
    return { dist: new Map(), snap, budget, edges: [] };
  const edge = snap.edge,
    seeds = new Map([[edge.b, (1 - snap.t) * edge.length]]);
  if (reverseEdge(g, edge)) seeds.set(edge.a, snap.t * edge.length);
  if (snap.t < 1e-8) seeds.set(edge.a, 0);
  const { dist } = shortestTree(g, seeds, budget - snap.distance),
    edges = g.edges.filter((e) => {
      const a = dist.get(e.a),
        b = dist.get(e.b);
      return (
        (finite(a) && a + e.length <= budget - snap.distance + 1e-6) ||
        (finite(b) && b + e.length <= budget - snap.distance + 1e-6 && reverseEdge(g, e))
      );
    });
  return { dist, snap, budget, edges };
}
export function targetMinutes(g, reach, point) {
  const end = nearestNetwork(g, point);
  if (!end.edge || end.distance > 150 || !reach.snap.edge) return null;
  const e = end.edge,
    candidates = [];
  if (finite(reach.dist.get(e.a))) candidates.push(reach.dist.get(e.a) + end.t * e.length);
  if (reverseEdge(g, e) && finite(reach.dist.get(e.b)))
    candidates.push(reach.dist.get(e.b) + (1 - end.t) * e.length);
  if (e.id === reach.snap.edge.id && (end.t >= reach.snap.t || reverseEdge(g, e)))
    candidates.push(Math.abs(end.t - reach.snap.t) * e.length);
  const total = reach.snap.distance + Math.min(...candidates) + end.distance;
  return finite(total) && total <= reach.budget + 1e-6 ? total / g.speed : null;
}
const edgeFeature = (e, v, extra = {}) => ({
  type: 'Feature',
  id: String(e.feature) + ':' + e.coords.map((p) => p.map((v) => v.toFixed(7)).join(',')).join('|'),
  properties: {
    streetId: e.feature,
    segmentKey:
      String(e.feature) + ':' + e.coords.map((p) => p.map((v) => v.toFixed(7)).join(',')).join('|'),
    value: v,
    ...extra,
  },
  geometry: { type: 'LineString', coordinates: e.coords },
});
const stat = (label, value, unit) => ({ label, value, ...(unit ? { unit } : {}) });
const sampleNodes = (g) => {
  const ns = [...g.nodes.values()],
    stride = Math.max(1, Math.ceil(ns.length / 40));
  return ns.filter((_, i) => i % stride === 0).slice(0, 40);
};
function result(id, title, g, props = {}) {
  const r = baseResult(id, title, { ...props });
  r.limitations = [
    ...(props.limitations || [lim]),
    ...(g.truncated
      ? ['Road calculation capped at 2,500 supplied features and 4,000 segments.']
      : []),
  ];
  return r;
}
export function computeMovement(id, context, options = {}) {
  const r = computeMovementRaw(id, context, options);
  for (const f of r.features) if (!finite(f.properties.value)) delete f.properties.value;
  return r;
}
function computeMovementRaw(id, context, options = {}) {
  if (id === 'pedflow' || id === 'carflow') return flow(id, context, options);
  const g = movementGraph(context, options),
    mode = g.mode;
  if (id === 'parking') return parking(context, options);
  if (id === 'transit') return transit(context, options);
  if (id === 'cycling') return cycling(context, options);
  if (!g.edges.length)
    return result(id, id, g, {
      status: 'unavailable',
      method: 'No eligible connected road segments for selected travel mode.',
      stats: [stat('Eligible network length', 0, 'm')],
    });
  if (id === 'isochrones') {
    const origin = options.origin;
    if (!Array.isArray(origin) || !origin.every(finite))
      return result(id, 'Network isochrone', g, {
        status: 'unavailable',
        method: 'Select a map point to calculate travel reach.',
      });
    const minutes = Math.min(60, Math.max(1, Number(options.minutes) || 15)),
      r = graphReach(g, origin, minutes);
    return result(id, 'Network isochrone', g, {
      status: 'modelled',
      unit: 'min',
      features: r.edges.map((e) => {
        const forward = r.dist.get(e.a),
          backward = reverseEdge(g, e) ? r.dist.get(e.b) : undefined,
          mid = Math.min(
            finite(forward) ? forward + e.length / 2 : Infinity,
            finite(backward) ? backward + e.length / 2 : Infinity,
            e.id === r.snap.edge?.id && (r.snap.t <= 0.5 || reverseEdge(g, e))
              ? Math.abs(0.5 - r.snap.t) * e.length
              : Infinity,
          );
        return edgeFeature(e, (r.snap.distance + mid) / g.speed);
      }),
      stats: [
        stat('Reachable complete segments', r.edges.length),
        stat(
          'Reachable length',
          r.edges.reduce((s, e) => s + e.length, 0),
          'm',
        ),
        stat('Travel allowance', minutes, 'min'),
      ],
      method: `Directed ${mode} graph reach at ${g.speed} m/min; connectors included, maximum 150 m snap. Only fully reachable edges are drawn. Map values are directed time to segment midpoint including the origin connector, not a false straight-line catchment.`,
      limitations: [
        lim,
        'Uniform scenario speed; no crossings delay, gradients, congestion or turn penalties.',
      ],
    });
  }
  if (id === 'syntax') return syntax(g, options);

  return result(id, id, g, {
    status: 'unavailable',
    method: 'Unknown movement analysis identifier.',
  });
}
function syntax(g, options) {
  const radius = Math.min(10000, Math.max(1, Number(options.radius) || 800)),
    origins = [...g.nodes.values()],
    scores = new Map(),
    choices = new Map();
  let pairs = 0;
  const selected =
      options.metricMeasure || options.measure || options.display || options.mode || 'integration',
    measure = ['reach', 'integration', 'choice'].includes(selected) ? selected : 'integration';
  for (const start of origins) {
    const tree = shortestTree(g, start.id, radius),
      ds = [...tree.dist.values()].filter((d) => d > 0);
    scores.set(start.id, {
      reach: ds.length,
      integration: ds.length ? (ds.length / ds.reduce((a, b) => a + b, 0)) * 1000 : 0,
    });
    if (measure === 'choice') {
      // Reverse accumulated dependencies on an equal-cost predecessor DAG (Brandes).
      const dependency = new Map();
      for (const id of [...tree.dist.keys()].sort((a, b) => tree.dist.get(b) - tree.dist.get(a))) {
        if (id === start.id) continue;
        pairs++;
        const mass = 1 + (dependency.get(id) || 0),
          ways = tree.sigma.get(id) || 1;
        for (const link of tree.parents.get(id) || []) {
          const share = (mass * (tree.sigma.get(link.from) || 1)) / ways;
          choices.set(link.edge.id, (choices.get(link.edge.id) || 0) + share);
          dependency.set(link.from, (dependency.get(link.from) || 0) + share);
        }
      }
    }
  }
  const features = g.edges.map((e) => {
    const ss = [scores.get(e.a), scores.get(e.b)].filter(Boolean);
    return edgeFeature(
      e,
      measure === 'choice'
        ? pairs
          ? ((choices.get(e.id) || 0) / pairs) * 100
          : 0
        : mean(ss.map((v) => v[measure === 'reach' ? 'reach' : 'integration'])),
      { segment: e.id, measure, radius },
    );
  });
  return result('syntax', 'Metric network structure', g, {
    status: 'modelled',
    unit:
      measure === 'choice' ? '% routed pairs' : measure === 'reach' ? 'reachable nodes' : '1/km',
    features,
    stats: [
      stat('Analysed origins', origins.length),
      stat('Network nodes', g.nodes.size),
      stat('Origin coverage', 100, '%'),
      stat('Radius', radius, 'm'),
    ],
    method:
      measure === 'choice'
        ? 'Directed shortest-path edge usage across every network-node origin within the metric radius; equal-distance alternatives share demand. Value is percentage of reachable ordered pairs, not NACH.'
        : measure === 'reach'
          ? 'Reachable graph-node count within the metric radius, calculated at every vertex and averaged at segment endpoints.'
          : 'Inverse mean reachable metric distance from every graph vertex, averaged at segment endpoints; 1/km, not NAIN or angular integration.',
    limitations: [
      lim,
      'Metric reach depends on source segmentation. Network-boundary clipping affects edge values. No measured movement is implied.',
    ],
  });
}
// Independent all-or-nothing demand assignment; no reference coefficients reused.
const sampleHash = (i) => {
  let x = Math.imul(i ^ (i >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};
export function shortestTree(g, start, max = Infinity) {
  const seeds = start instanceof Map ? start : new Map([[start, 0]]),
    dist = new Map([...seeds].filter(([, cost]) => cost <= max)),
    prev = new Map(),
    parents = new Map(),
    sigma = new Map([...dist.keys()].map((id) => [id, 1])),
    heap = [...dist].map(([id, cost]) => [cost, id]).sort((a, b) => a[0] - b[0]);
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= item[0]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = item;
  };
  const pop = () => {
    const first = heap[0],
      last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let c = i * 2 + 1;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = last;
    }
    return first;
  };
  while (heap.length) {
    const [cost, id] = pop();
    if (cost !== dist.get(id)) continue;
    for (const link of g.nodes.get(id).edges) {
      const next = cost + link.e.length;
      if (next > max) continue;
      const old = dist.get(link.to) ?? Infinity;
      if (next < old - 1e-7) {
        dist.set(link.to, next);
        prev.set(link.to, { from: id, edge: link.e });
        parents.set(link.to, [{ from: id, edge: link.e }]);
        sigma.set(link.to, sigma.get(id) || 1);
        push([next, link.to]);
      } else if (Math.abs(next - old) <= 1e-7) {
        parents.get(link.to)?.push({ from: id, edge: link.e });
        sigma.set(link.to, (sigma.get(link.to) || 0) + (sigma.get(id) || 1));
      }
    }
  }
  return { dist, prev, parents, sigma };
}
function demandOrigins(context, g, limit) {
  const inBoundary = (p) => !context.boundary?.length || contains(p, context.boundary),
    eligible = featuresOf(context).filter((f) => {
      const p = f.properties || {};
      return (
        p.kind === 'building' ||
        p.building ||
        p.amenity ||
        p.shop ||
        p.office ||
        p.public_transport ||
        p.highway === 'bus_stop'
      );
    }),
    mapped = [];
  for (const f of eligible) {
    const p = pointOf(f);
    if (!p?.every(finite) || !inBoundary(p)) continue;
    const n = nearestNetwork(g, p);
    if (n.id !== null && n.distance <= 150)
      mapped.push({ id: n.id, point: p, source: f.id ?? mapped.length });
  }
  const hasMappedPair = new Set(mapped.map((p) => p.id)).size >= 2;
  const candidates = hasMappedPair
      ? mapped
      : [...g.nodes.values()]
          .filter((n) => inBoundary(n.coord))
          .map((n) => ({ id: n.id, point: n.coord, source: n.id })),
    byNode = new Map();
  for (const candidate of candidates) {
    const old = byNode.get(candidate.id);
    if (old) old.weight++;
    else byNode.set(candidate.id, { ...candidate, weight: 1 });
  }
  const nodes = [...byNode.values()],
    components = new Map(),
    members = [];
  for (const node of g.nodes.values())
    if (!components.has(node.id)) {
      const id = members.length,
        stack = [node.id],
        part = [];
      components.set(node.id, id);
      while (stack.length) {
        const n = stack.pop();
        part.push(n);
        for (const link of g.nodes.get(n).edges)
          if (!components.has(link.to)) {
            components.set(link.to, id);
            stack.push(link.to);
          }
      }
      members.push(part);
    }
  // Sampling is only a routing-performance approximation; full candidate mass is retained.
  const stride = Math.max(1, Math.ceil(nodes.length / limit)),
    origins = [];
  for (let i = 0; i < nodes.length; i += stride) {
    const group = nodes.slice(i, i + stride),
      partition = new Map();
    for (const n of group) {
      const comp = components.get(n.id);
      if (!partition.has(comp)) partition.set(comp, []);
      partition.get(comp).push(n);
    }
    for (const part of partition.values())
      origins.push({ ...part[0], weight: part.reduce((n, p) => n + p.weight, 0) });
  }
  return {
    origins,
    source: hasMappedPair
      ? 'mapped building/activity features snapped within 150 m'
      : 'eligible network vertices (no adequate mapped origin pair)',
    eligible: candidates.length,
    unique: nodes.length,
    sampled: nodes.length > origins.length,
  };
}
export function flowTimeFactor(hour, options = {}) {
  if (
    finite(Number(options.timeFactor)) &&
    options.timeFactor !== '' &&
    options.timeFactor !== null
  )
    return Math.max(0, Math.min(10, Number(options.timeFactor)));
  return hour < 6 ? 0.25 : hour < 10 ? 1.5 : hour < 16 ? 1 : hour < 20 ? 1.4 : 0.5;
}
function flow(id, context, options) {
  const isCar = id === 'carflow',
    g = movementGraph(context, {
      ...options,
      network: isCar ? 'driving' : 'walking',
      travel: isCar ? 'driving' : 'walking',
      mode: isCar ? 'driving' : 'walking',
    }),
    attr = isCar
      ? ['vehicle_flow', 'traffic_count', 'aadt']
      : ['pedestrian_flow', 'pedestrian_count', 'footfall'];
  const measured = g.sourceRoads
    .map((f) => ({ f, v: observed(f.properties, ...attr) }))
    .filter((x) => x.v !== null && x.v >= 0);
  if (
    !options.scenario &&
    (measured.length || (options.trips === undefined && options.carShare === undefined))
  )
    return result(id, isCar ? 'Vehicle observations' : 'Pedestrian observations', g, {
      status: measured.length ? 'measured' : 'unavailable',
      unit: 'reported count',
      features: measured.map(({ f, v }) => valueFeature(f, v)),
      stats: [
        stat('Observed road features', measured.length),
        stat('Eligible road features', g.sourceRoads.length),
      ],
      method:
        'Imported nonnegative count attributes only; retain source count period. No traffic is inferred from road class.',
      limitations: [
        lim,
        'Counts may have different observation periods; no time interpolation. Enable an explicit demand scenario for separate modelled hourly trips.',
      ],
    });
  const rawHour = Number(options.time ?? options.hour ?? context.hour ?? 12),
    hour = Math.max(0, Math.min(23, finite(rawHour) ? rawHour : 12)),
    timeFactor = flowTimeFactor(hour, options),
    trips = Math.max(0, Math.min(1000, Number(options.trips ?? 2) || 0)),
    share = isCar ? Math.max(0, Math.min(100, Number(options.carShare ?? 35) || 0)) / 100 : 1,
    occupancy = isCar ? Math.max(1, Math.min(10, Number(options.occupancy ?? 1) || 1)) : 1,
    demand = (trips * timeFactor * share) / occupancy,
    decay = Math.max(50, Math.min(10000, Number(options.distanceDecay) || 800)),
    limit = Math.floor(Math.max(2, Math.min(1000, Number(options.originLimit) || 400))),
    sample = demandOrigins(context, g, limit),
    volumes = new Map(g.edges.map((e) => [e.id, 0])),
    routes = [];
  let assigned = 0,
    unserved = 0,
    pairs = 0;
  for (const origin of sample.origins) {
    const tree = shortestTree(g, origin.id),
      destinations = sample.origins
        .filter((d) => d.id !== origin.id && tree.dist.has(d.id))
        .map((d) => ({ ...d, weight: Math.exp(-tree.dist.get(d.id) / decay) * d.weight })),
      weight = destinations.reduce((s, d) => s + d.weight, 0);
    if (!weight) {
      unserved += demand * origin.weight;
      continue;
    }
    for (const destination of destinations) {
      const amount = (demand * origin.weight * destination.weight) / weight;
      if (amount <= 0) continue;
      let node = destination.id,
        steps = 0;
      const path = [],
        coords = [g.nodes.get(node).coord];
      while (node !== origin.id && steps++ < g.nodes.size) {
        const link = tree.prev.get(node);
        if (!link) break;
        path.unshift(link.edge);
        node = link.from;
        coords.unshift(g.nodes.get(node).coord);
      }
      if (node !== origin.id || !path.length) continue;
      for (const edge of path) volumes.set(edge.id, volumes.get(edge.id) + amount);
      assigned += amount;
      pairs++;
      const pseudo = sampleHash(pairs),
        key = Math.log(Math.max(1e-9, pseudo)) / amount;
      if (routes.length < 160) routes.push({ coords, key });
      else {
        let worst = 0;
        for (let i = 1; i < routes.length; i++) if (routes[i].key < routes[worst].key) worst = i;
        if (key > routes[worst].key) routes[worst] = { coords, key };
      }
    }
  }
  const capacity = Number(options.capacity ?? options.assumedCapacity),
    hasCapacity = isCar && finite(capacity) && capacity > 0,
    features = g.edges.map((e) =>
      edgeFeature(e, volumes.get(e.id), {
        segment: e.id,
        modelled: true,
        ...(hasCapacity
          ? { assumedCapacity: capacity, volumeCapacity: volumes.get(e.id) / capacity }
          : {}),
      }),
    ),
    paths = [];
  for (const route of routes) paths.push(route.coords);
  const method =
    'Directed shortest-path assignment between ' +
    sample.origins.length +
    ' sampled ' +
    sample.source +
    '. All eligible mapped origin units are retained as weights; each unit generates ' +
    trips +
    ' trips/hour × ' +
    timeFactor +
    ' time factor' +
    (isCar ? ' × ' + share * 100 + '% car share ÷ ' + occupancy + ' persons/vehicle' : '') +
    '. Destinations weighted by exp(−network metres/' +
    decay +
    '); weights normalised over reachable other origins. Edge values are modelled trips/hour, never measured counts. Hour ' +
    hour +
    ': illustrative factors 00–05=.25, 06–09=1.5, 10–15=1, 16–19=1.4, 20–23=.5; explicit timeFactor overrides these.';
  return result(id, isCar ? 'Vehicle demand scenario' : 'Pedestrian demand scenario', g, {
    status: g.edges.length ? 'modelled' : 'unavailable',
    unit: isCar ? 'vehicles/hour' : 'pedestrians/hour',
    features,
    animation: {
      type: 'agents',
      paths,
      speed: g.speed / 60,
      rate: Math.max(0.1, Math.min(100, Number(options.playbackRate) || 12)),
    },
    stats: [
      stat('Sampled demand origins', sample.origins.length),
      stat('Eligible origin candidates', sample.eligible),
      stat('Distinct snapped origin nodes', sample.unique),
      stat(
        'Routing origin coverage',
        sample.unique ? (sample.origins.length / sample.unique) * 100 : 0,
        '%',
      ),
      stat('Assigned trip demand', assigned, isCar ? 'vehicles/hour' : 'pedestrians/hour'),
      stat('Unserved origin demand', unserved, isCar ? 'vehicles/hour' : 'pedestrians/hour'),
      stat('Routed origin–destination pairs', pairs),
      stat('Scenario hour', hour),
      stat('Hourly scenario factor', timeFactor),
      stat('Trips per origin per hour', trips),
      ...(isCar
        ? [
            stat('Car-share input setting', share * 100, '%'),
            stat('Occupancy input setting', occupancy, 'persons/vehicle'),
          ]
        : []),
      ...(hasCapacity ? [stat('Specified segment capacity', capacity, 'vehicles/hour')] : []),
    ],
    rows: features.map((f) => ({
      segment: f.properties.segment,
      demandPerHour: f.properties.value,
      ...(hasCapacity
        ? { assumedCapacity: capacity, volumeCapacity: f.properties.volumeCapacity }
        : {}),
    })),
    method,
    limitations: [
      lim,
      'Origin units are mapped features or network vertices, not persons or households. Large sets are grouped into routing representatives while retaining total candidate demand; this is a spatial approximation, not calibrated population demand.',
      'Trip rate, hourly factors, distance decay, car share and occupancy are user scenario input settings, not calibrated regional observations. Demand stays within reachable sampled destinations; disconnected origins are reported unserved.',
      'Animation retains weighted sampled complete network paths; agent count and playback speed are visual sampling, not literal observed people/vehicles. Snap connectors are not animated.',
      hasCapacity
        ? 'Volume/capacity uses one explicitly specified capacity for every segment; no congestion feedback or equilibrium assignment.'
        : 'No capacity specified: no volume/capacity or congestion inference.',
      'Uniform travel speed, no signal delay, junction capacity, external boundary demand or destination-purpose calibration.',
    ],
  });
}
export function nearestTargetTimes(g, points, maxMinutes = 60) {
  const reverse = {
    ...g,
    nodes: new Map([...g.nodes].map(([id, n]) => [id, { ...n, edges: [] }])),
  };
  for (const [id, n] of g.nodes)
    for (const link of n.edges) reverse.nodes.get(link.to).edges.push({ to: id, e: link.e });
  const seeds = new Map(),
    direct = new Map(),
    targets = [];
  let snapped = 0;
  for (const point of points) {
    const n = nearestNetwork(g, point);
    if (!n.edge || n.distance > 150) continue;
    snapped++;
    targets.push(n);
    const e = n.edge,
      entries = [[e.a, n.t * e.length + n.distance]];
    if (reverseEdge(g, e)) entries.push([e.b, (1 - n.t) * e.length + n.distance]);
    if (n.t > 1 - 1e-8) entries.push([e.b, n.distance]);
    for (const [id, cost] of entries) seeds.set(id, Math.min(seeds.get(id) ?? Infinity, cost));
    if (n.t >= 0.5 || reverseEdge(g, e))
      direct.set(
        e.id,
        Math.min(direct.get(e.id) ?? Infinity, Math.abs(n.t - 0.5) * e.length + n.distance),
      );
  }
  const tree = shortestTree(reverse, seeds, maxMinutes * g.speed),
    times = new Map(
      g.edges.map((e) => {
        const d = Math.min(
          direct.get(e.id) ?? Infinity,
          Math.min(
            tree.dist.get(e.b) ?? Infinity,
            reverseEdge(g, e) ? (tree.dist.get(e.a) ?? Infinity) : Infinity,
          ) +
            e.length / 2,
        );
        return [e.id, finite(d) && d <= maxMinutes * g.speed ? d / g.speed : null];
      }),
    );
  return { times, snapped, dist: tree.dist, targets, maxMinutes };
}
// Exact point cost against the reverse multi-source target tree; no extra graph
// search per origin. Same-edge destinations preserve directed partial-edge travel.
export function nearestTargetMinutes(g, solution, point, snap = nearestNetwork(g, point)) {
  if (!snap.edge || snap.distance > 150) return null;
  const e = snap.edge,
    budget = solution.maxMinutes * g.speed,
    costs = [(1 - snap.t) * e.length + (solution.dist.get(e.b) ?? Infinity)];
  if (reverseEdge(g, e)) costs.push(snap.t * e.length + (solution.dist.get(e.a) ?? Infinity));
  for (const target of solution.targets || [])
    if (target.edge.id === e.id && (target.t >= snap.t || reverseEdge(g, e)))
      costs.push(Math.abs(target.t - snap.t) * e.length + target.distance);
  const cost = snap.distance + Math.min(...costs);
  return finite(cost) && cost <= budget + 1e-6 ? cost / g.speed : null;
}

function transit(c, o) {
  const mode = o.transitMode || o.category || 'all',
    display = o.display || o.mode || 'stops',
    category = (p) =>
      p.route === 'ferry' || p.ferry === 'yes'
        ? 'Ferry'
        : p.railway === 'tram_stop' || p.tram === 'yes'
          ? 'Tram'
          : p.railway || p.train === 'yes' || p.subway === 'yes'
            ? 'Rail / metro'
            : p.highway === 'bus_stop' || p.bus === 'yes'
              ? 'Bus'
              : 'Transit stop';
  const stops = featuresOf(c).filter((f) => {
    const p = f.properties;
    return (
      (p.public_transport === 'platform' ||
        p.public_transport === 'station' ||
        p.highway === 'bus_stop' ||
        ['station', 'halt', 'tram_stop', 'subway_entrance'].includes(p.railway)) &&
      (mode === 'all' ||
        p[mode] === 'yes' ||
        p.railway === mode ||
        (mode === 'rail' && ['station', 'halt', 'subway_entrance'].includes(p.railway)) ||
        (mode === 'bus' && p.highway === 'bus_stop'))
    );
  });
  const routes = featuresOf(c).filter(
    (f) =>
      ['LineString', 'MultiLineString'].includes(f.geometry.type) &&
      ['bus', 'tram', 'train', 'subway', 'light_rail', 'ferry', 'trolleybus'].includes(
        f.properties.route,
      ) &&
      (mode === 'all' || f.properties.route === mode),
  );
  const g = movementGraph(c, { mode: 'walking' });
  let features = stops.map((f) =>
      valueFeature(f, undefined, {
        category: category(f.properties),
        label: f.properties.name || category(f.properties),
      }),
    ),
    method =
      'Mapped transport stops and stations classified by recorded mode; no routes inferred from stop proximity.',
    unit = 'category';
  if (display === 'routes' && routes.length)
    features = routes.map((f) =>
      valueFeature(f, undefined, {
        category: category(f.properties),
        label: f.properties.name || f.properties.ref || f.properties.route,
      }),
    );
  if (display === 'routes' && !routes.length)
    method +=
      ' No route geometry was supplied: mapped stops are shown instead of a blank map; stop locations do not establish a service route.';
  if (['access', 'stopaccess'].includes(display)) {
    const { times } = nearestTargetTimes(g, stops.map(pointOf));
    features = g.edges.map((e) => {
      const time = times.get(e.id);
      return edgeFeature(e, time ?? undefined, {
        nearestStopMinutes: time,
        missingReason:
          time === null ? 'No mapped stop is reachable on this walking component' : null,
      });
    });
    method =
      'Shortest walking time from every eligible street-segment midpoint to the nearest mapped stop. Stops snap to actual road segments within 150 m; supplied one-way foot restrictions are respected. Uniform 80 m/min plus stop connector distance. Unconnected segments stay explicitly missing.';
    unit = 'min to nearest stop';
  }
  const known = features.filter((f) => finite(f.properties.value)).length;
  return result('transit', 'Public transport', g, {
    status: features.length
      ? ['access', 'stopaccess'].includes(display)
        ? 'modelled'
        : 'measured'
      : 'unavailable',
    unit,
    features,
    stats: [
      stat('Mapped stops', stops.length),
      stat('Supplied routes', routes.length),
      ...(['access', 'stopaccess'].includes(display)
        ? [
            stat('Street segments with walking access', known),
            stat(
              'Walking network coverage',
              g.edges.length ? (known / g.edges.length) * 100 : 0,
              '%',
            ),
            stat('Mean nearest-stop walk', mean(features.map((f) => f.properties.value)), 'min'),
          ]
        : []),
    ],
    method,
    limitations: [
      lim,
      'Service frequency, reliability and schedules cannot be derived from stop presence. Missing mapped stops may understate access. Stops beyond the selected boundary are not included.',
    ],
  });
}
function cycling(c, o) {
  const g = movementGraph(c, { ...o, mode: 'cycling' });
  let known = 0;
  const features = g.sourceRoads
    .map((f) => {
      const p = f.properties,
        cycle =
          p.highway === 'cycleway' ||
          Object.entries(p).some(
            ([k, v]) =>
              k.startsWith('cycleway') &&
              ['track', 'lane', 'opposite_lane', 'opposite_track', 'shared_lane'].includes(v),
          );
      const speed = observed(p, 'maxspeed'),
        lanes = observed(p, 'lanes');
      let v;
      if (o.mode === 'stress' || o.display === 'stress') {
        if (cycle) v = 1;
        else if (speed !== null) {
          v = speed <= 30 ? 2 : speed <= 50 && lanes !== null && lanes <= 2 ? 3 : 4;
        }
        if (finite(v)) known++;
      } else {
        v = cycle ? 1 : 0;
        known++;
      }
      return valueFeature(f, v, {
        indicator:
          o.display === 'stress' || o.mode === 'stress'
            ? 'Rule-based stress proxy'
            : 'Tagged cycling provision',
      });
    })
    .filter((f) => o.showAll !== false || f.properties.value === 1);
  return result(
    'cycling',
    o.mode === 'stress' || o.display === 'stress'
      ? 'Cycling traffic-stress screening'
      : 'Recorded cycling provision',
    g,
    {
      status:
        o.display === 'stress' || o.mode === 'stress'
          ? 'modelled'
          : features.length
            ? 'measured'
            : 'unavailable',
      unit:
        o.mode === 'stress' || o.display === 'stress'
          ? 'stress index 1–4'
          : 'recorded provision 0–1',
      features,
      stats: [
        stat('Eligible road features', features.length),
        stat('Classified features', known),
        stat(
          'Mapped dedicated/lane length',
          features
            .filter((f) => f.properties.value === 1)
            .reduce((s, f) => s + featureLength(f), 0),
          'm',
        ),
      ],
      method:
        'Cycling tags identify provision. Optional 1–4 stress proxy uses provision, numeric km/h maxspeed and lane tags; absent speeds stay unknown.',
      limitations: [
        lim,
        'No audited level-of-traffic-stress assessment. A missing cycling tag means unrecorded provision, not proof of no facility. Numeric speed values specified km/h; nonnumeric tags remain unknown.',
      ],
    },
  );
}
function parking(c, o) {
  const fs = featuresOf(c).filter(
    (f) =>
      f.properties.amenity === 'parking' &&
      (o.includePrivate || !['private', 'no'].includes(f.properties.access)),
  );
  let estimated = 0,
    known = 0;
  const features = fs.map((f) => {
    let v = observed(f.properties, 'capacity', 'parking_spaces');
    if (v !== null && v >= 0) known++;
    else {
      v = undefined;
      if (o.estimate && featureArea(f, c) > 0) {
        v = Math.floor(featureArea(f, c) / 30);
        estimated++;
      } else if (
        o.scenario &&
        finite(Number(o.spacesPerFacility)) &&
        Number(o.spacesPerFacility) >= 0
      ) {
        v = Number(o.spacesPerFacility);
        estimated++;
      }
    }
    return valueFeature(f, v);
  });
  const populations = buildingsOf(c)
      .map((f) => observed(f.properties, 'population', 'residents'))
      .filter((v) => v !== null && v >= 0),
    ownership = Number(o.carOwnership);
  return baseResult('parking', 'Parking', {
    status: estimated ? (known ? 'mixed' : 'modelled') : known ? 'measured' : 'unavailable',
    unit: 'spaces',
    features,
    stats: [
      stat(
        'Known / modelled capacity subtotal',
        known + estimated
          ? features.reduce((s, f) => s + (finite(f.properties.value) ? f.properties.value : 0), 0)
          : null,
        'spaces',
      ),
      stat('Facilities with reported capacity', known),
      stat('Modelled facilities', estimated),
      stat('Mapped facilities', fs.length),
      stat(
        'Ownership scenario on known population only',
        populations.length && finite(ownership) && ownership >= 0
          ? (sumValues(populations) * ownership) / 1000
          : null,
        'cars',
      ),
    ],
    method:
      'Reported capacity takes precedence. Explicit area estimate uses 30 m² per parking space including circulation, ground level only. Ownership scenario uses supplied population subtotal only.',
    limitations: [
      'Absent capacity is unknown, never zero. Area scenario cannot identify ramps, reserved zones or untagged storeys. No occupancy or turnover inferred; ownership is demand, not measured parking.',
    ],
  });
}
const sumValues = (xs) => xs.reduce((s, v) => s + v, 0);
