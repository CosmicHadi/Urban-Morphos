import { unproject } from './geometry.js';
export function shadePointToGround(m, p) {
  const x = (p[0] - m.panX - 450) / m.zoom + 450,
    y = (p[1] - m.panY - 335) / m.zoom + 335,
    u = (x - 450) / m.scale + m.centerX,
    v = -((y - 325) / m.scale + m.centerY) / m.tilt,
    c = Math.cos(m.bearing),
    s = Math.sin(m.bearing);
  return [u * c + v * s, -u * s + v * c];
}
export function shadeGroundToPoint(m, p) {
  const c = Math.cos(m.bearing),
    s = Math.sin(m.bearing),
    x = 450 + (p[0] * c - p[1] * s - m.centerX) * m.scale,
    y = 325 + (-(p[0] * s + p[1] * c) * m.tilt - m.centerY) * m.scale;
  return [m.panX + 450 + (x - 450) * m.zoom, m.panY + 335 + (y - 335) * m.zoom];
}
export function bindShadeEndpoints(host, drawing, study, abRoutes, tell, redraw = () => {}) {
  const svg = host.querySelector('svg'),
    m = drawing?.groundMapping;
  if (!svg || !m || !abRoutes) return;
  const position = (event) => {
    const p = svg.createSVGPoint();
    p.x = event.clientX;
    p.y = event.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };
  for (const node of host.querySelectorAll('[data-ab-endpoint]')) {
    let drag = null;
    node.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      node.setPointerCapture(e.pointerId);
      drag = position(e);
    };
    node.onpointermove = (e) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      drag = position(e);
      node.setAttribute(
        'transform',
        'translate(' +
          ((drag.x - m.panX - 450) / m.zoom + 450) +
          ' ' +
          ((drag.y - m.panY - 335) / m.zoom + 335) +
          ')',
      );
    };
    node.onpointerup = (e) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      const p = position(e);
      drag = null;
      const point = unproject(shadePointToGround(m, [p.x, p.y]), study.center);
      abRoutes.setEndpoint(node.dataset.abEndpoint, point).catch((error) => {
        tell(error.message);
        redraw();
      });
    };
    node.onpointercancel = () => {
      drag = null;
    };
    node.onkeydown = (e) => {
      const delta = {
        ArrowLeft: [-20, 0],
        ArrowRight: [20, 0],
        ArrowUp: [0, 20],
        ArrowDown: [0, -20],
      }[e.key];
      if (!delta) return;
      e.preventDefault();
      e.stopPropagation();
      const p = [Number(node.dataset.abX) + delta[0], Number(node.dataset.abY) + delta[1]];
      abRoutes.setEndpoint(node.dataset.abEndpoint, unproject(p, study.center)).catch((error) => {
        tell(error.message);
        redraw();
      });
    };
  }
}
