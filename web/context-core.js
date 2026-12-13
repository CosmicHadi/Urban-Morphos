import { project, unproject, area, distance, median, parseMetres } from './geometry.js';
import { contains, boundaryArea } from './boundary.js';
export { project, unproject, area, distance, median, parseMetres, contains, boundaryArea };
export const finite = Number.isFinite;
export const mean = (values) => {
  const v = values.filter(finite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const featuresOf = (c) => c.features || c.data?.features || [];
export const buildingsOf = (c) =>
  featuresOf(c).filter((f) => f.properties?.kind === 'building' && f.geometry.type === 'Polygon');
export const roadsOf = (c) =>
  featuresOf(c).filter((f) => f.properties?.kind === 'road' && f.geometry.type === 'LineString');
export function observed(p, ...names) {
  for (const name of names) {
    const raw = p?.[name];
    if (raw !== null && raw !== undefined && raw !== '' && finite(Number(raw))) return Number(raw);
  }
  return null;
}
export const heightOf = (f) =>
  f.properties.heightProxy
    ? null
    : (observed(f.properties, 'displayHeight', 'height_m') ??
      parseMetres(f.properties.height) ??
      (observed(f.properties, 'building:levels') > 0
        ? Number(f.properties['building:levels']) * 4
        : null));
export function pointOf(f) {
  const g = f.geometry;
  if (g.type === 'Point') return g.coordinates;
  if (g.type === 'LineString') return g.coordinates[Math.floor((g.coordinates.length - 1) / 2)];
  const ring = g.type === 'MultiPolygon' ? g.coordinates[0][0] : g.coordinates[0],
    c = [mean(ring.slice(0, -1).map((p) => p[0])), mean(ring.slice(0, -1).map((p) => p[1]))];
  return contains(c, ring) ? c : ring[0];
}
export function featureArea(f, c) {
  if (f.geometry.type === 'Polygon') {
    const rings = f.geometry.coordinates.map((r) => r.map((p) => project(p, c.study.center)));
    return Math.max(0, area(rings[0]) - rings.slice(1).reduce((s, r) => s + area(r), 0));
  }
  if (f.geometry.type === 'MultiPolygon')
    return f.geometry.coordinates.reduce(
      (s, coordinates) => s + featureArea({ ...f, geometry: { type: 'Polygon', coordinates } }, c),
      0,
    );
  return 0;
}
export function featureLength(f) {
  const coords = f.geometry.coordinates;
  return f.geometry.type === 'LineString'
    ? coords.slice(1).reduce((s, p, i) => s + distance(coords[i], p), 0)
    : 0;
}
export const valueFeature = (f, value, extra = {}) => ({
  ...f,
  properties: { ...f.properties, value, ...extra },
});
export function pointFeature(point, value, label, extra = {}) {
  return {
    type: 'Feature',
    properties: { value, label, ...extra },
    geometry: { type: 'Point', coordinates: point },
  };
}
export function baseResult(id, title, props = {}) {
  return {
    id,
    title,
    status: 'measured',
    unit: '',
    features: [],
    stats: [],
    rows: [],
    method: 'Mapped observations inside the selected boundary.',
    limitations: [],
    ...props,
  };
}
export function activityCategory(p) {
  if (/restaurant|cafe|fast_food|bar|pub|food_court/.test(p.amenity || '')) return 'Food and drink';
  if (/supermarket|convenience|greengrocer|bakery/.test(p.shop || '')) return 'Groceries';
  if (p.shop) return 'Shops';
  if (/hospital|clinic|doctors|dentist|pharmacy/.test(p.amenity || '') || p.healthcare)
    return 'Health';
  if (/school|university|college|kindergarten|library/.test(p.amenity || '')) return 'Education';
  if (/cinema|theatre|arts_centre|museum/.test(p.amenity || p.tourism || '')) return 'Culture';
  if (/sports|fitness|pitch|stadium|park|playground/.test(p.leisure || ''))
    return 'Sport and leisure';
  if (
    p.public_transport ||
    p.highway === 'bus_stop' ||
    /station|halt|tram_stop/.test(p.railway || '')
  )
    return 'Transport';
  if (p.office) return 'Offices';
  if (/hotel|hostel|guest_house/.test(p.tourism || '')) return 'Hotels';
  if (p.amenity === 'place_of_worship') return 'Religion';
  if (/townhall|community_centre|police|fire_station/.test(p.amenity || '')) return 'Civic';
  if (p.amenity || p.craft) return 'Services';
  return null;
}
export function activityFeatures(c, category = 'all') {
  return featuresOf(c).filter((f) => {
    const cat = activityCategory(f.properties);
    return cat && (category === 'all' || cat.toLowerCase() === category.toLowerCase());
  });
}
export function contextGrid(c, targetStep = 0, maxCells = 225) {
  const ring = c.boundary.map((p) => project(p, c.study.center)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    step = Math.max(
      Number(targetStep) || 0,
      Math.sqrt(((bounds[2] - bounds[0]) * (bounds[3] - bounds[1])) / maxCells),
      5,
    ),
    cells = [];
  for (let x = bounds[0]; x < bounds[2]; x += step)
    for (let y = bounds[1]; y < bounds[3]; y += step) {
      const local = [Math.min(x + step / 2, bounds[2]), Math.min(y + step / 2, bounds[3])];
      if (!contains(local, ring)) continue;
      const square = [
          [x, y],
          [Math.min(x + step, bounds[2]), y],
          [Math.min(x + step, bounds[2]), Math.min(y + step, bounds[3])],
          [x, Math.min(y + step, bounds[3])],
          [x, y],
        ],
        clip = globalThis.polygonClipping.intersection([square], [ring]);
      if (!clip.length) continue;
      const polygons = clip.map((poly) =>
        poly.map((r) => r.map((p) => unproject(p, c.study.center))),
      );
      cells.push({
        local,
        point: unproject(local, c.study.center),
        size: step,
        geometry:
          polygons.length === 1
            ? { type: 'Polygon', coordinates: polygons[0] }
            : { type: 'MultiPolygon', coordinates: polygons },
      });
    }
  return cells;
}
export const gridFeature = (cell, value, extra = {}) => ({
  type: 'Feature',
  geometry: cell.geometry,
  properties: { kind: 'context-cell', value, size: cell.size, ...extra },
});
export function nearestDistance(point, features) {
  return features.length ? Math.min(...features.map((f) => distance(point, pointOf(f)))) : null;
}
