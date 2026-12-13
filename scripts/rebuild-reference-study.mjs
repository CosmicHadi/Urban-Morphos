// Rebuilds the reference study (five Dubai samples and Al Jaddaf) from the saved site packages.
// Usage: node scripts/rebuild-reference-study.mjs [--write] [--out results.json]
// --write updates desktop/seed/manifest.json; --out saves every segment, side and condition.
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
const root = new URL('../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
vm.runInThisContext(read('web/vendor/polygon-clipping.js').toString('utf8'));
const { streetCatalogue } = await import('../web/orientation-model.js');
const { prepareOrientation, orientationFrames, orientationReportingFrames, assessSidewalk, assessSidewalks } = await import('../web/orientation-batch.js');
const { sampleStreetByConfiguration, enrichGeometry } = await import('../web/orientation-geometry.js');
const { weatherAlignment, axisWindAngle } = await import('../web/wind-evidence.js');
const DATES = ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21'], HOURS = [9, 12, 15];
const args = process.argv.slice(2), manifest = JSON.parse(read('desktop/seed/manifest.json'));
const results = [], mean = v => { const k = v.filter(Number.isFinite); return k.length ? k.reduce((s, x) => s + x, 0) / k.length : null; };
const atHours = side => Object.fromEntries(side.frames.map(f => [f.hour, [f.shadePercent, f.exposureGapMetres]]));

for (const site of manifest.sites) {
  const pack = JSON.parse(zlib.gunzipSync(read(`desktop/seed/${site.sha256}.gz`)));
  let source, chosen;
  for (const key of ['data', 'preparedData']) {
    source = pack[key];
    const streets = streetCatalogue(source, pack.study, pack.boundary);
    chosen = site.orientationSample.streets.map(s => streets.find(t => t.id === s.id));
    if (chosen.every(Boolean)) break;
  }
  if (!chosen.every(Boolean)) throw Error(`${site.label}: a selected street was not found.`);
  const prepare = scale => {
    const p = prepareOrientation({ data: source, study: pack.study, boundary: pack.boundary, protocol: { timeBasis: 'Asia/Dubai' } });
    if (scale !== 1) p.buildings = p.buildings.map(b => b.method === 'estimate' ? { ...b, height: b.height * scale } : b);
    return p;
  };
  const base = prepare(1), rows = chosen.flatMap((s, i) => sampleStreetByConfiguration(s, i, base.buildings)), geometry = enrichGeometry(rows, base);
  const records = rows.map((r, i) => ({ site: site.cityId, street: r.street, streetIndex: r.streetIndex, segment: r.segment, from: r.from, to: r.to,
    length: r.length, angle: r.angle, axis: r.direction, concentration: r.concentration, ...geometry[i], id: r.id, pair: r.buildingPairKey, repeated: r.repeatedBuildingPair, conditions: {} }));
  const seasons = [];
  for (const date of DATES) {
    const window = orientationFrames(base, date, [8, 16], 60), snap = orientationReportingFrames(base, date, HOURS);
    const variants = [.8, 1.2].map(k => { const p = prepare(k); return { p, snap: orientationReportingFrames(p, date, HOURS), hw: enrichGeometry(rows, p).map(g => g.hw) }; });
    const seasonRows = rows.map((r, i) => {
      const walk = assessSidewalks(r.pieces, window, base), now = assessSidewalks(r.pieces, snap, base), lines = [now.A.line, now.B.line];
      const road = [1, -1].map(k => assessSidewalk(r.pieces, snap, base.open, 3, k));
      const edge = [1, -1].map((k, j) => { const f = lines[j]?.facade; return Number.isFinite(f) ? assessSidewalk(r.pieces, snap, base.open, Math.max(1, f - 2), k) : null; });
      const scaled = variants.map(v => assessSidewalks(r.pieces, v.snap, v.p));
      const rec = records[i];
      rec.offsets = lines; rec.eligible = [now.A.eligibleLength, now.B.eligibleLength]; rec.hwLow = variants[0].hw[i]; rec.hwHigh = variants[1].hw[i];
      if (date === DATES[0]) rec.window = { A: walk.A.shadePercent, B: walk.B.shadePercent };
      const wind = weatherAlignment(pack.climate, date, r.angle);
      for (const h of HOURS) {
        const at = s => s?.frames.find(f => f.hour === h)?.shadePercent ?? null;
        const w = (pack.climate?.rows || []).find(x => x.month === +date.slice(5, 7) && x.day === +date.slice(8) && x.hour === h);
        rec.conditions[`${date}/${h}`] = { A: at(now.A), B: at(now.B), shade: mean([at(now.A), at(now.B)]), gapA: now.A.frames.find(f => f.hour === h)?.exposureGapMetres ?? null,
          gapB: now.B.frames.find(f => f.hour === h)?.exposureGapMetres ?? null, road: mean(road.map(at)), edge: mean(edge.map(at)),
          low: mean([at(scaled[0].A), at(scaled[0].B)]), high: mean([at(scaled[1].A), at(scaled[1].B)]),
          wind: w ? { speed: w.speed, from: w.direction, angle: axisWindAngle(r.angle, w.direction) } : null };
      }
      return { streetIndex: r.streetIndex, segment: r.segment, sides: [walk.A, walk.B].map(s => s.frames.map(f => [f.shadePercent, f.exposureGapMetres])),
        reporting: [atHours(now.A), atHours(now.B)], lines: lines.map(l => l && [l.offset, l.source]), wind: [wind.stationOrGridSpeed, wind.angleToStreetAxis, wind.n] };
    });
    seasons.push({ period: { date, window: [8, 16], interval: 60 }, solar: snap.frames.map(f => ({ hour: f.hour, altitude: f.solar.altitude, azimuth: f.solar.azimuth })), rows: seasonRows });
  }
  const before = site.orientationSample.rows;
  site.orientationSample.rows = records.map(r => ({ ...(before.find(b => b.streetIndex === r.streetIndex && b.segment === r.segment) || {}), street: r.street, streetIndex: r.streetIndex, segment: r.segment,
    angle: r.angle, hw: r.hw, coverage: r.coverage, shade: mean([r.window.A, r.window.B]) === null ? null : mean([r.window.A, r.window.B]) / 100, leftHeight: r.leftHeight, rightHeight: r.rightHeight, clearGap: r.clearGap,
    sidewalks: { A: { shadePercent: r.window.A, offsetMetres: r.offsets[0]?.offset, geometrySource: r.offsets[0]?.source }, B: { shadePercent: r.window.B, offsetMetres: r.offsets[1]?.offset, geometrySource: r.offsets[1]?.source } } }));
  site.conditionSeasons = seasons;
  results.push({ id: site.cityId, label: site.label, role: site.role, streets: site.orientationSample.streets, summary: site.summary, segments: records, solar: seasons.map(s => ({ date: s.period.date, frames: s.solar })) });
  const all = records.flatMap(r => r.offsets), n = k => all.filter(o => o?.source?.startsWith(k)).length;
  console.log(`${site.label}: ${records.length} segments, ${records.filter(r => r.hw !== null).length} pairs; sidewalk lines mapped ${n('mapped')}, constructed ${n('constructed')}, divided ${all.filter(o => o?.divided).length}`);
}
const out = args.indexOf('--out');
if (out >= 0) fs.writeFileSync(args[out + 1], JSON.stringify(results));
if (args.includes('--write')) fs.writeFileSync(new URL('desktop/seed/manifest.json', root), JSON.stringify(manifest));