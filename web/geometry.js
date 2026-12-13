export const R = 6371000;
export function project(p, origin) {
  return [
    (((p[0] - origin[0]) * Math.PI) / 180) * R * Math.cos((origin[1] * Math.PI) / 180),
    (((p[1] - origin[1]) * Math.PI) / 180) * R,
  ];
}
export function unproject(p, o) {
  return [
    o[0] + ((p[0] / (R * Math.cos((o[1] * Math.PI) / 180))) * 180) / Math.PI,
    o[1] + ((p[1] / R) * 180) / Math.PI,
  ];
}
export function distance(a, b) {
  const x = project(b, a);
  return Math.hypot(...x);
}
export function area(ring) {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++)
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(s / 2);
}
export function inside(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    let a = ring[i],
      b = ring[j];
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      c = !c;
  }
  return c;
}
export function orientation(a, b) {
  const q = project(b, a);
  return ((Math.atan2(q[0], q[1]) * 180) / Math.PI + 180) % 180;
}
export const median = (a) => {
  let b = a.filter(Number.isFinite).sort((x, y) => x - y);
  return b.length
    ? (b[Math.floor((b.length - 1) / 2)] + b[Math.ceil((b.length - 1) / 2)]) / 2
    : null;
};
export function metric(value, unit, status, method) {
  return { value, unit, status: value === null ? 'No Data' : status, method };
}
export function measure(f, origin) {
  const p = f.properties,
    c = f.geometry.coordinates;
  p.metrics = {};
  if (f.geometry.type === 'Polygon') {
    let rings = c.map((r) => r.map((x) => project(x, origin))),
      r = rings[0];
    p.ring = r;
    p.holes = rings.slice(1);
    p.metrics.area = metric(
      Math.max(0, area(r) - rings.slice(1).reduce((s, h) => s + area(h), 0)),
      'm²',
      'Detected',
      'Shoelace area minus holes in local metre projection; source geometry not independently audited',
    );
    let longest = 0,
      angle = 0;
    for (let i = 1; i < c[0].length; i++) {
      let d = distance(c[0][i - 1], c[0][i]);
      if (d > longest) {
        longest = d;
        angle = orientation(c[0][i - 1], c[0][i]);
      }
    }
    p.metrics.orientation = metric(angle, '°', 'Detected', 'Longest footprint edge axial bearing');
  }
  if (f.geometry.type === 'LineString') {
    let length = 0;
    for (let i = 1; i < c.length; i++) length += distance(c[i - 1], c[i]);
    p.metrics.length = metric(length, 'm', 'Detected', 'Sum of locally projected segment lengths');
    p.metrics.orientation = metric(
      orientation(c[0], c[c.length - 1]),
      '°',
      'Detected',
      'Endpoint axial bearing',
    );
    p.metrics.width = metric(
      parseMetres(p.width),
      'm',
      'Detected',
      'OSM width tag; no road-class fallback',
    );
  }
  p.metrics.height = metric(
    parseMetres(p.height),
    'm',
    'Detected',
    'OSM height tag; not independently surveyed',
  );
  return f;
}
export function parseMetres(s) {
  if (s === undefined || s === null) return null;
  let t = String(s).trim().toLowerCase().replace(/,/g, '');
  if (!/^\d+(\.\d+)?\s*(m|meters|metres|ft|feet|')?$/.test(t)) return null;
  let n = parseFloat(t);
  if (/ft|feet|'/.test(t)) n *= 0.3048;
  return n > 0 && n <= 2000 ? n : null;
}
