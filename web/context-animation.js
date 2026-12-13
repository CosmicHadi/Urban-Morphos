import { createWindTrails3D } from './wind-trails-3d.js';
import { clipSegment, contains } from './boundary.js';
import { project, unproject } from './geometry.js';

export const PEDESTRIAN_COLOUR = '#8b2058';
export const FLOW_TRACE_COLOUR = '#ffe08a';
export const FLOW_TRACE_OUTLINE = 'rgba(20,24,32,.72)';

// Exact footprint collision guards supplement the coarser simulation grid.
export function flowSegmentClear(a, b, polygons) {
  for (const rings of polygons) {
    let solid = clipSegment(a, b, rings[0]);
    for (const hole of rings.slice(1))
      for (const cut of clipSegment(a, b, hole))
        solid = solid.flatMap((p) =>
          cut.hi <= p.lo || cut.lo >= p.hi
            ? [p]
            : [
                { lo: p.lo, hi: Math.min(p.hi, cut.lo) },
                { lo: Math.max(p.lo, cut.hi), hi: p.hi },
              ].filter((p) => p.hi - p.lo > 1e-8),
        );
    if (solid.length) return false;
  }
  return true;
}
// Display playback is separate from simulation time and never creates values.
export function pathPosition(path, metres, origin) {
  const points = path.map((p) => project(p, origin)),
    lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(
      lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    );
  const total = lengths.at(-1);
  if (!total) return path[0];
  let d = ((metres % total) + total) % total,
    i = 1;
  while (i < lengths.length - 1 && lengths[i] < d) i++;
  const t = (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
  return unproject(
    [
      points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
      points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t,
    ],
    origin,
  );
}
export function setupContextAnimation(map, state) {
  let canvas = null,
    ctx = null,
    spec = null,
    particles = [],
    frame = 0,
    last = 0,
    elapsed = 0,
    visible = false,
    playing = true,
    explicit = false,
    cells = [],
    hash = new Map(),
    cellSize = 1,
    origin = null,
    paths = [],
    obstacles = new Map();
  const wind3d = createWindTrails3D(map);
  const traceId = 'context-flow-traces';
  const emptyTraces = () => ({ type: 'FeatureCollection', features: [] });
  function clearSegment(a, b) {
    const found = new Set();
    for (
      let x = Math.floor(Math.min(a[0], b[0]) / cellSize);
      x <= Math.floor(Math.max(a[0], b[0]) / cellSize);
      x++
    )
      for (
        let y = Math.floor(Math.min(a[1], b[1]) / cellSize);
        y <= Math.floor(Math.max(a[1], b[1]) / cellSize);
        y++
      )
        for (const poly of obstacles.get(x + ',' + y) || []) found.add(poly);
    return flowSegmentClear(a, b, [...found]);
  }
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }
  function clear() {
    stop();
    spec = null;
    particles = [];
    cells = [];
    paths = [];
    hash.clear();
    obstacles.clear();
    wind3d.clear();
    if (map.getSource(traceId)) map.getSource(traceId).setData(emptyTraces());
    if (canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.style.display = 'none';
    }
  }
  function prepare(input) {
    clear();
    spec = input;
    origin = state.study.center;
    elapsed = 0;
    if (!spec) return;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'context-simulation-canvas';
      canvas.setAttribute('aria-label', 'Calculated flow playback');
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        background: 'transparent',
        zIndex: 4,
      });
      map.getContainer().append(canvas);
      ctx = canvas.getContext('2d');
    }
    paths = (spec.paths || [])
      .map((path) => {
        const p = path.map((q) => project(q, origin)),
          cum = [0];
        for (let i = 1; i < p.length; i++)
          cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
        return { p, cum, length: cum.at(-1) };
      })
      .filter((p) => p.length > 0);
    const field = spec.field;
    const inputs =
      spec.type === 'rain' && field
        ? field.x.map((x, i) => ({
            point: unproject([x, field.y[i]], origin),
            vx: field.ux[spec.initialFrame || 0]?.[i] || 0,
            vy: field.uy[spec.initialFrame || 0]?.[i] || 0,
            size: field.cellSize,
          }))
        : spec.cells || [];
    cells = inputs
      .filter((c) => Number.isFinite(c.vx) && Number.isFinite(c.vy))
      .map((c) => ({ ...c, local: project(c.point, origin) }));
    cellSize = cells[0]?.size || 20;
    for (const c of cells)
      hash.set(Math.round(c.local[0] / cellSize) + ',' + Math.round(c.local[1] / cellSize), c);
    if (spec.type === 'field')
      for (const f of state.data?.features || []) {
        if (f.properties?.kind !== 'building' || f.geometry.type !== 'Polygon') continue;
        const rings = f.geometry.coordinates.map((r) => r.map((p) => project(p, origin))),
          xs = rings[0].map((p) => p[0]),
          ys = rings[0].map((p) => p[1]);
        for (
          let x = Math.floor(Math.min(...xs) / cellSize);
          x <= Math.floor(Math.max(...xs) / cellSize);
          x++
        )
          for (
            let y = Math.floor(Math.min(...ys) / cellSize);
            y <= Math.floor(Math.max(...ys) / cellSize);
            y++
          ) {
            const key = x + ',' + y;
            if (!obstacles.has(key)) obstacles.set(key, []);
            obstacles.get(key).push(rings);
          }
      }
    const count = Math.min(
      1300,
      spec.type === 'agents' ? spec.paths?.length || 0 : cells.length ? 1300 : 0,
    );
    particles = Array.from({ length: count }, (_, i) => ({
      phase: (i * 0.61803398875) % 1,
      seed: i,
      x: 0,
      y: 0,
      age: 999,
      lifetime: 8 + Math.random() * 8,
    }));
    canvas.style.display = visible ? 'block' : 'none';
    draw(0);
    if (spec.type === 'field') wind3d.bringToFront();
    start();
  }
  function sample(x, y) {
    const ix = Math.round(x / cellSize),
      iy = Math.round(y / cellSize);
    let best = null,
      d = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const c = hash.get(ix + a + ',' + (iy + b));
        if (!c) continue;
        const r = Math.hypot(c.local[0] - x, c.local[1] - y);
        if (r < d) {
          d = r;
          best = c;
        }
      }
    return d < cellSize * 0.85 ? best : null;
  }
  function draw(dt) {
    if (!ctx || !visible || !spec) return;
    const box = map.getContainer(),
      w = box.clientWidth,
      h = box.clientHeight,
      dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (state.boundary?.length) {
      ctx.beginPath();
      state.boundary.forEach((p, i) => {
        const q = map.project(p);
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.clip();
    }
    const traces = [];
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = FLOW_TRACE_COLOUR;
    ctx.fillStyle = spec.type === 'agents' ? PEDESTRIAN_COLOUR : '#287ea3';
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (spec.type === 'agents') {
        const path = paths[i % paths.length];
        if (!path) continue;
        let d =
            (elapsed * (spec.speed || 1.4) * (spec.rate || 20) + p.phase * path.length) %
            path.length,
          j = 1;
        while (j < path.cum.length - 1 && path.cum[j] < d) j++;
        const f = (d - path.cum[j - 1]) / (path.cum[j] - path.cum[j - 1] || 1),
          point = unproject(
            [
              path.p[j - 1][0] + (path.p[j][0] - path.p[j - 1][0]) * f,
              path.p[j - 1][1] + (path.p[j][1] - path.p[j - 1][1]) * f,
            ],
            origin,
          ),
          q = map.project(point);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }
      let c = sample(p.x, p.y);
      if (!c || p.age > (p.lifetime || 7)) {
        c =
          cells[
            spec.type === 'field'
              ? Math.floor(Math.random() * cells.length)
              : (i * 37 + Math.floor(elapsed * 13)) % cells.length
          ];
        if (!c) continue;
        p.x = c.local[0];
        p.y = c.local[1];
        p.age = 0;
        p.lifetime = 8 + Math.random() * 8;
        p.trail = [];
        if (spec.type === 'field') {
          const jitter = [
            p.x + (Math.random() - 0.5) * cellSize * 0.65,
            p.y + (Math.random() - 0.5) * cellSize * 0.65,
          ];
          if (sample(...jitter) && clearSegment([p.x, p.y], jitter)) {
            p.x = jitter[0];
            p.y = jitter[1];
          }
          let back = [p.x, p.y],
            length = 0;
          for (let j = 0; j < 200 && length < (spec.trailLength || 60); j++) {
            const v = sample(...back),
              speed = v && Math.hypot(v.vx, v.vy);
            if (!v || speed < 0.001) break;
            const step = Math.min(cellSize * 0.2, 3),
              next = [back[0] - (v.vx / speed) * step, back[1] - (v.vy / speed) * step];
            if (!sample(...next) || !clearSegment(back, next)) break;
            p.trail.unshift([...next, v.value ?? Math.hypot(v.vx, v.vy)]);
            length += step;
            back = next;
          }
          p.trail.push([p.x, p.y, c.value ?? Math.hypot(c.vx, c.vy)]);
        }
      }
      const speed =
          Math.min(
            (cellSize * 0.4) / Math.max(0.001, Math.hypot(c.vx, c.vy) * Math.max(dt, 0.001)),
            cellSize * 1.5,
          ) * (spec.speedScale ?? 1),
        mx = p.x + (c.vx * dt * speed) / 2,
        my = p.y + (c.vy * dt * speed) / 2,
        mid = sample(mx, my);
      if (!mid) {
        p.age = 999;
        p.trail = [];
        continue;
      }
      const nx = p.x + mid.vx * dt * speed,
        ny = p.y + mid.vy * dt * speed;
      if (!sample(nx, ny) || (spec.type === 'field' && !clearSegment([p.x, p.y], [nx, ny]))) {
        p.age = 999;
        p.trail = [];
        continue;
      }
      p.x = nx;
      p.y = ny;
      p.age += dt;
      p.trail ||= [];
      const lastPoint = p.trail[p.trail.length - 1];
      const spacing = Math.max(0.7, Math.min(2, cellSize * 0.08));
      if (
        spec.type !== 'field' ||
        !lastPoint ||
        Math.hypot(p.x - lastPoint[0], p.y - lastPoint[1]) >= spacing
      )
        p.trail.push([p.x, p.y, c.value ?? Math.hypot(c.vx, c.vy)]);
      if (p.trail.length > (spec.type === 'field' ? 500 : 24)) p.trail.shift();
      if (spec.type === 'field') {
        let distance = 0;
        for (let j = p.trail.length - 1; j > 0; j--) {
          distance += Math.hypot(
            p.trail[j][0] - p.trail[j - 1][0],
            p.trail[j][1] - p.trail[j - 1][1],
          );
          if (distance > (spec.trailLength || 60)) {
            p.trail.splice(0, j);
            break;
          }
        }
        if (p.trail.length > 1)
          traces.push([...p.trail, [p.x, p.y, mid.value ?? Math.hypot(mid.vx, mid.vy)]]);
        continue;
      }
      ctx.beginPath();
      for (let j = 0; j < p.trail.length; j++) {
        const q = map.project(unproject(p.trail[j], origin));
        if (j) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      }
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = FLOW_TRACE_OUTLINE;
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = FLOW_TRACE_COLOUR;
      ctx.stroke();
    }
    ctx.restore();
    if (spec.type === 'field') {
      if (map.getSource(traceId)) map.getSource(traceId).setData(emptyTraces());
      wind3d.setTrails(traces, origin, spec.pedestrianHeight || 1.5, spec.colourMax || 2);
    }
  }
  function start() {
    if (
      frame ||
      !particles.length ||
      !visible ||
      !playing ||
      !spec ||
      document.hidden ||
      (reduced?.matches && !explicit)
    )
      return;
    const tick = (t) => {
      frame = 0;
      if (!visible || !playing || !spec || document.hidden || (reduced?.matches && !explicit))
        return;
      if (!last || t - last >= 32) {
        const dt = last ? Math.min(0.08, (t - last) / 1000) : 0.032;
        last = t;
        elapsed += dt;
        draw(dt);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    stop();
    if (!document.hidden) start();
  }
  document.addEventListener('visibilitychange', refresh);
  return {
    show: prepare,
    setTrailLength(value) {
      if (spec?.type !== 'field') return;
      spec.trailLength = Math.max(10, Math.min(200, Number(value) || 60));
      for (const p of particles) p.age = 999;
      draw(0);
    },
    setFrame(index) {
      if (spec?.type === 'rain')
        for (let i = 0; i < cells.length; i++) {
          cells[i].vx = spec.field.ux[index]?.[i] || 0;
          cells[i].vy = spec.field.uy[index]?.[i] || 0;
        }
    },
    setVisible(v) {
      visible = v;
      if (!v) {
        clear();
      } else {
        if (canvas) canvas.style.display = 'block';
        start();
      }
    },
    setPlaying(v, options = {}) {
      playing = v;
      if (options.explicit) explicit = true;
      stop();
      if (v) start();
    },
    destroy() {
      clear();
      wind3d.destroy();
      if (map.getLayer(traceId)) map.removeLayer(traceId);
      if (map.getSource(traceId)) map.removeSource(traceId);
      canvas?.remove();
      document.removeEventListener('visibilitychange', refresh);
    },
  };
}
