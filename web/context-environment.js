import { environmentalScenario } from './environment-assumptions.js';
import { shadowFootprint, shadeBoolean } from './shade-engine.js';
import { computeRain } from './context-rain.js';
import { computeWind } from './context-wind.js';
import {
  featuresOf,
  buildingsOf,
  roadsOf,
  heightOf,
  pointOf,
  featureArea,
  observed,
  contextGrid,
  gridFeature,
  baseResult,
  project,
  unproject,
  distance,
  finite,
  mean,
  median,
  clamp,
  boundaryArea,
  contains,
  parseMetres,
} from './context-core.js';
import { clipSegment } from './boundary.js';
import { shadeAt } from './solar.js';
import { solarAt } from './map-model.js';

const titles = {
  insolation: 'Insolation & shadows',
  wind: 'Pedestrian wind context',
  noise: 'Traffic-noise context',
  rain: 'Rain & runoff screening',
  green: 'Trees & 3-30-300',
  heat: 'Heat context',
  solar: 'Solar roofs',
};
const number = (value, fallback, min = -Infinity, max = Infinity) =>
  value !== null && value !== undefined && value !== '' && finite(Number(value))
    ? clamp(Number(value), min, max)
    : fallback;
const stat = (label, value, unit) => ({ label, value, ...(unit ? { unit } : {}) });
const result = (id, props = {}) =>
  baseResult(id, titles[id] || id, { status: 'modelled', ...props });
const unavailable = (id, reason, props = {}) =>
  result(id, { status: 'unavailable', method: reason, limitations: [reason], ...props });
const ringContains = (point, rings) =>
  contains(point, rings[0]) && !rings.slice(1).some((h) => contains(point, h));
const polygonCoordinates = (f) =>
  f.geometry.type === 'Polygon'
    ? [f.geometry.coordinates]
    : f.geometry.type === 'MultiPolygon'
      ? f.geometry.coordinates
      : [];

/** Clip all result-supporting source geometry, including holes and crossing lines. */
function clippedContext(context) {
  const boundary = context.boundary,
    origin = context.study.center,
    localBoundary = boundary.map((p) => project(p, origin)),
    out = [];
  for (const f of featuresOf(context)) {
    if (!f?.geometry) continue;
    const g = f.geometry,
      properties = { ...(f.properties || {}) };
    if (g.type === 'Point') {
      if (contains(g.coordinates, boundary)) out.push({ ...f, properties });
    } else if (g.type === 'LineString') {
      for (let i = 1; i < g.coordinates.length; i++)
        for (const part of clipSegment(
          project(g.coordinates[i - 1], origin),
          project(g.coordinates[i], origin),
          localBoundary,
        ))
          out.push({
            ...f,
            id: String(f.id ?? 'line') + '/' + i + '/' + out.length,
            properties: {
              ...properties,
              contextSourceId:
                properties.contextSourceId ??
                properties.parentId ??
                f.id ??
                JSON.stringify(g.coordinates),
            },
            geometry: {
              type: 'LineString',
              coordinates: [unproject(part.a, origin), unproject(part.b, origin)],
            },
          });
    } else
      for (const polygon of polygonCoordinates(f)) {
        let pieces;
        try {
          pieces = globalThis.polygonClipping.intersection(polygon, [boundary]);
        } catch {
          continue;
        }
        for (const coordinates of pieces)
          out.push({
            ...f,
            id: out.some((x) => x.id === f.id) ? String(f.id) + '/clip-' + out.length : f.id,
            properties: { ...properties },
            geometry: { type: 'Polygon', coordinates },
          });
      }
  }
  return { ...context, features: out };
}
function grid(context, options) {
  const limit = number(
    options.maxCells,
    options.resolution === 'fast' ? 81 : options.resolution === 'fine' ? 225 : 144,
    16,
    225,
  );
  let step = number(options.cellSize, 0, 0, 500),
    cells = contextGrid(context, step, limit);
  for (let i = 0; cells.length > limit && i < 10; i++) {
    step =
      Math.max(step, cells[0]?.size || 5) * Math.max(1.05, Math.sqrt(cells.length / limit) * 1.01);
    cells = contextGrid(context, step, limit);
  }
  return cells;
}
function preparedBuildings(context) {
  return buildingsOf(context).map((f) => {
    const rings = f.geometry.coordinates.map((r) => r.map((p) => project(p, context.study.center))),
      ring = rings[0],
      xs = ring.map((p) => p[0]),
      ys = ring.map((p) => p[1]);
    return {
      id: f.id,
      feature: f,
      ring,
      holes: rings.slice(1),
      height: heightOf(f),
      levelsDerived:
        /levels|storey/i.test(f.properties.heightMethod || '') ||
        (parseMetres(f.properties.height) === null &&
          observed(f.properties, 'height_m') === null &&
          observed(f.properties, 'building:levels') > 0),
      bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    };
  });
}
function openGround(context, options, buildings) {
  return grid(context, options).filter(
    (cell) => !buildings.some((b) => ringContains(cell.local, [b.ring, ...b.holes])),
  );
}
const valueFeature = (f, value, extra = {}) => ({
  ...f,
  properties: { ...f.properties, value, ...extra },
});
function solidSegments(start, end, building) {
  let spans = clipSegment(start, end, building.ring).map((s) => ({ lo: s.lo, hi: s.hi }));
  for (const hole of building.holes)
    for (const cut of clipSegment(start, end, hole))
      spans = spans.flatMap((s) =>
        cut.hi <= s.lo || cut.lo >= s.hi
          ? [s]
          : [
              { lo: s.lo, hi: Math.min(s.hi, cut.lo) },
              { lo: Math.max(s.lo, cut.hi), hi: s.hi },
            ].filter((s) => s.hi - s.lo > 1e-9),
      );
  return spans;
}
const areaOfCell = (cell, context) => featureArea({ geometry: cell.geometry }, context);
const weightedMean = (items, value, weight) => {
  let sum = 0,
    total = 0;
  for (const item of items) {
    const v = value(item),
      w = weight(item);
    if (finite(v) && finite(w) && w > 0) {
      sum += v * w;
      total += w;
    }
  }
  return total ? sum / total : null;
};
function unionArea(features, context) {
  if (!features.length) return 0;
  try {
    const polygons = features.flatMap(polygonCoordinates),
      union = globalThis.polygonClipping.union(...polygons);
    return union.reduce(
      (s, coordinates) => s + featureArea({ geometry: { type: 'Polygon', coordinates } }, context),
      0,
    );
  } catch {
    return null;
  }
}
function pointSegmentDistance(p, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    d = dx * dx + dy * dy,
    t = d ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function polygonDistance(point, f, origin) {
  let best = Infinity;
  const local = project(point, origin);
  for (const coordinates of polygonCoordinates(f)) {
    const rings = coordinates.map((r) => r.map((p) => project(p, origin)));
    if (ringContains(local, rings)) return 0;
    for (const r of rings)
      for (let i = 1; i < r.length; i++)
        best = Math.min(best, pointSegmentDistance(local, r[i - 1], r[i]));
  }
  return best;
}
function roadSegments(context) {
  return roadsOf(context).flatMap((f) =>
    f.geometry.coordinates.slice(1).map((p, i) => ({
      feature: f,
      a: project(f.geometry.coordinates[i], context.study.center),
      b: project(p, context.study.center),
    })),
  );
}
const greenPolygon = (f) =>
  f.geometry.type === 'Polygon' &&
  (/park|garden|nature_reserve|recreation_ground/.test(
    f.properties.leisure || f.properties.landuse || '',
  ) ||
    /wood|forest|grass|grassland|meadow/.test(f.properties.natural || f.properties.landuse || ''));
const waterPolygon = (f) =>
  f.geometry.type === 'Polygon' &&
  (f.properties.kind === 'water' ||
    ['water', 'bay'].includes(f.properties.natural) ||
    !!f.properties.water);
const canopyPolygon = (f) =>
  f.geometry.type === 'Polygon' &&
  (f.properties.kind === 'canopy' ||
    ['tree_canopy', 'canopy'].includes(f.properties.landcover) ||
    ['yes', 'tree', 'trees'].includes(String(f.properties.canopy || '')) ||
    f.properties.natural === 'tree');
function surfaceClass(context) {
  const buildings = buildingsOf(context),
    green = featuresOf(context).filter(greenPolygon),
    water = featuresOf(context).filter(waterPolygon),
    segments = roadSegments(context).filter(
      (s) => parseMetres(s.feature.properties.width) !== null,
    );
  return (point) => {
    if (water.some((f) => polygonDistance(point, f, context.study.center) === 0)) return 'water';
    if (buildings.some((f) => polygonDistance(point, f, context.study.center) === 0)) return 'roof';
    if (green.some((f) => polygonDistance(point, f, context.study.center) === 0)) return 'green';
    let p = project(point, context.study.center);
    if (
      segments.some(
        (s) => pointSegmentDistance(p, s.a, s.b) <= parseMetres(s.feature.properties.width) / 2,
      )
    )
      return 'road';
    return 'other';
  };
}

function insolation(context, options) {
  const id = 'insolation',
    mode = options.mode || 'hours',
    date = options.date || context.date,
    hour = number(options.hour, number(context.hour, 12), 0, 24),
    norm = number(options.norm, 2, 0, 24);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date || '') ||
    !finite(Date.parse(date + 'T00:00:00Z')) ||
    new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date
  )
    return unavailable(id, 'Choose a valid solar study date.');
  const buildings = preparedBuildings(context),
    supported = buildings.filter((b) => finite(b.height) && b.height > 0),
    missing = buildings.length - supported.length,
    derived = supported.filter((b) => b.levelsDerived).length;
  if (buildings.length && !supported.length)
    return unavailable(id, 'No supported building heights are available for quantitative shade.', {
      stats: [stat('Buildings without usable height', missing)],
    });
  const cells = openGround(context, options, buildings),
    limitations = [
      'Clear-sky vertical-prism geometry; terrain, tree crowns, balconies and reflections are not included.',
      'Cell-centre samples represent open ground; cells that contain a building centre sample are omitted. Detailed clipped shade and pedestrian-network study is available in Pedestrian Shade.',
    ];
  if (missing)
    limitations.push(
      missing +
        ' buildings without supported heights are excluded from occlusion; sunlight is an upper-bound estimate relative to those unknown obstacles.',
    );
  if (derived) limitations.push(derived + ' building heights derive from storeys × 4 m.');
  if (mode === 'shadows') {
    const solar = solarAt(date, hour, context.study);
    if (solar.altitude <= 0)
      return result(id, {
        unit: 'shade fraction',
        features: [],
        stats: [stat('Solar altitude', solar.altitude, '°'), stat('Direct sun available', 0)],
        method:
          'Sun is below the horizon at the selected solar time. Geometric cast shadows are not defined as nighttime shade.',
        limitations,
      });
    const samples = cells.map((cell) =>
        gridFeature(cell, shadeAt(cell.local, solar, supported) ? 1 : 0),
      ),
      shaded = weightedMean(
        samples,
        (f) => f.properties.value,
        (f) => featureArea(f, context),
      ),
      localBoundary = context.boundary.map((p) => project(p, context.study.center)),
      cast = shadowFootprint(
        supported.map((b) => ({ ...b, rings: [b.ring, ...b.holes] })),
        solar,
        localBoundary,
      ),
      footprints = buildings.map((b) => [b.ring, ...b.holes]),
      openCast =
        cast.length && footprints.length
          ? shadeBoolean('difference', cast, shadeBoolean('union', ...footprints))
          : cast,
      sunlit = shadeBoolean(
        'difference',
        [localBoundary],
        ...(footprints.length ? [shadeBoolean('union', ...footprints)] : []),
        ...(openCast.length ? [openCast] : []),
      ),
      features = [
        ...sunlit.map((poly) => ({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: poly.map((r) => r.map((p) => unproject(p, context.study.center))),
          },
          properties: {
            value: 0,
            color: '#eff0ec',
            measure: 'sunlit ground',
            date,
            solarHour: hour,
          },
        })),
        ...openCast.map((poly) => ({
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: poly.map((r) => r.map((p) => unproject(p, context.study.center))),
          },
          properties: {
            value: 1,
            color: '#777982',
            measure: 'geometric cast shadow',
            date,
            solarHour: hour,
          },
        })),
      ];
    return result(id, {
      title: 'Selected-time building shadows',
      status: missing ? 'mixed' : 'modelled',
      unit: 'shade fraction',
      features,
      stats: [
        stat('Sampled open-ground shade', shaded === null ? null : shaded * 100, '%'),
        stat('Solar altitude', solar.altitude, '°'),
        stat('Supported-height buildings', supported.length),
        stat('Excluded missing heights', missing),
      ],
      method:
        'Clipped vertical-prism cast-shadow polygons at the selected solar time, with building footprints removed. Shade percentage uses separate bounded open-ground samples.',
      limitations,
    });
  }
  const start = number(options.startHour, 0, 0, 23),
    end = number(options.endHour, 24, start + 0.1, 24),
    count = Math.round(number(options.samples, Math.round((end - start) * 6), 3, 144)),
    dt = (end - start) / count,
    times = Array.from({ length: Math.floor(count) }, (_, i) => start + (i + 0.5) * dt),
    suns = times.map((t) => solarAt(date, t, context.study)),
    daylight = suns.filter((s) => s.altitude > 0).length * dt,
    features = cells.map((cell) =>
      gridFeature(
        cell,
        suns.reduce(
          (hours, s) => hours + (s.altitude > 0 && !shadeAt(cell.local, s, supported) ? dt : 0),
          0,
        ),
        { measure: 'sampled ground sunlight hours', date, thresholdHours: norm },
      ),
    ),
    total = features.reduce((s, f) => s + featureArea(f, context), 0),
    meets = features
      .filter((f) => f.properties.value >= norm)
      .reduce((s, f) => s + featureArea(f, context), 0);
  return result(id, {
    status: missing ? 'mixed' : 'modelled',
    unit: 'h',
    features,
    stats: [
      stat(
        'Mean sampled sunlight',
        weightedMean(
          features,
          (f) => f.properties.value,
          (f) => featureArea(f, context),
        ),
        'h',
      ),
      stat('Sampled daylight window', daylight, 'h'),
      stat('Sampled ground meeting threshold', total ? (meets / total) * 100 : null, '%'),
      stat('Threshold', norm, 'h'),
      stat('Supported-height buildings', supported.length),
      stat('Excluded missing heights', missing),
    ],
    rows: [stat('Solar time samples', times.length), stat('Sample spacing', dt, 'h')],
    method:
      'Midpoint integration of ' +
      times.length +
      ' solar positions across ' +
      start +
      '–' +
      end +
      ' solar hours on ' +
      date +
      '. No unsupported height is used.',
    limitations,
  });
}

function wind(context, options) {
  const id = 'wind',
    mode = options.mode || options.windmode || 'shelter',
    direction = number(options.direction, 0, 0, 359.999);
  if (mode === 'climate') {
    const rows =
      context.climate?.rows?.filter(
        (r) => finite(r.speed) && r.speed >= 0 && finite(r.direction),
      ) || [];
    if (!rows.length)
      return unavailable(id, 'Station or reanalysis wind is not available for this site.');
    const bins = Array(8).fill(0);
    for (const r of rows) bins[Math.floor(((r.direction + 22.5) % 360) / 45)]++;
    const speed = mean(rows.map((r) => r.speed)),
      peak = bins.indexOf(Math.max(...bins));
    return result(id, {
      title: 'Regional wind context',
      unit: 'm/s',
      features: grid(context, options).map((cell) =>
        gridFeature(cell, speed, { measure: 'regional mean wind speed', spatiallyUniform: true }),
      ),
      stats: [
        stat('Regional mean wind speed', speed, 'm/s'),
        stat('Prevailing wind from', peak * 45, '°'),
        stat('Valid wind records', rows.length),
        stat(
          'Calm records (<0.5 m/s)',
          (rows.filter((r) => r.speed < 0.5).length / rows.length) * 100,
          '%',
        ),
      ],
      rows: bins.map((count, i) =>
        stat(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i], (count / rows.length) * 100, '%'),
      ),
      method:
        (context.climate.source || 'Supplied regional climate') +
        (context.climate.year ? ' · ' + context.climate.year : '') +
        '. A spatially uniform regional station/model-grid wind context.',
      limitations: [
        'Regional wind is not pedestrian wind speed, CFD, building downwash, gust probability or Lawson comfort.',
        'Direction is meteorological wind-from. No local velocity ratio is inferred.',
      ],
    });
  }
  if (options.metric === 'lawson' || options.measure === 'lawson')
    return unavailable(
      id,
      'Lawson comfort requires a validated local wind-speed model and directional wind statistics.',
    );
  const buildings = preparedBuildings(context),
    supported = buildings.filter((b) => finite(b.height) && b.height > 0),
    missing = buildings.length - supported.length;
  if (buildings.length && !supported.length)
    return unavailable(id, 'Directional shelter screening requires supported building heights.');
  const directions =
      options.directions === 8 || options.directions === 'all'
        ? Array.from({ length: 8 }, (_, i) => i * 45)
        : [direction],
    cells = openGround(context, options, buildings),
    features = cells.map((cell) => {
      const scores = directions.map((degrees) => {
        const a = (degrees * Math.PI) / 180,
          reach = number(options.reach, 200, 25, 500),
          end = [cell.local[0] + Math.sin(a) * reach, cell.local[1] + Math.cos(a) * reach];
        let angle = 0;
        for (const b of supported)
          for (const segment of solidSegments(cell.local, end, b)) {
            const d = Math.max(0.5, segment.lo * reach);
            angle = Math.max(angle, Math.atan2(b.height, d));
          }
        return angle / (Math.PI / 2);
      });
      return gridFeature(cell, mean(scores), {
        measure: 'directional geometric obstruction index',
        windFrom: directions.join(','),
      });
    });
  return result(id, {
    title: 'Directional geometric shelter screening',
    status: missing ? 'mixed' : 'modelled',
    unit: 'index 0–1',
    features,
    stats: [
      stat('Mean obstruction index', mean(features.map((f) => f.properties.value))),
      stat(
        'Wind from',
        directions.length === 1 ? direction : '8 directions',
        directions.length === 1 ? '°' : undefined,
      ),
      stat('Supported-height buildings', supported.length),
      stat('Excluded missing heights', missing),
      stat('Heights derived from storeys', supported.filter((b) => b.levelsDerived).length),
    ],
    method:
      'Upwind building skyline angle divided by 90°. One direction, or the mean of eight directions, over rays capped at ' +
      number(options.reach, 200, 25, 500) +
      ' m. Larger values indicate more geometric obstruction only.',
    limitations: [
      'This is not a velocity ratio, airflow simulation or Lawson comfort. It does not model porosity, turbulence, trees or terrain.',
      ...(missing ? [missing + ' unknown-height buildings are excluded.'] : []),
      ...(supported.some((b) => b.levelsDerived)
        ? [
            'Storey-derived heights use 3 metres per storey; these are estimates, not measured roof heights.',
          ]
        : []),
    ],
  });
}

function noise(context, options) {
  const id = 'noise',
    mode = options.mode || 'observed',
    time = number(options.time, 13, 0, 24);
  if (mode !== 'proxy') {
    const night = time >= 22 || time < 6,
      keys =
        mode === 'lnight' || night
          ? ['noise_lnight_db', 'noise_lnight', 'lnight', 'noise_db']
          : ['noise_lden_db', 'noise_lden', 'lden', 'noise_db'],
      features = featuresOf(context)
        .map((f) => {
          const value = observed(f.properties, ...keys);
          return finite(value)
            ? valueFeature(f, value, { measure: 'supplied noise observation' })
            : null;
        })
        .filter(Boolean);
    if (!features.length)
      return unavailable(
        id,
        'No supplied noise observations are available for the selected period. Road proximity cannot establish decibels.',
        { unit: 'dB as supplied' },
      );
    return result(id, {
      title: 'Supplied noise observations',
      status: 'measured',
      unit: 'dB as supplied',
      features,
      stats: [
        stat('Supplied records', features.length),
        stat(
          'Arithmetic mean of supplied values',
          mean(features.map((f) => f.properties.value)),
          'dB',
        ),
      ],
      method:
        'Imported ' + keys.join(' / ') + ' fields, without recalibration or period conversion.',
      limitations: [
        'Source values are not independently source-confirmed. Generic noise_db records do not establish Lden/Lnight weighting.',
        'The arithmetic mean is a descriptive summary of records, not an energetically combined sound level.',
      ],
    });
  }
  const segments = roadSegments(context);
  if (!segments.length)
    return unavailable(
      id,
      'No mapped road segments are available for relative proximity screening.',
    );
  const groups = new Map();
  for (const segment of segments) {
    const key = segment.feature.properties.contextSourceId;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(segment);
  }
  const weights = {
      motorway: 1,
      motorway_link: 1,
      trunk: 0.9,
      primary: 0.8,
      secondary: 0.6,
      tertiary: 0.4,
      residential: 0.2,
      living_street: 0.15,
      service: 0.1,
      footway: 0.02,
      path: 0.02,
      pedestrian: 0.02,
      cycleway: 0.02,
    },
    features = grid(context, options).map((cell) => {
      let influence = 0;
      for (const road of groups.values()) {
        const d = Math.min(...road.map((s) => pointSegmentDistance(cell.local, s.a, s.b)));
        influence += (weights[road[0].feature.properties.highway] ?? 0.2) * Math.exp(-d / 50);
      }
      return gridFeature(cell, 1 - Math.exp(-influence), {
        measure: 'relative road-proximity index',
      });
    });
  return result(id, {
    title: 'Road-proximity screening',
    unit: 'index 0–1',
    features,
    stats: [
      stat('Mean proximity index', mean(features.map((f) => f.properties.value))),
      stat('Mapped road segments', segments.length),
    ],
    method:
      '1 − exp(−Σ w·exp(−distance/50 m)), with explicit road-class screening weights 0.02–1. Values are dimensionless.',
    limitations: [
      'No measured traffic volume, speed, surface, barriers or acoustic propagation is supplied. This is not dB, Lden, Lnight or a noise forecast.',
      'Time-of-day does not alter this geometry-only indicator. Nearby road geometry outside the selected area is not included.',
    ],
  });
}

function terrainAt(cell, terrain) {
  const valid =
    terrain?.cells?.filter((c) => finite(c.elevation) && finite(c.x) && finite(c.y)) || [];
  if (!valid.length) return null;
  const sorted = valid
      .map((c) => ({ cell: c, d: Math.hypot(c.x - cell.local[0], c.y - cell.local[1]) }))
      .sort((a, b) => a.d - b.d),
    nearest = sorted[0];
  if (nearest.d > Math.max(30, (nearest.cell.size || cell.size) * 2)) return null;
  const others = sorted.slice(1, 9).map((x) => x.cell.elevation);
  return {
    elevation: nearest.cell.elevation,
    depression: Math.max(0, (median(others) ?? nearest.cell.elevation) - nearest.cell.elevation),
  };
}
function rain(context, options) {
  const id = 'rain',
    intensity = number(options.rain ?? options.intensity, 30, 0, 300),
    duration = number(options.duration, 1, 0, 24),
    drain = number(options.drain ?? options.drainage, 0, 0, 300),
    classify = surfaceClass(context),
    coefficients = { roof: 0.9, road: 0.85, green: 0.2, other: 0.6 },
    features = grid(context, options).flatMap((cell) => {
      const surface = classify(cell.point);
      if (surface === 'water') return [];
      const coefficient = coefficients[surface],
        excess = Math.max(0, intensity * coefficient - drain) * duration,
        terrain = terrainAt(cell, context.terrain);
      return [
        gridFeature(cell, excess, {
          measure: 'scenario runoff depth',
          surface,
          runoffCoefficient: coefficient,
          terrainElevation: terrain?.elevation ?? null,
          depressionMetres: terrain?.depression ?? null,
        }),
      ];
    }),
    volume = features.reduce(
      (s, f) => s + (f.properties.value / 1000) * featureArea(f, context),
      0,
    ),
    terrainFeatures = features.filter((f) => finite(f.properties.depressionMetres));
  return result(id, {
    unit: 'mm scenario runoff',
    features,
    stats: [
      stat('Rain intensity', intensity, 'mm/h'),
      stat('Storm duration', duration, 'h'),
      stat('Drainage allowance', drain, 'mm/h'),
      stat('Potential excess runoff volume', volume, 'm³'),
      stat('Cells with coarse terrain', terrainFeatures.length),
      stat(
        'Terrain low-point candidates',
        terrainFeatures.length
          ? terrainFeatures.filter((f) => f.properties.depressionMetres > 0).length
          : null,
      ),
    ],
    rows: Object.entries(coefficients).map(([label, value]) =>
      stat('Specified runoff coefficient · ' + label, value),
    ),
    method:
      'Cell-centre surface classification; excess depth = max(0, rain intensity × specified runoff coefficient − drainage allowance) × duration. Water cells excluded. Volume integrates clipped cell areas.',
    limitations: [
      'Scenario coefficients and drainage allowances are input settings, not measured infiltration or sewer capacity.',
      'Not a flood/ponding simulation: no flow routing, sewer network, inlet blockage or soil saturation model.',
      terrainFeatures.length
        ? 'Coarse DEM local depressions are relative to nearby samples, not predicted puddle depths.'
        : 'No usable terrain is available; puddle locations and low points are not inferred.',
      'Road surface classification uses supplied width tags only; untagged road-centrelines do not create invented road areas.',
    ],
  });
}

function green(context, options) {
  if (options.mode === 'cover' && context.landCover?.features?.length) {
    const source = context.landCover,
      all = source.features,
      area = all.reduce((s, f) => s + f.properties.area, 0),
      tree = all
        .filter((f) => [10, 95].includes(f.properties.classCode))
        .reduce((s, f) => s + f.properties.area, 0),
      vegetation = all
        .filter((f) => [10, 20, 30, 40, 90, 95, 100].includes(f.properties.classCode))
        .reduce((s, f) => s + f.properties.area, 0);
    return result('green', {
      title: 'Satellite vegetation / tree-cover classes',
      unit: 'category',
      features: all,
      stats: [
        stat('Tree-class sampled area', tree, 'm²'),
        stat('Tree-class share of supported area', area ? (tree / area) * 100 : null, '%'),
        stat('Vegetated-class share', area ? (vegetation / area) * 100 : null, '%'),
        stat('Satellite year', 2021),
      ],
      method: source.method,
      limitations: [
        source.credit,
        'Tree-class sample coverage is not individual canopy polygons or facade tree visibility; this is not full 3-30-300 compliance.',
      ],
    });
  }
  const id = 'green',
    mode = options.mode || 'trees',
    trees = featuresOf(context).filter(
      (f) =>
        f.geometry.type === 'Point' &&
        (f.properties.natural === 'tree' || f.properties.kind === 'tree'),
    ),
    canopies = featuresOf(context).filter(canopyPolygon),
    parks = featuresOf(context).filter(
      (f) => greenPolygon(f) && !['private', 'no'].includes(f.properties.access),
    ),
    siteArea = boundaryArea(context.boundary, context.study.center);
  if (mode === 'canopy') {
    if (!canopies.length)
      return unavailable(
        id,
        'No explicit tree-canopy polygons are supplied. Park or forest land use is not a canopy-cover survey.',
        {
          stats: [
            stat('Selected-area canopy share', null, '%'),
            stat('Three trees visible per dwelling', null),
          ],
        },
      );
    const area = unionArea(canopies, context),
      share = finite(area) && siteArea > 0 ? Math.min(100, (area / siteArea) * 100) : null;
    return result(id, {
      title: 'Supplied canopy coverage',
      status: 'measured',
      unit: 'canopy polygon',
      features: canopies.map((f) =>
        valueFeature(f, 1, { measure: 'supplied tree canopy footprint' }),
      ),
      stats: [
        stat('Selected-area canopy share', share, '%'),
        stat('Selected-area 30% target', share === null ? null : share >= 30 ? 'Met' : 'Below'),
        stat('Three trees visible per dwelling', null),
      ],
      method:
        'Union of explicit clipped canopy polygons divided by the entire selected boundary area.',
      limitations: [
        'Selected-area canopy share is not automatically neighbourhood-level 3-30-300 compliance.',
        'Facade visibility and tree visibility from homes are not established from canopy footprint geometry.',
      ],
    });
  }
  if (mode === 'parks') {
    if (!parks.length)
      return unavailable(
        id,
        'No mapped, non-private green-space polygons are present within the selected area.',
      );
    const bs = buildingsOf(context),
      features = (
        bs.length
          ? bs
          : grid(context, options).map((cell) => ({
              type: 'Feature',
              geometry: cell.geometry,
              properties: {},
            }))
      ).map((f) => {
        const p = pointOf(f),
          d = Math.min(...parks.map((park) => polygonDistance(p, park, context.study.center)));
        return valueFeature(f, d, { measure: 'straight-line distance to mapped green polygon' });
      });
    return result(id, {
      title: 'Distance to mapped green space',
      status: 'measured',
      unit: 'm straight-line',
      features,
      stats: [
        stat('Mean straight-line distance', mean(features.map((f) => f.properties.value)), 'm'),
        stat(
          'Samples within 300 m',
          features.length
            ? (features.filter((f) => f.properties.value <= 300).length / features.length) * 100
            : null,
          '%',
        ),
        stat('Mapped green polygons', parks.length),
        stat('Three trees visible per dwelling', null),
      ],
      method:
        'Shortest planar distance from building representative points (or grid samples) to the supplied mapped green polygons.',
      limitations: [
        'Straight-line proximity is not accessible walking distance; entrances and access rights are not source-confirmed.',
        'Green spaces beyond the selected boundary are excluded. This is not a complete 3-30-300 assessment.',
      ],
    });
  }
  return result(id, {
    title: 'Mapped individual trees',
    status: 'measured',
    unit: 'mapped trees',
    features: trees.map((f) => valueFeature(f, 1, { measure: 'mapped individual tree' })),
    stats: [
      stat('Mapped individual trees', trees.length),
      stat('Canopy survey available', canopies.length ? 'Yes' : 'No'),
      stat('Three trees visible per dwelling', null),
    ],
    method: 'Count of clipped mapped natural=tree / kind=tree point features.',
    limitations: [
      'Zero mapped trees means no individual-tree records, not an absence of trees.',
      'Three visible trees per dwelling requires facade/view observations; 30% canopy requires explicit canopy footprints; 300 m access requires a walkable route.',
    ],
  });
}

function heat(context, options) {
  if (options.mode === 'observed' && context.surfaceTemperature) {
    const s = context.surfaceTemperature,
      values = s.features.map((f) => f.properties.value);
    return result('heat', {
      title: 'Satellite land-surface temperature',
      status: 'measured',
      unit: '°C surface',
      features: s.features,
      stats: [
        stat('Mean supported surface temperature', mean(values), '°C'),
        stat('Satellite composite date', s.date),
        stat('Native pixel size', s.resolution, 'm'),
        stat('Supported clipped pixels', values.length),
      ],
      method: s.method,
      limitations: [
        'Satellite-derived surface temperature, not air temperature, thermal comfort or an urban–rural heat-island anomaly.',
        'Eight-day clear-sky composite; coarse pixels can span multiple land uses. Adjacent fine map geometry does not improve thermal resolution.',
        'NASA MODIS / ORNL DAAC; https://doi.org/10.3334/ORNLDAAC/1600',
      ],
    });
  }
  const id = 'heat',
    mode = options.mode || 'observed';
  if (mode === 'observed') {
    const features = featuresOf(context)
      .map((f) => {
        const value = observed(
          f.properties,
          'surface_temperature_c',
          'surface_temperature',
          'lst_c',
          'land_surface_temperature_c',
        );
        return finite(value)
          ? valueFeature(f, value, { measure: 'supplied land-surface temperature' })
          : null;
      })
      .filter(Boolean);
    if (!features.length)
      return unavailable(
        id,
        'No supplied land-surface-temperature observations are available. Geometry does not establish temperature or an urban heat-island anomaly.',
        { unit: '°C as supplied' },
      );
    return result(id, {
      title: 'Supplied surface temperature',
      status: 'measured',
      unit: '°C as supplied',
      features,
      stats: [
        stat('Supplied records', features.length),
        stat(
          'Mean supplied surface temperature',
          mean(features.map((f) => f.properties.value)),
          '°C',
        ),
      ],
      method:
        'Imported surface_temperature_c / surface_temperature / lst_c / land_surface_temperature_c attributes.',
      limitations: [
        'Observation time, sensor, emissivity and source accuracy must be checked in the imported data.',
        'Surface temperature is not pedestrian air temperature. A heat-island anomaly needs a comparable rural/reference observation.',
      ],
    });
  }
  const classify = surfaceClass(context),
    scores = { roof: 1, road: 0.85, green: 0.15, water: 0, other: 0.5 },
    features = grid(context, options).map((cell) => {
      const surface = classify(cell.point);
      return gridFeature(cell, scores[surface], {
        measure: 'surface-cover screening index',
        surface,
      });
    }),
    roofArea = unionArea(buildingsOf(context), context),
    site = boundaryArea(context.boundary, context.study.center);
  return result(id, {
    title: 'Surface-cover heat screening',
    unit: 'index 0–1',
    features,
    stats: [
      stat(
        'Area-weighted cover index',
        weightedMean(
          features,
          (f) => f.properties.value,
          (f) => featureArea(f, context),
        ),
      ),
      stat(
        'Mapped building footprint share',
        finite(roofArea) && site ? Math.min(100, (roofArea / site) * 100) : null,
        '%',
      ),
    ],
    rows: Object.entries(scores).map(([label, value]) =>
      stat('Specified cover score · ' + label, value),
    ),
    method:
      'Cell-centre mapped cover scores: roof 1, width-tagged road .85, green .15, water 0 and unclassified .5.',
    limitations: [
      'A transparent geometry screening scenario, not observed temperature, °C, thermal comfort or a calibrated heat model.',
      'Material properties, moisture, anthropogenic heat, weather and street airflow are not modelled.',
      'Unclassified land remains an specified midpoint; missing mapped green space can bias the screening.',
    ],
  });
}

function climateIrradiation(climate) {
  const direct = observed(climate, 'annual_ghi_kwh_m2', 'annualGhiKwh');
  if (finite(direct) && direct >= 0)
    return { value: direct, records: null, source: 'supplied annual GHI' };
  const rows = climate?.rows || [],
    valid = rows.filter((r) => finite(r.ghi) && r.ghi >= 0),
    months = new Set(valid.map((r) => r.month)),
    expected = rows.length === 8784 ? 8784 : 8760;
  if (![8760, 8784].includes(rows.length) || valid.length !== expected || months.size !== 12)
    return null;
  return {
    value: valid.reduce((s, r) => s + r.ghi, 0) / 1000,
    records: valid.length,
    source: climate.source || 'supplied hourly climate',
  };
}
function solar(context, options) {
  const id = 'solar',
    mode = options.mode || 'irradiation',
    buildings = buildingsOf(context);
  if (!buildings.length) return unavailable(id, 'No mapped roof footprints are available.');
  const regional = climateIrradiation(context.climate),
    coverage = number(options.coverage, 60, 0, 100) / 100,
    efficiency = number(options.efficiency, 20, 0, 100) / 100,
    performance = number(options.performance, 80, 0, 100) / 100,
    demand = number(options.electricityPerResident, 1500, 1, 100000),
    features = [];
  let imported = 0,
    area = 0;
  for (const f of buildings) {
    const supplied = observed(
        f.properties,
        'annual_irradiation_kwh_m2',
        'roof_irradiation_kwh_m2',
        'annual_ghi_kwh_m2',
      ),
      ghi = finite(supplied) && supplied >= 0 ? supplied : regional?.value;
    if (!finite(ghi)) continue;
    if (finite(supplied)) imported++;
    const roofArea = featureArea(f, context),
      yieldKwh = ghi * roofArea * coverage * efficiency * performance;
    area += roofArea;
    features.push(
      valueFeature(f, mode === 'yield' ? yieldKwh : ghi, {
        measure: mode === 'yield' ? 'roof PV scenario' : 'annual horizontal solar resource',
        annualIrradiation: ghi,
        roofArea,
        usableFraction: coverage,
        pvEfficiency: efficiency,
        performanceRatio: performance,
        annualYieldKwh: yieldKwh,
        radiationSource: finite(supplied) ? 'supplied roof attribute' : regional.source,
      }),
    );
  }
  if (!features.length)
    return unavailable(
      id,
      'No supplied roof irradiation or complete annual GHI climate series is available. Missing radiation is not inferred.',
      {
        stats: [
          stat('Mapped roof footprints', buildings.length),
          stat('Annual irradiation', null, 'kWh/m²/year'),
        ],
      },
    );
  const yieldKwh = features.reduce((s, f) => s + f.properties.annualYieldKwh, 0),
    status =
      imported === features.length && mode !== 'yield'
        ? 'measured'
        : imported
          ? 'mixed'
          : 'modelled';
  return result(id, {
    title: mode === 'yield' ? 'Roof PV scenario' : 'Annual horizontal irradiation',
    status,
    unit: mode === 'yield' ? 'kWh/year' : 'kWh/m²/year',
    features,
    stats: [
      stat('Supported roof footprints', features.length),
      stat('Unsupported roof footprints', buildings.length - features.length),
      stat(
        'Area-weighted annual irradiation',
        weightedMean(
          features,
          (f) => f.properties.annualIrradiation,
          (f) => f.properties.roofArea,
        ),
        'kWh/m²/year',
      ),
      stat('PV scenario annual yield', yieldKwh, 'kWh/year'),
      stat('Scenario energy-equivalent residents', yieldKwh / demand),
      stat('Demand input setting per person', demand, 'kWh/year'),
    ],
    rows: [
      stat('Usable roof coverage', coverage * 100, '%'),
      stat('PV module efficiency', efficiency * 100, '%'),
      stat('System performance ratio', performance * 100, '%'),
      stat('Supported mapped roof area', area, 'm²'),
    ],
    method:
      'PV scenario = mapped horizontal roof area × usable coverage × annual irradiation × module efficiency × performance ratio. ' +
      (regional ? regional.source + ' supplies the regional horizontal resource. ' : '') +
      'Explicit supplied roof irradiation takes precedence.',
    limitations: [
      'No roof tilt, orientation, obstructions, monthly roof shadows, structure or electrical design is modelled.',
      'Regional GHI is not measured roof irradiation; this is a preliminary horizontal-roof potential scenario.',
      'Energy-equivalent residents are a demand scenario, not measured population or a claim of energy self-sufficiency.',
    ],
  });
}

/** Pure, bounded selected-tool calculation. No fetch, DOM, timers or global UI state. */
export function computeEnvironment(id, context, options = {}) {
  if (!context?.boundary || context.boundary.length < 4 || !context.study?.center?.every(finite))
    return unavailable(id, 'Select a valid site boundary and location first.');
  const run = { insolation, wind, noise, rain, green, heat, solar }[id];
  if (!run) return unavailable(id, 'This environment analysis is not implemented.');
  const scenario = environmentalScenario(
      context,
      ['insolation', 'wind'].includes(id) ? options : {},
    ),
    clipped = clippedContext(scenario.context);
  const output =
    id === 'wind' && options.mode === 'flow'
      ? computeWind(clipped, options)
      : id === 'rain' && options.mode === 'simulation'
        ? computeRain(clipped, options)
        : run(clipped, options);
  const notes = [
    ...scenario.notes,
    ...(options.assumedInflow
      ? [
          'Weather unavailable: specified north wind (0° wind-from), reference speed 3 m/s. Direction/speed are scenario inputs, not observations.',
        ]
      : []),
  ];
  if (notes.length) {
    output.assumptions = notes;
    output.status = output.status === 'unavailable' ? 'unavailable' : 'modelled';
    output.title += ' · specified-input scenario';
    output.stats = [
      ...(output.stats || []),
      ...(scenario.count ? [stat('Estimated-height buildings', scenario.count)] : []),
      ...(options.assumedInflow
        ? [stat('Specified inflow direction', 0, '°'), stat('Specified reference speed', 3, 'm/s')]
        : []),
    ];
    output.method =
      notes.join(' ') +
      ' ' +
      output.method.replace(
        'No unsupported height is used.',
        'Estimated scenario heights are included as labelled.',
      );
    if (scenario.count)
      output.stats = output.stats.map((s) =>
        s.label === 'Supported-height buildings'
          ? { ...s, label: 'Modelled building obstacles' }
          : s,
      );
    output.limitations = [...notes, ...(output.limitations || [])];
  }
  return output;
}
