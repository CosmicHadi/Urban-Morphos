import { diagramGeometry } from './diagram-geometry.js';
import { project } from './geometry.js';
import earcut from './vendor/earcut.js';
import { matchesLayer, numericAttribute } from './map-layers.js';
import { buildingUse, useColors } from './classification.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function hexMix(a, b, t) {
  const parse = (s) =>
    s
      .replace('#', '')
      .match(/../g)
      .map((x) => parseInt(x, 16));
  if (!/^#[a-f\d]{6}$/i.test(a) || !/^#[a-f\d]{6}$/i.test(b)) return a;
  const x = parse(a),
    y = parse(b);
  return (
    '#' +
    x
      .map((n, i) =>
        Math.round(n + (y[i] - n) * Math.max(0, Math.min(1, t)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
const rangeCache = new WeakMap();
const rampRange = (layer, features) => {
  let cache = rangeCache.get(features);
  if (!cache) {
    cache = new Map();
    rangeCache.set(features, cache);
  }
  const key = layer.group + ':' + layer.key;
  if (!cache.has(key)) {
    const values = features
      .filter((f) => matchesLayer(layer, f))
      .map((f) =>
        layer.group === 'building-info'
          ? numericAttribute(f.properties, layer.key)
          : f.properties.value,
      )
      .filter(Number.isFinite);
    let lo = values.length ? Math.min(...values) : Infinity,
      hi = values.length ? Math.max(...values) : -Infinity;
    if (layer.group === 'environment' && values.length) {
      if (layer.key === 'sky') {
        lo = 0;
        hi = 1;
      } else if (['sunhours', 'slope'].includes(layer.key)) {
        lo = Math.min(0, lo);
      }
    }
    cache.set(key, [lo, hi]);
  }
  return cache.get(key);
};

export const roadHierarchy = (p) =>
  /motorway|trunk/.test(p.highway || '')
    ? 'Highway'
    : /primary|secondary/.test(p.highway || '')
      ? 'Arterial'
      : /tertiary|unclassified/.test(p.highway || '')
        ? 'Collector'
        : /footway|path|pedestrian|steps/.test(p.highway || '')
          ? 'Pedestrian'
          : p.highway === 'cycleway'
            ? 'Cycling'
            : 'Local street';
// Ordered hierarchy: hue and lightness step apart so Arterial and Collector stay distinct.
export const roadHierarchyColours = {
  Highway: '#9e2f2f',
  Arterial: '#de6a2c',
  Collector: '#e8c25a',
  'Local street': '#577482',
  Pedestrian: '#56835c',
  Cycling: '#8064a7',
};
export function layerLegend(layer, features = [], groupLayers = []) {
  if (['businesses', 'facilities'].includes(layer.group)) {
    return (groupLayers.length ? groupLayers : [layer])
      .filter((l) => l.visible && l.key !== 'caption' && features.some((f) => matchesLayer(l, f)))
      .map((l) => ({ name: l.name, color: l.color }));
  }
  if (layer.key === 'hierarchy')
    return Object.entries(roadHierarchyColours)
      .filter(([name]) =>
        features.some((f) => matchesLayer(layer, f) && roadHierarchy(f.properties) === name),
      )
      .map(([name, color]) => ({ name, color }));
  if (layer.group === 'contour') {
    const fs = features.filter((f) => matchesLayer(layer, f)),
      a = fs.map((f) => f.properties.ele).filter(Number.isFinite),
      step = fs[0]?.properties.interval_m;
    return [
      {
        name: a.length
          ? 'Contours · ' +
            step +
            ' m interval · ' +
            Math.min(...a).toFixed(1) +
            '–' +
            Math.max(...a).toFixed(1) +
            ' m elevation'
          : 'Contours · no elevation crossing at this interval',
        color: layer.stroke,
      },
    ];
  }
  if (layer.group === 'building-info' && layer.key === 'use')
    return [
      ...new Set(
        features.filter((f) => matchesLayer(layer, f)).map((f) => buildingUse(f.properties)),
      ),
    ].map((name) => ({ name, color: useColors[name] }));
  if (layer.ramp?.length) {
    const [lo, hi] = rampRange(layer, features);
    if (!Number.isFinite(lo) || !Number.isFinite(hi))
      return [{ name: layer.name + ' · no supported values', color: '#b8b8b8' }];
    const unit =
      layer.group === 'contour'
        ? ' m elevation'
        : layer.key === 'height'
          ? ' m'
          : layer.key === 'area'
            ? ' m²'
            : layer.key === 'sky'
              ? ' sky-visible fraction (0 closed, 1 open)'
              : layer.key === 'slope'
                ? '°'
                : ['sunlight', 'sunhours'].includes(layer.key)
                  ? ' h direct sun'
                  : '';
    if (lo === hi)
      return [
        {
          name: layer.name + ': ' + String(lo) + unit + ' (uniform supported values)',
          color: layer.ramp[0],
        },
      ];
    return layer.ramp.map((color, i) => ({
      color,
      name:
        (lo + ((hi - lo) * i) / layer.ramp.length).toFixed(1) +
        '–' +
        (lo + ((hi - lo) * (i + 1)) / layer.ramp.length).toFixed(1) +
        unit,
    }));
  }
  return [
    {
      name: layer.name,
      color:
        ['traffic', 'water'].includes(layer.group) &&
        features.some((f) => matchesLayer(layer, f) && f.geometry.type === 'LineString')
          ? layer.stroke
          : layer.color,
    },
  ];
}
export function layerColour(layer, f, features = []) {
  if (layer.key === 'hierarchy') return roadHierarchyColours[roadHierarchy(f.properties)];
  if (['traffic', 'water'].includes(layer.group) && f.geometry.type === 'LineString')
    return layer.stroke;
  if (layer.group === 'building-info' && layer.key === 'use')
    return useColors[buildingUse(f.properties)];
  if (layer.ramp?.length) {
    const value =
      layer.group === 'building-info'
        ? numericAttribute(f.properties, layer.key)
        : f.properties.value;
    if (Number.isFinite(value)) {
      const [lo, hi] = rampRange(layer, features);
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return '#b8b8b8';
      const index = Math.max(
        0,
        Math.min(
          layer.ramp.length - 1,
          Math.floor(((value - lo) / (hi - lo || 1)) * layer.ramp.length),
        ),
      );
      return layer.ramp[index];
    }
    return '#b8b8b8';
  }
  return layer.color;
}
export function diagramSVG(
  {
    data,
    boundary,
    study,
    layers,
    groups = [],
    title = 'Site diagram',
    theme = 'dark',
    date = '',
    time = '',
    displayData = null,
    is3d = false,
    projection = null,
  },
  single = null,
) {
  data = displayData || data;
  if (!boundary) return { svg: '', width: 600, height: 720, title };
  const bg = theme === 'light' ? '#ffffff' : '#1a1a1a',
    text = theme === 'light' ? '#222222' : '#eeeeee',
    muted = theme === 'light' ? '#777777' : '#aaaaaa';
  const selected = single
    ? [single]
    : layers.filter(
        (l) =>
          l.visible &&
          l.group !== 'base' &&
          l.key !== 'caption' &&
          groups.find((g) => g.id === l.group)?.visible !== false,
      );
  const geometry = diagramGeometry({
    data,
    boundary,
    study,
    layers: selected,
    colour: layerColour,
    theme,
    projection: projection || (is3d ? 'isometric' : 'plan'),
  });
  const legend = selected
    .filter((l) => data.features.some((f) => matchesLayer(l, f)))
    .flatMap((l) => layerLegend(l, data.features));
  let y = 610,
    x = 40,
    legendSVG = '';
  for (const l of legend) {
    const w = Math.min(510, 34 + l.name.length * 6.5);
    if (x + w > 565) {
      x = 40;
      y += 28;
    }
    legendSVG +=
      '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="13" height="13" fill="' +
      l.color +
      '"/><text x="' +
      (x + 20) +
      '" y="' +
      (y + 11) +
      '" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="12">' +
      esc(l.name) +
      '</text>';
    x += w + 12;
  }
  y += 35;
  const height = y + 85,
    source = data.metadata?.source || 'Source geometry';
  return {
    cartography: geometry.cartography,
    width: 600,
    height,
    title: single?.name || title,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="' +
      height +
      '" viewBox="0 0 600 ' +
      height +
      '"><defs><clipPath id="site">' +
      (geometry.isometric
        ? '<rect x="25" y="75" width="550" height="515"/>'
        : '<polygon points="' + geometry.boundaryPoints + '"/>') +
      '</clipPath></defs><rect width="600" height="' +
      height +
      '" fill="' +
      bg +
      '"/><text x="40" y="36" fill="' +
      text +
      '" font-family="Geist, Arial, sans-serif" font-size="20">' +
      esc(single?.name || title) +
      '</text><text x="40" y="60" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="10">' +
      esc(
        study.name +
          ' / ' +
          date +
          ' / ' +
          time +
          ' / ' +
          (geometry.isometric ? 'Axonometric' : 'Plan'),
      ) +
      '</text><g clip-path="url(#site)">' +
      geometry.markup +
      '</g><polygon points="' +
      geometry.boundaryPoints +
      '" fill="none" stroke="#ff5a5a" stroke-width="1.2"/><g transform="rotate(' +
      geometry.cartography.northAngle +
      ' 548 135)"><path d="M548 135V108l-4 7m4-7 4 7" fill="none" stroke="' +
      text +
      '"/><text x="548" y="103" text-anchor="middle" fill="' +
      text +
      '" font-family="Geist, Arial, sans-serif" font-size="9">N</text></g>' +
      legendSVG +
      '<text x="40" y="' +
      (y + 15) +
      '" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="9">' +
      esc(source.slice(0, 100)) +
      '</text><text x="40" y="' +
      (y + 33) +
      '" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="9">Acquired: ' +
      esc(data.metadata?.acquiredAt?.slice(0, 19) || 'not supplied') +
      ' / within selected boundary</text><text x="40" y="' +
      (y + 51) +
      '" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="9">Opaque mapped geometry context' +
      (geometry.proxyCount ? ' / ' + geometry.proxyCount + ' display height proxies' : '') +
      '</text><text x="40" y="' +
      (y + 69) +
      '" fill="' +
      muted +
      '" font-family="Geist, Arial, sans-serif" font-size="9">Urban Morphos / existing-site geometry / metres</text></svg>',
  };
}
export function buildingsOBJ(data, origin) {
  let offset = 1,
    objects = 0,
    out = ['# Urban Morphos building geometry; metre coordinates: X east, Y north, Z up'];
  for (const f of data.features) {
    const p = f.properties,
      height = p.heightProxy ? null : p.displayHeight,
      base = Math.max(0, p.displayBase || 0);
    if (
      p.kind !== 'building' ||
      f.geometry.type !== 'Polygon' ||
      !Number.isFinite(height) ||
      height <= base
    )
      continue;
    const rings = f.geometry.coordinates
      .map((r) => r.slice(0, -1).map((p) => project(p, origin)))
      .filter((r) => r.length >= 3);
    if (!rings.length) continue;
    const points = rings.flat(),
      holes = [];
    let count = 0;
    for (let i = 0; i < rings.length; i++) {
      if (i) holes.push(count);
      count += rings[i].length;
    }
    const triangles = earcut(points.flat(), holes, 2);
    if (!triangles.length) continue;
    out.push('o building_' + String(f.id).replace(/[^a-zA-Z0-9_-]/g, '_'));
    for (const z of [base, height])
      for (const xy of points)
        out.push('v ' + xy[0].toFixed(4) + ' ' + xy[1].toFixed(4) + ' ' + z.toFixed(4));
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i],
        b = triangles[i + 1],
        c = triangles[i + 2];
      out.push('f ' + [offset + a + count, offset + b + count, offset + c + count].join(' '));
      out.push('f ' + [offset + c, offset + b, offset + a].join(' '));
    }
    let start = 0;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = offset + start + i,
          b = offset + start + ((i + 1) % ring.length);
        out.push('f ' + [a, b, b + count, a + count].join(' '));
      }
      start += ring.length;
    }
    offset += count * 2;
    objects++;
  }
  return { text: out.join('\n') + '\n', objects };
}

export function cuttingSVG(data, origin, denominator = 500) {
  if (![500, 1000, 2000].includes(Number(denominator))) throw Error('Unsupported cutting scale.');
  const rings = data.features
    .filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon')
    .flatMap((f) => f.geometry.coordinates)
    .map((r) => r.map((p) => project(p, origin)));
  if (!rings.length) throw Error('Load building footprints first.');
  const pts = rings.flat(),
    xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]),
    minX = Math.min(...xs),
    maxY = Math.max(...ys),
    factor = 1000 / Number(denominator),
    width = (Math.max(...xs) - minX) * factor + 10,
    height = (maxY - Math.min(...ys)) * factor + 10;
  const paths = rings
    .map(
      (r) =>
        '<path d="' +
        r
          .map(
            (p, i) =>
              (i ? 'L' : 'M') +
              (5 + (p[0] - minX) * factor).toFixed(4) +
              ' ' +
              (5 + (maxY - p[1]) * factor).toFixed(4),
          )
          .join(' ') +
        'Z"/>',
    )
    .join('');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    'mm" height="' +
    height +
    'mm" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '"><desc>Building cutting outlines at 1:' +
    denominator +
    '. Courtyard rings retained. Review kerf and material settings before fabrication.</desc><g fill="none" stroke="#000000" stroke-width="0.1">' +
    paths +
    '</g></svg>'
  );
}

export function diagramMapSVG(scene) {
  const layers = scene.layers.filter(
      (l) => l.visible && !['base', 'background', 'text', 'boundary'].includes(l.group),
    ),
    g = diagramGeometry({
      data: scene.data,
      boundary: scene.boundary,
      study: scene.study,
      layers,
      colour: layerColour,
      theme: scene.theme,
      projection: 'isometric',
    });
  const [x, y, w, h] = g.bounds;
  return {
    width: w + 12,
    height: h + 12,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' +
      [x - 6, y - 6, w + 12, h + 12].join(' ') +
      '" role="img" aria-label="' +
      esc(scene.title || 'Site map') +
      '"><g data-map-content="">' +
      g.markup +
      '<polygon points="' +
      g.boundaryPoints +
      '" fill="none" stroke="#ff5a5a" stroke-width="1.2"/></g></svg>',
  };
}
