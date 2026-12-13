// Representative source colours from OpenFreeMap Positron, retrieved 2026-11-17.
// Live vector layers keep the provider's original per-layer paint expressions.
// https://tiles.openfreemap.org/styles/positron
export const basemapColours = Object.freeze({
  ground: '#f0f3f5',
  residential: '#e7ebef',
  water: '#7faeb7',
  water3d: '#7faeb7',
  park: '#b5caa8',
  wood: '#91ad8a',
  golf: '#bfd0b4',
  building: '#e2e7ec',
  building3d: '#b6c3d0',
  buildingEdge: '#c1cad3',
  road: '#dce2e8',
  roadEdge: '#aeb9c4',
  highway: '#f8fafc',
  outside: '#ffffff',
});
const darkColours = Object.freeze({
  ground: '#282d32',
  residential: '#2d3339',
  water: '#244a52',
  water3d: '#244a52',
  park: '#415c48',
  wood: '#354d3e',
  golf: '#46604c',
  building: '#697b8c',
  building3d: '#8da6bc',
  buildingEdge: '#4b5966',
  road: '#414c57',
  roadEdge: '#667482',
  highway: '#7d8a97',
  outside: '#15181c',
});
export const getBasemapColours = (mode) => (mode === 'dark' ? darkColours : basemapColours);
const opaqueColour = (value) =>
  Array.isArray(value)
    ? value.map(opaqueColour)
    : typeof value === 'string'
      ? value.replace(
          /^(rgba|hsla)\((.*),\s*[.\d]+\)$/i,
          (_, name, channels) => name.slice(0, -1) + '(' + channels + ')',
        )
      : value;
export function basemapPaint(layer, mode) {
  const paint = structuredClone(layer.paint || {});
  for (const property of Object.keys(paint)) {
    if (property.endsWith('-opacity') && paint[property] !== 0) paint[property] = 1;
    if (property.endsWith('-color')) paint[property] = opaqueColour(paint[property]);
  }
  if (mode) {
    const c = getBasemapColours(mode),
      kind = layer['source-layer'] || '',
      id = layer.id || '';
    if (layer.type === 'fill') {
      paint['fill-color'] = /water/.test(kind)
        ? c.water
        : /building/.test(kind)
          ? c.building
          : /park/.test(kind) || /wood|grass|forest/.test(id)
            ? c.park
            : /residential/.test(id)
              ? c.residential
              : c.ground;
    } else if (layer.type === 'line') {
      paint['line-color'] = /water/.test(kind)
        ? c.water
        : /casing/.test(id)
          ? c.roadEdge
          : /motorway|trunk|primary|major/.test(id)
            ? c.highway
            : c.road;
    } else if (layer.type === 'fill-extrusion') paint['fill-extrusion-color'] = c.building3d;
  }
  return paint;
}

export function basemapFeatureColour(p = {}, mode) {
  const colours = getBasemapColours(mode);
  if (p.kind === 'water' || p.natural === 'water' || p.water || p.waterway) return colours.water;
  if (p.kind === 'building' || p.building) return colours.building;
  if (p.kind === 'road' || p.highway)
    return /motorway|trunk|primary|secondary|tertiary/.test(p.highway || '')
      ? colours.highway
      : colours.road;
  const type = [p.leisure, p.landuse, p.natural].filter(Boolean).join(' ');
  return /golf/.test(type)
    ? colours.golf
    : /forest|wood/.test(type)
      ? colours.wood
      : /park|grass|garden|recreation|meadow/.test(type) || p.kind === 'green'
        ? colours.park
        : /residential/.test(type)
          ? colours.residential
          : colours.ground;
}

export function referenceRoadPaint(casing = false, mode) {
  const colours = getBasemapColours(mode);
  return {
    'line-color': casing
      ? colours.roadEdge
      : [
          'case',
          [
            'in',
            ['get', 'highway'],
            [
              'literal',
              [
                'motorway',
                'motorway_link',
                'trunk',
                'trunk_link',
                'primary',
                'secondary',
                'tertiary',
              ],
            ],
          ],
          colours.highway,
          colours.road,
        ],
    'line-width': [
      'interpolate',
      ['linear'],
      ['zoom'],
      11,
      casing ? 1.8 : 0.8,
      16,
      casing ? 4.6 : 2.8,
    ],
    'line-opacity': 1,
  };
}
