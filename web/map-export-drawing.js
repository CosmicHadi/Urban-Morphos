import { roadLineWeight } from './road-styling.js';
import { matchesLayer } from './map-layers.js';
import { layerColour } from './map-output.js';
import { project, unproject } from './geometry.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function drawingItems(scene, single = null) {
  if (scene.statisticsMap && !single)
    return scene.statisticsMap.features
      .filter((f) => scene.showPoints !== false || f.geometry.type !== 'Point')
      .map((feature) => ({
        feature,
        layer: {
          id: 'statistics',
          name: scene.statisticsMap.title,
          color: feature.properties.statColor,
          stroke: feature.properties.statColor,
          width: feature.geometry.type === 'LineString' ? 4 : 0,
          opacity: 100,
          pattern: 'solid',
        },
        colour: feature.properties.statColor,
      }));
  const data = scene.displayData || scene.data,
    groups = scene.groups || [],
    enabled = scene.layers.filter(
      (l) =>
        l.visible &&
        (!groups.length || groups.find((g) => g.id === l.group)?.visible !== false) &&
        !['base', 'text', 'background'].includes(l.group) &&
        l.key !== 'caption',
    );
  const selected = single ? [single] : enabled;
  return selected.flatMap((layer) =>
    data.features
      .filter(
        (f) =>
          matchesLayer(layer, f) && (scene.showPoints !== false || f.geometry.type !== 'Point'),
      )
      .map((feature) => ({ feature, layer, colour: layerColour(layer, feature, data.features) })),
  );
}
export function captureDrawing(scene, projectPoint, viewport, scope = 'area', single = null) {
  const original = scene.boundary.map((p) => {
    const q = projectPoint(p);
    return [q.x, q.y];
  });
  let minX = 0,
    minY = 0,
    width = viewport.width,
    height = viewport.height;
  if (scope === 'area') {
    minX = Math.min(...original.map((p) => p[0]));
    minY = Math.min(...original.map((p) => p[1]));
    width = Math.max(1, Math.max(...original.map((p) => p[0])) - minX);
    height = Math.max(1, Math.max(...original.map((p) => p[1])) - minY);
  }
  const xy = (p) => {
      const q = projectPoint(p);
      return [q.x - minX, q.y - minY];
    },
    points = (coords) =>
      coords
        .map((p) =>
          xy(p)
            .map((n) => n.toFixed(3))
            .join(','),
        )
        .join(' '),
    bg = scene.theme === 'light' ? '#ffffff' : '#1b1b1b';
  const items = drawingItems(scene, single);
  let paths = '';
  for (const { feature: f, layer: l, colour } of items) {
    const g = f.geometry,
      dash =
        l.pattern === 'dash'
          ? ' stroke-dasharray="5 3"'
          : l.pattern === 'dot'
            ? ' stroke-dasharray="1 3"'
            : '',
      alpha = 1;
    if (g.type === 'Polygon')
      paths +=
        '<path d="' +
        g.coordinates
          .map(
            (r) =>
              r
                .map(
                  (p, i) =>
                    (i ? 'L' : 'M') +
                    xy(p)
                      .map((n) => n.toFixed(3))
                      .join(' '),
                )
                .join(' ') + 'Z',
          )
          .join(' ') +
        '" fill="' +
        colour +
        '" fill-rule="evenodd" stroke="' +
        l.stroke +
        '" stroke-width="' +
        (l.key === 'hierarchy' ? roadLineWeight(f.properties) : l.width) +
        '" opacity="' +
        alpha +
        '"' +
        dash +
        '/>';
    else if (g.type === 'LineString')
      paths +=
        '<polyline points="' +
        points(g.coordinates) +
        '" fill="none" stroke="' +
        colour +
        '" stroke-width="' +
        (l.key === 'hierarchy' ? roadLineWeight(f.properties) : l.width) +
        '" opacity="' +
        alpha +
        '"' +
        dash +
        '/>';
    else if (g.type === 'Point') {
      const p = xy(g.coordinates);
      paths +=
        '<circle cx="' +
        p[0] +
        '" cy="' +
        p[1] +
        '" r="3" fill="' +
        colour +
        '" opacity="' +
        alpha +
        '"/>';
    }
  }
  const clip =
    scope === 'area'
      ? '<polygon points="' +
        original.map((p) => [p[0] - minX, p[1] - minY].join(',')).join(' ') +
        '"/>'
      : '<rect width="' + width + '" height="' + height + '"/>';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width.toFixed(3) +
    '" height="' +
    height.toFixed(3) +
    '" viewBox="0 0 ' +
    width.toFixed(3) +
    ' ' +
    height.toFixed(3) +
    '"><desc>' +
    esc(scene.data.metadata?.source || 'Site geometry') +
    '; source acquisition ' +
    esc(scene.data.metadata?.acquiredAt || 'not supplied') +
    '</desc><defs><clipPath id="export-extent">' +
    clip +
    '</clipPath></defs><g clip-path="url(#export-extent)"><rect width="' +
    width +
    '" height="' +
    height +
    '" fill="' +
    bg +
    '"/>' +
    paths +
    '</g></svg>';
  const c = projectPoint(scene.study.center),
    east = projectPoint(unproject([100, 0], scene.study.center)),
    north = projectPoint(unproject([0, 100], scene.study.center)),
    cartography = {
      projection: scene.is3d ? 'isometric' : 'plan',
      metersPerUnit: 100 / Math.hypot(east.x - c.x, east.y - c.y),
      northAngle: (Math.atan2(north.y - c.y, north.x - c.x) * 180) / Math.PI + 90,
    };
  return {
    cartography,
    svg,
    width,
    height,
    minX,
    minY,
    scope,
    boundaryPixels: original,
    title: single?.name || '2D map',
    items,
  };
}
export function drawingDXF(scene, single = null) {
  const rows = [],
    put = (code, value) => rows.push(String(code), String(value));
  put(999, 'Urban Morphos / ' + (scene.data.metadata?.source || 'site geometry'));
  put(0, 'SECTION');
  put(2, 'HEADER');
  put(9, '$ACADVER');
  put(1, 'AC1027');
  put(9, '$INSUNITS');
  put(70, 6);
  put(0, 'ENDSEC');
  put(0, 'SECTION');
  put(2, 'ENTITIES');
  for (const { feature: f, layer: l, colour } of drawingItems(scene, single)) {
    const name = l.name.replace(/[^a-zA-Z0-9 _-]/g, '_').slice(0, 60) || 'Geometry',
      g = f.geometry;
    const common = () => {
      put(100, 'AcDbEntity');
      put(8, name);
      put(420, parseInt(colour.slice(1), 16));
    };
    if (g.type === 'Polygon') {
      const rings = g.coordinates
        .map((r) => r.slice(0, -1).map((p) => project(p, scene.study.center)))
        .filter((r) => r.length >= 3);
      if (!rings.length) continue;
      put(0, 'HATCH');
      common();
      put(100, 'AcDbHatch');
      put(10, 0);
      put(20, 0);
      put(30, 0);
      put(210, 0);
      put(220, 0);
      put(230, 1);
      put(2, 'SOLID');
      put(70, 1);
      put(71, 0);
      put(91, rings.length);
      rings.forEach((ring, i) => {
        put(92, i === 0 ? 3 : 2);
        put(72, 0);
        put(73, 1);
        put(93, ring.length);
        for (const p of ring) {
          put(10, p[0]);
          put(20, p[1]);
        }
        put(97, 0);
      });
      put(75, 0);
      put(76, 1);
      put(98, 0);
      for (const ring of rings) {
        put(0, 'LWPOLYLINE');
        common();
        put(100, 'AcDbPolyline');
        put(90, ring.length);
        put(70, 1);
        for (const p of ring) {
          put(10, p[0]);
          put(20, p[1]);
        }
      }
    } else if (g.type === 'LineString') {
      put(0, 'LWPOLYLINE');
      common();
      put(100, 'AcDbPolyline');
      put(90, g.coordinates.length);
      put(70, 0);
      for (const c of g.coordinates) {
        const p = project(c, scene.study.center);
        put(10, p[0]);
        put(20, p[1]);
      }
    } else if (g.type === 'Point') {
      const p = project(g.coordinates, scene.study.center);
      put(0, 'POINT');
      common();
      put(100, 'AcDbPoint');
      put(10, p[0]);
      put(20, p[1]);
      put(30, 0);
    }
  }
  put(0, 'ENDSEC');
  put(0, 'EOF');
  return rows.join('\r\n') + '\r\n';
}
