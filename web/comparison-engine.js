import { METHOD_VERSION } from './research-contract.js';
import { artifactMetricDefinitions } from './research-artifacts.js';
import { project, unproject, area, orientation, parseMetres, distance } from './geometry.js';
import { restrictClipped, boundaryArea, contains } from './boundary.js';
import { movementGraph, graphReach, targetMinutes } from './context-network.js';
import { activityFeatures, pointOf } from './context-core.js';
import { shadeBoolean, multiArea } from './shade-engine.js';
export const CITY_COLOURS = {
  'dubai-marina':'#539dd2', 'downtown-dubai':'#75bb82', 'business-bay':'#e6a74f', 'al-barsha':'#b18bd1', 'al-fahidi':'#55b9b4', 'al-jaddaf':'#ed674f', 
  dubai: '#ff5a5a',
  doha: '#007f83',
  riyadh: '#8751b4',
  muscat: '#226bbb',
  manama: '#b07b00',
};
const definition = (key, label, unit, method, design, status = 'mapped') => ({
  key,
  label,
  unit,
  method,
  design,
  status,
});
export const comparisonMetrics = [
  ...artifactMetricDefinitions,
  definition(
    'building_coverage',
    'Building coverage',
    '%',
    'Unioned mapped building footprints / site area.',
    'Use the built/open balance as a massing constraint; unbuilt land is not necessarily accessible.',
  ),
  definition(
    'unbuilt_share',
    'Unbuilt ground',
    '%',
    'Site area minus unioned building footprints.',
    'Test open-space allocation; review ownership, surface and access before assigning public uses.',
  ),
  definition(
    'building_density',
    'Building footprint density',
    'footprints/km²',
    'Intersecting mapped footprint records per site km².',
    'Compare grain alongside footprint size and source coverage; record counts depend on mapping conventions.',
  ),
  definition(
    'footprint_mean',
    'Mean footprint size',
    'm²',
    'Mean area of clipped building footprint records.',
    'Test a building-grain range; clipped boundary buildings and building parts affect this sample.',
  ),
  definition(
    'height_mean',
    'Mean supported height',
    'm',
    'Arithmetic mean of supported tagged or levels-derived heights.',
    'Use as a reference massing parameter, with the height range and coverage; it is not a prescribed height.',
  ),
  definition(
    'height_p25',
    'Supported height P25',
    'm',
    '25th percentile of supported heights.',
    'Use P25–P75 as an observed range to explore in Grasshopper.',
  ),
  definition(
    'height_p75',
    'Supported height P75',
    'm',
    '75th percentile of supported heights.',
    'Use P25–P75 as an observed range to explore in Grasshopper.',
  ),
  definition(
    'height_coverage',
    'Height data coverage',
    '%',
    'Footprint-record share with supported heights.',
    'Review coverage before comparing shade or height distributions.',
  ),
  definition(
    'supported_far',
    'Supported floor-area ratio',
    'm²/m²',
    'Non-overlapping supported footprint area × above-ground non-roof levels / site area; elevated min_level deducted.',
    'A partial mapped floor-area proxy, not a planning entitlement or source-confirmed GFA. Use as a lower-bound scenario.',
    'modelled',
  ),
  definition(
    'floor_coverage',
    'Floor-count area coverage',
    '%',
    'Non-overlapping footprint area with valid floor counts / building union area.',
    'Low coverage makes floor-area-ratio comparisons incomplete.',
  ),
  definition(
    'street_density',
    'Street centreline density',
    'km/km²',
    'Unique mapped motor-street centreline length / site km².',
    'Test permeability and street provision; this is not road-surface area.',
  ),
  definition(
    'footway_density',
    'Explicit pedestrian-path density',
    'km/km²',
    'Unique footway/pedestrian/path/steps length / site km².',
    'Compare mapped pedestrian provision; separately mapped paths and sidewalk tags use different conventions.',
  ),
  definition(
    'sidewalk_evidence',
    'Street length with sidewalk tags',
    '%',
    'Motor-street length with explicit positive sidewalk tags / mapped motor-street length.',
    'Identify where mapped sidewalk evidence needs source review; missing tags do not mean absent sidewalks.',
  ),
  definition(
    'junction_density',
    'Pedestrian-junction density',
    'junctions/km²',
    'Pedestrian graph nodes with at least three distinct neighbours / site km².',
    'Use connectivity as a route-structure parameter, loading topology and boundary truncation.',
  ),
  definition(
    'connected_node_ratio',
    'Connected-node ratio',
    '0–1',
    'Junctions / (junctions + degree-one cul-de-sacs), using mapped graph nodes.',
    'Compare route continuity alongside reachable length; unjoined crossings are not invented.',
  ),
  ...['N–S', 'NE–SW', 'E–W', 'NW–SE'].map((label, i) =>
    definition(
      'orientation_' + i,
      label + ' street share',
      '%',
      'Length-weighted motor-street axes in four 45° bins.',
      'Use the axis proportions in Grasshopper, then test shade and airflow for the intended street geometry.',
    ),
  ),
  ...[
    'Residential',
    'Commercial',
    'Industrial',
    'Institutional',
    'Green',
    'Water',
    'Other',
    'Unclassified',
  ].map((label, i) =>
    definition(
      'landuse_' + i,
      label + ' land area',
      '%',
      'Disjoint mapped polygon category area / selected site area; water/green precedence; unknown retained.',
      'Use as programme allocation evidence; mapped land use is not cadastral zoning or building floor use.',
    ),
  ),
  ...[5, 10, 15].flatMap((n) => [
    definition(
      'reach_' + n,
      n + ' min reachable network',
      'km',
      'Partial directed-edge reach, 80 m/min, origin connector included, max 150 m snap, clipped to site.',
      'Test entrance/service location and route connections; site edges truncate this reach.',
      'modelled',
    ),
    definition(
      'corridor_' + n,
      n + ' min network corridor',
      'm²',
      'Union of fixed 25 m-radius corridors around reachable edge portions, clipped to site.',
      'A constructed 50 m-wide network envelope, not land proven publicly accessible or a convex-hull catchment.',
      'modelled',
    ),
  ]),
  definition(
    'destinations_15',
    'Activity records within 15 min',
    'records',
    'Mapped activity records reachable on directed walking network within 15 min.',
    'Use destination access to test programme placement; missing OSM places and opening hours remain unknown.',
    'modelled',
  ),
];
const quantile = (values, q) => {
  const s = values.slice().sort((a, b) => a - b);
  if (!s.length) return null;
  const x = (s.length - 1) * q,
    i = Math.floor(x);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (x - i);
};
const union = (polygons) => {
  let out = [];
  for (let i = 0; i < polygons.length; i += 60) {
    const batch = shadeBoolean('union', ...polygons.slice(i, i + 60));
    out = out.length ? shadeBoolean('union', out, batch) : batch;
  }
  return out;
};
const polys = (f, origin) =>
  (f.geometry.type === 'Polygon'
    ? [f.geometry.coordinates]
    : f.geometry.type === 'MultiPolygon'
      ? f.geometry.coordinates
      : []
  ).map((p) => p.map((r) => r.map((x) => project(x, origin))));
const shapeArea = (shape) => (shape.length ? multiArea(shape) : 0);
export function reachableEdgePortions(g, origin, minutes) {
  const reach = graphReach(g, origin, minutes);
  if (!reach.snap.edge || reach.snap.distance > 150) return { reach, portions: [] };
  const budget = reach.budget - reach.snap.distance,
    out = [],
    seen = new Set();
  for (const e of g.edges) {
    const reverse = g.nodes.get(e.b)?.edges.some((l) => l.to === e.a && l.e.id === e.id),
      intervals = [],
      a = reach.dist.get(e.a),
      b = reach.dist.get(e.b);
    if (Number.isFinite(a) && budget > a) intervals.push([0, Math.min(1, (budget - a) / e.length)]);
    if (reverse && Number.isFinite(b) && budget > b)
      intervals.push([Math.max(0, 1 - (budget - b) / e.length), 1]);
    if (e.id === reach.snap.edge.id) {
      intervals.push([reach.snap.t, Math.min(1, reach.snap.t + budget / e.length)]);
      if (reverse) intervals.push([Math.max(0, reach.snap.t - budget / e.length), reach.snap.t]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi] of intervals) {
      if (hi <= lo) continue;
      const last = merged.at(-1);
      if (last && lo <= last[1]) last[1] = Math.max(last[1], hi);
      else merged.push([lo, hi]);
    }
    for (const [lo, hi] of merged) {
      const p = e.coords[0],
        q = e.coords[1],
        at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t],
        coords = [at(lo), at(hi)],
        key = coords
          .map((c) => c.map((x) => x.toFixed(7)).join(','))
          .sort()
          .join('|');
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ coords, length: e.length * (hi - lo) });
      }
    }
  }
  return { reach, portions: out };
}
function corridorPolygon(coords, origin, radius = 25) {
  const a = project(coords[0], origin),
    b = project(coords[1], origin),
    angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
    ring = [];
  for (let i = 0; i <= 8; i++) {
    const t = angle - Math.PI / 2 + (i * Math.PI) / 8;
    ring.push([b[0] + Math.cos(t) * radius, b[1] + Math.sin(t) * radius]);
  }
  for (let i = 0; i <= 8; i++) {
    const t = angle + Math.PI / 2 + (i * Math.PI) / 8;
    ring.push([a[0] + Math.cos(t) * radius, a[1] + Math.sin(t) * radius]);
  }
  ring.push(ring[0]);
  return [ring];
}
export function computeSiteComparison(input) {
  const { study, boundary } = input,
    siteArea = boundaryArea(boundary, study.center);
  if (!(siteArea > 0)) throw Error('Choose a valid site boundary.');
  const km2 = siteArea / 1e6,
    features = restrictClipped(
      { type: 'FeatureCollection', features: input.features || [] },
      boundary,
      study.center,
    ).features,
    bs = features.filter(
      (f) =>
        (f.properties?.kind === 'building' || f.properties?.building) &&
        ['Polygon', 'MultiPolygon'].includes(f.geometry.type),
    ),
    buildingShape = union(bs.flatMap((f) => polys(f, study.center))),
    buildingArea = shapeArea(buildingShape),
    values = {},
    coverage = {},
    set = (k, v, c = 100) => {
      values[k] = Number.isFinite(v) ? v : null;
      coverage[k] = c;
    };
  set('building_coverage', (buildingArea / siteArea) * 100);
  set('unbuilt_share', Math.max(0, 100 - values.building_coverage));
  set('building_density', bs.length / km2);
  set(
    'footprint_mean',
    bs.length ? bs.reduce((s, f) => s + shapeArea(polys(f, study.center)), 0) / bs.length : null,
  );
  const footprints = bs.map((f) => shapeArea(polys(f, study.center))).sort((a, b) => a - b);
  values.footprint_median = footprints.length ? footprints[Math.floor(footprints.length / 2)] : null;
  values.building_count = bs.length;
  values.site_area_m2 = siteArea;
  const heights = bs
      .map((f) => {
        const p = f.properties;
        if (p.heightProxy) return null;
        return (
          parseMetres(p.height) ??
          (Number.isFinite(p.displayHeight) ? p.displayHeight : null) ??
          (Number(p['building:levels']) > 0 ? Number(p['building:levels']) * 4 : null)
        );
      })
      .filter((v) => Number.isFinite(v) && v > 0),
    hc = bs.length ? (heights.length / bs.length) * 100 : 0;
  set(
    'height_mean',
    heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : null,
    hc,
  );
  set('height_p25', quantile(heights, 0.25), hc);
  set('height_p75', quantile(heights, 0.75), hc);
  set('height_coverage', hc);
  let used = [],
    floorArea = 0,
    floorSupport = 0;
  for (const f of bs
    .slice()
    .sort(
      (a, b) => Number(!!b.properties['building:part']) - Number(!!a.properties['building:part']),
    )) {
    const p = f.properties,
      n = Number(p['building:levels']),
      min = Number(p['building:min_level'] || 0),
      shape = polys(f, study.center),
      unique = used.length ? shadeBoolean('difference', shape, used) : shape;
    if (Number.isFinite(n) && n > min && n <= 250) {
      const a = shapeArea(unique);
      floorArea += a * (n - min);
      floorSupport += a;
    }
    used = used.length ? shadeBoolean('union', used, shape) : shape;
  }
  set(
    'supported_far',
    floorSupport ? floorArea / siteArea : null,
    buildingArea ? (floorSupport / buildingArea) * 100 : 0,
  );
  set('floor_coverage', buildingArea ? (floorSupport / buildingArea) * 100 : 0);
  const streets = [],
    paths = [],
    seen = new Set(),
    axes = [0, 0, 0, 0];
  let roadLength = 0,
    sidewalkLength = 0;
  for (const f of features) {
    const p = f.properties || {};
    if (f.geometry.type !== 'LineString' || !p.highway) continue;
    for (let i = 1; i < f.geometry.coordinates.length; i++) {
      const a = f.geometry.coordinates[i - 1],
        b = f.geometry.coordinates[i],
        key =
          [a, b]
            .map((c) => c.map((x) => x.toFixed(7)).join(','))
            .sort()
            .join('|') +
          ':' +
          (p.layer || 0);
      if (seen.has(key)) continue;
      seen.add(key);
      const length = distance(a, b);
      if (['footway', 'pedestrian', 'path', 'steps'].includes(p.highway)) {
        paths.push(length);
        continue;
      }
      if (['cycleway', 'construction', 'proposed'].includes(p.highway)) continue;
      streets.push(length);
      roadLength += length;
      if (
        ['yes', 'both', 'left', 'right', 'separate'].includes(p.sidewalk) ||
        ['yes', 'separate'].includes(p['sidewalk:left']) ||
        ['yes', 'separate'].includes(p['sidewalk:right'])
      )
        sidewalkLength += length;
      const angle = orientation(a, b),
        bin = angle < 22.5 || angle >= 157.5 ? 0 : angle < 67.5 ? 1 : angle < 112.5 ? 2 : 3;
      axes[bin] += length;
    }
  }
  set('street_density', roadLength / 1000 / km2);
  set('footway_density', paths.reduce((a, b) => a + b, 0) / 1000 / km2);
  set('sidewalk_evidence', roadLength ? (sidewalkLength / roadLength) * 100 : null);
  axes.forEach((v, i) => set('orientation_' + i, roadLength ? (v / roadLength) * 100 : null));
  const context = { features, study, boundary },
    g = movementGraph(context, { network: 'walking' });
  let junctions = 0,
    ends = 0;
  for (const node of g.nodes.values()) {
    const neighbours = new Set(node.edges.map((e) => e.to));
    if (neighbours.size >= 3) junctions++;
    else if (neighbours.size === 1) ends++;
  }
  set('junction_density', junctions / km2);
  set('connected_node_ratio', junctions + ends ? junctions / (junctions + ends) : null);
  let landUsed = [];
  const cats = Array.from({ length: 7 }, () => []);
  for (const f of features) {
    const p = f.properties || {};
    if (
      !['Polygon', 'MultiPolygon'].includes(f.geometry.type) ||
      p.building ||
      p.kind === 'building'
    )
      continue;
    let c =
      p.kind === 'water' || p.natural === 'water' || p.water
        ? 5
        : /park|garden|recreation_ground|forest|grass|wood/.test(
              p.leisure || p.landuse || p.natural || '',
            )
          ? 4
          : /education|hospital|civic|religious/.test(p.landuse || p.amenity || '')
            ? 3
            : /industrial|warehouse/.test(p.landuse || '')
              ? 2
              : /commercial|retail/.test(p.landuse || '')
                ? 1
                : p.landuse === 'residential'
                  ? 0
                  : p.landuse
                    ? 6
                    : null;
    if (c !== null) cats[c].push(...polys(f, study.center));
  }
  for (const i of [5, 4, 3, 2, 1, 0, 6]) {
    let shape = union(cats[i]);
    if (landUsed.length && shape.length) shape = shadeBoolean('difference', shape, landUsed);
    set('landuse_' + i, (shapeArea(shape) / siteArea) * 100);
    if (shape.length) landUsed = landUsed.length ? shadeBoolean('union', landUsed, shape) : shape;
  }
  set('landuse_7', Math.max(0, 100 - (shapeArea(landUsed) / siteArea) * 100));
  const origin = input.origin && contains(input.origin, boundary) ? input.origin : study.center,
    ring = boundary.map((p) => project(p, study.center));
  let finalReach = null;
  for (const n of [5, 10, 15]) {
    const { reach, portions } = reachableEdgePortions(g, origin, n),
      supported = reach.snap.edge && reach.snap.distance <= 150;
    set('reach_' + n, supported ? portions.reduce((s, p) => s + p.length, 0) / 1000 : null);
    const corridor = union(portions.map((p) => corridorPolygon(p.coords, study.center)));
    set(
      'corridor_' + n,
      supported
        ? shapeArea(corridor.length ? shadeBoolean('intersection', corridor, [ring]) : [])
        : null,
    );
    if (n === 15) finalReach = reach;
  }
  set(
    'destinations_15',
    finalReach?.snap.edge && finalReach.snap.distance <= 150
      ? activityFeatures(context).filter((f) => targetMinutes(g, finalReach, pointOf(f)) !== null)
          .length
      : null,
  );
  for (const d of artifactMetricDefinitions)
    set(d.key, input.artifacts?.values?.[d.key], input.artifacts?.coverage?.[d.key] || 0);
  return {
    caseId: input.protocol?.caseId || study.name + '_Unclassified',
    caseUID: input.protocol?.caseUID || null,
    relationshipRecords: input.artifacts?.records || [],
    protocol: input.protocol || null,
    analysisProvenance: input.artifacts?.provenance || {},
    schema: 'urban-morphos-comparison-1',
    methodVersion: METHOD_VERSION,
    sourceDateKind: input.metadata?.observationDate
      ? 'observation'
      : 'acquisition / not documented observation date',
    id:
      study.id + ':' + study.center.map((v) => v.toFixed(5)).join(',') + ':' + Math.round(siteArea),
    city: study.name,
    cityId: study.id,
    label: input.protocol?.caseId || input.label || input.protocol?.label || study.name,
    area: siteArea,
    center: study.center,
    boundary,
    origin,
    source: input.metadata?.source || 'Imported mapped geometry',
    sourceDate: input.metadata?.observationDate || input.metadata?.acquiredAt || null,
    calculatedAt: new Date().toISOString(),
    values,
    coverage,
    assumptions:
      'Selected-site sample, not a whole-city ranking. EPSG:4326 input / local metric projection. Walking 80 m/min; max 150 m origin snap; 25 m corridor radius. Network and source clipped to boundary; edge truncation. Building heights: tags or levels × 4 m. Missing values remain null. Same taxonomy and formulas across cities.',
  };
}
export function comparisonCSV(sites) {
  const quote = (v) =>
      '"' +
      String(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : (v ?? '')).replaceAll(
        '"',
        '""',
      ) +
      '"',
    rows = [
      [
        'city',
        'city_id',
        'case_id',
        'case_uid',
        'site_N',
        'spatial_unit',
        'site_id',
        'site_label',
        'boundary_area_m2',
        'metric_key',
        'value',
        'unit',
        'status',
        'coverage_percent',
        'source',
        'source_date',
        'source_date_kind',
        'method_version',
        'calculated_at',
        'origin_lon',
        'origin_lat',
        'method',
        'assumptions',
        'boundary_geojson',
        'completed_analysis_provenance',
        'research_protocol',
      ],
    ];
  for (const s of sites)
    for (const d of comparisonMetrics)
      rows.push([
        s.city,
        s.cityId,
        s.caseId,
        s.caseUID,
        s.protocol?.syntheticBenchmark ? 0 : 1,
        'Selected site; links/cuts/time steps are nested',
        s.id,
        s.label,
        s.area,
        d.key,
        s.values[d.key],
        d.unit,
        d.status,
        s.coverage[d.key],
        s.source,
        s.sourceDate,
        s.sourceDateKind,
        s.methodVersion,
        s.calculatedAt,
        s.origin[0],
        s.origin[1],
        d.method,
        s.assumptions,
        JSON.stringify({ type: 'Polygon', coordinates: [s.boundary] }),
        JSON.stringify(s.analysisProvenance || {}),
        JSON.stringify(s.protocol || {}),
      ]);
  return '\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n');
}
