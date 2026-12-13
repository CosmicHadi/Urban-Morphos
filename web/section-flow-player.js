import { createSectionSampler, advectSectionParticle } from './section-flow-advection.js';
import { SECTION_PALETTE as P } from './section-palette.js';
// Small cut-tray canvases share the same physical fields as the inspected section.
export function sectionFlowPlayer(host, section, field, drawing, { count = 180 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'street-flow-canvas';
  canvas.setAttribute('aria-label', 'Cut airflow streamlines');
  host.style.position = 'relative';
  host.append(canvas);
  const ctx = canvas.getContext('2d'),
    sampler = createSectionSampler(field.cells || [], section.profile.buildings),
    world = drawing.plot.world,
    plot = drawing.plot,
    cells = (field.cells || []).filter(
      (c) => c.x >= world.xMin && c.x <= world.xMax && c.z <= world.zMax,
    ),
    particles = Array.from({ length: Math.min(count, cells.length) }, () => ({
      age: 99,
      trail: [],
    }));
  let raf = 0,
    last = 0,
    time = 0,
    paused = false;
  function paint(now) {
    raf = 0;
    if (!canvas.isConnected || document.hidden || paused) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    time += dt;
    const box = host.getBoundingClientRect(),
      dpr = Math.min(2, devicePixelRatio || 1),
      w = box.width,
      h = box.height;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const scale = Math.min(w / drawing.width, h / drawing.height),
      ox = (w - drawing.width * scale) / 2,
      oy = (h - drawing.height * scale) / 2,
      xy = (p) => [
        ox + (plot.x + ((p.x - world.xMin) / (world.xMax - world.xMin)) * plot.width) * scale,
        oy +
          (plot.y + plot.height - ((p.z - world.zMin) / (world.zMax - world.zMin)) * plot.height) *
            scale,
      ];
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox + plot.x * scale, oy + plot.y * scale, plot.width * scale, plot.height * scale);
    ctx.clip();
    ctx.lineCap = 'round';
    for (const [i, p] of particles.entries()) {
      if (p.age > 8 || p.x < world.xMin || p.x > world.xMax || p.z < 0 || p.z > world.zMax) {
        const c = cells[(i * 37 + Math.floor(time * 9)) % cells.length];
        p.x = c.x;
        p.z = c.z;
        p.age = 0.5;
        p.trail = [];
      }
      const next = advectSectionParticle(
        sampler,
        p,
        dt,
        Math.min(40, Math.max(6, 6 / Math.max(field.maxSpeed, 0.1))),
      );
      if (!next) {
        p.age = 99;
        continue;
      }
      Object.assign(p, next);
      p.age += dt;
      p.trail.push({ x: p.x, z: p.z });
      if (p.trail.length > 45) p.trail.shift();
      ctx.beginPath();
      p.trail.forEach((q, j) => (j ? ctx.lineTo(...xy(q)) : ctx.moveTo(...xy(q))));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = globalThis.UrbanTheme?.get() === 'dark' ? '#a1baa5' : P.windTrace;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    ctx.restore();
    raf = requestAnimationFrame(paint);
  }
  const stop = () => {
      paused = true;
      cancelAnimationFrame(raf);
      raf = 0;
    },
    start = () => {
      if (!cells.length || field.maxSpeed < 0.02) return;
      paused = false;
      last = 0;
      if (!raf) raf = requestAnimationFrame(paint);
    };
  return {
    start,
    stop,
    destroy() {
      stop();
      canvas.remove();
    },
  };
}
