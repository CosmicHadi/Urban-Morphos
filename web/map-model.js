import { solarTimestamp } from './solar-time.js';
import { MAX_SITE_EXTENT, siteExtent } from './site-policy.js';
import { project, unproject, distance } from './geometry.js';
import { circle, validRing, boundaryArea } from './boundary.js';
import { sun } from './solar.js';
export function drawBoundary(mode, start, end, vertices = []) {
  if (mode === 'circle') {
    const radius = distance(start, end);
    if (radius < 5) throw Error('Draw a larger circle.');
    return {
      ring: circle(start, Math.min(radius, MAX_SITE_EXTENT / 2)),
      center: start,
      radius: Math.min(radius, MAX_SITE_EXTENT / 2),
    };
  }
  if (mode === 'rectangle') {
    const [x0, y0] = start,
      q = project(end, start),
      [x1, y1] = unproject(
        q.map((v) => Math.max(-MAX_SITE_EXTENT, Math.min(MAX_SITE_EXTENT, v))),
        start,
      );
    if (distance(start, end) < 5) throw Error('Draw a larger rectangle.');
    const ring = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ];
    if (siteExtent(ring) > MAX_SITE_EXTENT + 1)
      throw Error('Maximum site extent is 4 km. Draw a smaller rectangle.');
    return { ring, center: [(x0 + x1) / 2, (y0 + y1) / 2] };
  }
  const ring = [...vertices, vertices[0]];
  if (!validRing(ring)) throw Error('Choose at least three vertices without crossing edges.');
  if (siteExtent(ring) > MAX_SITE_EXTENT + 1)
    throw Error('Maximum site extent is 4 km. Draw a smaller boundary.');
  return {
    ring,
    center: [
      vertices.reduce((n, p) => n + p[0], 0) / vertices.length,
      vertices.reduce((n, p) => n + p[1], 0) / vertices.length,
    ],
  };
}
export function solarAt(date, solarHour, study) {
  const timestamp = solarTimestamp(date, Number(solarHour), study),
    instant = new Date(timestamp),
    utcDate = instant.toISOString().slice(0, 10),
    utcHour = (timestamp - Date.parse(utcDate + 'T00:00:00Z')) / 3600000;
  return {
    ...sun(utcDate, utcHour, { ...study, tz: 0 }),
    solarHour: Number(solarHour),
    timestamp,
    timeBasis: 'LAST',
    method:
      'NOAA approximation evaluated at local apparent solar time; local civil time is secondary',
  };
}
// Dubai reference studies report on the civil clock (UTC+4). Keep this
// separate from solarAt so older LAST-based analyses retain their meaning.
export function solarAtDubaiTime(date, clockHour, study) {
  const timestamp = Date.parse(date + 'T00:00:00Z') + (Number(clockHour) - 4) * 3600000;
  const instant = new Date(timestamp);
  const utcDate = instant.toISOString().slice(0, 10);
  const utcHour = (timestamp - Date.parse(utcDate + 'T00:00:00Z')) / 3600000;
  return {
    ...sun(utcDate, utcHour, { ...study, tz: 0 }),
    clockHour: Number(clockHour), timestamp, timeBasis: 'Asia/Dubai',
    method: 'NOAA approximate solar position evaluated at Dubai civil time (UTC+4)',
  };
}
export function featureMetric(f, key) {
  const p = f.properties;
  return key === 'height'
    ? p.heightProxy
      ? null
      : p.displayHeight
    : key === 'area'
      ? p.metrics?.area?.value
      : key === 'floors'
        ? Number(p['building:levels']) || null
        : null;
}
export function validateProject(value) {
  if (value?.application !== 'UrbanMorphos' || value.version !== 2)
    throw Error('This file is not a compatible Urban Morphos project.');
  if (
    !Array.isArray(value.boundary) ||
    !value.boundary.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 180 &&
        Math.abs(p[1]) <= 85,
    ) ||
    !validRing(value.boundary)
  )
    throw Error('The project boundary is invalid.');
  if (!value.data || value.data.type !== 'FeatureCollection' || !Array.isArray(value.data.features))
    throw Error('The project does not contain a feature collection.');
  if (value.data.features.length > 100000) throw Error('The project is too large.');
  return value;
}
export function sceneBounds(ring) {
  return [
    [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1]))],
    [Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))],
  ];
}
export function siteLabel(ring, origin, imperial = false) {
  const area = boundaryArea(ring, origin);
  return imperial
    ? (area * 10.7639104).toLocaleString('en', { maximumFractionDigits: 0 }) + ' ft²'
    : area.toLocaleString('en', { maximumFractionDigits: 0 }) + ' m²';
}
