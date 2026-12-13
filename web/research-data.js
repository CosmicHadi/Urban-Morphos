import { basemapColours } from './basemap-palette.js';
import { englishProperties } from './english-names.js';
import { assignHeights, heightSummary } from './heights.js';
import { restrictClipped, boundaryArea } from './boundary.js';
import { roadColor, buildingUse, useColors, landColor, isGreen } from './classification.js';
import { walkable } from './network.js';
export const layers = [
  {
    id: 'buildings',
    title: 'Building footprints',
    detail: 'Mapped footprints & building parts',
    glyph: '▥',
  },
  { id: 'height', title: 'Building heights', detail: 'Building height in metres', glyph: '▤' },
  { id: 'use', title: 'Building use', detail: 'Building use and activity tags', glyph: '▧' },
  { id: 'roads', title: 'Street network', detail: 'Road typologies from OSM tags', glyph: '╬' },
  {
    id: 'street-axis',
    title: 'Street orientation',
    detail: 'Individual segment axes / 0–180°',
    glyph: '↗',
  },
  {
    id: 'walk',
    title: 'Pedestrian network',
    detail: 'Provisionally walkable centre lines',
    glyph: '⋯',
  },
  { id: 'green', title: 'Green spaces', detail: 'Mapped vegetation, not canopy cover', glyph: '♧' },
  { id: 'water', title: 'Water & landscape', detail: 'Water features and landscape', glyph: '≈' },
];
export function prepareSite(raw, boundary, study) {
  const data = restrictClipped(raw, boundary, study.center);
  for (const f of data.features) f.properties = englishProperties(f.properties);
  assignHeights(data.features, { useDefaults: true });
  return data;
}
export function summarizeSite(data, boundary, study) {
  const buildings = data.features.filter(
      (f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon',
    ),
    roads = data.features.filter(
      (f) => f.properties.kind === 'road' && f.geometry.type === 'LineString',
    );
  return {
    buildings: buildings.length,
    heights: heightSummary(buildings),
    roadLength: roads.reduce((s, f) => s + (f.properties.metrics.length?.value || 0), 0),
    widths: roads.filter((f) => Number.isFinite(f.properties.metrics.width?.value)).length,
    area: boundaryArea(boundary, study.center),
    roads: roads.length,
  };
}
export function layerFeatures(data, id) {
  return data.features.filter((f) => {
    const p = f.properties;
    return ['buildings', 'height', 'use'].includes(id)
      ? p.kind === 'building' && f.geometry.type === 'Polygon'
      : ['roads', 'street-axis'].includes(id)
        ? p.kind === 'road' && f.geometry.type === 'LineString'
        : id === 'walk'
          ? p.kind === 'road' && f.geometry.type === 'LineString' && walkable(p)
          : id === 'green'
            ? isGreen(p)
            : p.kind === 'water';
  });
}
export function featureColor(f, id) {
  const p = f.properties;
  if (id === 'height')
    return p.heightProxy
      ? '#707070'
      : p.displayHeight < 12
        ? '#e8cccf'
        : p.displayHeight < 35
          ? '#d697a2'
          : p.displayHeight < 75
            ? '#bd667c'
            : '#974257';
  if (id === 'use') return useColors[buildingUse(p)];
  if (id === 'street-axis') {
    const a = p.metrics.orientation?.value;
    return !Number.isFinite(a) ? '#68726b' : `hsl(${Math.round(a * 1.7 + 15)},28%,67%)`;
  }
  if (p.kind === 'building') return basemapColours.building;
  if (p.kind === 'road') return id === 'walk' ? '#a1c4b0' : roadColor(p);
  if (p.kind === 'water') return basemapColours.water;
  if (isGreen(p)) return basemapColours.park;
  return landColor(p);
}
export function layerLegend(id) {
  if (id === 'height')
    return [
      { label: '<12 m', color: '#e8cccf' },
      { label: '12–35 m', color: '#d697a2' },
      { label: '35–75 m', color: '#bd667c' },
      { label: '≥75 m', color: '#974257' },
      { label: '—', color: '#707070' },
    ];
  if (id === 'street-axis')
    return [
      { label: '0° / N–S', color: 'hsl(15,28%,67%)' },
      { label: '45° / NE–SW', color: 'hsl(92,28%,67%)' },
      { label: '90° / E–W', color: 'hsl(168,28%,67%)' },
      { label: '135° / NW–SE', color: 'hsl(245,28%,67%)' },
    ];
  if (id === 'use') return Object.entries(useColors).map(([label, color]) => ({ label, color }));
  if (id === 'buildings') return [{ label: 'Buildings', color: '#c8c8c8' }];
  if (id === 'roads')
    return [
      { label: 'Primary', color: '#c17867' },
      { label: 'Secondary', color: '#d7b665' },
      { label: 'Local', color: '#8b96a6' },
      { label: 'Pedestrian path', color: '#679887' },
    ];
  return [
    {
      label: layers.find((l) => l.id === id)?.title || id,
      color: id === 'water' ? '#3b6572' : id === 'walk' ? '#a1c4b0' : '#59775d',
    },
  ];
}
function csvCell(value) {
  let s = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function geometryCSV(data, study, boundaryId) {
  const columns = [
    'city',
    'boundary_id',
    'feature_id',
    'parent_id',
    'kind',
    'street_typology',
    'orientation_deg',
    'footprint_m2',
    'length_m',
    'height_m',
    'height_basis',
    'street_width_m',
    'source',
    'source_date',
    'feature_updated_at',
    'acquired_at',
    'acquisition_mode',
    'source_url',
  ];
  const rows = data.features.map((f) => {
    const p = f.properties,
      m = p.metrics;
    return [
      study.name,
      boundaryId,
      f.id,
      p.parentId || '',
      p.kind,
      p.highway || '',
      m.orientation?.value ?? '',
      m.area?.value ?? '',
      m.length?.value ?? '',
      p.kind === 'building' && !p.heightProxy ? p.displayHeight : '',
      p.kind === 'building'
        ? p.heightEstimated
          ? 'estimated default'
          : p.heightMethod || 'source-derived'
        : '',
      m.width?.value ?? '',
      p.source || '',
      p.sourceDate || '',
      p.sourceFeatureUpdatedAt || '',
      data.metadata?.acquiredAt || '',
      data.metadata?.acquisitionMode || '',
      data.metadata?.sourceURL || '',
    ];
  });
  return '\uFEFF' + [columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
export function exportGeometry(data, metadata = {}) {
  const hidden = new Set([
    'heightStatus',
    'heightProxy',
    'heightMethod',
    'displayHeight',
    'displayBase',
    'status',
    'validation',
    'ring',
    'holes',
    'color',
    'drawColor',
    'drawHeight',
    'drawBase',
  ]);
  return {
    type: 'FeatureCollection',
    features: data.features.map((f) => {
      const p = f.properties,
        properties = Object.fromEntries(
          Object.entries(p).filter(([key]) => !hidden.has(key) && key !== 'metrics'),
        );
      properties.metrics = Object.fromEntries(
        Object.entries(p.metrics || {})
          .filter(([key]) => key !== 'modelHeight')
          .map(([key, m]) => [key, { value: m.value, unit: m.unit }]),
      );
      if (p.kind === 'building') {
        properties.height_m = p.heightProxy ? null : p.displayHeight;
        properties.height_basis = p.heightEstimated ? 'estimated default' : 'source-derived';
      }
      return { type: 'Feature', id: f.id, geometry: structuredClone(f.geometry), properties };
    }),
    metadata: { ...data.metadata, ...metadata },
  };
}
