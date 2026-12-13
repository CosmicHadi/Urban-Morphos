// Controlled layout test on the Al Jaddaf site: the same block pattern and 20 m height,
// with street direction (N–S, NE–SW, E–W) and H/W (1 or 0.5) changed one at a time.
// Shade is measured on both sidewalks of the three central streets at the twelve conditions.
// Usage: node scripts/al-jaddaf-layout-test.mjs <output folder>
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import path from 'node:path';
const root = new URL('../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
vm.runInThisContext(read('web/vendor/polygon-clipping.js').toString('utf8'));
const { unproject } = await import('../web/geometry.js');
const { streetCatalogue } = await import('../web/orientation-model.js');
const { prepareOrientation, orientationReportingFrames, assessSidewalks } = await import('../web/orientation-batch.js');
const { sampleStreetByConfiguration } = await import('../web/orientation-geometry.js');
const F = await import('../web/condition-figures.js');
const out = process.argv[2] || 'al-jaddaf-test'; fs.mkdirSync(out, { recursive: true });
const manifest = JSON.parse(read('desktop/seed/manifest.json')), site = manifest.sites.find(s => s.cityId === 'al-jaddaf');
const pack = JSON.parse(zlib.gunzipSync(read(`desktop/seed/${site.sha256}.gz`)));
const study = pack.study, boundary = pack.boundary;
export const HEIGHT = 20, DEPTH = 30, LENGTH = 60, CROSS_GAP = 12, RADIUS = 480, MEASURE = 200;
export const LAYOUTS = [
  { id: 'ns-1', label: 'N–S, H/W 1', bearing: 0, width: 20 },
  { id: 'nesw-1', label: 'NE–SW, H/W 1', bearing: 45, width: 20 },
  { id: 'ew-1', label: 'E–W, H/W 1', bearing: 90, width: 20 },
  { id: 'ns-05', label: 'N–S, H/W 0.5', bearing: 0, width: 40 },
  { id: 'ew-05', label: 'E–W, H/W 0.5', bearing: 90, width: 40 },
];
function layoutFeatures({ bearing, width }) {
  const t = bearing * Math.PI / 180, u = [Math.sin(t), Math.cos(t)], v = [Math.cos(t), -Math.sin(t)];
  const at = (a, c) => unproject([u[0] * a + v[0] * c, u[1] * a + v[1] * c], study.center);
  // A fixed sub-centimetre offset per corner avoids exactly collinear shadow edges in the polygon union.
  let seed = 7; const jitter = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 2 ** 32 - .5) * .01; };
  const corner = (a, c) => at(a + jitter(), c + jitter());
  const pitch = width + DEPTH, features = [];
  for (let k = -12; k <= 12; k++) {
    const c = k * pitch;
    if (Math.abs(c) < RADIUS) {
      const half = Math.sqrt(RADIUS ** 2 - c ** 2);
      features.push({ type: 'Feature', id: `way/test-${k}`, properties: { kind: 'road', highway: 'residential', name: `Test street ${k}`, width: String(width - 8), oneway: 'no' },
        geometry: { type: 'LineString', coordinates: [at(-half, c), at(half, c)] } });
    }
    const c0 = c + width / 2, c1 = c0 + DEPTH;
    for (let a = -560; a < 560; a += LENGTH + CROSS_GAP) {
      if (Math.hypot(a + LENGTH / 2, (c0 + c1) / 2) > 540) continue;
      features.push({ type: 'Feature', id: `way/b-${k}-${a}`, properties: { kind: 'building', building: 'yes', height: String(HEIGHT) },
        geometry: { type: 'Polygon', coordinates: [(q => [...q, q[0]])([corner(a, c0), corner(a + LENGTH, c0), corner(a + LENGTH, c1), corner(a, c1)])] } });
    }
  }
  return features;
}
const results = [];
for (const layout of LAYOUTS) {
  const data = { type: 'FeatureCollection', features: layoutFeatures(layout) };
  const p = prepareOrientation({ data, study, boundary, protocol: { timeBasis: 'Asia/Dubai' } });
  const streets = streetCatalogue(data, study, boundary).filter(s => ['Test street -1', 'Test street 0', 'Test street 1'].includes(s.name));
  const rows = streets.flatMap((s, i) => sampleStreetByConfiguration(s, i, p.buildings))
    .filter(r => r.pieces.every(q => Math.hypot(...q.a) < MEASURE && Math.hypot(...q.b) < MEASURE) && r.buildingPairKey !== 'open-or-unsupported');
  const conditions = {};
  for (const date of F.DATES) {
    const frames = orientationReportingFrames(p, date, F.HOURS);
    const sides = rows.map(r => assessSidewalks(r.pieces, frames, p));
    for (const hour of F.HOURS) {
      const at = s => s.frames.find(f => f.hour === hour)?.shadePercent;
      const both = sides.flatMap(s => [at(s.A), at(s.B)]).filter(Number.isFinite), better = sides.map(s => Math.max(at(s.A), at(s.B))).filter(Number.isFinite);
      conditions[F.conditionKey(date, hour)] = { mean: both.reduce((a, b) => a + b, 0) / both.length, better: better.reduce((a, b) => a + b, 0) / better.length };
    }
  }
  results.push({ ...layout, hw: HEIGHT / layout.width, segments: rows.length, coverage: DEPTH * LENGTH / ((layout.width + DEPTH) * (LENGTH + CROSS_GAP)) * 100, conditions });
  console.log(`${layout.label}: ${rows.length} segments`);
}
fs.writeFileSync(path.join(out, 'al-jaddaf-layout-test.json'), JSON.stringify(results, null, 1));
fs.writeFileSync(path.join(out, 'al-jaddaf-layout-test.svg'), F.layoutHeatmap(results));
// Facilities mapped in and around the Al Jaddaf window (program facility inventory).
const inventory = pack.precomputed?.facilityInventory || [], cats = {};
for (const f of inventory) { const c = cats[f.category] ||= { inside: 0, nearby: 0 }; f.window === 'selected site' ? c.inside++ : c.nearby++; }
fs.writeFileSync(path.join(out, 'al-jaddaf-facilities.json'), JSON.stringify(cats, null, 1));
fs.writeFileSync(path.join(out, 'al-jaddaf-facilities.svg'), F.facilityFigure(cats));
console.log(JSON.stringify(cats));
