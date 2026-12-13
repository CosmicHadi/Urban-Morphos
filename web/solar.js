import { project, inside, unproject } from './geometry.js';
const rad = Math.PI / 180;
export function sun(date, hour, study) {
  const d = new Date(date + 'T00:00:00Z'),
    day = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000),
    g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
  const eq =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const dec =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const ha = ((hour * 60 + eq + 4 * study.center[0] - 60 * study.tz) / 4 - 180) * rad,
    lat = study.center[1] * rad;
  const alt = Math.asin(
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha),
  );
  const az =
    (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) +
      Math.PI +
      2 * Math.PI) %
    (2 * Math.PI);
  return {
    altitude: alt / rad,
    azimuth: az / rad,
    vector: [Math.sin(az), Math.cos(az)],
    method: 'NOAA approximate solar position; local civil hour with per-area UTC offset',
  };
}
export function occluders(features, infer = true) {
  return features
    .filter((f) => f.properties.kind === 'building' && f.properties.ring)
    .map((f) => {
      const p = f.properties,
        h = p.metrics.height.value;
      let n = Number(p['building:levels']);
      return {
        id: f.id,
        ring: p.ring,
        holes: p.holes || [],
        bounds: [
          Math.min(...p.ring.map((v) => v[0])),
          Math.min(...p.ring.map((v) => v[1])),
          Math.max(...p.ring.map((v) => v[0])),
          Math.max(...p.ring.map((v) => v[1])),
        ],
        height: p.heightProxy ? 0 : (h ?? (infer && Number.isFinite(n) && n > 0 ? n * 3 : 0)),
        inferred: h === null && infer && n > 0,
      };
    });
}
export function shadeAt(p, s, buildings) {
  if (s.altitude <= 0) return false;
  let tan = Math.tan(s.altitude * rad);
  for (const b of buildings) {
    if (!b.height) continue;
    const reach = b.height / tan;
    if (b.bounds) {
      let [x0, y0, x1, y1] = b.bounds,
        dx = -s.vector[0] * reach,
        dy = -s.vector[1] * reach;
      if (
        p[0] < x0 + Math.min(0, dx) ||
        p[0] > x1 + Math.max(0, dx) ||
        p[1] < y0 + Math.min(0, dy) ||
        p[1] > y1 + Math.max(0, dy)
      )
        continue;
    }
    const q = [p[0] + s.vector[0] * reach, p[1] + s.vector[1] * reach];
    if (inside(p, b.ring) && !(b.holes || []).some((h) => inside(p, h))) return true;
    for (let ring of [b.ring, ...(b.holes || [])])
      for (let i = 1; i < ring.length; i++) {
        let a = ring[i - 1],
          z = ring[i],
          dx = q[0] - p[0],
          dy = q[1] - p[1],
          ex = z[0] - a[0],
          ey = z[1] - a[1],
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) continue;
        let t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / det,
          u = ((a[0] - p[0]) * dy - (a[1] - p[1]) * dx) / det;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
      }
  }
  return false;
}
export function exposure(a, b, s, buildings, origin) {
  let p = project(a, origin),
    q = project(b, origin);
  if (s.altitude <= 0) return { shade: 0, exposure: 0 };
  const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 15));
  let count = 0;
  for (let i = 0; i < n; i++) {
    let t = (i + 0.5) / n;
    count += shadeAt([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], s, buildings) ? 1 : 0;
  }
  return { shade: count / n, exposure: 1 - count / n };
}
export function shadows(buildings, s, origin) {
  if (s.altitude <= 1) return { type: 'FeatureCollection', features: [] };
  let features = [];
  for (let b of buildings) {
    if (!b.height) continue;
    let reach = b.height / Math.tan(s.altitude * rad),
      dx = -s.vector[0] * reach,
      dy = -s.vector[1] * reach;
    for (let i = 1; i < b.ring.length; i++) {
      let a = b.ring[i - 1],
        c = b.ring[i];
      let ring = [a, c, [c[0] + dx, c[1] + dy], [a[0] + dx, a[1] + dy], a].map((p) =>
        unproject(p, origin),
      );
      features.push({
        type: 'Feature',
        properties: { status: b.inferred ? 'Inferred' : 'Detected' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
