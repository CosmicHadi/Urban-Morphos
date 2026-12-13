import { buildingUse } from './classification.js';
import { numericAttribute, matchesLayer } from './map-layers.js';
import { transportType } from './site-insights.js';
const keys = {
  Floors: 'floors',
  'Building height': 'height',
  BCR: 'bcr',
  FAR: 'far',
  'Year built': 'year',
  'Footprint area': 'area',
};
export function statisticMapFeatures(state, section, label = null) {
  const rows = section.rows.filter((r) => label === null || r.label === label),
    leaves = state.groups.flatMap((g) => g.leaves),
    group = { Facilities: 'facilities', Green: 'green', Water: 'water' }[section.name];
  const output = state.data.features.flatMap((f) => {
    const p = f.properties || {};
    let row;
    if (section.name === 'Building use' && p.kind === 'building')
      row = rows.find((r) => r.label === buildingUse(p));
    else if (
      ['Building footprints', 'Building coverage'].includes(section.name) &&
      p.kind === 'building'
    )
      row = rows.find((r) => ['Building footprints', 'Building footprint'].includes(r.label));
    else if (section.name === 'Transport') {
      const id = transportType(p),
        names = {
          cycleway: 'Cycleways',
          motorway: 'Motorways / links',
          road: 'Roads',
          footpath: 'Footpaths / steps',
          railway: 'Railways',
        };
      row = rows.find((r) => r.label === names[id]);
    } else if (keys[section.name] && p.kind === 'building') {
      const v = numericAttribute(p, keys[section.name]);
      if (Number.isFinite(v))
        row = rows.find((r) => v >= r.min && (r.last ? v <= r.max : v < r.max));
    } else if (group)
      row = rows.find((r) =>
        leaves.some((l) => l.group === group && l.name === r.label && matchesLayer(l, f)),
      );
    return row
      ? [
          {
            ...f,
            properties: {
              ...p,
              statColor: row.color,
              statHeight: p.kind === 'building' ? visualHeight(p) : 0,
              statLabel: row.label,
            },
          },
        ]
      : [];
  });
  const other =
    ['Building footprints', 'Building coverage'].includes(section.name) &&
    rows.find((r) => r.label === 'Other site surface');
  if (other && state.boundary && globalThis.polygonClipping) {
    const footprints = state.data.features
      .filter(
        (f) =>
          f.properties?.kind === 'building' &&
          ['Polygon', 'MultiPolygon'].includes(f.geometry?.type),
      )
      .flatMap((f) =>
        f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates,
      );
    // Near-coincident footprint edges in some OSM extracts (e.g. Doha West Bay) make the boolean
    // library throw "Unable to complete output ring". Retry on ~1 cm rounded coordinates; if it
    // still fails, omit only this display layer rather than failing the whole site load.
    const round = (rings) => rings.map((r) => r.map(([x, y]) => [Math.round(x * 1e7) / 1e7, Math.round(y * 1e7) / 1e7]));
    let shape = [];
    try {
      shape = globalThis.polygonClipping.difference([state.boundary], ...footprints);
    } catch {
      try {
        shape = globalThis.polygonClipping.difference([round(state.boundary ? [state.boundary] : [])[0]], ...footprints.map(round));
      } catch {
        shape = [];
      }
    }
    if (shape.length)
      output.unshift({
        type: 'Feature',
        id: 'other-site-surface',
        properties: { statColor: other.color, statHeight: 0, statLabel: other.label },
        geometry: { type: 'MultiPolygon', coordinates: shape },
      });
  }
  return output;
}
import { visualHeight } from './heights.js';
