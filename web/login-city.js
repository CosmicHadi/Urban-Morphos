// Original explanatory artwork. No geographic data or analytical workers are used.
export const CITY_CYCLE = 21.6;
export const cityBuildings = Array.from({ length: 9 }, (_, i) => ({
  x: -130 + (i % 3) * 95,
  y: -130 + Math.floor(i / 3) * 95,
  w: 56,
  d: 56,
  h: [44, 68, 38, 70, 110, 62, 36, 58, 48][i],
  index: i,
})).sort((a, b) => a.x + a.y - b.x - b.y);
export const cityProject = (x, y, z = 0) => [320 + (x - y) * 0.82, 250 + (x + y) * 0.4 - z * 0.85];
const clamp = (x) => Math.max(0, Math.min(1, x)),
  ease = (x) => {
    x = clamp(x);
    return x * x * (3 - 2 * x);
  },
  pts = (a) => a.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' '),
  path = (a) => a.map((p, i) => (i ? 'L' : 'M') + p.map((v) => v.toFixed(2)).join(',')).join(' ');
export const cityPhase = (t) => {
  const s = ((t % CITY_CYCLE) + CITY_CYCLE) % CITY_CYCLE;
  return {
    seconds: s,
    index: s < 3.52 ? 0 : s < 13.52 ? 1 : 2,
    name: s < 3.52 ? 'form' : s < 13.52 ? 'environment' : 'access',
  };
};
export function cityHeight(b, t) {
  const s = cityPhase(t).seconds;
  return (
    b.h *
    ease((s - ((b.index % 3) + Math.floor(b.index / 3)) * 0.23) / 2.6) *
    (1 - ease((s - 19.6) / 2))
  );
}
const insideSolid = (p) =>
  cityBuildings.some(
    (b) =>
      p[2] < b.h + 1 &&
      p[0] > b.x - 1 &&
      p[0] < b.x + b.w + 1 &&
      p[1] > b.y - 1 &&
      p[1] < b.y + b.d + 1,
  );
export function cityAirVelocity(x, y, z) {
  let u = 1,
    v = -0.28;
  for (const b of cityBuildings) {
    if (z > b.h + 8) continue;
    const cx = b.x + b.w / 2,
      cy = b.y + b.d / 2,
      dx = x - cx,
      dy = y - cy,
      r2 = dx * dx + dy * dy,
      fade = Math.exp(-r2 / 7200),
      r = Math.sqrt(r2) || 1,
      dot = (dx - 0.28 * dy) / r,
      strength = Math.min(0.85, 1100 / Math.max(900, r2)) * fade;
    u -= strength * ((2 * dot * dx) / r - 1);
    v -= strength * ((2 * dot * dy) / r + 0.28);
    const nx = x - Math.max(b.x, Math.min(b.x + b.w, x)),
      ny = y - Math.max(b.y, Math.min(b.y + b.d, y)),
      d = Math.hypot(nx, ny);
    if (d > 0 && d < 24) {
      const force = 3.8 * (1 - d / 24) ** 2;
      u += (nx / d) * force;
      v += (ny / d) * force;
    }
    const wx = dx - 55,
      wy = dy + 16,
      w = Math.exp(-(wx * wx + wy * wy) / 1500) * (b.index % 2 ? 1 : -1) * 1.15;
    u -= (wy / 24) * w;
    v += (wx / 24) * w;
  }
  return [u + 0.12 * Math.sin(y * 0.07), v + 0.18 * Math.sin(x * 0.045)];
}
function traceAir(seed) {
  const r = [seed];
  let p = seed;
  for (let i = 0; i < 440; i++) {
    const a = cityAirVelocity(...p),
      mid = [p[0] + a[0] * 0.7, p[1] + a[1] * 0.7, p[2]],
      v = cityAirVelocity(...mid),
      speed = Math.hypot(...v) || 1,
      scale = 1.6 / Math.max(1, speed);
    let q = [p[0] + v[0] * scale, p[1] + v[1] * scale, p[2]];
    if (insideSolid(q)) {
      const alternatives = [
        [-v[1], v[0]],
        [v[1], -v[0]],
      ].map((d) => [p[0] + d[0] * scale, p[1] + d[1] * scale, p[2]]);
      q = alternatives.find((q) => !insideSolid(q));
      if (!q) break;
    }
    if (Math.abs(q[0]) > 180 || Math.abs(q[1]) > 180) break;
    r.push(q);
    p = q;
  }
  return r;
}
const inflowRoutes = [
    ...[-130, -75, -20, 35, 90, 145].flatMap((y) => [22, 42].map((z) => traceAir([-174, y, z]))),
    ...[-100, -20, 60].map((x) => traceAir([x, 174, 30])),
  ].filter((r) => r.length > 35),
  eddyRoutes = [
    [-55, 40, 26],
    [40, 40, 34],
    [40, -55, 28],
  ].map(([x, y, z]) =>
    Array.from({ length: 81 }, (_, i) => {
      const t = (i / 80) * Math.PI * 2;
      return [x + 13 * Math.cos(t), y + 13 * Math.sin(t), z + 3 * Math.sin(t)];
    }),
  );
export const cityWindRoutes = [...inflowRoutes, ...eddyRoutes];
// Orthographic eye ray: avoid painting wind over opaque foreground building faces.
export function cityPointOccluded(p) {
  return cityBuildings.some((b) => {
    let lo = 0,
      hi = Infinity;
    for (const [i, min, max, d] of [
      [0, b.x, b.x + b.w, 1],
      [1, b.y, b.y + b.d, 1],
      [2, 0, b.h, 0.8 / 0.85],
    ]) {
      lo = Math.max(lo, (min - p[i]) / d);
      hi = Math.min(hi, (max - p[i]) / d);
    }
    return hi > Math.max(lo, 0.01);
  });
}
function visibleWindPieces(route) {
  const pieces = [];
  let part = [];
  for (const p of route) {
    if (cityPointOccluded(p)) {
      if (part.length > 1) pieces.push(part);
      part = [];
    } else part.push(p);
  }
  if (part.length > 1) pieces.push(part);
  return pieces;
}
function smoothPath(points) {
  if (points.length < 2) return '';
  let d = 'M' + points[0].join(',');
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[Math.max(0, i - 1)],
      b = points[i],
      c = points[i + 1],
      e = points[Math.min(points.length - 1, i + 2)];
    d +=
      'C' +
      [
        b[0] + (c[0] - a[0]) / 6,
        b[1] + (c[1] - a[1]) / 6,
        c[0] - (e[0] - b[0]) / 6,
        c[1] - (e[1] - b[1]) / 6,
        ...c,
      ].join(',');
  }
  return d;
}

function hull(points) {
  const a = points.toSorted((p, q) => p[0] - q[0] || p[1] - q[1]),
    cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    lower = [],
    upper = [];
  for (const p of a) {
    while (lower.length > 1 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  for (const p of a.toReversed()) {
    while (upper.length > 1 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
export function cityShadow(b, sun) {
  const ground = [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.d],
      [b.x, b.y + b.d],
    ].map(([x, y]) => cityProject(x, y)),
    v = [320 - sun[0], 250 - sun[1]],
    length = Math.hypot(...v),
    size = (b.h * 1.15) / (0.6 + (250 - sun[1]) / 220),
    offset = v.map((v) => (v / length) * size);
  return hull([...ground, ...ground.map((p) => [p[0] + offset[0], p[1] + offset[1]])]);
}
const route = [
    [-55, -55],
    [40, -55],
    [40, 40],
    [-55, 40],
    [-55, -55],
  ],
  outerRoute = [
    [-148, -148],
    [136, -148],
    [136, 136],
    [-148, 136],
    [-148, -148],
  ],
  spokes = [
    [
      [-148, 40],
      [136, 40],
    ],
    [
      [40, -148],
      [40, 136],
    ],
    [
      [-7, 21],
      [-7, 40],
    ],
  ];
const routeMetrics = new WeakMap();
function onRoute(points, f) {
  let m = routeMetrics.get(points);
  if (!m) {
    let total = 0;
    const end = points
      .slice(1)
      .map(
        (p, i) =>
          (total += Math.hypot(
            p[0] - points[i][0],
            p[1] - points[i][1],
            (p[2] || 0) - (points[i][2] || 0),
          )),
      );
    m = { end, total };
    routeMetrics.set(points, m);
  }
  const d = (((f % 1) + 1) % 1) * m.total;
  let lo = 0,
    hi = m.end.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (m.end[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  const start = lo ? m.end[lo - 1] : 0,
    t = (d - start) / Math.max(0.001, m.end[lo] - start),
    a = points[lo],
    b = points[lo + 1];
  return a.map((v, j) => v + (b[j] - v) * t);
}
function airStreak(r, f, reveal = 1) {
  const chunks = [];
  let current = [],
    last = null;
  const closed = Math.hypot(...r[0].map((v, i) => v - r.at(-1)[i])) < 0.01;
  for (let k = 0; k < 25; k++) {
    const p = onRoute(r, f - ((24 - k) * (closed ? 0.62 : 0.22) * reveal) / 24);
    if (
      cityPointOccluded(p) ||
      (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 30)
    ) {
      if (current.length > 1) chunks.push(current);
      current = [];
    } else current.push(cityProject(...p));
    last = p;
  }
  if (current.length > 1) chunks.push(current);
  return chunks.map(smoothPath).join(' ');
}

export function setupLoginCity(root, entry) {
  if (!root || !entry) return null;
  const svg = root.querySelector('svg'),
    ns = 'http://www.w3.org/2000/svg',
    node = (tag, attrs, parent) => {
      const n = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      parent.append(n);
      return n;
    };
  const ground = svg.querySelector('[data-city-ground]'),
    shadowGroup = node('g', { class: 'login-sequence-shadows' }, ground),
    windGroup = node('g', { class: 'login-sequence-wind' }, svg),
    accessGroup = node('g', { class: 'login-sequence-access' }, ground),
    buildingGroup = svg.querySelector('[data-city-buildings]'),
    sky = svg.querySelector('[data-city-sky]');
  const shadows = cityBuildings.map(() => node('polygon', {}, shadowGroup)),
    windPaths = cityWindRoutes.flatMap((r, j) =>
      [0, 0.5].map((f, k) => ({
        r,
        f,
        speed: j >= cityWindRoutes.length - 3 ? 0.18 : 0.065 + (j % 4) * 0.009,
        node: node('path', { 'data-wind-route': j, class: 'login-wind-streak' }, windGroup),
      })),
    );

  const entrances = cityBuildings.map((b) => [
    [b.x + b.w / 2, b.y + b.d],
    [b.x + b.w / 2, b.y + b.d + 19],
    [40, b.y + b.d + 19],
  ]);
  const accessLines = [];
  for (const r of [outerRoute, route, ...spokes, ...entrances]) {
    const n = node('path', { d: path(r.map((p) => cityProject(...p, 1))) }, accessGroup);
    accessLines.push({ node: n, length: n.getTotalLength() });
  }
  for (const p of [
    ...entrances.map((r) => r[0]),
    ...route.slice(0, -1),
    [-148, 40],
    [136, 40],
    [40, -148],
    [40, 136],
  ])
    node(
      'circle',
      {
        cx: cityProject(...p, 1)[0],
        cy: cityProject(...p, 1)[1],
        r: 4.5,
        class: 'login-access-node',
      },
      accessGroup,
    );
  const accessDots = Array.from({ length: 10 }, (_, i) => ({
    f: i / 10,
    route: i % 3 === 0 ? outerRoute : i % 3 === 1 ? route : spokes[i % 2],
    node: node('circle', { r: 3.2, class: 'login-access-traveller' }, accessGroup),
  }));
  const blocks = cityBuildings.map((b) => ({
    b,
    a: node('polygon', { class: 'login-city-wall-a' }, buildingGroup),
    c: node('polygon', { class: 'login-city-wall-b' }, buildingGroup),
    roof: node('polygon', { class: 'login-city-roof' }, buildingGroup),
    windows: node('path', { class: 'login-city-windows' }, buildingGroup),
  }));
  const orbit = node(
      'path',
      {
        class: 'login-city-orbit',
        d: 'M105 95C105 59 201 30 320 30C439 30 535 59 535 95C535 131 439 160 320 160C201 160 105 131 105 95Z',
      },
      sky,
    ),
    sun = node('g', { class: 'login-sequence-sun' }, sky);
  node('circle', { r: 6 }, sun);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    node(
      'line',
      { x1: Math.cos(a) * 10, y1: Math.sin(a) * 10, x2: Math.cos(a) * 15, y2: Math.sin(a) * 15 },
      sun,
    );
  }
  const details = node('g', { class: 'login-access-details' }, svg),
    destinationSpecs = [
      {
        name: 'TRANSIT',
        point: [-148, 40],
        x: 70,
        y: 195,
        icon: 'M-6-6h12v10H-6ZM-4 7h1m6 0h1M-4-3h8',
      },
      { name: 'SERVICES', point: [40, -148], x: 510, y: 185, icon: 'M-5 0H5M0-5V5' },
      {
        name: 'PUBLIC SPACE',
        point: [136, 40],
        x: 500,
        y: 340,
        icon: 'M0 5V-1M-5-1a5 5 0 1 1 10 0ZM-4 6H4',
      },
      {
        name: 'LEARNING',
        point: [40, 136],
        x: 150,
        y: 365,
        icon: 'M0-4C-4-7-7-5-7-5V5s4-2 7 0c3-2 7 0 7 0V-5s-3-2-7 1Z M0-4V5',
      },
    ];
  const destinations = [];
  for (const [i, d] of destinationSpecs.entries()) {
    const at = cityProject(...d.point, 1);
    const leader = node(
      'path',
      { class: 'login-access-leader', d: path([at, [d.x, d.y]]) },
      details,
    );
    const g = node(
      'g',
      { class: 'login-destination', transform: `translate(${d.x},${d.y})` },
      details,
    );
    node('rect', { x: -15, y: -13, width: 30, height: 26, rx: 5 }, g);
    node('path', { d: d.icon }, g);
    const label = node('text', { x: 0, y: 26, 'text-anchor': 'middle' }, g);
    label.textContent = d.name;
    destinations.push({ g, leader, x: d.x, y: d.y, index: i, length: leader.getTotalLength() });
  }
  const labels = [...svg.querySelectorAll('[data-stage-label]')],
    envOpacity = (t) => ease((t - 2.9) / 1.2) * (1 - ease((t - 12.7) / 1.6)),
    accessOpacity = (t) => ease((t - 12.7) / 1.6) * (1 - ease((t - 19.6) / 2));
  function render(seconds, reduced = false) {
    const phase = cityPhase(seconds),
      t = phase.seconds,
      angle = ((t - 3.52) / 10) * Math.PI * 2,
      sunPosition = [320 + 215 * Math.cos(angle), 95 + 65 * Math.sin(angle)],
      env = reduced ? 0 : envOpacity(t),
      access = reduced ? 0 : accessOpacity(t);
    root.dataset.stage = reduced ? 'form' : phase.name;
    root.dataset.cycleTime = t.toFixed(2);
    blocks.forEach(({ b, a, c, roof, windows }) => {
      const h = reduced ? b.h : cityHeight(b, t),
        q = [
          [b.x, b.y],
          [b.x + b.w, b.y],
          [b.x + b.w, b.y + b.d],
          [b.x, b.y + b.d],
        ].map((p) => cityProject(...p)),
        r = [
          [b.x, b.y],
          [b.x + b.w, b.y],
          [b.x + b.w, b.y + b.d],
          [b.x, b.y + b.d],
        ].map((p) => cityProject(...p, h));
      a.setAttribute('points', pts([q[1], q[2], r[2], r[1]]));
      c.setAttribute('points', pts([q[2], q[3], r[3], r[2]]));
      roof.setAttribute('points', pts(r));
      let w = '';
      for (let z = 13; z < b.h - 5; z += 14) {
        const v = (z / b.h) * h;
        w += path([
          cityProject(b.x + b.w, b.y, v),
          cityProject(b.x + b.w, b.y + b.d, v),
          cityProject(b.x, b.y + b.d, v),
        ]);
      }
      windows.setAttribute('d', w);
    });
    sky.style.opacity = env;
    shadowGroup.style.opacity = env;
    windGroup.style.opacity = env;
    accessGroup.style.opacity = access;
    details.style.opacity = access;
    sun.setAttribute(
      'transform',
      `translate(${sunPosition}) scale(${0.8 + 0.2 * ease((t - 2.9) / 1.2)})`,
    );
    orbit.setAttribute('stroke-dasharray', String(orbit.getTotalLength()));
    orbit.setAttribute(
      'stroke-dashoffset',
      String(orbit.getTotalLength() * (1 - ease((t - 2.9) / 1.2))),
    );
    shadows.forEach((p, i) =>
      p.setAttribute('points', pts(cityShadow(cityBuildings[i], sunPosition))),
    );
    windPaths.forEach(({ r, f, speed, node }, i) =>
      node.setAttribute(
        'd',
        airStreak(r, (t - 3.52) * speed + f, ease((t - 2.9 - (i % 3) * 0.08) / 1.2)),
      ),
    );
    accessLines.forEach(({ node, length }, i) => {
      node.setAttribute('stroke-dasharray', length);
      node.setAttribute('stroke-dashoffset', length * (1 - ease((t - 12.7 - i * 0.025) / 1.3)));
    });
    destinations.forEach(({ g, leader, x, y, index, length }) => {
      const r = ease((t - 12.8 - index * 0.15) / 1.25);
      g.style.opacity = r;
      g.setAttribute('transform', `translate(${x},${y + 8 * (1 - r)}) scale(${0.9 + 0.1 * r})`);
      leader.setAttribute('stroke-dasharray', length);
      leader.setAttribute('stroke-dashoffset', length * (1 - r));
    });
    accessDots.forEach(({ f, node, route: r }, i) => {
      node.style.opacity = ease((t - 13.15 - i * 0.06) / 1.1);
      const p = cityProject(...onRoute(r, (t - 13.52) / 4 + f), 2);
      node.setAttribute('cx', p[0]);
      node.setAttribute('cy', p[1]);
    });
    labels.forEach((n, i) => (n.dataset.active = String(i === (reduced ? 0 : phase.index))));
  }
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let elapsed = 0,
    last = 0,
    lastPaint = 0,
    raf = null,
    manual = false;
  function tick(now) {
    raf = null;
    if (entry.hidden || document.hidden || manual || preference.matches) {
      last = 0;
      return;
    }
    if (last) elapsed += now - last;
    last = now;
    if (now - lastPaint > 25) {
      render(elapsed / 1000);
      lastPaint = now;
    }
    raf = requestAnimationFrame(tick);
  }
  function sync() {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    last = 0;
    if (preference.matches) {
      render(8, true);
      return;
    }
    if (!entry.hidden && !document.hidden && !manual) raf = requestAnimationFrame(tick);
  }
  render(0);
  sync();
  preference.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  const observer = new MutationObserver(sync);
  observer.observe(entry, { attributes: true, attributeFilter: ['hidden'] });
  return {
    pause() {
      manual = true;
      sync();
    },
    play() {
      manual = false;
      sync();
    },
    seek(seconds) {
      elapsed = seconds * 1000;
      render(seconds, preference.matches);
    },
    destroy() {
      manual = true;
      sync();
      observer.disconnect();
      preference.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    },
  };
}
