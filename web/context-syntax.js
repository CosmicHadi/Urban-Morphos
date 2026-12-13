import { movementGraph } from './context-network.js';
import { baseResult, project } from './context-core.js';

// Independently written algorithm. Formula source: depthmapX documentation of Hillier et al. (2012).
const EPS = 1e-8;
export function angularTurn(incoming, outgoing) {
  const dot = incoming[0] * outgoing[0] + incoming[1] * outgoing[1],
    cross = incoming[0] * outgoing[1] - incoming[1] * outgoing[0];
  return Math.atan2(Math.abs(cross), dot) / (Math.PI / 2);
}
export function angularNormalise(nodeCount, totalDepth, choice) {
  return {
    nain: totalDepth > EPS ? Math.pow(nodeCount, 1.2) / totalDepth : null,
    nach: Math.log(Math.max(0, choice) + 1) / Math.log(Math.max(0, totalDepth) + 3),
    meanDepth: nodeCount > 1 ? totalDepth / (nodeCount - 1) : 0,
  };
}
function heap() {
  const a = [],
    less = (x, y) =>
      x.angle < y.angle - EPS || (Math.abs(x.angle - y.angle) <= EPS && x.metric < y.metric);
  return {
    push(x) {
      a.push(x);
      let i = a.length - 1;
      while (i) {
        const p = (i - 1) >> 1;
        if (!less(x, a[p])) break;
        a[i] = a[p];
        i = p;
      }
      a[i] = x;
    },
    pop() {
      const first = a[0],
        last = a.pop();
      if (a.length) {
        let i = 0;
        while (2 * i + 1 < a.length) {
          let c = 2 * i + 1;
          if (c + 1 < a.length && less(a[c + 1], a[c])) c++;
          if (!less(a[c], last)) break;
          a[i] = a[c];
          i = c;
        }
        a[i] = last;
      }
      return first;
    },
    get length() {
      return a.length;
    },
  };
}
function segmentGraph(context, options) {
  const g = movementGraph(context, options),
    segments = g.edges.map((e) => {
      const a = project(e.coords[0], context.study.center),
        b = project(e.coords[1], context.study.center);
      return { ...e, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
    }),
    selected = new Map(segments.map((e) => [e.id, e])),
    states = [],
    outgoing = new Map();
  for (const n of g.nodes.values())
    for (const link of n.edges) {
      if (!selected.has(link.e.id)) continue;
      const from = n.id,
        to = link.to,
        a = project(g.nodes.get(from).coord, context.study.center),
        b = project(g.nodes.get(to).coord, context.study.center),
        state = {
          id: states.length,
          segment: link.e.id,
          from,
          to,
          vector: [b[0] - a[0], b[1] - a[1]],
          length: selected.get(link.e.id).length,
          next: [],
        };
      states.push(state);
      if (!outgoing.has(from)) outgoing.set(from, []);
      outgoing.get(from).push(state);
    }
  for (const state of states)
    for (const next of outgoing.get(state.to) || [])
      if (next.segment !== state.segment)
        state.next.push({
          state: next,
          angle: angularTurn(state.vector, next.vector),
          metric: (state.length + next.length) / 2,
        });
  return { g, segments, states, truncated: g.truncated };
}
function analyseOrigin(network, origin, radius, computeChoice = true) {
  const labels = [],
    at = new Map(),
    queue = heap(),
    large = network.segments.length > 1000,
    maxActive = large ? 4 : 24,
    maxLabels = large ? 2400 : 12000;
  let capped = false;
  function add(state, angle, metric, parent) {
    if (metric > radius + EPS) return;
    const current = at.get(state.id) || [];
    const equal = current.find(
      (x) => x.active && Math.abs(x.angle - angle) <= EPS && Math.abs(x.metric - metric) <= EPS,
    );
    if (equal) {
      if (parent && !equal.parents.includes(parent)) equal.parents.push(parent);
      return;
    }
    if (current.some((x) => x.active && x.angle <= angle + EPS && x.metric <= metric + EPS)) return;
    // Conservative safety bounds are surfaced in the output rather than claiming exactness.
    if (current.filter((x) => x.active).length >= maxActive || labels.length >= maxLabels) {
      capped = true;
      return;
    }
    for (const x of current)
      if (x.active && angle <= x.angle + EPS && metric <= x.metric + EPS) x.active = false;
    const label = {
      id: labels.length,
      state,
      angle,
      metric,
      parents: parent ? [parent] : [],
      active: true,
    };
    labels.push(label);
    current.push(label);
    at.set(state.id, current);
    queue.push(label);
  }
  for (const state of network.states) if (state.segment === origin) add(state, 0, 0, null);
  while (queue.length) {
    const label = queue.pop();
    if (!label.active) continue;
    for (const next of label.state.next)
      add(next.state, label.angle + next.angle, label.metric + next.metric, label);
  }
  const destinations = new Map();
  for (const label of labels) {
    if (!label.active || label.state.segment === origin) continue;
    const id = label.state.segment,
      previous = destinations.get(id);
    if (
      !previous ||
      label.angle < previous[0].angle - EPS ||
      (Math.abs(label.angle - previous[0].angle) <= EPS && label.metric < previous[0].metric - EPS)
    )
      destinations.set(id, [label]);
    else if (
      Math.abs(label.angle - previous[0].angle) <= EPS &&
      Math.abs(label.metric - previous[0].metric) <= EPS
    )
      previous.push(label);
  }
  let totalDepth = 0;
  if (!computeChoice) {
    for (const ends of destinations.values()) totalDepth += ends[0].angle;
    return {
      nodeCount: destinations.size + 1,
      totalDepth,
      choice: new Map(),
      capped,
      labelCount: labels.length,
    };
  }
  const flow = new Map(),
    sigmas = new Map();
  const sigma = (label) => {
    if (sigmas.has(label.id)) return sigmas.get(label.id);
    const value = label.parents.length ? label.parents.reduce((s, p) => s + sigma(p), 0) : 1;
    sigmas.set(label.id, value);
    return value;
  };
  for (const ends of destinations.values()) {
    totalDepth += ends[0].angle;
    const sum = ends.reduce((s, e) => s + sigma(e), 0);
    for (const end of ends) flow.set(end.id, (flow.get(end.id) || 0) + sigma(end) / sum);
  }
  const choice = new Map();
  for (const label of [...labels].sort((a, b) => b.metric - a.metric)) {
    const load = flow.get(label.id) || 0;
    if (!load) continue;
    if (label.state.segment !== origin)
      choice.set(label.state.segment, (choice.get(label.state.segment) || 0) + load);
    const denominator = sigma(label);
    for (const parent of label.parents)
      flow.set(parent.id, (flow.get(parent.id) || 0) + (load * sigma(parent)) / denominator);
  }
  // Endpoint contribution is exactly one per reachable destination, excluded from through-choice.
  for (const id of destinations.keys()) choice.set(id, Math.max(0, (choice.get(id) || 0) - 1));
  return {
    nodeCount: destinations.size + 1,
    totalDepth,
    choice,
    capped,
    labelCount: labels.length,
  };
}
export function computeSyntax(context, options = {}) {
  const network = segmentGraph(context, options),
    raw = String(options.measure || options.display || 'nain').toLowerCase(),
    measure =
      raw === 'nach' || raw === 'choice'
        ? 'nach'
        : ['meandepth', 'mean-depth', 'depth'].includes(raw)
          ? 'meanDepth'
          : 'nain',
    requested = options.radius ?? 800,
    radius = ['global', 'n', 'rn'].includes(String(requested).toLowerCase())
      ? Infinity
      : Math.max(1, Math.min(10000, Number(requested) || 800));
  if (!network.segments.length)
    return baseResult('syntax', 'Angular segment analysis', {
      status: 'unavailable',
      method: 'No eligible connected segments for the selected network mode.',
      stats: [{ label: 'Eligible segments', value: 0 }],
    });
  const needChoice = measure === 'nach' || network.segments.length <= 1000;
  const stride = Math.max(
      1,
      Math.ceil(
        network.segments.length /
          Math.max(
            1,
            Math.min(
              network.segments.length,
              Number(options.originLimit) || network.segments.length,
            ),
          ),
      ),
    ),
    origins = network.segments.filter((_, i) => i % stride === 0),
    analyses = new Map(),
    choice = new Map(network.segments.map((e) => [e.id, 0]));
  let capped = 0,
    maxLabels = 0;
  for (const segment of origins) {
    const r = analyseOrigin(network, segment.id, radius, needChoice);
    analyses.set(segment.id, r);
    if (r.capped) capped++;
    maxLabels = Math.max(maxLabels, r.labelCount);
    for (const [id, value] of r.choice) choice.set(id, choice.get(id) + value);
  }
  const features = network.segments.map((e) => {
    const a = analyses.get(e.id),
      normal = a
        ? angularNormalise(a.nodeCount, a.totalDepth, choice.get(e.id))
        : { nain: null, nach: null, meanDepth: null };
    if (!needChoice) normal.nach = null;
    const value = normal[measure],
      properties = {
        kind: 'context-angular',
        segment: e.id,
        sourceRoad: e.feature,
        nodeCount: a?.nodeCount ?? null,
        totalDepth: a?.totalDepth ?? null,
        angularChoice: needChoice ? choice.get(e.id) : null,
        ...normal,
        originSampled: !!a,
        searchApproximate: !!a?.capped,
        confidence: a?.capped ? 'bounded search approximation' : 'full retained search',
        definition: 'directed segment-midpoint, angular units=90 degrees',
        ...(value === null
          ? {
              missingReason: !a
                ? 'Not selected as an analysis origin'
                : 'Zero angular total depth: NAIN is undefined',
            }
          : { value }),
      };
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: e.coords }, properties };
  });
  const missing = features.filter((f) => f.properties.value === undefined).length,
    sampled = origins.length < network.segments.length;
  return baseResult(
    'syntax',
    'Angular segment analysis · ' +
      (measure === 'meanDepth' ? 'mean depth' : measure.toUpperCase()),
    {
      status: 'modelled',
      unit: measure === 'meanDepth' ? '90° turns' : 'index',
      features,
      rows: features.map((f) => ({ ...f.properties })),
      stats: [
        { label: 'Eligible segments', value: network.segments.length },
        { label: 'Analysed origins', value: origins.length },
        {
          label: 'Origin coverage',
          value: (origins.length / network.segments.length) * 100,
          unit: '%',
        },
        {
          label: 'Metric radius',
          value: radius === Infinity ? 'Global' : radius,
          unit: radius === Infinity ? '' : 'm',
        },
        { label: 'Undefined / unsampled values', value: missing },
        { label: 'Origins reaching safety cap', value: capped },
        { label: 'Maximum route labels per origin', value: maxLabels },
      ],
      method:
        'Independent directed segment graph: each supplied road edge is a segment; directed travel states connect at shared network nodes. Turn cost is absolute heading change / 90°. Routes minimise angular cost within midpoint-to-midpoint metric radius; equal angular costs use shortest metric distance, exact ties share path choice. N includes the origin and reachable destination segments; TD sums non-origin angular costs. Through-choice excludes both endpoints and counts ordered origin–destination pairs. NAIN=N^1.2/TD; NACH=log(choice+1)/log(TD+3); mean depth=TD/(N−1). No epsilon is added to zero TD. ' +
        (sampled
          ? 'Choice covers sampled origins without extrapolation.'
          : 'All retained segments are origins.'),
      limitations: [
        'Independent angular calculation, not validated numerical parity with depthmapX; no Tulip angular binning or axial-map derivation. Supplied geometry segmentation, angular units, radius and endpoint convention affect values.',
        'Radius is a midpoint-to-midpoint path-length budget; paths are angular-first with Pareto angle/distance labels. Equal-angle longer metric alternatives are deliberately not counted as tied choices.',
        'NAIN is undefined at zero angular total depth (including wholly straight reachable systems), not zero or infinity; NACH and mean depth remain finite. Isolated segments have N=1 and TD=0.',
        'Connectivity/access/one-way restrictions use the existing eligible movement graph. Crossings without shared source nodes are not invented; coordinate-only topology may misjoin grade-separated coincident vertices. Turn-restriction relations are not currently enforced.',
        'Study boundary/network clipping causes edge effects; use a surrounding source-network buffer for site comparisons. No traffic counts or movement prediction is implied.',
        ...(network.truncated
          ? [
              'Input network was truncated before angular calculation; results apply only to the retained graph.',
            ]
          : []),
        ...(sampled
          ? [
              'Origin subsampling leaves non-origin NAIN/NACH undefined and returns sampled through-choice only.',
            ]
          : []),
        ...(capped
          ? [
              'Pareto search reached its safety cap: networks above1,000segments use4active labels/state or2,400labels/origin; smaller networks allow24/12,000. Affected features are marked searchApproximate; values are bounded screening approximations, not exact angular minima.',
            ]
          : []),
      ],
    },
  );
}
