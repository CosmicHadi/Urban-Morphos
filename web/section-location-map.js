import { referenceRoadPaint, basemapColours } from './basemap-palette.js';
import { basemapURL } from './basemap-url.js';
// Share the main map's label-free reference palette and geometry fallback.
// The vector section-plan remains available as the offline/export fallback.
export function sectionLocationMap({
  host,
  map,
  state,
  sections = [],
  selected = 0,
  onSection,
  onStreet,
}) {
  const style = map.getStyle?.();
  if (!host || !globalThis.maplibregl?.Map || !style) return null;
  const layers = (style.layers || [])
    .filter((l) =>
      state.basemap === 'OpenFreeMap'
        ? l.id.startsWith('free-')
        : l.id.startsWith('basemap-reference-'),
    )
    .map((l) => ({
      ...structuredClone(l),
      layout: {
        ...l.layout,
        visibility: 'visible',
      },
    }));
  const sources = Object.fromEntries(
    Object.entries(style.sources || {}).filter(([id]) => layers.some((l) => l.source === id)),
  );
  if (!layers.length || !Object.keys(sources).length) return null;
  const node = document.createElement('div');
  node.className = 'street-location-live';
  node.setAttribute('aria-label', 'Original basemap with street section locations');
  host.append(node);
  const mini = new maplibregl.Map({
    container: node,
    style: {
      version: 8,
      sources,
      layers: [
        {
          id: 'location-background',
          type: 'background',
          paint: { 'background-color': basemapColours.ground },
        },
        ...layers,
      ],
    },
    attributionControl: true,
    interactive: false,
    transformRequest: (url) => ({ url: basemapURL(url, location.href) }),
  });
  const fc = (features) => ({ type: 'FeatureCollection', features });
  mini.on('load', () => {
    const boundary = state.boundary;
    if (!boundary?.length) return;
    mini.addSource('location-boundary', {
      type: 'geojson',
      data: fc([
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [boundary] }, properties: {} },
      ]),
    });
    mini.addLayer({
      id: 'location-boundary',
      type: 'line',
      source: 'location-boundary',
      paint: { 'line-color': '#ff5a5a', 'line-width': 1.4 },
    });
    const cuts = sections.map((s, i) => ({
      type: 'Feature',
      properties: { index: i, selected: i === selected },
      geometry: { type: 'LineString', coordinates: [s.start, s.end] },
    }));
    mini.addSource('location-cuts', { type: 'geojson', data: fc(cuts) });
    mini.addLayer({
      id: 'location-cuts',
      type: 'line',
      source: 'location-cuts',
      paint: { 'line-color': ['case', ['get', 'selected'], '#ff5a5a', '#246c61'], 'line-width': 4 },
    });
    const roadFeatures = (state.data?.features || [])
      .filter((f) => f.properties.kind === 'road' && f.geometry.type === 'LineString')
      .map((f) => ({ ...f, properties: { id: f.id, highway: f.properties.highway || '' } }));
    mini.addSource('location-roads', { type: 'geojson', data: fc(roadFeatures) });
    for (const casing of state.basemap === 'OpenFreeMap' ? [] : [true, false])
      mini.addLayer({
        id: casing ? 'location-roads-casing' : 'location-roads-core',
        type: 'line',
        source: 'location-roads',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: referenceRoadPaint(casing),
      });
    mini.addLayer({
      id: 'location-roads-hit',
      type: 'line',
      source: 'location-roads',
      paint: { 'line-color': '#ffffff', 'line-width': 12, 'line-opacity': 0 },
    });
    if (sections[0]?.surveyPath) {
      mini.addSource('location-selected-street', {
        type: 'geojson',
        data: fc([
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: sections[0].surveyPath },
          },
        ]),
      });
      mini.addLayer({
        id: 'location-selected-street',
        type: 'line',
        source: 'location-selected-street',
        paint: { 'line-color': '#246c61', 'line-width': 3 },
      });
    }
    const xs = boundary.map((p) => p[0]),
      ys = boundary.map((p) => p[1]);
    mini.fitBounds(
      [
        [Math.min(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)],
      ],
      { padding: 18, duration: 0 },
    );
    for (const [i, s] of sections.entries()) {
      const label = document.createElement('button');
      label.className = 'street-location-marker';
      label.textContent = ['A–B', 'C–D', 'E–F'][i] || String(i + 1);
      label.setAttribute('aria-label', 'Select section ' + label.textContent);
      label.setAttribute('aria-pressed', String(i === selected));
      label.onclick = (e) => {
        e.stopPropagation();
        onSection(i);
      };
      new maplibregl.Marker({
        element: label,
        offset: [
          [-28, -12],
          [0, 18],
          [28, -12],
        ][i] || [0, 0],
      })
        .setLngLat(s.center)
        .addTo(mini);
    }
    host.classList.add('has-live-basemap');
  });
  node.onclick = (e) => {
    const r = node.getBoundingClientRect(),
      point = [e.clientX - r.left, e.clientY - r.top];
    if (e.target.closest('button,a') || !mini.getLayer('location-cuts')) return;
    const features = mini.queryRenderedFeatures(point, {
      layers: ['location-cuts', 'location-roads-hit'],
    });
    const cut = features.find((f) => Number.isInteger(f.properties.index));
    if (cut) onSection(cut.properties.index);
    else if (features[0]?.properties.id) onStreet(features[0].properties.id);
  };
  return () => mini.remove();
}
