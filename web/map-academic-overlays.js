import { heightEvidence } from './academic-protocol.js';
import { project, unproject } from './geometry.js';
import { lineInMulti, subtractIntervals } from './line-exposure.js';
import './vendor/polygon-clipping.js';
// Outside context is drawn separately; site data and all statistical denominators stay clipped.
export function contextUnderlay(features, boundary, origin, bufferMetres = 250) {
  if (!boundary?.length) return [];
  const pc = globalThis.polygonClipping,
    ring = boundary.map((p) => project(p, origin)),
    pieces = [[[ring]]];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1],
      b = ring[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!length) continue;
    const n = [(-(b[1] - a[1]) / length) * bufferMetres, ((b[0] - a[0]) / length) * bufferMetres];
    pieces.push([
      [
        [
          [a[0] + n[0], a[1] + n[1]],
          [b[0] + n[0], b[1] + n[1]],
          [b[0] - n[0], b[1] - n[1]],
          [a[0] - n[0], a[1] - n[1]],
          [a[0] + n[0], a[1] + n[1]],
        ],
      ],
    ]);
    const circle = Array.from({ length: 49 }, (_, j) => [
      a[0] + Math.cos((j / 48) * Math.PI * 2) * bufferMetres,
      a[1] + Math.sin((j / 48) * Math.PI * 2) * bufferMetres,
    ]);
    pieces.push([[circle]]);
  }
  const snapped = pieces.map((mp) =>
    mp.map((poly) =>
      poly.map((r) => {
        const q = r.map((p) => p.map((v) => Math.round(v * 1000) / 1000));
        q[q.length - 1] = q[0];
        return q;
      }),
    ),
  );
  const buffer = pc.union(...snapped),
    outside = pc.difference(buffer, [[ring]]),
    out = [];
  for (const f of features) {
    const g = f.geometry;
    if (['Polygon', 'MultiPolygon'].includes(g?.type)) {
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates,
        local = polys.map((p) => p.map((r) => r.map((c) => project(c, origin)))),
        shape = pc.intersection(local, outside);
      if (shape.length)
        out.push({
          type: 'Feature',
          id: f.id,
          properties: { context: true },
          geometry: {
            type: 'MultiPolygon',
            coordinates: shape.map((p) => p.map((r) => r.map((c) => unproject(c, origin)))),
          },
        });
    } else if (g?.type === 'LineString') {
      for (let i = 1; i < g.coordinates.length; i++) {
        const a = project(g.coordinates[i - 1], origin),
          b = project(g.coordinates[i], origin);
        for (const span of lineInMulti(a, b, outside)) {
          const at = (t) => unproject([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], origin);
          out.push({
            type: 'Feature',
            properties: { context: true },
            geometry: { type: 'LineString', coordinates: [at(span.lo), at(span.hi)] },
          });
        }
      }
    }
  }
  return out;
}
export function setupAcademicOverlays(map, state) {
  let raw = null,
    boundary = null,
    context = [],
    auditSource = null,
    preparedContext = null;
  const empty = () => ({ type: 'FeatureCollection', features: [] });
  return function update() {
    if (!map.getSource('drawn-area')) return;
    if (!map.getSource('academic-context')) {
      map.addSource('academic-context', { type: 'geojson', data: empty() });
      map.addLayer(
        {
          id: 'academic-context-fill',
          type: 'fill',
          source: 'academic-context',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: { 'fill-color': '#888b86', 'fill-opacity': 1 },
        },
        'area-outline',
      );
      map.addLayer(
        {
          id: 'academic-context-lines',
          type: 'line',
          source: 'academic-context',
          filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': '#888b86', 'line-opacity': 1, 'line-width': 1 },
        },
        'area-outline',
      );
      map.addSource('height-audit', { type: 'geojson', data: empty() });
      if (!map.hasImage('height-missing-hatch')) {
        const image = new Uint8Array(12 * 12 * 4);
        for (let y = 0; y < 12; y++)
          for (let x = 0; x < 12; x++) {
            const i = (y * 12 + x) * 4;
            image[i] = 125;
            image[i + 1] = 130;
            image[i + 2] = 125;
            image[i + 3] = (x + y) % 8 < 2 ? 255 : 0;
          }
        map.addImage('height-missing-hatch', { width: 12, height: 12, data: image });
      }
      map.addLayer(
        {
          id: 'height-audit-hatch',
          type: 'fill',
          source: 'height-audit',
          filter: ['==', ['get', 'evidence'], 'missing'],
          paint: { 'fill-pattern': 'height-missing-hatch', 'fill-opacity': 1 },
        },
        'area-outline',
      );
      map.addLayer(
        {
          id: 'height-audit-estimated',
          type: 'line',
          source: 'height-audit',
          filter: ['==', ['get', 'evidence'], 'estimated'],
          paint: { 'line-color': '#bd821c', 'line-dasharray': [3, 2], 'line-width': 1.5 },
        },
        'area-outline',
      );
      map.addSource('mylar-footprints', { type: 'geojson', data: empty() });
      map.addLayer(
        {
          id: 'mylar-footprints',
          type: 'fill',
          source: 'mylar-footprints',
          paint: { 'fill-color': '#a8a49a', 'fill-opacity': 1 },
        },
        'area-outline',
      );
      map.addSource('mylar-pedestrians', { type: 'geojson', data: empty() });
      map.addLayer(
        {
          id: 'mylar-pedestrians',
          type: 'line',
          source: 'mylar-pedestrians',
          paint: { 'line-color': '#797f77', 'line-opacity': 1, 'line-width': 1.2 },
        },
        'area-outline',
      );
    }
    if (
      state.raw !== raw ||
      state.boundary !== boundary ||
      preparedContext !== state.scenePreparation?.index?.displayContext
    ) {
      raw = state.raw;
      boundary = state.boundary;
      preparedContext = state.scenePreparation?.index?.displayContext;
      context = state.loaded && boundary ? preparedContext || [] : [];
      map.getSource('academic-context').setData({ type: 'FeatureCollection', features: context });
    }
    if (auditSource !== state.data) {
      auditSource = state.data;
      const buildings = (state.data?.features || [])
        .filter((f) => f.properties?.kind === 'building')
        .map((f) => ({
          ...f,
          properties: { ...f.properties, evidence: heightEvidence(f.properties).state },
        }));
      map.getSource('height-audit').setData({ type: 'FeatureCollection', features: buildings });
      map.getSource('mylar-footprints').setData({ type: 'FeatureCollection', features: buildings });
      map.getSource('mylar-pedestrians').setData({
        type: 'FeatureCollection',
        features: (state.data?.features || []).filter(
          (f) =>
            f.properties?.kind === 'road' &&
            f.geometry.type === 'LineString' &&
            f.properties.foot !== 'no' &&
            !['motorway', 'motorway_link'].includes(f.properties.highway),
        ),
      });
    }
    for (const id of [
      'academic-context-fill',
      'academic-context-lines',
      'height-audit-hatch',
      'height-audit-estimated',
    ])
      map.setLayoutProperty(id, 'visibility', 'none');
    map.setLayoutProperty('mylar-footprints', 'visibility', 'none');
    map.setLayoutProperty(
      'mylar-pedestrians',
      'visibility',
      state.loaded && state.researchSection === 'environment' ? 'visible' : 'none',
    );
    if (state.loaded) map.setPaintProperty('area-outline', 'line-dasharray', [5, 3]);
  };
}
