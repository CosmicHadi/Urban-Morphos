import { basemapColours } from './basemap-palette.js';
import { siteOverview } from './plates.js';
import { buildingUse, useColors } from './classification.js';
import { numericAttribute, matchesLayer, layerMatches } from './map-layers.js';
import { clipSegment } from './boundary.js';
import { project } from './geometry.js';
export function sectionIntersections(features, origin, start, end) {
  let result = [];
  for (let f of features) {
    if (
      f.properties.kind !== 'building' ||
      f.properties.heightProxy ||
      !Number.isFinite(f.properties.displayHeight) ||
      f.geometry.type !== 'Polygon'
    )
      continue;
    let rings = f.geometry.coordinates.map((r) => r.map((p) => project(p, origin))),
      pieces = clipSegment(start, end, rings[0]).map((s) => ({ lo: s.lo, hi: s.hi }));
    for (let hole of rings.slice(1))
      for (let cut of clipSegment(start, end, hole))
        pieces = pieces.flatMap((p) =>
          cut.hi <= p.lo || cut.lo >= p.hi
            ? [p]
            : [
                { lo: p.lo, hi: Math.min(p.hi, cut.lo) },
                { lo: Math.max(p.lo, cut.hi), hi: p.hi },
              ].filter((p) => p.hi - p.lo > 1e-9),
        );
    for (let p of pieces) result.push({ ...p, height: f.properties.displayHeight, id: f.id });
  }
  return result;
}
export const diagramPresets = [
  ['basic', 'Basic'],
  ['building', 'Building'],
  ['blocks', 'City block'],
  ['use', 'Building use'],
  ['height', 'Building height'],
  ['floors', 'Building floor'],
  ['area', 'Footprint area'],
  ['cadastre', 'Cadastral'],
  ['green', 'Green'],
  ['traffic', 'Road hierarchy'],
  ['trees', 'Trees'],
  ['contour', 'Contour line'],
  ['business', 'Business'],
  ['facilities', 'Facility'],
  ['wind', 'Wind'],
  ['sunpath', 'Sunpath'],
  ['shadow', 'Shadow'],
  ['view', 'View'],
  ['sunhours', 'Sunlight'],
  ['radiation', 'Solar radiation'],
  ['comfort', 'Thermal comfort'],
  ['sky', 'Sky view'],
  ['noise', 'Traffic noise'],
  ['congestion', 'Traffic congestion'],
  ['flood', 'Flood'],
  ['walkshed', 'Walkability'],
  ['temperature', 'Ground heat'],
  ['ndvi', 'Vegetation'],
  ['population', 'Population'],
  ['slope', 'Slope'],
];
const colors = ['#4f9d92', '#608cc4', '#bd91bf', '#d3a553', '#c97979', '#8a98ad'];
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
export function distribution(values, bins = 4) {
  values = values.filter(Number.isFinite);
  if (!values.length) return [];
  let lo = Math.min(...values),
    hi = Math.max(...values);
  if (lo === hi)
    return [
      { label: String(lo), value: values.length, color: colors[0], min: lo, max: hi, last: true },
    ];
  let step = (hi - lo) / bins;
  return Array.from({ length: bins }, (_, i) => ({
    label: (lo + i * step).toFixed(1) + '–' + (lo + (i + 1) * step).toFixed(1),
    min: lo + i * step,
    max: lo + (i + 1) * step,
    last: i === bins - 1,
    value: values.filter(
      (v) => v >= lo + i * step && (i === bins - 1 ? v <= hi : v < lo + (i + 1) * step),
    ).length,
    color: colors[i % colors.length],
  }));
}
// A transport share is line length, not area or traffic volume. Chart colours are
// independent of pale basemap strokes and remain legible on both theme surfaces.
export const transportTypes = [
  { id: 'cycleway', label: 'Cycleways', color: '#6b925d' },
  { id: 'motorway', label: 'Motorways / links', color: '#c38a54' },
  { id: 'road', label: 'Roads', color: '#8b969f' },
  { id: 'footpath', label: 'Footpaths / steps', color: '#c4b18a' },
  { id: 'railway', label: 'Railways', color: '#8e8e8e' },
];
export function transportType(properties = {}) {
  const h = properties.highway || '',
    r = properties.railway || '';
  if (h === 'bus_stop') return null;
  if (h === 'cycleway') return 'cycleway';
  if (h === 'motorway' || h === 'motorway_link') return 'motorway';
  if (['footway', 'path', 'pedestrian', 'steps', 'bridleway'].includes(h)) return 'footpath';
  // A highway shared with a railway remains one mapped highway geometry, never
  // counted simultaneously as Road and Railway. Dedicated track geometries follow.
  if ((h && h !== 'bus_stop') || (properties.kind === 'road' && !r)) return 'road';
  if (['rail', 'light_rail', 'subway', 'tram', 'narrow_gauge', 'monorail', 'funicular'].includes(r))
    return 'railway';
  return null;
}
export function transportRows(state) {
  const totals = new Map(transportTypes.map((t) => [t.id, 0])),
    seen = new Set(),
    origin = state.study?.center || [0, 0],
    ring = state.boundary?.map((p) => project(p, origin));
  for (const f of state.data?.features || []) {
    const type = transportType(f.properties);
    if (!type || !f.geometry) continue;
    const lines =
      f.geometry.type === 'LineString'
        ? [f.geometry.coordinates]
        : f.geometry.type === 'MultiLineString'
          ? f.geometry.coordinates
          : [];
    for (const line of lines)
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        if (![...a, ...b].every(Number.isFinite) || a.length !== 2 || b.length !== 2) continue;
        const pa = project(a, origin),
          pb = project(b, origin),
          pieces = ring?.length >= 4 ? clipSegment(pa, pb, ring) : [{ a: pa, b: pb }];
        for (const piece of pieces) {
          const length = Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]);
          if (!Number.isFinite(length) || length <= 1e-6) continue;
          const endpoints = [piece.a, piece.b]
              .map((p) => p.map((v) => v.toFixed(4)).join(','))
              .sort(),
            p = f.properties || {},
            key = [type, p.layer || '0', p.bridge || 'no', p.tunnel || 'no', ...endpoints].join(
              '|',
            );
          if (seen.has(key)) continue;
          seen.add(key);
          totals.set(type, totals.get(type) + length);
        }
      }
  }
  return transportTypes
    .map((t) => ({ label: t.label, color: t.color, value: totals.get(t.id) }))
    .filter((r) => r.value > 0);
}
// Statistical categories retain distinct analytical colours, independently of the neutral basemap.
export const landCoverCategoryColours = Object.freeze({
  sand: '#d8c69b',
  park: '#8aa56e',
  recreation: '#4c8068',
  woods: '#526f50',
  grass: '#b6c98e',
  farmland: '#b8a67a',
  wetland: '#72a5a0',
  glacier: '#c3dbe6',
  national: '#436e3c',
  protected: '#7b9070',
  reserve: '#34695c',
  historic: '#a18a76',
  cemetery: '#8d9b8a',
  tree: '#688c51',
});
export function ratioSections(state) {
  const fs = state.data.features,
    buildings = fs.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon'),
    overview = siteOverview(state),
    counts = new Map();
  for (let f of buildings) {
    let k = buildingUse(f.properties);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let sections = [
    {
      name: 'Building footprints',
      unit: 'm²',
      note: 'Building footprint area is a union of mapped footprints. Street centre-lines do not establish road area; unclassified space is not a vacant-land survey.',
      rows: [
        {
          label: 'Building footprints',
          value: overview.footprintArea,
          color: '#000000',
        },
        {
          label: 'Other site surface',
          value: Math.max(0, overview.siteArea - overview.footprintArea),
          color: basemapColours.ground,
        },
      ],
    },
    {
      name: 'Transport',
      unit: 'm',
      note: 'Share of mapped centreline length inside the site, not road area or traffic volume. Each line segment has one category; identical same-type segments are counted once. Separate carriageways and tracks remain separate. Cycle lanes tagged on roads are not additional cycleway lengths.',
      rows: transportRows(state),
    },
    {
      name: 'Building use',
      unit: 'buildings',
      note: 'Tagged building uses; unknown tags remain unknown.',
      rows: [...counts].map(([label, value], i) => ({
        label,
        value,
        color: useColors[label] || colors[i % colors.length],
      })),
    },
  ];
  for (let [key, name, unit] of [
    ['height', 'Building height', 'm'],
    ['year', 'Year built', 'year'],
    ['area', 'Footprint area', 'm²'],
  ]) {
    let values = buildings.map((f) => numericAttribute(f.properties, key)).filter(Number.isFinite);
    sections.push({
      name,
      unit: 'buildings',
      valueUnit: unit,
      note:
        values.length +
        ' of ' +
        buildings.length +
        ' building units have usable ' +
        name.toLowerCase() +
        ' values. BCR/FAR require supplied parcel attributes.',
      rows: distribution(values),
    });
  }
  for (let [group, name] of [
    ['facilities', 'Facilities'],
    ['green', 'Green'],
    ['water', 'Water'],
  ]) {
    let ls = state.groups.find((g) => g.id === group).leaves.filter((l) => l.key !== 'caption');
    sections.push({
      name,
      unit: group === 'facilities' ? 'features' : 'm²',
      note:
        group === 'facilities'
          ? 'Mapped feature counts; not service capacity.'
          : 'Mapped polygon areas by category; overlaps are not a land-ownership survey.',
      rows: ls
        .map((l) => ({
          label: l.name,
          color: group === 'green' ? landCoverCategoryColours[l.key] || l.color : l.color,
          value: layerMatches(fs, l).reduce(
              (s, f) => s + (group === 'facilities' ? 1 : f.properties.metrics?.area?.value || 0),
              0,
            ),
        }))
        .filter((r) => r.value > 0),
    });
  }
  return sections;
}
export function climateSeries(climate, season = 'all') {
  let months = Array.from({ length: 12 }, (_, i) => {
    let rows = climate.rows.filter((r) => r.month === i + 1),
      values = (k) => rows.map((r) => r[k]).filter(Number.isFinite);
    return {
      month: i + 1,
      temperature: mean(values('temperature')),
      minimum: values('temperature').length ? Math.min(...values('temperature')) : null,
      maximum: values('temperature').length ? Math.max(...values('temperature')) : null,
      humidity: mean(values('humidity')),
      wind: mean(values('speed')),
      ghi: values('ghi').length ? values('ghi').reduce((a, b) => a + b, 0) / 1000 : null,
      dni: values('dni').length ? values('dni').reduce((a, b) => a + b, 0) / 1000 : null,
      dhi: values('dhi').length ? values('dhi').reduce((a, b) => a + b, 0) / 1000 : null,
    };
  });
  let sm = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] },
    rows = climate.rows.filter((r) => !sm[season] || sm[season].includes(r.month)),
    wind = Array.from({ length: 16 }, (_, i) => ({
      direction: i * 22.5,
      count: 0,
      speed: 0,
      bins: [0, 0, 0, 0, 0],
    }));
  for (let r of rows)
    if (Number.isFinite(r.direction) && Number.isFinite(r.speed)) {
      let b = wind[Math.floor(((r.direction + 11.25) % 360) / 22.5)];
      b.count++;
      b.speed += r.speed;
      b.bins[r.speed < 1 ? 0 : r.speed < 3 ? 1 : r.speed < 5 ? 2 : r.speed < 7 ? 3 : 4]++;
    }
  return {
    months,
    wind: wind.map((b) => ({ ...b, speed: b.count ? b.speed / b.count : null })),
    rows: rows.length,
  };
}
