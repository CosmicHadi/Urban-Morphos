import { basemapColours, getBasemapColours, basemapFeatureColour } from './basemap-palette.js';
import { visualHeight } from './heights.js';
import { vectorContourPaths } from './vector-contours.js';
import { semanticRamp, semanticCategoryColour, legendExplanation } from './analysis-semantics.js';
import { paletteFor } from './analysis-palettes.js';
import { setupContextAnimation } from './context-animation.js';
import { project, unproject, inside } from './geometry.js';

// Independent context renderer. Heights used for display are never returned as metrics.
const PREFIX = 'context-';
const DEFAULTS = {
  buildings: 'solid',
  trees: true,
  roads: true,
  roadWidth: false,
  landscape: true,
  animate: false,
  orbit: false,
  points: false,
  labels: false,
  streetLabels: false,
  notes: true,
  verticalScale: 1,
  is3d: true,
};
const RAMP = ['#d9e8df', '#9ebdaf', '#658c83', '#345e61', '#233e50'];
const fc = (features) => ({ type: 'FeatureCollection', features });
const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const finite = (v) =>
  (typeof v === 'number' || typeof v === 'string') &&
  (typeof v !== 'string' || v.trim() !== '') &&
  Number.isFinite(Number(v));
const clamp = (n, a, b) => Math.max(a, Math.min(b, Number(n) || 0));
const colour = (c) =>
  typeof c === 'string' && /^(#[\da-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(c) ? c : null;
const featuresOf = (x) => (Array.isArray(x) ? x : x?.features || []);
const coordinates = (g) =>
  g?.type === 'Point'
    ? [g.coordinates]
    : g?.type === 'MultiPoint' || g?.type === 'LineString'
      ? g.coordinates
      : g?.type === 'MultiLineString' || g?.type === 'Polygon'
        ? g.coordinates.flat()
        : g?.type === 'MultiPolygon'
          ? g.coordinates.flat(2)
          : [];
const centre = (g) => {
  const c = coordinates(g).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return c.length
    ? [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length]
    : null;
};
const polygons = (g) =>
  g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const lines = (g) =>
  g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
const numericLabel = (v, unit = '') =>
  `${Number(v.toPrecision(4)).toLocaleString()}${unit ? ' ' + unit : ''}`;
function options(view) {
  return {
    ...DEFAULTS,
    ...view,
    labels: false,
    streetLabels: false,
    verticalScale: clamp(view?.verticalScale ?? 1, 0.05, 20),
  };
}
export function contextLegend(result, palette) {
  const exact = exactPolygons(result),
    features = featuresOf(result?.features),
    values = features
      .map((f) => f.properties?.value)
      .filter(finite)
      .map(Number),
    categories = new Map();
  for (const f of features) {
    if (result?.id && result.unit !== 'category' && !exact) continue;
    const p = f.properties || {},
      c = colour(
        result?.unit === 'category' && p.category
          ? semanticCategoryColour(p.category, p.color)
          : p.color,
      );
    if (c)
      categories.set(
        String(
          p.category ??
            p.label ??
            p.name ??
            (/geometric cast shadow/.test(p.measure || '')
              ? 'Building shadow'
              : /sunlit ground/.test(p.measure || '')
                ? 'Sunlit ground'
                : p.measure || c),
        ),
        c,
      );
  }
  const categorical = (result?.unit === 'category' || exact) && categories.size > 0;
  const min =
      !categorical && values.length ? values.reduce((a, b) => Math.min(a, b), Infinity) : null,
    max = !categorical && values.length ? values.reduce((a, b) => Math.max(a, b), -Infinity) : null;
  const explanation = legendExplanation(result),
    difference = result?.isDifference || /delta|difference/i.test(result?.id || ''),
    extent = Math.max(Math.abs(min || 0), Math.abs(max || 0)) || 1,
    fixedRange = difference
      ? [-extent, extent]
      : !categorical && min !== null
        ? result?.id === 'wind' && /inflow/.test(result.unit)
          ? [0, Math.max(2, max)]
          : result?.unit === 'recorded provision 0–1'
            ? [0, 1]
            : result?.unit === 'stress index 1–4'
              ? [1, 4]
              : /^(index 0[–-]1|known)$/.test(result?.unit || '')
                ? [0, 1]
                : null
        : null;
  return {
    ...explanation,
    min: categorical || min === null ? null : (fixedRange?.[0] ?? result?.range?.[0] ?? min),
    max: categorical || max === null ? null : (fixedRange?.[1] ?? result?.range?.[1] ?? max),
    observedMin: min,
    observedMax: max,
    constant: min !== null && min === max,
    constantLabel:
      min !== null && min === max
        ? 'All supported features have the same calculated value: ' +
          numericLabel(min, result?.unit) +
          '. This may reflect shared input input settings or uniform mapped conditions.'
        : '',
    unit: result?.unit || '',
    ramp: [...(result?.id ? semanticRamp(result) : paletteColors(palette))],
    categories: [...categories].map(([label, color]) => ({ label, color })),
    missing: features.filter(
      (f) =>
        !finite(f.properties?.value) &&
        ((result?.id && result.unit !== 'category' && !exact) || !colour(f.properties?.color)),
    ).length,
    status: result?.status || 'unavailable',
  };
}
export function contextColour(value, legend, override) {
  if (colour(override)) return override;
  if (!finite(value) || legend.min === null) return '#b8b8b8';
  const t =
      legend.max === legend.min
        ? 0.5
        : clamp((Number(value) - legend.min) / (legend.max - legend.min), 0, 1),
    ramp = legend.ramp || RAMP,
    position = t * (ramp.length - 1),
    i = Math.min(ramp.length - 2, Math.floor(position)),
    mix = position - i;
  const rgb = (c) => [1, 3, 5].map((n) => parseInt(c.slice(n, n + 2), 16)),
    a = rgb(ramp[i]),
    b = rgb(ramp[i + 1]);
  return (
    '#' +
    a
      .map((n, j) =>
        Math.round(n + (b[j] - n) * mix)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function paletteColors(id) {
  const p = paletteFor(id);
  return Array.isArray(p) ? p : p?.colors || RAMP;
}
function exactPolygons(result) {
  return (
    !!result?.temporal ||
    result?.unit === 'shade fraction' ||
    featuresOf(result?.features).some((f) =>
      /geometric cast shadow|sunlit ground/.test(f.properties?.measure || ''),
    )
  );
}
export function shouldHeat(result) {
  if (
    !result ||
    ['cycling', 'isochrones', 'syntax', 'transit'].includes(result.id) ||
    result.unit === 'category' ||
    exactPolygons(result) ||
    result.displayMode === 'lines'
  )
    return false;
  if (result.id === 'program' || (result.id === 'activity' && result.unit === 'places'))
    return false;
  const supported = featuresOf(result.features).filter((f) => finite(f.properties?.value));
  if (/°C/.test(result.unit || '') && !supported.some((f) => polygons(f.geometry).length))
    return false;
  return supported.length > 0;
}
const heatLayouts = new WeakMap();
const mercator = (lat) =>
  Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));
// Smooth display interpolation only: source feature values remain the inspection/export metrics.
export function contextHeatField(
  state,
  result,
  { size = 320, palette = state.analysisPalette } = {},
) {
  const cached = result && heatLayouts.get(result);
  if (
    cached &&
    cached.boundary === state.boundary &&
    cached.buildings === state.data?.features &&
    cached.size === size
  )
    return repaintHeat(cached, result, palette);
  const ring = state.boundary || [],
    points = ring.length
      ? ring
      : featuresOf(result?.features).flatMap((f) => coordinates(f.geometry));
  if (!points.length) return null;
  const lon = points.map((p) => p[0]),
    lat = points.map((p) => p[1]),
    west = Math.min(...lon),
    east = Math.max(...lon),
    south = Math.min(...lat),
    north = Math.max(...lat),
    my0 = mercator(south),
    my1 = mercator(north),
    dx = Math.max(1e-12, ((east - west) * Math.PI) / 180),
    dy = Math.max(1e-12, my1 - my0),
    width = Math.max(8, Math.round(size * Math.min(1, dx / dy))),
    height = Math.max(8, Math.round(size * Math.min(1, dy / dx))),
    pixel = (p) => [
      ((p[0] - west) / (east - west || 1)) * width,
      ((my1 - mercator(p[1])) / (my1 - my0 || 1)) * height,
    ],
    samples = [];
  const numeric = featuresOf(result?.features).filter((f) => finite(f.properties?.value)),
    stride = Math.max(1, Math.ceil(numeric.length / 2048));
  for (let i = 0; i < numeric.length; i += stride) {
    const f = numeric[i],
      g = f.geometry,
      value = Number(f.properties.value);
    if (!g) continue;
    if (lines(g).length) {
      for (const line of lines(g))
        for (let j = 1; j < line.length; j++) {
          const a = pixel(line[j - 1]),
            b = pixel(line[j]),
            steps = Math.max(1, Math.min(20, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10)));
          for (let k = 0; k <= steps; k++) {
            const t = k / steps;
            samples.push({
              x: a[0] + (b[0] - a[0]) * t,
              y: a[1] + (b[1] - a[1]) * t,
              value,
              feature: f,
            });
          }
        }
    } else {
      const c = centre(g);
      if (c) {
        const p = pixel(c);
        samples.push({ x: p[0], y: p[1], value, feature: f });
      }
    }
  }
  if (!samples.length) return null;
  samples.forEach((p, i) => (p.index = i));
  const legend = contextLegend(result, palette),
    spacing = Math.max(5, Math.sqrt((width * height) / samples.length)),
    bins = new Map();
  for (const p of samples) {
    const key = Math.floor(p.x / spacing) + ',' + Math.floor(p.y / spacing);
    if (!bins.has(key)) bins.set(key, []);
    const bin = bins.get(key);
    if (bin.length < 12) bin.push(p);
  }
  const mask = new Uint8Array(width * height),
    paint = (rings, value) => {
      const rs = rings.map((r) => r.map(pixel));
      for (let y = 0; y < height; y++) {
        const scan = y + 0.5,
          cross = [];
        for (const r of rs)
          for (let j = 1; j < r.length; j++) {
            const a = r[j - 1],
              b = r[j];
            if (a[1] > scan !== b[1] > scan)
              cross.push(a[0] + ((scan - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
          }
        cross.sort((a, b) => a - b);
        for (let i = 1; i < cross.length; i += 2) {
          const from = Math.max(0, Math.ceil(cross[i - 1] - 0.5)),
            to = Math.min(width, Math.ceil(cross[i] - 0.5));
          mask.fill(value, y * width + from, y * width + to);
        }
      }
    };
  if (ring.length) paint([ring], 1);
  else mask.fill(1);
  if (/°C/.test(result.unit || '') && numeric.some((f) => polygons(f.geometry).length)) {
    const siteMask = mask.slice();
    mask.fill(0);
    for (const f of numeric) for (const poly of polygons(f.geometry)) paint(poly, 1);
    for (let i = 0; i < mask.length; i++) mask[i] &= siteMask[i];
  }
  for (const f of featuresOf(state.data))
    if (f.properties?.kind === 'building' || f.properties?.building)
      for (const poly of polygons(f.geometry)) paint(poly, 0);
  const offsets = new Uint32Array(width * height + 1),
    indices = [],
    weightsList = [],
    backgroundWeights = new Float32Array(width * height);
  const values = new Float32Array(width * height),
    rgba = new Uint8ClampedArray(width * height * 4),
    lookup = Array.from({ length: 256 }, (_, i) => {
      const c = contextColour(legend.min + ((legend.max - legend.min) * i) / 255, legend);
      return [1, 3, 5].map((n) => parseInt(c.slice(n, n + 2), 16));
    }),
    background = samples.reduce((sum, p) => sum + p.value, 0) / samples.length;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      offsets[index] = indices.length;
      if (!mask[index]) {
        values[index] = NaN;
        continue;
      }
      const ix = Math.floor(x / spacing),
        iy = Math.floor(y / spacing),
        near = [];
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const p of bins.get(ix + a + ',' + (iy + b)) || []) near.push(p);
      const start = indices.length;
      let sum = background * 1e-6,
        weights = 1e-6,
        exact = null;
      for (const p of near) {
        const d = (p.x - x - 0.5) ** 2 + (p.y - y - 0.5) ** 2;
        if (d < 0.01) {
          exact = p.value;
          indices.length = start;
          weightsList.length = start;
          indices.push(p.index);
          weightsList.push(1);
          break;
        }
        const falloff = Math.max(0, 1 - d / (spacing * spacing * 4)),
          w = (falloff * falloff) / (d + 1);
        sum += p.value * w;
        weights += w;
        if (w > 0) {
          indices.push(p.index);
          weightsList.push(w);
        }
      }
      if (exact === null) {
        backgroundWeights[index] = 1e-6 / weights;
        for (let i = start; i < weightsList.length; i++) weightsList[i] /= weights;
      }
      const value = exact ?? sum / weights;
      values[index] = value;
      const t =
          legend.max === legend.min
            ? 0.5
            : clamp((value - legend.min) / (legend.max - legend.min), 0, 1),
        rgb = lookup[Math.round(t * 255)],
        j = index * 4;
      rgba[j] = rgb[0];
      rgba[j + 1] = rgb[1];
      rgba[j + 2] = rgb[2];
      rgba[j + 3] = 255;
    }
  offsets[width * height] = indices.length;
  const field = {
    width,
    height,
    values,
    rgba,
    mask,
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
    pixel,
    legend,
  };
  if (indices.length <= 4000000)
    heatLayouts.set(result, {
      ...field,
      boundary: state.boundary,
      buildings: state.data?.features,
      size,
      samples,
      offsets,
      indices: Uint32Array.from(indices),
      weights: Float32Array.from(weightsList),
      backgroundWeights,
    });
  return field;
}
function repaintHeat(layout, result, palette) {
  const legend = contextLegend(result, palette),
    sampleValues = layout.samples.map((p) => Number(p.feature.properties.value)),
    background = sampleValues.reduce((a, b) => a + b, 0) / sampleValues.length,
    lookup = Array.from({ length: 256 }, (_, i) => {
      const c = contextColour(legend.min + ((legend.max - legend.min) * i) / 255, legend);
      return [1, 3, 5].map((n) => parseInt(c.slice(n, n + 2), 16));
    }),
    values = layout.values,
    rgba = layout.rgba;
  for (let i = 0; i < values.length; i++) {
    if (!layout.mask[i]) continue;
    let value = background * layout.backgroundWeights[i];
    for (let j = layout.offsets[i]; j < layout.offsets[i + 1]; j++)
      value += sampleValues[layout.indices[j]] * layout.weights[j];
    values[i] = value;
    const t =
        legend.max === legend.min
          ? 0.5
          : clamp((value - legend.min) / (legend.max - legend.min), 0, 1),
      rgb = lookup[Math.round(t * 255)],
      n = i * 4;
    rgba[n] = rgb[0];
    rgba[n + 1] = rgb[1];
    rgba[n + 2] = rgb[2];
  }
  return { ...layout, legend, values, rgba };
}
function paintHeat(canvas, field) {
  canvas.width = field.width;
  canvas.height = field.height;
  const ctx = canvas.getContext('2d'),
    image = ctx.createImageData(field.width, field.height);
  image.data.set(field.rgba);
  ctx.putImageData(image, 0, 0);
}
function labelled(features) {
  if (features.length <= 30) return features;
  const named = features.filter((f) => f.properties.name || f.properties.label);
  if (named.length) return named.slice(0, 16);
  const categories = new Map();
  for (const f of features)
    if (f.properties.category && !categories.has(f.properties.category))
      categories.set(f.properties.category, f);
  if (categories.size) return [...categories.values()].slice(0, 12);
  const ranked = features
    .filter((f) => f.properties._numeric)
    .sort((a, b) => a.properties.value - b.properties.value);
  return [...ranked.slice(0, 2), ...ranked.slice(-2)];
}
function contextData(state, result, view) {
  const exact = exactPolygons(result),
    v = options(view),
    legend = contextLegend(result, v.palette || state.analysisPalette),
    origin = state.study?.center ||
      centre({ type: 'LineString', coordinates: state.boundary || [] }) || [0, 0];
  const colours = getBasemapColours(
    typeof document !== 'undefined' ? document.documentElement?.dataset?.theme : 'light',
  );
  const base = featuresOf(state.data),
    building = [],
    road = [],
    land = [],
    tree = [];
  for (const f of base) {
    if (!f.geometry) continue;
    const p = f.properties || {};
    if (p.kind === 'building' || p.building) {
      const tagged = Number(p.displayHeight ?? p.height),
        proxy = !!p.heightProxy || !Number.isFinite(tagged) || tagged <= 0;
      building.push({
        ...f,
        properties: {
          ...p,
          _height: visualHeight(p) * v.verticalScale,
          _base: Math.max(0, Number(p.displayBase) || 0) * v.verticalScale,
          _color: colours.building3d,
          _proxy: proxy,
        },
      });
    } else if (p.natural === 'tree') {
      tree.push(f);
    } else if (p.kind === 'road' || p.highway || p.railway) {
      road.push({
        ...f,
        properties: { ...p, _width: v.roadWidth ? clamp(p.width || 3, 1, 24) : 1.3 },
      });
    } else {
      land.push({
        ...f,
        properties: {
          ...p,
          _color: basemapFeatureColour(
            p,
            typeof document !== 'undefined' ? document.documentElement?.dataset?.theme : 'light',
          ),
        },
      });
    }
  }
  const analysis = [];
  for (const f of featuresOf(result?.features)) {
    if (!f.geometry) continue;
    const p = f.properties || {},
      n = finite(p.value) ? Number(p.value) : null,
      t =
        n === null || legend.min === null
          ? 0
          : legend.max === legend.min
            ? 0.5
            : (n - legend.min) / (legend.max - legend.min),
      copy = {
        ...f,
        properties: {
          ...p,
          _color: contextColour(
            n,
            legend,
            result?.unit === 'category' || exact
              ? semanticCategoryColour(p.category, p.color)
              : null,
          ),
          _numeric: n !== null,
          _lineWidth: 1.1 + 2.6 * Math.sqrt(Math.max(0, t)),
          _label: String(
            p.label ??
              p.name ??
              (result?.unit === 'category'
                ? p.category || ''
                : n === null
                  ? ''
                  : numericLabel(n, result?.unit)),
          ),
          _height: (12 + Math.max(0, t) * 100) * v.verticalScale,
        },
      };
    analysis.push(copy);
  }
  const analysedBuildings = new Map(
    analysis.filter((f) => f.id !== undefined).map((f) => [String(f.id), f]),
  );
  for (const f of building) {
    const analysed = analysedBuildings.get(String(f.id));
    if (analysed) {
      f.properties._color = analysed.properties._color;
      f.properties.value = analysed.properties.value;
    }
  }
  if (v.category) {
    const matches = analysis.filter((f) => f.properties.category === v.category),
      ids = new Set(matches.map((f) => String(f.id)));
    const points = matches.filter((f) => f.geometry.type === 'Point');
    for (const b of building) {
      if (
        b.geometry.type === 'Polygon' &&
        points.some(
          (f) =>
            inside(f.geometry.coordinates, b.geometry.coordinates[0]) &&
            !b.geometry.coordinates.slice(1).some((r) => inside(f.geometry.coordinates, r)),
        )
      )
        ids.add(String(b.id));
    }
    const buildingIDs = new Set(building.map((f) => String(f.id)));
    building.splice(0, building.length, ...building.filter((f) => ids.has(String(f.id))));
    analysis.splice(
      0,
      analysis.length,
      ...analysis.filter((f) => f.properties.category === v.category),
    );
  }
  return { v, legend, origin, building, road, land, tree, analysis, heat: shouldHeat(result) };
}

export function setupContextMap({ map, state, scene, tell = () => {} }) {
  let current = null,
    view = options(),
    visible = false,
    prior = new Map(),
    camera = null,
    frame = 0,
    last = 0,
    canvas = null,
    note = null,
    destroyed = false,
    previous3d = null,
    renderData = null,
    pendingUpdate = false,
    tip = null,
    rasterCanvas = null;
  const playback = setupContextAnimation(map, state);
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const snapshot = () => (typeof scene === 'function' ? scene() : scene || {});
  const live = () => ({
    ...snapshot(),
    ...state,
    data: state.data || snapshot().data,
    boundary: state.boundary || snapshot().boundary,
    study: state.study || snapshot().study,
  });
  function source(id, data) {
    const key = PREFIX + id,
      display = data.map((f) => {
        const p = f.properties || {};
        return {
          type: 'Feature',
          id: f.id,
          geometry: f.geometry,
          properties: {
            _height: p._height,
            _base: p._base,
            _color: p._color,
            _proxy: p._proxy,
            _width: p._width,
            _numeric: p._numeric,
            _lineWidth: p._lineWidth,
            _label: p._label,
            value: p.value,
            name: p.name,
            category: p.category,
          },
        };
      });
    if (map.getSource(key)) map.getSource(key).setData(fc(display));
    else map.addSource(key, { type: 'geojson', data: fc(display) });
  }
  function layer(id, type, src, paint, filter) {
    const key = PREFIX + id;
    if (!map.getLayer(key))
      map.addLayer({ id: key, type, source: PREFIX + src, ...(filter ? { filter } : {}), paint });
    else for (const [p, val] of Object.entries(paint)) map.setPaintProperty(key, p, val);
    map.setLayoutProperty(key, 'visibility', visible ? 'visible' : 'none');
  }
  function visibility(id, on) {
    if (map.getLayer(PREFIX + id))
      map.setLayoutProperty(PREFIX + id, 'visibility', visible && on ? 'visible' : 'none');
  }
  function suppressOriginal() {
    for (const l of map.getStyle()?.layers || [])
      if (l.id.startsWith('scene-')) {
        if (!prior.has(l.id))
          prior.set(l.id, map.getLayoutProperty(l.id, 'visibility') || 'visible');
        map.setLayoutProperty(l.id, 'visibility', 'none');
      }
  }
  function overlays() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      width: '100%',
      height: '100%',
      zIndex: '3',
    });
    map.getContainer().append(canvas);
    note = document.createElement('div');
    note.className = 'context-map-note';
    Object.assign(note.style, {
      position: 'absolute',
      bottom: '30px',
      left: '12px',
      maxWidth: 'min(330px,65%)',
      padding: '7px 10px',
      font: '11px var(--font,Geist,sans-serif)',
      lineHeight: '1.45',
      color: 'var(--text,#333)',
      background: 'var(--card,#fff)',
      border: '1px solid var(--border,#e5e5e5)',
      borderRadius: '5px',
      zIndex: '4',
      pointerEvents: 'none',
    });
    map.getContainer().append(note);
  }
  function drawLabels() {
    if (!canvas) return;
    canvas.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    const w = map.getContainer().clientWidth,
      h = map.getContainer().clientHeight,
      dpr = globalThis.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '11px Geist, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    const data = renderData;
    if (!data) return;
    const occupied = [];
    const add = (f, text, color) => {
      const c = centre(f.geometry);
      if (!c || !text) return;
      const p = map.project(c),
        width = ctx.measureText(text).width + 8;
      if (
        p.x < 0 ||
        p.x > w ||
        p.y < 0 ||
        p.y > h ||
        occupied.some((b) => Math.abs(p.x - b.x) < (width + b.w) / 2 && Math.abs(p.y - b.y) < 17)
      )
        return;
      occupied.push({ x: p.x, y: p.y, w: width });
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeText(text, p.x, p.y);
      ctx.fillStyle = color;
      ctx.fillText(text, p.x, p.y);
    };
    if (view.labels) for (const f of labelled(data.analysis)) add(f, f.properties.name, '#333');
    if (view.streetLabels)
      for (const f of data.road.slice(0, 400)) add(f, f.properties.name, '#777');
  }
  function release() {
    if (tip) tip.style.display = 'none';
    playback.setVisible(false);
    stopOrbit();
    for (const l of [...(map.getStyle()?.layers || [])].reverse())
      if (l.id.startsWith(PREFIX)) map.removeLayer(l.id);
    for (const id of ['building', 'road', 'land', 'tree', 'analysis', 'surface', 'origin'])
      if (map.getSource(PREFIX + id)) map.removeSource(PREFIX + id);
    renderData = null;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.style.display = 'none';
    }
    if (note) note.style.display = 'none';
  }
  function surface(d) {
    if (!d.heat) {
      visibility('surface', false);
      return;
    }
    const field = contextHeatField(live(), current, { size: 192, palette: view.palette });
    if (!field) {
      visibility('surface', false);
      return;
    }
    if (!rasterCanvas) rasterCanvas = document.createElement('canvas');
    paintHeat(rasterCanvas, field);
    const id = PREFIX + 'surface';
    let src = map.getSource(id);
    if (!src) {
      map.addSource(id, {
        type: 'canvas',
        canvas: rasterCanvas,
        coordinates: field.coordinates,
        animate: false,
      });
      src = map.getSource(id);
    } else src.setCoordinates?.(field.coordinates);
    if (!map.getLayer(id)) {
      const before = map.getLayer(PREFIX + 'road')
        ? PREFIX + 'road'
        : map.getLayer(PREFIX + 'building')
          ? PREFIX + 'building'
          : undefined;
      map.addLayer(
        {
          id,
          type: 'raster',
          source: id,
          paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
        },
        before,
      );
    }
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    src.play?.();
    map.triggerRepaint?.();
    map.once?.('render', () => {
      if (map.getSource(id) === src) src.pause?.();
    });
  }
  function update() {
    if (!visible || !current || destroyed) return;
    if (!map.isStyleLoaded()) {
      if (!pendingUpdate && map.once) {
        pendingUpdate = true;
        map.once('render', () => {
          pendingUpdate = false;
          update();
        });
        map.triggerRepaint?.();
      }
      return;
    }
    suppressOriginal();
    const d = contextData(live(), current, view),
      opacity = 1;
    renderData = d;
    for (const id of ['building', 'road', 'land', 'tree', 'analysis']) source(id, d[id]);
    layer('land', 'fill', 'land', { 'fill-color': ['get', '_color'], 'fill-opacity': 1 }, [
      '==',
      ['geometry-type'],
      'Polygon',
    ]);
    surface(d);
    layer(
      'analysis-fill',
      'fill',
      'analysis',
      { 'fill-color': ['get', '_color'], 'fill-opacity': d.heat ? 0 : 1 },
      ['==', ['geometry-type'], 'Polygon'],
    );
    layer(
      'analysis-line',
      'line',
      'analysis',
      {
        'line-color': ['get', '_color'],
        'line-width': d.heat ? 12 : ['get', '_lineWidth'],
        'line-opacity': d.heat ? 0 : opacity,
      },
      ['==', ['geometry-type'], 'LineString'],
    );
    layer('missing-fill', 'fill', 'analysis', { 'fill-color': '#b8b8b8', 'fill-opacity': 1 }, [
      'all',
      ['==', ['geometry-type'], 'Polygon'],
      ['==', ['get', '_numeric'], false],
    ]);
    layer(
      'missing-line',
      'line',
      'analysis',
      { 'line-color': '#969da3', 'line-width': 3, 'line-dasharray': [2, 2] },
      ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', '_numeric'], false]],
    );
    layer(
      'missing-point',
      'circle',
      'analysis',
      {
        'circle-color': '#b8b8b8',
        'circle-radius': 5,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 1,
      },
      ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', '_numeric'], false]],
    );
    layer(
      'road',
      'line',
      'road',
      {
        'line-color': getBasemapColours(document.documentElement?.dataset?.theme).roadEdge,
        'line-width': ['get', '_width'],
        'line-opacity': 1,
      },
      ['==', ['geometry-type'], 'LineString'],
    );
    layer(
      'building',
      'fill-extrusion',
      'building',
      {
        'fill-extrusion-color': ['get', '_color'],
        'fill-extrusion-height': view.is3d ? ['get', '_height'] : 0,
        'fill-extrusion-base': view.is3d ? ['get', '_base'] : 0,
        'fill-extrusion-opacity': 1,
        'fill-extrusion-vertical-gradient': true,
      },
      ['==', ['geometry-type'], 'Polygon'],
    );
    // The opaque extrusion also renders proxy massing. A flat fill above it paints through its walls.
    layer(
      'tree',
      'circle',
      'tree',
      { 'circle-color': '#8fa587', 'circle-radius': 4, 'circle-opacity': 1 },
      ['==', ['geometry-type'], 'Point'],
    );
    layer(
      'analysis-point',
      'circle',
      'analysis',
      {
        'circle-color': ['get', '_color'],
        'circle-radius': 5,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 1,
        'circle-opacity': d.heat ? 0 : opacity,
      },
      ['==', ['geometry-type'], 'Point'],
    );
    visibility('land', view.landscape);
    visibility('road', view.roads);
    visibility('tree', view.trees);
    visibility('building', view.buildings !== 'off');
    visibility('analysis-fill', true);
    visibility('analysis-point', view.points);
    for (const id of ['missing-fill', 'missing-line']) visibility(id, d.legend.min !== null);
    visibility('missing-point', d.legend.min !== null && view.points);
    map.moveLayer?.(PREFIX + 'building');
    if (!d.heat && d.analysis.some((f) => lines(f.geometry).length)) {
      map.moveLayer?.(PREFIX + 'analysis-line', PREFIX + 'building');
      map.moveLayer?.(PREFIX + 'missing-line', PREFIX + 'building');
    }
    source(
      'origin',
      current.origin && !['isochrones', 'walkability'].includes(current.id)
        ? [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: current.origin },
              properties: {},
            },
          ]
        : [],
    );
    layer('origin', 'circle', 'origin', {
      'circle-color': '#ff5a5a',
      'circle-radius': 7,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 3,
    });
    map.moveLayer?.(PREFIX + 'origin');
    overlays();
    note.style.display = view.notes ? 'block' : 'none';
    note.textContent = current.status === 'modelled' ? 'Modelled' : current.status || '';
    if (previous3d !== view.is3d) {
      if (previous3d !== null || !state.platformRestoreCamera)
        map.easeTo({
          pitch: view.is3d ? 35.264 : 0,
          bearing: view.is3d ? 45 : 0, // plan north-up; 3D north top-left, east top-right
          duration: reduced?.matches ? 0 : 250,
        });
      previous3d = view.is3d;
    }
    drawLabels();
    playback.setVisible(true);
    playback.show(
      current.animation
        ? {
            ...current.animation,
            trailLength: view.windTrailLength || 60,
            colourMax: contextLegend(current).max || 2,
          }
        : null,
    );
    playback.setPlaying(view.flowAnimation !== false);
    startOrbit();
  }
  function stopOrbit() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }
  function startOrbit() {
    if (frame || !visible || !view.orbit || reduced?.matches || document.hidden) return;
    const tick = (time) => {
      frame = 0;
      if (!visible || !view.orbit || reduced?.matches || document.hidden) return;
      if (last) map.jumpTo({ bearing: map.getBearing() + Math.min(100, time - last) * 0.006 });
      last = time;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  function setVisible(on) {
    on = !!on;
    if (on === visible) {
      if (on) update();
      return;
    }
    visible = on;
    if (on) {
      camera = {
        center: map.getCenter().toArray(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        padding: map.getPadding?.() || { top: 0, right: 0, bottom: 0, left: 0 },
      };
      const ring = state.boundary || [];
      if (ring.length && map.fitBounds && !state.platformRestoreCamera) {
        const xs = ring.map((p) => p[0]),
          ys = ring.map((p) => p[1]),
          width = map.getContainer().clientWidth,
          mobile = width <= 820;
        map.fitBounds(
          [
            [Math.min(...xs), Math.min(...ys)],
            [Math.max(...xs), Math.max(...ys)],
          ],
          {
            padding: {
              left: mobile ? 30 : width <= 1100 ? 275 : 305,
              right: mobile ? 30 : width <= 1100 ? 300 : 345,
              top: mobile ? 150 : 105,
              bottom: mobile ? 125 : 90,
            },
            pitch: view.is3d ? 35.264 : 0,
            bearing: view.is3d ? 45 : 0, // plan north-up; 3D north top-left, east top-right
            duration: 0,
          },
        );
      }
      suppressOriginal();
      update();
    } else {
      stopOrbit();
      for (const [id, value] of prior)
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value);
      prior.clear();
      for (const l of map.getStyle()?.layers || [])
        if (l.id.startsWith(PREFIX)) map.setLayoutProperty(l.id, 'visibility', 'none');
      if (camera) map.jumpTo(camera);
      camera = null;
      previous3d = null;
      if (canvas) canvas.style.display = 'none';
      if (note) note.style.display = 'none';
      release();
    }
  }
  function setTime(index) {
    playback.setFrame(index);
    if (!current?.animation?.frames || !renderData) return;
    const values = current.animation.frames[index];
    if (!values) return;
    const d = renderData;
    for (let i = 0; i < d.analysis.length; i++) {
      const f = d.analysis[i],
        value = values[i];
      f.properties.value = value;
      f.properties._label = numericLabel(value, current.unit);
      f.properties._color = contextColour(value, d.legend);
      const original = featuresOf(current.features)[i];
      if (original) original.properties.value = value;
    }
    source('analysis', d.analysis);
    surface(d);
    drawLabels();
  }
  function inspect(event) {
    if (!visible || !current || !map.queryRenderedFeatures) return;
    const layers = ['analysis-fill', 'analysis-line', 'analysis-point', 'building']
        .map((id) => PREFIX + id)
        .filter((id) => map.getLayer(id)),
      features = map.queryRenderedFeatures(event.point, { layers }),
      f = features.find((f) => finite(f.properties?.value));
    if (!f) {
      if (tip) tip.style.display = 'none';
      return;
    }
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'context-value-tooltip';
      map.getContainer().append(tip);
    }
    tip.textContent =
      (f.properties.name || current.title) +
      ' · ' +
      numericLabel(Number(f.properties.value), current.unit);
    tip.style.cssText =
      'position:absolute;pointer-events:none;z-index:9;max-width:270px;padding:9px 12px;background:var(--card);color:var(--text);border:1px solid var(--border);font:12px var(--font);left:' +
      Math.min(event.point.x + 14, map.getContainer().clientWidth - 290) +
      'px;top:' +
      Math.max(80, event.point.y - 40) +
      'px';
  }
  map.on('mousemove', inspect);
  const pageVisibility = () => {
    stopOrbit();
    if (!document.hidden) startOrbit();
  };
  map.on('move', drawLabels);
  map.on('resize', drawLabels);
  map.on('style.load', update);
  document.addEventListener('visibilitychange', pageVisibility);
  document.addEventListener('urban-theme', update);
  reduced?.addEventListener?.('change', pageVisibility);
  return {
    setTrailLength(value) {
      playback.setTrailLength(value);
    },
    show(result, nextView = {}) {
      const next = options({ ...nextView, palette: state.analysisPalette || nextView.palette });
      if (result === current && JSON.stringify(next) === JSON.stringify(view) && visible) return;
      current = result;
      view = next;
      if (!result) {
        release();
        return;
      }
      if (!visible) setVisible(true);
      else {
        stopOrbit();
        update();
      }
    },
    setVisible,
    setTime,
    setPlaying: (value, options) => playback.setPlaying(value, options),
    getLegend: () => contextLegend(current, state.analysisPalette || view.palette),
    drawing: (result = current, nextView = view) => contextDrawing(live(), result, nextView),
    destroy() {
      map.off('mousemove', inspect);
      tip?.remove();
      playback.destroy();
      if (destroyed) return;
      setVisible(false);
      destroyed = true;
      map.off('move', drawLabels);
      map.off('resize', drawLabels);
      map.off('style.load', update);
      document.removeEventListener('visibilitychange', pageVisibility);
      document.removeEventListener('urban-theme', update);
      reduced?.removeEventListener?.('change', pageVisibility);
      for (const l of [...(map.getStyle()?.layers || [])].reverse())
        if (l.id.startsWith(PREFIX)) map.removeLayer(l.id);
      for (const id of ['building', 'road', 'land', 'tree', 'analysis', 'surface', 'origin'])
        if (map.getSource(PREFIX + id)) map.removeSource(PREFIX + id);
      canvas?.remove();
      note?.remove();
    },
  };
}

function heatDrawing(state, result, view, xy, path) {
  const field = contextHeatField(state, result, {
    size: 512,
    palette: view.palette || state.analysisPalette,
  });
  if (!field) return '';
  const boundary = state.boundary || [],
    holes = featuresOf(state.data)
      .filter((f) => f.properties?.kind === 'building' || f.properties?.building)
      .flatMap((f) => polygons(f.geometry));
  const supported = /°C/.test(result?.unit || '')
      ? featuresOf(result.features)
          .filter((f) => finite(f.properties?.value))
          .flatMap((f) => polygons(f.geometry))
      : [],
    support = supported.length
      ? '<clipPath id="context-temperature-support">' +
        supported
          .map(
            (poly) =>
              '<path d="' +
              poly.map((r) => path(r) + 'Z').join(' ') +
              '" fill-rule="evenodd" clip-rule="evenodd"/>',
          )
          .join('') +
        '</clipPath>'
      : '',
    supportAttribute = supported.length ? ' clip-path="url(#context-temperature-support)"' : '';
  const mask =
    support +
    '<mask id="context-heat-mask" maskUnits="userSpaceOnUse"><path d="' +
    path(boundary) +
    'Z" fill="white"/>' +
    holes
      .map(
        (poly) =>
          '<path d="' +
          poly.map((r) => path(r) + 'Z').join(' ') +
          '" fill="black" fill-rule="evenodd"/>',
      )
      .join('') +
    '</mask>';
  const a = xy(field.coordinates[0]),
    b = xy(field.coordinates[1]),
    c = xy(field.coordinates[3]),
    matrix = [
      (b[0] - a[0]) / field.width,
      (b[1] - a[1]) / field.width,
      (c[0] - a[0]) / field.height,
      (c[1] - a[1]) / field.height,
      ...a,
    ],
    contours = vectorContourPaths(field);
  return (
    '<defs>' +
    mask +
    '</defs><g' +
    supportAttribute +
    ' mask="url(#context-heat-mask)"><g data-context-heat="vector-contours" transform="matrix(' +
    matrix.join(' ') +
    ')">' +
    contours
      .map(
        (c) =>
          '<path d="' +
          c.path +
          '" fill="' +
          contextColour(c.threshold, field.legend) +
          '" stroke="none"/>',
      )
      .join('') +
    '</g></g>'
  );
}
export function contextDrawing(state, result, view = {}) {
  const d = contextData(state, result, view),
    v = d.v,
    ring = state.boundary || [],
    all = ring.length ? ring : featuresOf(result?.features).flatMap((f) => coordinates(f.geometry)),
    local = all.map((p) => project(p, d.origin)),
    xs = local.map((p) => p[0]),
    ys = local.map((p) => p[1]),
    minX = xs.length ? Math.min(...xs) : -100,
    maxX = xs.length ? Math.max(...xs) : 100,
    minY = ys.length ? Math.min(...ys) : -100,
    maxY = ys.length ? Math.max(...ys) : 100,
    span = Math.max(maxX - minX, maxY - minY, 1),
    scale = (v.is3d ? 430 : 520) / span,
    cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const raw = (p, z = 0) => {
    const [x, y] = project(p, d.origin);
    return v.is3d
      ? [(x - cx - y + cy) * 0.68, -(x - cx + y - cy) * 0.34 - z * 0.7]
      : [x - cx, -(y - cy)];
  };
  const extent = all.map((p) => raw(p));
  if (v.is3d && v.buildings !== 'off')
    for (const f of d.building)
      for (const p of coordinates(f.geometry)) extent.push(raw(p, f.properties._height));
  const ex = extent.map((p) => p[0]),
    ey = extent.map((p) => p[1]),
    x0 = ex.length ? Math.min(...ex) : -1,
    x1 = ex.length ? Math.max(...ex) : 1,
    y0 = ey.length ? Math.min(...ey) : -1,
    y1 = ey.length ? Math.max(...ey) : 1,
    fit = Math.min(580 / (x1 - x0 || 1), 490 / (y1 - y0 || 1));
  const xy = (p, z = 0) => {
    const a = raw(p, z);
    return [320 + (a[0] - (x0 + x1) / 2) * fit, 350 + (a[1] - (y0 + y1) / 2) * fit];
  };
  const path = (r, z = 0) =>
      r
        .map(
          (p, i) =>
            `${i ? 'L' : 'M'}${xy(p, z)
              .map((n) => n.toFixed(2))
              .join(',')}`,
        )
        .join(' '),
    shapes = [];
  const draw = (f, fill, stroke, opacity = 1, width = 1, z = 0, extrude = false) => {
    opacity = 1;
    for (const poly of polygons(f.geometry)) {
      if (extrude && v.is3d && z > 0)
        for (let i = 1; i < poly[0].length; i++) {
          const a = poly[0][i - 1],
            b = poly[0][i];
          shapes.push(
            `<path d="M${xy(a).join(',')}L${xy(b).join(',')}L${xy(b, z).join(',')}L${xy(a, z).join(',')}Z" fill="${escape(fill)}" fill-opacity="${opacity}" stroke="${escape(stroke)}" stroke-width=".4"/>`,
          );
        }
      shapes.push(
        `<path d="${poly.map((r) => path(r, z) + 'Z').join(' ')}" fill="${escape(fill)}" fill-rule="evenodd" stroke="${escape(stroke)}" stroke-width="${width}" opacity="${opacity}"/>`,
      );
    }
    for (const line of lines(f.geometry))
      shapes.push(
        `<path d="${path(line, z)}" fill="none" stroke="${escape(stroke)}" stroke-width="${width}" opacity="${opacity}"/>`,
      );
    if (f.geometry.type === 'Point' && v.points) {
      const p = xy(f.geometry.coordinates, z);
      shapes.push(
        `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${escape(fill)}" stroke="white" opacity="${opacity}"/>`,
      );
    }
  };
  if (ring.length)
    draw(
      { geometry: { type: 'Polygon', coordinates: [ring] } },
      basemapColours.ground,
      'none',
      1,
      0,
    );
  if (v.landscape)
    for (const f of d.land) draw(f, f.properties._color, f.properties._color, 0.22, 0.4);
  const lineOverlay = !d.heat && d.analysis.some((f) => lines(f.geometry).length),
    drawRoads = () => {
      if (v.roads)
        for (const f of d.road)
          draw(
            f,
            'none',
            basemapColours.roadEdge,
            1,
            v.roadWidth ? Math.min(7, f.properties._width) : 1.1,
          );
    };
  if (lineOverlay) drawRoads();
  if (d.heat) {
    shapes.push(heatDrawing(state, result, v, xy, path));
    for (const f of d.analysis.filter((f) => !f.properties._numeric))
      draw(f, '#b8b8b8', '#969da3', 0.65, 2);
  } else
    for (const f of d.analysis)
      draw(
        f,
        f.properties._color,
        f.properties._color,
        1,
        lines(f.geometry).length ? f.properties._lineWidth : 3,
      );
  if (!lineOverlay) drawRoads();
  shapes.push(
    '<defs><pattern id="context-missing-height" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M-2 2L2-2M0 8L8 0M6 10L10 6" stroke="#85929b" stroke-width="1.2"/></pattern></defs>',
  );
  if (v.buildings !== 'off')
    for (const f of [...d.building].sort(
      (a, b) => (centre(b.geometry)?.[1] || 0) - (centre(a.geometry)?.[1] || 0),
    ))
      draw(f, f.properties._color, 'none', 1, 0, f.properties._height, true);
  if (v.trees) for (const f of d.tree) draw(f, '#8fa587', '#8fa587', 0.6);
  if (ring.length)
    shapes.push(
      `<path d="${path(ring)}Z" fill="none" stroke="#ff5a5a" stroke-width="1.6" stroke-dasharray="5 4"/>`,
    );
  if (v.labels) {
    const used = [];
    for (const f of labelled(d.analysis)) {
      if (!v.points && f.geometry.type === 'Point') continue;
      const c = centre(f.geometry),
        s = f.properties._label;
      if (!c || !s) continue;
      const p = xy(c);
      if (used.some((q) => Math.abs(q[0] - p[0]) < 70 && Math.abs(q[1] - p[1]) < 16)) continue;
      used.push(p);
      shapes.push(
        `<text x="${p[0]}" y="${p[1] - 5}" text-anchor="middle" fill="#333" stroke="white" stroke-width="2.5" paint-order="stroke" font-size="10">${escape(s)}</text>`,
      );
    }
  }
  if (v.streetLabels)
    for (const f of d.road.filter((f) => f.properties.name).slice(0, 35)) {
      const c = centre(f.geometry),
        p = xy(c);
      shapes.push(
        `<text x="${p[0]}" y="${p[1]}" font-size="9" text-anchor="middle" fill="#777">${escape(f.properties.name)}</text>`,
      );
    }
  if (result?.origin) {
    const p = xy(result.origin);
    shapes.push(
      `<circle cx="${p[0]}" cy="${p[1]}" r="7" fill="#ff5a5a" stroke="white" stroke-width="3"><title>Travel origin</title></circle>`,
    );
  }
  let y = 654,
    legend = '';
  if (d.legend.min !== null) {
    const entries = d.legend.constant
      ? [{ value: d.legend.observedMin, color: contextColour(d.legend.observedMin, d.legend) }]
      : d.legend.min === d.legend.max
        ? [{ value: d.legend.min, color: contextColour(d.legend.min, d.legend) }]
        : Array.from({ length: 5 }, (_, i) => ({
            value: d.legend.min + ((d.legend.max - d.legend.min) * i) / 4,
            color: contextColour(d.legend.min + ((d.legend.max - d.legend.min) * i) / 4, d.legend),
          }));
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i],
        x = 32 + i * 118;
      legend += `<rect x="${x}" y="${y}" width="16" height="16" rx="2" fill="${e.color}"/><text x="${x + 23}" y="${y + 13}" font-size="12">${escape(numericLabel(e.value))}</text>`;
    }
    y += 31;
    if (d.legend.unit) {
      legend += `<text x="32" y="${y + 13}" font-size="11">Unit: ${escape(d.legend.unit)}</text>`;
      y += 25;
    }
  }
  for (const [i, c] of d.legend.categories.entries()) {
    const col = i % 3,
      row = Math.floor(i / 3);
    legend += `<rect x="${32 + col * 200}" y="${y + row * 26}" width="16" height="16" rx="2" fill="${escape(c.color)}"/><text x="${55 + col * 200}" y="${y + row * 26 + 13}" font-size="12">${escape(c.label.slice(0, 26))}</text>`;
  }
  y += Math.ceil(d.legend.categories.length / 3) * 26;
  if (d.legend.missing && d.legend.min !== null) {
    legend += `<rect x="32" y="${y}" width="16" height="16" fill="#b8b8b8"/><text x="55" y="${y + 13}" font-size="12">No supported value · ${d.legend.missing} features</text>`;
    y += 26;
  }
  const notes = [
    d.legend.description,
    d.legend.constantLabel,
    Number.isFinite(result?.frameTime)
      ? 'Simulation time: ' + (result.frameTime / 60).toFixed(1) + ' minutes from storm start.'
      : null,
    result?.interpretation?.summary,
    result?.interpretation?.meaning,
    d.heat
      ? 'Vector display contours interpolate original calculated values; the display mesh adds no measurements.'
      : null,
    d.building.some((f) => f.properties._proxy) && v.buildings !== 'off'
      ? 'Solid display-only massing: missing height; excluded as baseline occluders.'
      : null,
    `Source: ${result?.source || state.data?.metadata?.source || 'Current site data'} · ${v.is3d ? 'Analytical axonometric' : 'Plan'} projection`,
    ...(String(result?.method || 'No method supplied').match(/.{1,90}(?:\s|$)|.{1,90}/g) || []),
    ...(Array.isArray(result?.limitations)
      ? result.limitations
      : result?.limitations
        ? [result.limitations]
        : []),
  ].filter(Boolean);
  let footer = '';
  for (const s of notes) {
    for (const line of String(s).match(/.{1,95}(?:\s|$)|.{1,95}/g) || []) {
      footer += `<text x="32" y="${y + 16}" font-size="10" fill="#777">${escape(line)}</text>`;
      y += 15;
    }
  }
  const height = Math.max(760, y + 28),
    title = result?.title || 'Urban Context',
    date = result?.date || state.date || new Date().toISOString().slice(0, 10);
  return {
    cartography: {
      projection: v.is3d ? 'isometric' : 'plan',
      metersPerUnit: 1 / fit,
      northAngle: (() => {
        const centre = state.study?.center || d.origin,
          a = xy(centre),
          b = xy([centre[0], centre[1] + 0.001]);
        return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 90;
      })(),
    },
    title,
    width: 640,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="${height}" viewBox="0 0 640 ${height}"><defs><clipPath id="context-drawing-clip"><rect x="20" y="94" width="600" height="530" rx="4"/></clipPath></defs><rect width="640" height="${height}" fill="white"/><g font-family="Geist,Arial,sans-serif" fill="#333"><text x="32" y="32" font-size="10" letter-spacing="1">URBAN MORPHOS · URBAN CONTEXT</text><text x="32" y="58" font-size="20" font-weight="600">${escape(title)}</text><text x="32" y="79" font-size="11" fill="#777">${escape(state.study?.name || 'Selected site')} · ${escape(date)} · ${escape(result?.status || 'unavailable')}</text><rect x="20" y="94" width="600" height="530" rx="4" fill="white" stroke="#e5e5e5"/><g clip-path="url(#context-drawing-clip)">${shapes.join('')}</g><text x="32" y="642" font-size="11" font-weight="600">${d.legend.min === null && !d.legend.categories.length ? 'No numeric or categorical data available' : 'Legend'}</text>${legend}${footer}</g></svg>`,
  };
}
