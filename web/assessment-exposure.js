import { project } from './geometry.js';
import { lineExposure, mergeIntervals } from './line-exposure.js';
import { contains } from './boundary.js';
import { multiArea, shadeBoolean } from './shade-engine.js';
import { periodHours } from './workflow-model.js';
const inShape = (point, shape) =>
  shape.some((p) => contains(point, p[0]) && !p.slice(1).some((h) => contains(point, h)));
export function assessmentExposure(prepared, result, assessment, periods = []) {
  const geometry = assessment.geometry,
    origin = prepared.study.center,
    points = (
      geometry.type === 'Point'
        ? [geometry.coordinates]
        : geometry.type === 'Polygon'
          ? geometry.coordinates[0]
          : geometry.coordinates
    ).map((p) => project(p, origin));
  const windows = periods.filter((p) => p.assessmentId === assessment.id).map(periodHours);
  const active = mergeIntervals(windows.map(([lo, hi]) => ({ lo, hi })));
  const rows = [];
  let weightedShade = 0,
    weightTotal = 0;
  for (const frame of result.frames) {
    const half = (prepared.settings.interval || 60) / 120,
      lo = frame.start ?? frame.hour - half,
      hi = frame.end ?? frame.hour + half;
    const weight = active.length
      ? active.reduce((s, p) => s + Math.max(0, Math.min(hi, p.hi) - Math.max(lo, p.lo)), 0)
      : frame.weight;
    let fraction = null,
      eligible = 0,
      longestExposed = 0,
      intervals = [],
      eligibleIntervals = [],
      distance = 0;
    if (geometry.type === 'Point') {
      eligible = inShape(points[0], prepared.open) ? 1 : 0;
      fraction = eligible ? Number(inShape(points[0], frame.shadow)) : null;
    } else if (geometry.type === 'Polygon') {
      const shape = shadeBoolean('intersection', [[points]], prepared.open);
      eligible = multiArea(shape);
      fraction = eligible
        ? multiArea(shadeBoolean('intersection', shape, frame.shadow)) / eligible
        : null;
    } else {
      let shaded = 0,
        exposed = [];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!length) continue;
        const e = lineExposure({ a, b, length }, frame.shadow, prepared.open);
        eligible += e.eligibleLength;
        eligibleIntervals.push(
          ...e.eligible.map((p) => ({
            lo: distance + p.lo * length,
            hi: distance + p.hi * length,
          })),
        );
        shaded += e.shadedLength;
        intervals.push(
          ...e.shaded.map((p) => ({ lo: distance + p.lo * length, hi: distance + p.hi * length })),
        );
        exposed.push(
          ...e.sun.map((p) => ({ lo: distance + p.lo * length, hi: distance + p.hi * length })),
        );
        distance += length;
      }
      fraction = eligible ? shaded / eligible : null;
      longestExposed = Math.max(0, ...mergeIntervals(exposed).map((p) => p.hi - p.lo));
    }
    if (weight > 0 && fraction !== null) {
      weightedShade += fraction * eligible * weight;
      weightTotal += eligible * weight;
    }
    rows.push({
      hour: frame.hour,
      weight,
      shadePercent: fraction === null ? null : fraction * 100,
      eligible,
      length: distance,
      longestExposed,
      shadedIntervals: intervals,
      eligibleIntervals,
    });
  }
  return {
    assessmentId: assessment.id,
    name: assessment.name,
    type: geometry.type,
    periodBasis: active.length ? 'Assigned activity periods' : 'Study daylight window',
    shadePercent: weightTotal ? (100 * weightedShade) / weightTotal : null,
    shadeHours: weightTotal
      ? rows.reduce((s, r) => s + ((r.shadePercent ?? 0) * r.weight) / 100, 0)
      : null,
    activeHours: rows.reduce((s, r) => s + r.weight, 0),
    longestExposed:
      geometry.type === 'LineString' && weightTotal > 0
        ? Math.max(0, ...rows.filter((r) => r.weight > 0).map((r) => r.longestExposed))
        : null,
    unit: geometry.type === 'Polygon' ? 'm²' : geometry.type === 'Point' ? 'point' : 'm',
    rows,
    method:
      'Clipped open-ground geometry; continuous exposed intervals merged across consecutive connected route segments; time-weighted over the assigned same-day periods. Drawn routes are not inferred network links.',
  };
}
