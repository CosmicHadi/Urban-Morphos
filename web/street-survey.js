import { project, unproject } from './geometry.js';
import { contains } from './boundary.js';
import { walkable } from './network.js';
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// Join only coincident endpoints carrying the same street name/ref (or way ID).
// Branches remain separate paths; no straight chord is invented between ways.
export function streetSurveyRoutes(features, origin, boundary, spacing = 30, count = 3) {
  const groups = new Map();
  for (const f of features) {
    const p = f.properties || {};
    if (
      f.geometry?.type !== 'LineString' ||
      !p.highway ||
      !walkable(p) ||
      ['trunk', 'trunk_link', 'motorway', 'motorway_link'].includes(p.highway)
    )
      continue;
    const points = f.geometry.coordinates.map((p) => project(p, origin));
    if (points.length < 2) continue;
    const id = String(p.parentId ?? f.id),
      key = p.name || p['name:en'] || p.ref || id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      points,
      ids: [id],
      properties: p,
      name: p['name:en'] || p.name || p.ref || 'Mapped ' + p.highway + ' [' + id + ']',
    });
  }
  const paths = [];
  for (const [key, parts] of groups) {
    while (parts.length) {
      let path = parts.shift(),
        joined = true;
      while (joined) {
        joined = false;
        for (let i = 0; i < parts.length; i++) {
          const b = parts[i],
            a = path.points;
          let next = null;
          if (distance(a.at(-1), b.points[0]) < 0.25) next = [...a, ...b.points.slice(1)];
          else if (distance(a.at(-1), b.points.at(-1)) < 0.25)
            next = [...a, ...b.points.slice(0, -1).reverse()];
          else if (distance(a[0], b.points.at(-1)) < 0.25) next = [...b.points, ...a.slice(1)];
          else if (distance(a[0], b.points[0]) < 0.25)
            next = [...b.points.slice().reverse(), ...a.slice(1)];
          if (next) {
            path = { ...path, points: next, ids: [...new Set([...path.ids, ...b.ids])] };
            parts.splice(i, 1);
            joined = true;
            break;
          }
        }
      }
      const lengths = [0];
      for (let i = 1; i < path.points.length; i++)
        lengths.push(lengths.at(-1) + distance(path.points[i - 1], path.points[i]));
      const length = lengths.at(-1);
      if (length >= spacing * (Math.max(1, Math.min(3, count)) - 1) + 2)
        paths.push({
          ...path,
          id:
            'survey:' +
            key +
            ':' +
            path.ids.join(',') +
            ':' +
            path.points[0].map(Math.round).join('_'),
          length,
          lengths,
        });
    }
  }
  return paths.sort((a, b) => b.length - a.length || a.id.localeCompare(b.id));
}
export function stationOnStreet(route, chainage, origin) {
  const at = Math.max(0, Math.min(route.length, chainage));
  let i = 1;
  while (i < route.lengths.length - 1 && route.lengths[i] < at) i++;
  const a = route.points[i - 1],
    b = route.points[i],
    length = route.lengths[i] - route.lengths[i - 1],
    t = length ? (at - route.lengths[i - 1]) / length : 0,
    tangent = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
    point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { point, center: unproject(point, origin), tangent, chainage: at };
}
export function nearestStreetStation(route, point) {
  let best = null;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1],
      b = route.points[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = route.lengths[i] - route.lengths[i - 1],
      t = Math.max(
        0,
        Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (length * length)),
      ),
      distance = Math.hypot(a[0] + t * dx - point[0], a[1] + t * dy - point[1]);
    if (!best || distance < best.distance)
      best = { distance, chainage: route.lengths[i - 1] + t * length };
  }
  return best;
}
export function surveyStationTriplets(route, spacing, origin, boundary) {
  const starts = [(route.length - spacing * 2) / 2];
  for (let t = 1; t + spacing * 2 < route.length; t += Math.max(15, spacing)) starts.push(t);
  return starts
    .slice(0, 32)
    .map((start) => [0, 1, 2].map((i) => stationOnStreet(route, start + i * spacing, origin)))
    .filter((points) => points.every((p) => contains(p.center, boundary)));
}
