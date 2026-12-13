import { SECTION_PALETTE as P } from './section-palette.js';
import { sectionBackgroundBuildings } from './section-context.js';
import { englishName, englishText } from './english-names.js';
import { project, unproject, median, parseMetres } from './geometry.js';
import { clipSegment, contains } from './boundary.js';
import { sectionIntersections } from './site-insights.js';

export const sectionColors = {
  Terrain: '#ff5a5a',
  Building: '#cecece',
  Road: '#969ca2',
  Green: '#b9c6af',
  Water: '#b9d4df',
};
const finite = Number.isFinite;
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

// Local inverse-distance interpolation is bounded to the acquired grid's support.
// It is an approximation of the mixed-source DEM, never a local survey.
const terrainLookups = new WeakMap();
export function terrainElevation(cells, x, y) {
  if (!Array.isArray(cells)) return null;
  let grid = terrainLookups.get(cells);
  if (!grid) {
    const valid = cells.filter((c) => finite(c.x) && finite(c.y) && finite(c.elevation)),
      step = median(valid.map((c) => c.size).filter((v) => finite(v) && v > 0)),
      buckets = new Map();
    valid.forEach((c, i) => {
      if (!step) return;
      const key = Math.floor(c.x / step) + ',' + Math.floor(c.y / step);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push({ c, order: i });
    });
    grid = { valid, step, buckets };
    terrainLookups.set(cells, grid);
  }
  const { step } = grid;
  if (!grid.valid.length) return null;
  let candidates = [];
  if (step) {
    const ix = Math.floor(x / step),
      iy = Math.floor(y / step);
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++)
        candidates.push(...(grid.buckets.get(ix + dx + ',' + (iy + dy)) || []));
  } else candidates = grid.valid.map((c, order) => ({ c, order }));
  const nearest = candidates
    .map((p) => ({ ...p, d: Math.hypot(p.c.x - x, p.c.y - y) }))
    .sort((a, b) => a.d - b.d || a.order - b.order);
  if (!nearest.length) return null;
  if (nearest[0].d < 1e-6) return nearest[0].c.elevation;
  if (!step || nearest[0].d > step * 1.75) return null;
  const support = nearest.filter((p) => p.d <= step * 1.75).slice(0, 4);
  let weight = 0,
    total = 0;
  for (const p of support) {
    const w = 1 / (p.d * p.d);
    weight += w;
    total += p.c.elevation * w;
  }
  return weight ? total / weight : null;
}

export function automaticSection(boundary, origin, through = null) {
  if (!boundary?.length) return [];
  const ring = boundary.map((p) => project(p, origin)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]);
  const y = through ? project(through, origin)[1] : (Math.min(...ys) + Math.max(...ys)) / 2,
    a = [Math.min(...xs), y],
    b = [Math.max(...xs), y];
  const segments = clipSegment(a, b, ring).sort((a, b) => b.hi - b.lo - (a.hi - a.lo));
  return segments.length ? [segments[0].a, segments[0].b].map((p) => unproject(p, origin)) : [];
}

function polygonIntervals(start, end, rings) {
  let pieces = clipSegment(start, end, rings[0]).map(({ lo, hi }) => ({ lo, hi }));
  for (const hole of rings.slice(1))
    for (const cut of clipSegment(start, end, hole))
      pieces = pieces.flatMap((p) =>
        cut.hi <= p.lo || cut.lo >= p.hi
          ? [p]
          : [
              { lo: p.lo, hi: Math.min(p.hi, cut.lo) },
              { lo: Math.max(p.lo, cut.hi), hi: p.hi },
            ].filter((p) => p.hi - p.lo > 1e-8),
      );
  return pieces;
}
function crossing(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]],
    s = [d[0] - c[0], d[1] - c[1]],
    cross = (u, v) => u[0] * v[1] - u[1] * v[0],
    det = cross(r, s);
  if (Math.abs(det) < 1e-9) return null;
  const q = [c[0] - a[0], c[1] - a[1]],
    t = cross(q, s) / det,
    u = cross(q, r) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function createSectionProfile({
  features = [],
  origin,
  start,
  end,
  terrain = null,
  boundary = null,
  sampleCount = 81,
  flatGround = false,
}) {
  const a = project(start, origin),
    b = project(end, origin),
    length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!finite(length) || length < 1)
    throw Error('Choose two section points at least one metre apart.');
  const boundaryRing = boundary?.map((p) => project(p, origin));
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
    ground = (t) =>
      boundaryRing && !contains(at(t), boundaryRing)
        ? null
        : flatGround
          ? 0
          : terrainElevation(terrain?.cells, ...at(t));
  const count = Math.max(2, Math.min(401, Math.round(finite(sampleCount) ? sampleCount : 81))),
    samples = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    samples[i] = { t, distance: t * length, elevation: ground(t) };
  }
  const buildings = sectionIntersections(features, origin, a, b).map((piece) => {
    const feature = features.find((f) => f.id === piece.id),
      baseHeight = Math.max(0, Number(feature?.properties.displayBase) || 0);
    return {
      ...piece,
      ground: ground((piece.lo + piece.hi) / 2),
      baseHeight,
      levels: Number(feature?.properties['building:levels']) || null,
    };
  });
  const surfaces = [],
    roads = [];
  for (const f of features) {
    const p = f.properties || {},
      g = f.geometry;
    if (g.type === 'Polygon') {
      const kind =
        p.kind === 'water' || p.natural === 'water' || p.water
          ? 'Water'
          : p.kind === 'green' ||
              /park|garden|forest|wood|grass|meadow|recreation/.test(
                p.leisure || p.landuse || p.natural || '',
              )
            ? 'Green'
            : null;
      if (kind)
        for (const piece of polygonIntervals(
          a,
          b,
          g.coordinates.map((r) => r.map((c) => project(c, origin))),
        ))
          surfaces.push({ ...piece, kind, name: englishName(p, kind) });
    } else if (g.type === 'LineString' && (p.kind === 'road' || p.highway)) {
      for (let i = 1; i < g.coordinates.length; i++) {
        const t = crossing(
          a,
          b,
          project(g.coordinates[i - 1], origin),
          project(g.coordinates[i], origin),
        );
        if (t !== null && !roads.some((r) => r.id === f.id && Math.abs(r.t - t) < 1e-6))
          roads.push({
            t,
            id: f.id,
            name: englishName(p, p.highway || 'Street'),
            width: parseMetres(p.width),
          });
      }
    }
  }
  const elevations = samples.map((p) => p.elevation).filter(finite);
  const vegetation = [];
  for (const f of features) {
    if (f.properties?.natural !== 'tree' || f.geometry.type !== 'Point') continue;
    const q = project(f.geometry.coordinates, origin),
      t = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (length * length);
    if (t < 0 || t > 1) continue;
    const q0 = at(t);
    if (Math.hypot(q[0] - q0[0], q[1] - q0[1]) <= 3)
      vegetation.push({ t, height: parseMetres(f.properties.height), ground: ground(t) });
  }
  const axis = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const backgroundBuildings = sectionBackgroundBuildings(
    { localStart: a, axis, tangent: [-axis[1], axis[0]], profile: { length, buildings } },
    features
      .filter(
        (f) =>
          f.properties.kind === 'building' &&
          !f.properties.heightProxy &&
          finite(f.properties.displayHeight) &&
          f.geometry.type === 'Polygon',
      )
      .map((f) => ({
        id: f.id,
        height: f.properties.displayHeight,
        baseHeight: f.properties.displayBase || 0,
        levels: Number(f.properties['building:levels']) || null,
        rings: f.geometry.coordinates.map((r) => r.map((v) => project(v, origin))),
      })),
  )
    .map((v) => ({
      ...v,
      lo: v.lo / length,
      hi: v.hi / length,
      ground: ground((v.lo + v.hi) / 2 / length),
    }))
    .filter((v) => finite(v.ground));
  return {
    backgroundBuildings,
    length,
    samples,
    buildings,
    surfaces,
    roads,
    vegetation,
    flatGround,
    terrainAvailable: !flatGround && !!elevations.length,
    minimum: elevations.length ? Math.min(...elevations) : null,
    maximum: elevations.length ? Math.max(...elevations) : null,
    range: elevations.length ? Math.max(...elevations) - Math.min(...elevations) : null,
    terrainSource: terrain?.source || null,
    terrainMethod: terrain?.method || null,
  };
}

export function sectionSVG(
  profile,
  {
    units = 'metric',
    title = 'Section A–B',
    compact = false,
    mapping = null,
    illustrationOnly = false,
  } = {},
) {
  const factor = units === 'imperial' ? 3.280839895 : 1,
    unit = units === 'imperial' ? 'ft' : 'm',
    format = (v) =>
      finite(v) ? (v * factor).toLocaleString('en', { maximumFractionDigits: 1 }) : '—';
  const width = 1000,
    height = 350,
    baseline = 245,
    minimum = profile.minimum ?? 0,
    supported = profile.buildings.filter((b) => !profile.terrainAvailable || finite(b.ground)),
    maximum = Math.max(
      profile.maximum ?? 0,
      ...supported.map((b) => (b.ground ?? 0) + b.height),
      ...(profile.backgroundBuildings || []).map((b) => (b.ground || 0) + b.height),
    ),
    scale = mapping?.scale ?? Math.min(890 / profile.length, 180 / Math.max(1, maximum - minimum)),
    x = (t) =>
      mapping ? mapping.xy(t * profile.length, 0)[0] : 500 + (t - 0.5) * profile.length * scale,
    y = (e) => (mapping ? mapping.xy(0, e - minimum)[1] : baseline - (e - minimum) * scale);
  const cropTop = Math.max(0, Math.min(230, y(maximum) - 12)),
    contentBounds = { x: 40, y: cropTop, width: 930, height: 345 - cropTop };
  const groundAt = (t) => {
    const sample =
      profile.samples[
        Math.min(
          profile.samples.length - 1,
          Math.max(0, Math.round(t * (profile.samples.length - 1))),
        )
      ];
    return finite(sample?.elevation) ? sample.elevation : profile.terrainAvailable ? null : 0;
  };
  let body = '',
    path = '',
    last = false;
  for (const b of profile.backgroundBuildings || []) {
    const base = (b.ground || 0) + (b.baseHeight || 0),
      top = (b.ground || 0) + b.height;
    const l = x(b.lo),
      r = x(b.hi),
      t = y(top),
      bottom = y(base);
    body +=
      '<g data-section-background-building="' +
      esc(b.id) +
      '" fill="none" stroke="#d3d9d0" stroke-width=".75" vector-effect="non-scaling-stroke"><title>Mapped building behind the section; outline only, not a cut solid</title><path d="M' +
      l +
      ' ' +
      bottom +
      'V' +
      t +
      'H' +
      r +
      'V' +
      bottom +
      'Z"/>';
    if (Number.isInteger(b.levels) && b.levels > 0 && b.levels < 120)
      for (let i = 1; i < b.levels; i++)
        body += '<path d="M' + l + ' ' + y(base + ((top - base) * i) / b.levels) + 'H' + r + '"/>';
    body += '</g>';
  }
  for (const p of profile.samples) {
    if (!finite(p.elevation)) {
      last = false;
      continue;
    }
    path += (last ? 'L' : 'M') + x(p.t) + ' ' + y(p.elevation);
    last = true;
  }
  if (profile.flatGround || profile.terrainAvailable)
    body +=
      '<path data-section-ground d="' +
      path +
      '" fill="none" stroke="#1f2924" stroke-width="3" vector-effect="non-scaling-stroke"/>';
  else
    body +=
      '<path d="M' +
      x(0) +
      ' ' +
      baseline +
      'H' +
      x(1) +
      '" stroke="#999" stroke-dasharray="5 4"/><text x="60" y="235" font-size="10" fill="#777">Relative ground datum · terrain unavailable</text>';
  for (const b of supported) {
    const base = (b.ground ?? 0) + (b.baseHeight || 0),
      top = (b.ground ?? 0) + b.height,
      l = x(b.lo),
      w = x(b.hi) - l,
      h = (top - base) * scale;
    body +=
      '<g data-section-building><rect x="' +
      l +
      '" y="' +
      y(top) +
      '" width="' +
      w +
      '" height="' +
      h +
      '" fill="' +
      P.building +
      '" stroke="' +
      P.ink +
      '" stroke-width="1.5" vector-effect="non-scaling-stroke"><title>Modelled cut · ' +
      format(b.height) +
      ' ' +
      unit +
      '</title></rect>';
    if (Number.isInteger(b.levels) && b.levels > 0 && b.levels < 120)
      for (let i = 1; i < b.levels; i++) {
        const yy = y(base + ((top - base) * i) / b.levels);
        body +=
          '<path d="M' +
          l +
          ' ' +
          yy +
          'h' +
          w +
          '" stroke="#a8a69e" stroke-width=".65" vector-effect="non-scaling-stroke"/>';
      }
    if (b.levels && h > 0)
      body +=
        '<g data-section-scale-person transform="translate(' +
        (l + w / 2) +
        ' ' +
        y(base) +
        ') scale(' +
        scale +
        ' ' +
        -scale +
        ')" fill="#252923" stroke="#252923" stroke-width=".09"><title>1.75 m illustrative scale figure; not observed occupancy</title><circle cy="1.61" r=".14"/><path d="M-.15 1.4H.15L.12 .75H-.1Z"/><path d="M-.07 .8L-.2 0M.08 .8L.27 .03M-.12 1.3L-.35 .82M.12 1.3L.36 1" fill="none"/></g>';
    body += '</g>';
  }
  for (const surface of profile.surfaces) {
    const ps = [
      { t: surface.lo, elevation: groundAt(surface.lo) },
      ...profile.samples.filter((p) => p.t > surface.lo && p.t < surface.hi),
      { t: surface.hi, elevation: groundAt(surface.hi) },
    ].filter((p) => finite(p.elevation));
    if (ps.length > 1)
      body +=
        '<path data-section-surface="' +
        surface.kind +
        '" d="' +
        ps.map((p, i) => (i ? 'L' : 'M') + x(p.t) + ' ' + y(p.elevation)).join(' ') +
        '" fill="none" stroke="' +
        sectionColors[surface.kind] +
        '" stroke-width="3" vector-effect="non-scaling-stroke"/>';
  }
  for (const road of profile.roads) {
    const g = groundAt(road.t);
    if (!finite(g)) continue;
    const w = finite(road.width) ? road.width * scale : 2;
    body +=
      '<path data-section-road d="M' +
      (x(road.t) - w / 2) +
      ' ' +
      y(g) +
      'h' +
      w +
      '" stroke="#252923" stroke-width="2.5" vector-effect="non-scaling-stroke"><title>' +
      esc(englishText(road.name, 'Street')) +
      '</title></path>';
    if (road.width >= 3)
      body +=
        '<g data-section-scale-car transform="translate(' +
        x(road.t) +
        ' ' +
        y(g) +
        ') scale(' +
        scale +
        ' ' +
        -scale +
        ')" fill="#333832"><path d="M-.9 .2V1L-.65 1.5H.65L.9 1V.2Z"/><path d="M-.56 1.05H.56L.4 1.35H-.4Z" fill="#d5dad2"/><rect x="-.86" y="0" width=".27" height=".4"/><rect x=".59" y="0" width=".27" height=".4"/></g>';
  }
  const treeSymbol = (t, h, ground, illustrative = false) => {
    const crown = h * 0.38;
    let leaves = '';
    for (let i = 0; i < 30; i++) {
      const angle = i * 2.399963,
        r = Math.sqrt((i + 0.5) / 30),
        cx = Math.cos(angle) * crown * r,
        cy = h * 0.76 + Math.sin(angle) * h * 0.27 * r;
      leaves +=
        '<ellipse cx="' +
        cx +
        '" cy="' +
        cy +
        '" rx="' +
        crown * 0.22 +
        '" ry="' +
        h * 0.09 +
        '" fill="' +
        ['#8a9b77', '#afbea0', '#718767', '#c5cfb7'][i % 4] +
        '" opacity="1"/>';
    }
    return (
      '<g data-section-tree ' +
      (illustrative ? 'data-section-illustrative-planting="true"' : '') +
      ' transform="translate(' +
      x(t) +
      ' ' +
      y(ground) +
      ') scale(' +
      scale +
      ' ' +
      -scale +
      ')"><title>' +
      (illustrative
        ? 'Illustrative planting within mapped green area; 6 m schematic height'
        : 'Mapped tree; size estimated when absent') +
      '</title><path d="M0 0V' +
      h * 0.72 +
      'M0 ' +
      h * 0.43 +
      'L' +
      -crown * 0.7 +
      ' ' +
      h * 0.77 +
      'M0 ' +
      h * 0.57 +
      'L' +
      crown * 0.65 +
      ' ' +
      h * 0.88 +
      '" fill="none" stroke="#68715b" stroke-width=".18"/><ellipse cy="' +
      h * 0.77 +
      '" rx="' +
      crown +
      '" ry="' +
      h * 0.27 +
      '" fill="#a5b495" opacity="1"/>' +
      leaves +
      '</g>'
    );
  };
  for (const tree of profile.vegetation || []) {
    if (finite(tree.ground)) body += treeSymbol(tree.t, tree.height || 5, tree.ground);
  }
  for (const surface of profile.surfaces.filter((s) => s.kind === 'Green')) {
    const length = (surface.hi - surface.lo) * profile.length,
      count = Math.min(30, Math.floor(length / 18));
    for (let i = 0; i < count; i++) {
      const t = surface.lo + ((i + 0.5) / count) * (surface.hi - surface.lo);
      if (
        profile.buildings.some((b) => t >= b.lo && t <= b.hi) ||
        (profile.vegetation || []).some((v) => Math.abs(v.t - t) * profile.length < 7)
      )
        continue;
      const g = groundAt(t);
      if (finite(g)) body += treeSymbol(t, 6, g, true);
    }
    const countGrass = Math.min(200, Math.floor(length / 1.5));
    for (let i = 0; i < countGrass; i++) {
      const t = surface.lo + ((i + 0.5) / countGrass) * (surface.hi - surface.lo),
        g = groundAt(t);
      if (!finite(g)) continue;
      body +=
        '<path data-section-planting d="M' +
        x(t) +
        ' ' +
        y(g) +
        'l' +
        -0.17 * scale +
        ' ' +
        -0.45 * scale +
        'm' +
        0.17 * scale +
        ' ' +
        0.45 * scale +
        'l' +
        0.2 * scale +
        ' ' +
        -0.3 * scale +
        '" stroke="#7f9466" stroke-width=".5" fill="none"/>';
    }
  }
  const labelCandidates = [
    ...profile.surfaces.map((s) => ({ t: (s.lo + s.hi) / 2, name: s.name })),
    ...profile.roads.map((r) => ({ t: r.t, name: r.name })),
  ].sort((a, b) => a.t - b.t);
  let labelRight = -Infinity;
  for (const label of labelCandidates) {
    const text = String(label.name || '').slice(0, 30),
      xx = x(label.t),
      half = text.length * 2.7;
    if (xx - half < labelRight) continue;
    const g = groundAt(label.t);
    if (!finite(g)) continue;
    labelRight = xx + half + 12;
    body +=
      '<text data-section-label x="' +
      xx +
      '" y="' +
      (y(g) + 19) +
      '" text-anchor="middle" font-size="10" fill="#39453c">' +
      esc(text) +
      '</text>';
  }
  const positions = [0.14, 0.48, 0.78].filter(
    (t) => !profile.buildings.some((b) => t >= b.lo && t <= b.hi),
  );
  for (const t of positions) {
    const g = groundAt(t);
    if (!finite(g)) continue;
    body +=
      '<g data-section-scale-person transform="translate(' +
      x(t) +
      ' ' +
      y(g) +
      ') scale(' +
      scale +
      ' ' +
      -scale +
      ')" fill="#252923" stroke="#252923" stroke-width=".09" stroke-linecap="round"><circle cy="1.61" r=".14"/><path d="M-.15 1.4H.15L.12 .75H-.1Z"/><path d="M-.07 .8L-.2 0M.08 .8L.27 .03M-.12 1.3L-.35 .82M.12 1.3L.36 1" fill="none"/></g>';
  }
  if (illustrationOnly)
    return { svg: '<g data-shared-section-illustration="true">' + body + '</g>' };
  if (profile.terrainAvailable) {
    for (const t of [0, 1]) {
      const g = groundAt(t);
      if (!finite(g)) continue;
      const xx = x(t),
        yy = y(g);
      body +=
        '<g data-section-level fill="#ff5a5a"><path d="M' +
        (xx - 5) +
        ' ' +
        (yy - 9) +
        'h10l-5 7Z"/><path d="M' +
        (xx + 5) +
        ' ' +
        (yy - 9) +
        'h35" stroke="#ff5a5a"/><text x="' +
        (xx + 9) +
        '" y="' +
        (yy - 13) +
        '" font-size="10">' +
        (g >= 0 ? '+' : '') +
        format(g) +
        ' ' +
        unit +
        '</text></g>';
    }
  }
  body += '<path d="M' + x(0) + ' 272H' + x(1) + '" stroke="#d3d3cc"/>';
  for (let i = 0; i <= 4; i++) {
    const xx = x(i / 4);
    body +=
      '<path d="M' +
      xx +
      ' 272v5" stroke="#999"/><text x="' +
      xx +
      '" y="291" text-anchor="middle" font-size="10" fill="#777">' +
      format((i / 4) * profile.length) +
      ' ' +
      unit +
      '</text>';
  }
  body +=
    '<text x="' +
    x(0) +
    '" y="311" font-size="11">A</text><text x="' +
    x(1) +
    '" y="311" text-anchor="end" font-size="11">B</text><text x="60" y="334" font-size="10" fill="#777">' +
    (profile.flatGround ? 'Flat reference baseline' : 'Terrain') +
    ' / building cut / mapped vegetation · scale figures illustrative</text><text x="950" y="334" text-anchor="end" font-size="10" fill="#777">Equal X/Y scale · ' +
    (profile.flatGround ? 'flat baseline' : 'DEM') +
    '</text>';
  return {
    title,
    width,
    height,
    terrainAvailable: profile.terrainAvailable,
    contentBounds,
    cartography: { metersPerUnit: 1 / scale, projection: 'orthographic-section' },
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="350" viewBox="' +
      (compact
        ? [contentBounds.x, contentBounds.y, contentBounds.width, contentBounds.height].join(' ')
        : '0 0 1000 350') +
      '"><rect width="1000" height="350" fill="#ffffff"/><g font-family="Geist,Arial,sans-serif" fill="#333832">' +
      (compact
        ? ''
        : '<text x="60" y="30" font-size="18">' +
          esc(title) +
          '</text><text x="60" y="49" font-size="10">Orthographic 2D cut · equal horizontal and vertical scales</text>') +
      body +
      '</g></svg>',
  };
}
