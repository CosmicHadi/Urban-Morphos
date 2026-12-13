import { project, unproject } from './geometry.js';
export function siteCentroid(boundary, origin) {
  if (!boundary?.length) return origin;
  const ring = boundary.map((p) => project(p, origin));
  let a = 0,
    x = 0,
    y = 0;
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i - 1],
      q = ring[i],
      cross = p[0] * q[1] - q[0] * p[1];
    a += cross;
    x += (p[0] + q[0]) * cross;
    y += (p[1] + q[1]) * cross;
  }
  return Math.abs(a) > 1e-9 ? unproject([x / (3 * a), y / (3 * a)], origin) : origin;
}
export function exportApparatus(scene) {
  const p = scene.protocol || {},
    a = p.heightAudit || {},
    pct = (k) => (Number.isFinite(a.percent?.[k]) ? a.percent[k].toFixed(1) + '%' : 'not supplied');
  return {
    caseId: p.caseId || scene.study?.name || 'Unnamed case',
    centroid:
      (scene.study?.center ? siteCentroid(scene.boundary, scene.study.center) : null)
        ?.map((v) => Number(v).toFixed(5))
        .join(', ') || 'Not supplied',
    date: scene.date || 'Not supplied',
    time: 'LAST ' + (p.solarWindow || [8, 16]).join('–') + '; civil clock secondary',
    support:
      'Reported ' +
      pct('reported') +
      ' / estimated ' +
      pct('estimated') +
      ' / missing ' +
      pct('missing'),
    denominator:
      scene.researchTool === 'shade'
        ? 'Sp: eligible centreline length (m); Sg: open ground excluding all footprints (m²)'
        : 'Metric denominator and units as stated in map legend / method',
    nested:
      (p.syntheticBenchmark
        ? 'Synthetic software reference, not an empirical city sample; '
        : 'One selected-site sample; ') +
      ' streets, serial cuts and time steps are nested observations, not independent sites',
    method: p.version || 'Method version not supplied',
  };
}
