import { project, unproject, area, distance, median } from './geometry.js';
import { contains, boundaryArea, clipSegment } from './boundary.js';
import { occluders, shadeAt } from './solar.js';
import { graph, search, nearest, walkable } from './network.js';
const rad = Math.PI / 180,
  clamp = (n, a, b) => Math.max(a, Math.min(b, Number(n) || a));
export const designBounds = { width: [2, 60], length: [5, 180], height: [3, 90] };
export function classifyQuestion(text, topic = 'form') {
  let t = String(text).toLowerCase();
  if (/remove|demol|إزالة/.test(t)) return 'removal';
  if (/shade|heat|cool|sun|canop|comfort|ظل/.test(t)) return 'shade';
  if (/walk|connect|access|route|journey|reach|cross/.test(t)) return 'access';
  if (/build|height|mass|develop|floor|density/.test(t)) return 'massing';
  if (/tree|green|plant|park/.test(t)) return 'green';
  return topic === 'movement'
    ? 'access'
    : topic === 'environment'
      ? 'shade'
      : topic === 'people'
        ? 'places'
        : 'form';
}
export function rectangle(center, width, length, bearing, origin) {
  let c = project(center, origin),
    a = bearing * rad,
    u = [Math.sin(a), Math.cos(a)],
    v = [Math.cos(a), -Math.sin(a)];
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ].map(([x, y]) =>
    unproject(
      [
        c[0] + (v[0] * x * width) / 2 + (u[0] * y * length) / 2,
        c[1] + (v[1] * x * width) / 2 + (u[1] * y * length) / 2,
      ],
      origin,
    ),
  );
}
const buildingList = (s) =>
  s.data.features.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon');
function coverage(s) {
  let bs = buildingList(s);
  if (!bs.length) return 0;
  let union = globalThis.polygonClipping.union(...bs.map((f) => f.geometry.coordinates));
  return union.reduce(
    (sum, p) =>
      sum +
      area(p[0].map((c) => project(c, s.study.center))) -
      p.slice(1).reduce((n, r) => n + area(r.map((c) => project(c, s.study.center))), 0),
    0,
  );
}
export function spearman(pairs) {
  if (pairs.length < 8) return null;
  const rank = (a) => {
    let sorted = a.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v),
      out = Array(a.length);
    for (let i = 0; i < sorted.length; ) {
      let j = i + 1;
      while (j < sorted.length && sorted[j].v === sorted[i].v) j++;
      for (let k = i; k < j; k++) out[sorted[k].i] = (i + j + 1) / 2;
      i = j;
    }
    return out;
  };
  let x = rank(pairs.map((p) => p[0])),
    y = rank(pairs.map((p) => p[1])),
    mx = x.reduce((a, b) => a + b, 0) / x.length,
    my = y.reduce((a, b) => a + b, 0) / y.length,
    a = 0,
    b = 0,
    c = 0;
  for (let i = 0; i < x.length; i++) {
    a += (x[i] - mx) * (y[i] - my);
    b += (x[i] - mx) ** 2;
    c += (y[i] - my) ** 2;
  }
  return b && c ? a / Math.sqrt(b * c) : null;
}
export function assess(s, intent = 'form') {
  if (!s.boundary || !s.data.features.length)
    return {
      title: 'Choose a site to begin',
      answer: 'Search for a location or select an area on the map.',
      metrics: [],
      ids: [],
    };
  let bs = buildingList(s),
    known = bs.filter((f) => !f.properties.heightProxy && f.properties.displayHeight > 0),
    site = boundaryArea(s.boundary, s.study.center),
    foot = coverage(s),
    cards = [
      ['Mapped buildings', bs.length, ''],
      ['Building coverage', Math.round((foot / site) * 100), '%'],
      ['Known / derived heights', known.length + '/' + bs.length, ''],
    ];
  if (intent === 'form' || intent === 'massing') {
    let pairs = known.map((f) => [f.properties.metrics.area.value, f.properties.displayHeight]),
      r = spearman(pairs);
    return {
      title: 'How is this site built?',
      answer: bs.length
        ? `${Math.round((foot / site) * 100)}% of the selected ground area is covered by mapped buildings. ${known.length} of ${bs.length} building units have supported heights.`
        : 'No buildings are recorded in the loaded data; this does not prove the site is empty.',
      metrics: cards,
      ids: bs.map((f) => f.id),
      relationship:
        r === null
          ? 'There is not enough varied height evidence to compare size and height.'
          : `Within this site, footprint size and height have ${Math.abs(r) < 0.2 ? 'a weak' : Math.abs(r) < 0.5 ? 'a moderate' : 'a strong'} ${r >= 0 ? 'positive' : 'negative'} association (rank correlation ${r.toFixed(2)}, ${pairs.length} units). This is descriptive, not a design rule.`,
      method:
        'Union of clipped footprints; supported tagged or floor-derived heights; Spearman rank correlation with at least 8 paired units.',
    };
  }
  if (intent === 'places') {
    let fs = s.data.features.filter((f) => f.properties.kind === 'activity'),
      counts = {};
    for (let f of fs) {
      let key =
        f.properties.amenity || f.properties.shop || f.properties.leisure || 'Other destination';
      counts[key] = (counts[key] || 0) + 1;
    }
    return {
      title: 'What can people reach here?',
      answer: `${fs.length} mapped destinations are recorded inside your boundary. Select a destination on the map to inspect it, then use Streets & access to compare journeys.`,
      metrics: Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([a, b]) => [a.replaceAll('_', ' '), b, 'mapped']),
      ids: fs.map((f) => f.id),
      relationship:
        'Destination counts describe mapped provision. Resident numbers, jobs, housing value and actual footfall are not available from these records.',
      method:
        'OSM tagged destinations clipped to the site; missing mapping is retained as uncertainty.',
    };
  }
  if (['shade', 'green'].includes(intent) && !known.length)
    return {
      title: 'Shade needs better height evidence',
      answer:
        'No supported building heights are available. Grey display buildings cannot establish existing shade.',
      metrics: [['Supported heights', 0, '']],
      ids: [],
      relationship: 'Load source-confirmed heights or building levels before comparing shadow effects.',
      method: 'Display proxies are excluded.',
    };
  let g = graph(
    s.data.features,
    s.solar,
    occluders(s.data.features, true),
    s.study.center,
    intent === 'shade' || intent === 'green',
  );
  if (intent === 'access') {
    let seen = new Set(),
      components = 0;
    for (let node of g.nodes.values()) {
      if (seen.has(node.id)) continue;
      components++;
      let q = [node.id];
      seen.add(node.id);
      for (let i = 0; i < q.length; i++)
        for (let e of g.nodes.get(q[i]).edges)
          if (!seen.has(e.to)) {
            seen.add(e.to);
            q.push(e.to);
          }
    }
    let length = g.edges.reduce((n, e) => n + e.length, 0);
    return {
      title: 'How connected are the walking routes?',
      answer: `${(length / 1000).toFixed(1)} km of eligible street segments form ${components} mapped network component${components === 1 ? '' : 's'}. Set a start and destination to test a real journey.`,
      metrics: [
        ['Walkable network', (length / 1000).toFixed(1), 'km'],
        ['Mapped components', components, ''],
        ['Segments', g.edges.length, ''],
      ],
      ids: [...new Set(g.edges.map((e) => e.feature))],
      relationship:
        'More direct connections can reduce detours. Disconnected mapping may reflect missing OSM nodes rather than a physical barrier.',
      method:
        'OSM pedestrian access tags and shared nodes; geometric network analysis, not observed walking behaviour.',
    };
  }
  let length = g.edges.reduce((n, e) => n + e.length, 0),
    exposed = g.edges.reduce((n, e) => n + e.length * e.exposure, 0),
    n = known.length;
  return {
    title: 'Where is walking most exposed to the sun?',
    answer:
      s.solar.altitude <= 0
        ? 'The sun is below the horizon at this time. Choose a daytime hour.'
        : length
          ? `${Math.round((100 * exposed) / length)}% of the sampled walking-network length is in direct sun at ${s.time}. This uses ${n} buildings with supported heights.`
          : 'No eligible walking network is recorded in this boundary.',
    metrics: [
      [
        'Direct sun',
        s.solar.altitude <= 0 ? '—' : Math.round((100 * exposed) / (length || 1)),
        '%',
      ],
      ['Supported heights', n, 'buildings'],
      ['Solar altitude', s.solar.altitude.toFixed(0), '°'],
    ],
    ids: [
      ...new Set(
        [...g.edges]
          .sort((a, b) => b.exposure * b.length - a.exposure * a.length)
          .slice(0, 8)
          .map((e) => e.feature),
      ),
    ],
    relationship:
      'Building placement and height affect direct-sun exposure at this hour. Trees and existing canopies are not included. This is a shade estimate, not a thermal-comfort score.',
    method:
      'NOAA approximate solar position and geometric rays sampled along walkable OSM segments.',
  };
}
function intersects(ring, f) {
  if (f.geometry.type !== 'Polygon') return false;
  try {
    return globalThis.polygonClipping
      .intersection([ring], f.geometry.coordinates)
      .some((p) => area(p[0]) > 1e-15);
  } catch {
    return true;
  }
}
function roadTarget(s) {
  let roads = s.data.features.filter(
    (f) =>
      f.geometry.type === 'LineString' && f.properties.kind === 'road' && walkable(f.properties),
  );
  let selected = roads.find((f) => f.id === s.selected?.id);
  if (selected) return selected;
  let path = s.routes?.a?.path;
  if (path?.length) {
    let edge = [...path].sort((a, b) => b.length * b.exposure - a.length * a.exposure)[0];
    return roads.find((f) => f.id === edge.feature) || roads[0];
  }
  return [...roads].sort(
    (a, b) =>
      (['footway', 'path', 'pedestrian'].includes(b.properties.highway) ? 10000 : 0) +
      (b.properties.metrics.length?.value || 0) -
      ((['footway', 'path', 'pedestrian'].includes(a.properties.highway) ? 10000 : 0) +
        (a.properties.metrics.length?.value || 0)),
  )[0];
}
function longestSegment(f) {
  let best = [f.geometry.coordinates[0], f.geometry.coordinates[1]],
    d = 0;
  for (let i = 1; i < f.geometry.coordinates.length; i++) {
    let a = f.geometry.coordinates[i - 1],
      b = f.geometry.coordinates[i],
      v = distance(a, b);
    if (v > d) {
      d = v;
      best = [a, b];
    }
  }
  return { points: best, length: d };
}
export function geometryFor(s, p) {
  if (p.kind === 'removal') {
    let f = s.data.features.find((f) => f.id === p.targetId);
    return f ? structuredClone(f.geometry) : null;
  }
  if (p.kind === 'connection') return { type: 'LineString', coordinates: p.points };
  return {
    type: 'Polygon',
    coordinates: [rectangle(p.center, p.width, p.length, p.bearing, s.study.center)],
  };
}
function sampleSegment(a, b, origin) {
  let pa = project(a, origin),
    pb = project(b, origin),
    n = Math.max(3, Math.ceil(distance(a, b) / 5));
  return Array.from({ length: n }, (_, i) => [
    pa[0] + ((pb[0] - pa[0]) * (i + 0.5)) / n,
    pa[1] + ((pb[1] - pa[1]) * (i + 0.5)) / n,
  ]);
}
function planeShade(point, s, ring, height) {
  if (s.altitude <= 0) return false;
  let reach = height / Math.tan(s.altitude * rad);
  return contains([point[0] + s.vector[0] * reach, point[1] + s.vector[1] * reach], ring);
}
export function evaluateProposal(s, p) {
  let geom = geometryFor(s, p);
  if (!geom) return { valid: false, reason: 'The source object is no longer in this site.' };
  let ring = geom.type === 'Polygon' ? geom.coordinates[0] : null;
  if (ring && !ring.every((c) => contains(c, s.boundary)))
    return {
      valid: false,
      reason: 'Keep the proposed geometry inside your site boundary.',
      geometry: geom,
    };
  const bs = buildingList(s),
    obs = occluders(s.data.features, true),
    target =
      (p.kind === 'removal' ? null : s.data.features.find((f) => f.id === p.targetId)) ||
      roadTarget(s),
    segment = target?.geometry.type === 'LineString' ? longestSegment(target) : null;
  if (p.kind === 'massing') {
    if (
      bs.some((f) => intersects(ring, f)) ||
      s.data.features.some((f) => f.properties.kind === 'water' && intersects(ring, f))
    )
      return {
        valid: false,
        reason:
          'This mass overlaps an existing building or mapped water. Move it to a clear location.',
        geometry: geom,
      };
    const localRing = ring.map((c) => project(c, s.study.center));
    if (
      s.data.features.some(
        (f) =>
          f.properties.kind === 'road' &&
          f.geometry.type === 'LineString' &&
          f.geometry.coordinates
            .slice(1)
            .some(
              (b, i) =>
                clipSegment(
                  project(f.geometry.coordinates[i], s.study.center),
                  project(b, s.study.center),
                  localRing,
                ).length,
            ),
      )
    )
      return {
        valid: false,
        reason: 'The mass crosses a mapped street. Move it away from the street.',
        geometry: geom,
      };
  }
  if (p.kind === 'connection') {
    if (!p.points.every((c) => contains(c, s.boundary)))
      return { valid: false, reason: 'Both ends must be inside the boundary.', geometry: geom };
    let localA = project(p.points[0], s.study.center),
      localB = project(p.points[1], s.study.center);
    if (
      s.data.features.some(
        (f) =>
          ['building', 'water'].includes(f.properties.kind) &&
          f.geometry.type === 'Polygon' &&
          clipSegment(
            localA,
            localB,
            f.geometry.coordinates[0].map((c) => project(c, s.study.center)),
          ).length,
      )
    )
      return {
        valid: false,
        reason:
          'This direct link crosses a mapped building or water. Choose a different pair of points.',
        geometry: geom,
      };
    let g = graph(s.data.features, s.solar, obs, s.study.center, false),
      a = nearest(g, p.points[0]),
      b = nearest(g, p.points[1]);
    if (a.distance > 30 || b.distance > 30)
      return {
        valid: false,
        reason: 'Place connection endpoints within 30 m of mapped network nodes.',
        geometry: geom,
      };
    if (a.id === b.id)
      return { valid: false, reason: 'Select two different network nodes.', geometry: geom };
    let before = search(g, a.id, b.id),
      length = distance(g.nodes.get(a.id).coord, g.nodes.get(b.id).coord),
      edge = {
        a: a.id,
        b: b.id,
        length,
        exposure: 0,
        shade: 0,
        coords: [g.nodes.get(a.id).coord, g.nodes.get(b.id).coord],
      };
    g.nodes.get(a.id).edges.push({ to: b.id, e: edge });
    g.nodes.get(b.id).edges.push({ to: a.id, e: edge });
    let after = search(g, a.id, b.id);
    return {
      valid: true,
      geometry: { type: 'LineString', coordinates: edge.coords },
      metrics: [
        ['Existing journey', before ? Math.round(before.length) : 'Disconnected', 'm'],
        ['With connection', Math.round(after.length), 'm'],
        ['Distance saved', before ? Math.round(before.length - after.length) : 'New link', 'm'],
      ],
      benefit: before ? before.length - after.length : length,
      note: 'Geometric shortest path between the selected nodes. Ownership, crossings and permissions remain not documented.',
    };
  }
  let samples = segment ? sampleSegment(...segment.points, s.study.center) : [],
    base = samples.map((point) => s.solar.altitude > 0 && shadeAt(point, s.solar, obs)),
    after = base.slice();
  let localRing = ring?.map((c) => project(c, s.study.center));
  if (p.kind === 'canopy' || p.kind === 'trees')
    after = samples.map((point, i) => base[i] || planeShade(point, s.solar, localRing, p.height));
  if (p.kind === 'massing')
    after = samples.map(
      (point, i) =>
        base[i] || shadeAt(point, s.solar, [{ ring: localRing, height: p.height }], s.study.center),
    );
  if (p.kind === 'removal')
    after = samples.map((point) =>
      shadeAt(
        point,
        s.solar,
        obs.filter((b) => b.id !== p.targetId),
      ),
    );
  let b = samples.length ? (100 * base.filter(Boolean).length) / samples.length : null,
    a = samples.length ? (100 * after.filter(Boolean).length) / samples.length : null,
    foot = ring ? area(localRing) : 0;
  let metrics =
    s.solar.altitude > 0 && b !== null
      ? [
          ['Existing shade', Math.round(b), '%'],
          ['Proposed shade', Math.round(a), '%'],
          ['Change', Math.round(a - b), 'percentage points'],
        ]
      : [['Shade comparison', 'Unavailable', 'Choose daytime / a mapped street']];
  if (p.kind === 'massing')
    metrics.push([
      'Added floor area',
      Math.round(foot * Math.floor(p.height / 3)),
      'm² · uses 3 m floors',
    ]);
  else if (p.kind === 'removal') metrics.push(['Footprint removed', Math.round(foot), 'm²']);
  else metrics.push(['Intervention footprint', Math.round(foot), 'm²']);
  return {
    valid: true,
    geometry: geom,
    metrics,
    benefit: a === null ? 0 : a - b,
    area: foot,
    note:
      p.kind === 'trees'
        ? 'Conceptual canopy envelope; not a botanical tree model. Sampled direct-sun change only.'
        : p.kind === 'massing'
          ? 'Illustrative massing, not a source-confirmed buildable parcel. Floor area uses 3 m storeys.'
          : 'Shade on the selected street segment at the current hour. Review structural, access and planning feasibility.',
    sampleCount: samples.length,
    targetId: target?.id,
  };
}
export function propose(s, { intent = 'shade', variants = [] } = {}) {
  if (!s.boundary || !s.data.features.length)
    return { options: [], message: 'Choose a site and wait for its data first.' };
  if (
    ['shade', 'green'].includes(intent) &&
    !occluders(s.data.features, true).some((b) => b.height > 0)
  )
    return {
      options: [],
      message:
        'Existing shade cannot be compared without supported building heights. Import source-confirmed height or level data first.',
    };
  if (intent === 'access') {
    if (!s.origin || !s.destination || !s.g?.nodes)
      return {
        options: [],
        message: 'Set a start and destination using the route button, then ask for a connection.',
      };
    let p = {
      id: 'connection',
      kind: 'connection',
      title: 'Direct pedestrian connection',
      points: [s.g.nodes.get(s.origin).coord, s.g.nodes.get(s.destination).coord],
      height: 0.2,
      width: 3,
    };
    return { options: [{ ...p, result: evaluateProposal(s, p) }] };
  }
  if (intent === 'removal') {
    if (s.selected?.properties.kind !== 'building')
      return {
        options: [],
        message:
          'Select an existing building on the map first. Removal is a reversible scenario only.',
      };
    let p = {
      id: 'removal',
      kind: 'removal',
      title: 'Test removal of selected building',
      targetId: s.selected.id,
    };
    return { options: [{ ...p, result: evaluateProposal(s, p) }] };
  }
  let target = roadTarget(s),
    segment = target && longestSegment(target),
    origin = s.study.center,
    center = segment ? segment.points[0].map((v, i) => (v + segment.points[1][i]) / 2) : origin,
    a = segment ? project(segment.points[1], segment.points[0]) : [0, 1],
    bearing = (Math.atan2(a[0], a[1]) / rad + 360) % 180;
  if (intent === 'massing') {
    const dims = variants.length
        ? variants
        : [
            { width: 18, length: 24, height: 12 },
            { width: 20, length: 28, height: 18 },
            { width: 24, length: 30, height: 24 },
          ],
      options = [];
    for (let [i, v] of dims.slice(0, 3).entries()) {
      let p = {
        id: 'mass-' + i,
        kind: 'massing',
        title: ['Compact building', 'Mid-rise building', 'Larger building'][i],
        width: clamp(v.width, 8, 40),
        length: clamp(v.length, 10, 60),
        height: clamp(v.height, 6, 60),
        bearing: 0,
        targetId: target?.id,
      };
      for (let radius of [0, 40, 80, 120, 180]) {
        let found = false;
        for (let angle = 0; angle < 360; angle += 45) {
          p.center = unproject(
            [Math.sin(angle * rad) * radius, Math.cos(angle * rad) * radius],
            origin,
          );
          let r = evaluateProposal(s, p);
          if (r.valid) {
            options.push({ ...p, result: r });
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }
    return {
      options,
      message: options.length
        ? 'Illustrative locations avoid mapped buildings, roads and water. Parcel ownership and zoning are not source-confirmed.'
        : 'No clear location found near the centre. Select another site or use the mass controls to place a footprint.',
    };
  }
  if (!segment)
    return {
      options: [],
      message: 'No mapped walking street is available. Select or import a street first.',
    };
  const dims = variants.length
    ? variants
    : [
        { width: 3, length: Math.min(30, segment.length), height: 3.5 },
        { width: 4, length: Math.min(60, segment.length), height: 4 },
        { width: 5, length: Math.min(90, segment.length), height: 4.5 },
      ];
  let options = dims.slice(0, 3).map((v, i) => {
    let p = {
      id: 'shade-' + i,
      kind: intent === 'green' ? 'trees' : 'canopy',
      title:
        intent === 'green'
          ? 'Planting canopy option ' + (i + 1)
          : ['Focused shade', 'Wider shade', 'Broad shade'][i],
      center,
      bearing,
      width: clamp(v.width, 2, 10),
      length: clamp(v.length, 5, Math.max(5, segment.length)),
      height: clamp(v.height, 3, 8),
      targetId: target.id,
    };
    return { ...p, result: evaluateProposal(s, p) };
  });
  options.sort(
    (a, b) => b.result.benefit / (b.result.area || 1) - a.result.benefit / (a.result.area || 1),
  );
  return {
    options,
    message:
      'Compared by added sampled shade per intervention area at this hour. These are initial concepts; siting and local approvals require review.',
  };
}
