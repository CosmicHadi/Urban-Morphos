import { clipSegment } from './boundary.js';
import { median } from './geometry.js';
import { multiArea, shadeBoolean } from './shade-engine.js';
import { direction, meanAxis, sampleStreet } from './orientation-model.js';

export const COVERAGE_HALF_WIDTH = 50;
const within = (b, x0, y0, x1, y1) => b.bounds[0] <= x1 && b.bounds[2] >= x0 && b.bounds[1] <= y1 && b.bounds[3] >= y0;

// Measure the physical street canyon on a perpendicular cut at the midpoint of each
// mapped edge piece. Missing opposite facades/heights remain missing observations.
export function segmentCanyon(row, buildings, span = 150) {
  const samples = [];
  for (const p of row.pieces) {
    const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1], length = Math.hypot(dx, dy);
    if (length < 1) continue;
    const mid = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], normal = [-dy / length, dx / length];
    // a lies to the left of the digitised direction, so left/right match sidewalk A/B.
    const a = [mid[0] + normal[0] * span, mid[1] + normal[1] * span];
    const b = [mid[0] - normal[0] * span, mid[1] - normal[1] * span];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    let left = null, right = null;
    for (const building of buildings) {
      if (building.shadeKind !== 'building' || building.baseHeight > 0 || !(building.height > 0) || !within(building, x0, y0, x1, y1)) continue;
      let cuts = clipSegment(a, b, building.rings[0]);
      for (const hole of building.rings.slice(1)) for (const cut of clipSegment(a, b, hole))
        cuts = cuts.flatMap(part => cut.hi <= part.lo || cut.lo >= part.hi ? [part] : [
          { lo: part.lo, hi: Math.min(part.hi, cut.lo) }, { lo: Math.max(part.lo, cut.hi), hi: part.hi },
        ].filter(part => part.hi > part.lo + 1e-8));
      for (const cut of cuts) {
        const item = { ...cut, height: building.height, method: building.method, id: building.id };
        if (cut.hi <= .5 + 1e-8 && (!left || cut.hi > left.hi)) left = item;
        if (cut.lo >= .5 - 1e-8 && (!right || cut.lo < right.lo)) right = item;
      }
    }
    if (!left || !right) continue;
    const width = (right.lo - left.hi) * span * 2;
    if (width <= .5) continue;
    samples.push({ weight: p.length, leftHeight: left.height, rightHeight: right.height,
      height: median([left.height, right.height]), width, leftMethod: left.method, rightMethod: right.method,
      leftId: String(left.id), rightId: String(right.id) });
  }
  if (!samples.length) return { hw: null, canyonHeight: null, canyonWidth: null, canyonLength: 0, heightProvenance: 'unavailable', canyonBuildingIds: [] };
  const length = samples.reduce((sum, sample) => sum + sample.weight, 0);
  const average = name => samples.reduce((sum, sample) => sum + sample[name] * sample.weight, 0) / length;
  const methods = [...new Set(samples.flatMap(s => [s.leftMethod, s.rightMethod]))];
  const dominant = [...samples].sort((a,b)=>b.weight-a.weight)[0];
  return { hw: average('height') / average('width'), canyonHeight: average('height'), canyonWidth: average('width'), canyonLength: length,
    leftHeight:average('leftHeight'), rightHeight:average('rightHeight'), clearGap:average('width'),
    leftBuildingId:dominant.leftId, rightBuildingId:dominant.rightId,
    heightProvenance: methods.join(', '), canyonBuildingIds: [...new Set(samples.flatMap(s => [s.leftId, s.rightId]))] };
}

export function segmentCoverage(row, prepared, halfWidth = COVERAGE_HALF_WIDTH) {
  const strips = row.pieces.filter(p => p.length > 1).map(p => {
    const dx = (p.b[0] - p.a[0]) / p.length * halfWidth, dy = (p.b[1] - p.a[1]) / p.length * halfWidth;
    const normal = [-dy, dx], points = [p.a, p.b, p.b, p.a].map((q, i) => [q[0] + normal[0] * (i < 2 ? 1 : -1), q[1] + normal[1] * (i < 2 ? 1 : -1)]);
    return [[...points, points[0]]];
  });
  if (!strips.length) return { coverage: null, coverageArea: null, footprintArea: null };
  const corridor = shadeBoolean('intersection', shadeBoolean('union', ...strips), [[prepared.ring]]);
  const coverageArea = multiArea(corridor);
  if (!(coverageArea > 0)) return { coverage: null, coverageArea: null, footprintArea: null };
  const footprintArea = prepared.footprints.length ? multiArea(shadeBoolean('intersection', corridor, prepared.footprints)) : 0;
  return { coverage: Math.max(0, Math.min(1, footprintArea / coverageArea)), coverageArea, footprintArea };
}

export function enrichGeometry(rows, prepared) {
  return rows.map(row => ({ id: row.id, ...segmentCanyon(row, prepared.buildings), ...segmentCoverage(row, prepared) }));
}

// Five-metre probes locate changes in the opposing pair or alignment. Consecutive
// probes with the same configuration become one observation, regardless of length.
// The probe resolution is recorded; a frontage shorter than it may be missed.
export function sampleStreetByConfiguration(street, streetIndex, buildings = [], { probeMetres = 5, turnDegrees = 15 } = {}) {
  if (!buildings.length) return sampleStreet(street, streetIndex);
  const probes = sampleStreet(street, streetIndex, { stepMetres:probeMetres, maxSegments:Math.ceil(street.length/probeMetres) });
  const output = [];
  let current = null;
  const maxUnsupportedLength = 40;
  const finish = () => {
    if (!current) return;
    const { angle, concentration } = meanAxis(current.pieces);
    const segment = output.length + 1;
    output.push({ ...current, id:`${street.id}/configuration-${segment}`, segment,
      angle, concentration, direction:angle == null?'Mixed':direction(angle),
      sourceIds:[...new Set(current.pieces.map(piece=>piece.sourceId))],
      start:current.pieces[0]?.a, end:current.pieces.at(-1)?.b,
      segmentation:'opposing-building-pair-and-bearing', probeMetres });
  };
  for (const probe of probes) {
    const canyon = segmentCanyon(probe, buildings);
    const pair = canyon.canyonBuildingIds.length >= 2 ? [...canyon.canyonBuildingIds].sort().join('|') : 'open-or-unsupported';
    const turn = current && Number.isFinite(current.angle) && Number.isFinite(probe.angle) ?
      Math.min(Math.abs(current.angle-probe.angle),180-Math.abs(current.angle-probe.angle)) : 0;
    if (current && (current.buildingPairKey !== pair || turn > turnDegrees ||
      (pair === 'open-or-unsupported' && current.length >= maxUnsupportedLength))) { finish(); current = null; }
    if (!current) current = { ...probe, pieces:[], buildingPairKey:pair, from:probe.from, to:probe.to, length:0 };
    current.pieces.push(...probe.pieces);
    current.to = probe.to;
    current.length += probe.length;
  }
  finish();
  const counts = new Map();
  for (const row of output) if (row.buildingPairKey !== 'open-or-unsupported') counts.set(row.buildingPairKey,(counts.get(row.buildingPairKey)||0)+1);
  return output.map(row=>({ ...row, repeatedBuildingPair:row.buildingPairKey !== 'open-or-unsupported' && counts.get(row.buildingPairKey)>1 }));
}
