import { basemapFeatureColour, getBasemapColours } from './basemap-palette.js';
import { stackLift, stackWallPath } from './stack-motion.js';
import { roadLineWeight } from './road-styling.js';
import { visualHeight } from './heights.js';
import { project } from './geometry.js';
import { matchesLayer } from './map-layers.js';
const fmt = (n) => Number(n).toFixed(3);
const polygonPath = (rings, xy, z = 0) =>
  rings
    .map((r) => r.map((p, i) => (i ? 'L' : 'M') + xy(p, z).map(fmt).join(' ')).join(' ') + 'Z')
    .join(' ');
const shade = (hex, factor) =>
  /^#[a-f\d]{6}$/i.test(hex)
    ? '#' +
      hex
        .slice(1)
        .match(/../g)
        .map((x) =>
          Math.round(parseInt(x, 16) * factor)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : hex;

/** Original vector renderer over the site's permitted geometry, not captured target code. */
export function diagramGeometry({
  data,
  boundary,
  study,
  layers,
  colour,
  projection = 'plan',
  context = true,
  theme = 'light',
  bearing = 45, // axonometric: north top-left, east top-right
  elevation = 35.26438968,
  fitData = data,
  stackCamera = null,
  animatedStack = false,
}) {
  const points = boundary.map((p) => project(p, study.center)),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    size = Math.max(1, maxX - minX, maxY - minY),
    scale = 480 / size,
    cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2,
    isometric = projection === 'isometric',
    raised = isometric || projection === 'stack';
  const theta = (bearing * Math.PI) / 180,
    tilt = (elevation * Math.PI) / 180;
  const raw = (p, z = 0) => {
    let q = project(p, study.center),
      x = q[0] - cx,
      y = q[1] - cy;
    return [
      x * Math.cos(theta) - y * Math.sin(theta),
      -(x * Math.sin(theta) + y * Math.cos(theta)) * Math.sin(tilt) - z * Math.cos(tilt),
    ];
  };
  let fit = 1,
    offset = [0, 0],
    drawingBounds = [60, 95, (maxX - minX) * scale, (maxY - minY) * scale];
  if (isometric) {
    const extent = boundary.map((p) => raw(p));
    for (const f of fitData.features) {
      if (
        f.geometry.type !== 'Polygon' ||
        !layers.some((l) => ['building', 'building-info'].includes(l.group) && matchesLayer(l, f))
      )
        continue;
      const height = visualHeight(f.properties);
      for (const ring of f.geometry.coordinates) for (const p of ring) extent.push(raw(p, height));
    }
    const xx = extent.map((p) => p[0]),
      yy = extent.map((p) => p[1]),
      loX = Math.min(...xx),
      hiX = Math.max(...xx),
      loY = Math.min(...yy),
      hiY = Math.max(...yy);
    fit = Math.min(520 / (hiX - loX || 1), 470 / (hiY - loY || 1));
    offset = [300 - ((loX + hiX) * fit) / 2, 327.5 - ((loY + hiY) * fit) / 2];
    drawingBounds = [
      300 - ((hiX - loX) * fit) / 2,
      327.5 - ((hiY - loY) * fit) / 2,
      (hiX - loX) * fit,
      (hiY - loY) * fit,
    ];
  }
  const xy = (p, z = 0) => {
    if (isometric) {
      const q = raw(p, z);
      return [offset[0] + q[0] * fit, offset[1] + q[1] * fit];
    }
    const q = project(p, study.center);
    const point = [60 + (q[0] - minX) * scale, 95 + (maxY - q[1]) * scale];
    if (projection === 'stack' && z) {
      if (stackCamera) {
        const p = stackCamera,
          det = p.a * p.d - p.b * p.c,
          dz = -z * scale * Math.cos(tilt);
        point[0] += (-p.c * dz) / det;
        point[1] += (p.a * dz) / det;
      } else point[1] -= z * scale;
    }
    return point;
  };
  const line = (coordinates) => coordinates.map((p) => xy(p).map(fmt).join(',')).join(' ');
  let backdrop = '',
    shapes =
      '<defs><pattern id="diagram-unknown-height" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M0 8L8 0M-2 2L2-2M6 10L10 6" stroke="#78838e" stroke-width="1"/></pattern></defs>',
    proxyCount = 0;
  if (context)
    for (const f of data.features) {
      let g = f.geometry;
      if (g.type === 'Polygon' && f.properties.kind !== 'building')
        backdrop +=
          '<path d="' +
          polygonPath(g.coordinates, xy) +
          '" fill="' +
          basemapFeatureColour(f.properties, theme) +
          '" fill-rule="evenodd" stroke="none" opacity="1"/>';
      else if (g.type === 'LineString')
        backdrop +=
          '<polyline points="' +
          line(g.coordinates) +
          '" fill="none" stroke="' +
          getBasemapColours(theme).roadEdge +
          '" stroke-width="' +
          roadLineWeight(f.properties) * 0.4 +
          '" opacity="1"/>';
    }
  for (const layer of layers) {
    let features = data.features.filter((f) => matchesLayer(layer, f));
    if (isometric)
      features.sort((a, b) => {
        const p = (f) => {
          let c =
            f.geometry.type === 'Point'
              ? f.geometry.coordinates
              : f.geometry.type === 'Polygon'
                ? f.geometry.coordinates[0][0]
                : f.geometry.coordinates[0];
          return xy(c)[1];
        };
        return p(a) - p(b);
      });
    for (const f of features) {
      const g = f.geometry,
        c = colour(layer, f, data.features),
        opacity = 1,
        dash =
          layer.pattern === 'dash'
            ? ' stroke-dasharray="5 3"'
            : layer.pattern === 'dot'
              ? ' stroke-dasharray="1 3"'
              : '';
      if (g.type === 'Polygon') {
        const building = raised && ['building', 'building-info'].includes(layer.group),
          z = building ? visualHeight(f.properties) : 0,
          base = building ? Math.max(0, Number(f.properties.displayBase) || 0) : 0;
        if (building && f.properties.heightProxy) proxyCount++;
        if (animatedStack && projection === 'stack' && building) {
          const lift = z * scale * Math.cos(tilt),
            bottom = base * scale * Math.cos(tilt),
            shades = [[], []];
          for (const ring of g.coordinates)
            for (let i = 0; i < ring.length - 1; i++)
              shades[i % 2].push(...xy(ring[i], 0), ...xy(ring[i + 1], 0));
          for (const [i, edges] of shades.entries())
            if (edges.length)
              shapes +=
                '<path data-stack-edges="' +
                edges.join(',') +
                '" data-stack-bottom="' +
                bottom +
                '" data-stack-top="' +
                lift +
                '" d="' +
                stackWallPath(edges, bottom, lift, stackCamera) +
                '" fill="' +
                shade(c, i ? 0.78 : 0.88) +
                '" stroke="none"/>';
          const offset = stackLift(stackCamera, lift);
          shapes +=
            '<path data-stack-roof="' +
            lift +
            '" transform="translate(' +
            offset.join(' ') +
            ')" d="' +
            polygonPath(g.coordinates, xy, 0) +
            '" fill="' +
            c +
            '" fill-rule="evenodd" stroke="none"/>';
          continue;
        }
        if (z > base) {
          const walls = [];
          for (const ring of g.coordinates)
            for (let i = 0; i < ring.length - 1; i++) {
              let a = ring[i],
                b = ring[i + 1],
                p = [xy(a, base), xy(b, base), xy(b, z), xy(a, z)];
              walls.push({
                depth: (p[0][1] + p[1][1]) / 2,
                svg:
                  '<polygon points="' +
                  p.map((q) => q.map(fmt).join(',')).join(' ') +
                  '" fill="' +
                  shade(
                    c,
                    0.8 +
                      0.12 * Math.abs(Math.cos(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 4)),
                  ) +
                  '" stroke="none" stroke-width="0" opacity="' +
                  opacity +
                  '"/>',
              });
            }
          shapes += walls
            .sort((a, b) => a.depth - b.depth)
            .map((w) => w.svg)
            .join('');
        }
        shapes +=
          '<path d="' +
          polygonPath(g.coordinates, xy, z) +
          '" fill="' +
          c +
          '" fill-rule="evenodd" fill-opacity="' +
          opacity +
          '" stroke="' +
          (f.properties.kind === 'building' ? 'none' : layer.stroke) +
          '" stroke-width="' +
          (f.properties.kind === 'building' ? 0 : Math.min(2, layer.width)) +
          '"' +
          (f.properties.kind === 'building' ? '' : dash) +
          '/>';
      } else if (g.type === 'LineString')
        shapes +=
          '<polyline points="' +
          line(g.coordinates) +
          '" fill="none" stroke="' +
          c +
          '" stroke-opacity="' +
          opacity +
          '" stroke-width="' +
          (layer.key === 'hierarchy' ? roadLineWeight(f.properties) : layer.width) +
          '"' +
          dash +
          '/>';
      else if (g.type === 'Point') {
        let p = xy(g.coordinates);
        shapes +=
          '<circle cx="' + fmt(p[0]) + '" cy="' + fmt(p[1]) + '" r="2.3" fill="' + c + '"/>';
      }
    }
  }
  const centreGeo = study.center,
    northGeo = [study.center[0], study.center[1] + 0.001],
    c0 = xy(centreGeo),
    cn = xy(northGeo);
  return {
    cartography: {
      metersPerUnit: 1 / (isometric ? fit : scale),
      projection,
      northAngle: (Math.atan2(cn[1] - c0[1], cn[0] - c0[0]) * 180) / Math.PI + 90,
    },
    bounds: drawingBounds,
    markup: backdrop + shapes,
    boundaryPoints: line(boundary),
    projection,
    isometric,
    proxyCount,
  };
}
