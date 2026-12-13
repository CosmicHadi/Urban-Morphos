// Exports the thesis figures and tables from the saved reference study.
// Usage: node scripts/export-thesis-figures.mjs <output folder>
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import path from 'node:path';
const root = new URL('../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));
vm.runInThisContext(read('web/vendor/polygon-clipping.js').toString('utf8'));
const F = await import('../web/condition-figures.js');
const { AXES, HW_LABELS, hwBand, average, explainedShare, streetBootstrap } = await import('../web/condition-statistics.js');
const { prepareOrientation } = await import('../web/orientation-batch.js');
const { multiArea, shadeBoolean } = await import('../web/shade-engine.js');
const out = process.argv[2] || 'thesis-figures'; fs.mkdirSync(out, { recursive: true });
const save = (name, body) => fs.writeFileSync(path.join(out, name), body);
const manifest = JSON.parse(read('desktop/seed/manifest.json')), refs = manifest.sites.filter(s => s.role === 'reference');
const rows = F.rowsFromRecords(refs), valid = F.validRows(rows);
const colour = r => F.SITE_COLOURS[r.site];
for (const site of refs) {
  const own = valid.filter(r => r.site === site.cityId), streets = site.orientationSample.streets;
  const legend = streets.map((s, i) => ({ label: s.name, colour: F.STREET_BLUES[i] })).filter((_, i) => own.some(r => r.streetIndex === i));
  const col = F.SITE_COLOURS[site.cityId], tones = F.streetTones(col);
  legend.forEach(l => { l.colour = tones[streets.findIndex(s => s.name === l.label)]; });
  save(`${site.cityId}-orientation.svg`, F.orientationFigure(own, { legend, colour: r => tones[r.streetIndex], title: `${site.label}: orientation and shade` }));
  save(`${site.cityId}-hw.svg`, F.hwFigure(own, { colour: col, title: `${site.label}: H/W and shade` }));
  save(`${site.cityId}-hw-table.svg`, F.conditionTable(own, { colour: col, title: `${site.label}: mean shade by H/W band` }));
}
save('all-orientation.svg', F.orientationFigure(valid, { legend: refs.map(s => ({ label: s.label, colour: F.SITE_COLOURS[s.cityId] })), colour, title: 'Orientation and shade, five samples' }));
save('all-hw.svg', F.hwFigure(valid, { title: 'H/W and shade, five samples' }));
save('all-hw-table.svg', F.conditionTable(valid, { title: 'Mean shade by H/W band, five samples' }));
save('all-axis-table.svg', F.conditionTable(valid, { key: F.byAxis, groups: AXES, title: 'Mean shade by orientation, five samples' }));
save('sides.svg', F.sideFigure(valid));
// Coverage: the program's site comparison engine (footprint union / window, features per hectare).
const { computeSiteComparison } = await import('../web/comparison-engine.js');
const coverage = [];
for (const site of manifest.sites) {
  const pack = JSON.parse(zlib.gunzipSync(read(`desktop/seed/${site.sha256}.gz`)));
  const v = computeSiteComparison({ features: pack.data.features, study: pack.study, boundary: pack.boundary, origin: pack.study.center }).values, ha = v.site_area_m2 / 1e4;
  coverage.push({ id: site.cityId, label: site.label, colour: F.SITE_COLOURS[site.cityId], coverage: v.building_coverage, density: v.building_count / ha, median: v.footprint_median, buildings: v.building_count, builtHa: v.building_coverage / 100 * ha, areaHa: ha });
}save('coverage.svg', F.coverageFigure(coverage));
for (const site of refs) save(`${site.cityId}-coverage.svg`, F.siteCoverageFigure(rows.filter(r => r.site === site.cityId), site.orientationSample.streets, coverage.find(c => c.id === site.cityId), { colour: F.SITE_COLOURS[site.cityId], title: `${site.label}: local building coverage` }));
save('best-configurations.svg', F.bestFigure(valid));
// Influence and sensitivity: shares inside each date-hour, averaged over the 11 shaded conditions.
const keys = F.DATES.flatMap(d => F.HOURS.map(h => [d, h])).filter(([d, h]) => !(d === '2026-06-21' && h === 12));
const share = (set, field, band = r => hwBand(r.hw)) => { const ok = set.filter(r => keys.every(([d, h]) => F.shadeAt(r, d, h, field) !== null));
  const s = g => average(keys.map(([d, h]) => explainedShare(ok.map(r => F.shadeAt(r, d, h, field)), ok.map(g))).filter(Number.isFinite)) * 100;
  return { orientation: s(r => r.axis), hw: s(band), joint: s(r => r.axis + band(r)), n: ok.length }; };
const study = JSON.parse(read('data/reference-study-results.json')).filter(s => s.role === 'reference').flatMap(s => s.segments).filter(r => r.hw !== null);
const tests = [['Both sidewalks (main result)', valid, 'shade'], ['Sidewalk A only', study, 'A'], ['Sidewalk B only', study, 'B'], ['Line 3 m from road centre', study, 'road'], ['Line at building fronts', study, 'edge'],
  ['Assumed heights −20%', study, 'low', r => hwBand(r.hwLow)], ['Assumed heights +20%', study, 'high', r => hwBand(r.hwHigh)], ['Recorded heights only', valid.filter(r => !r.heightProvenance.includes('estimate')), 'shade'],
  ...refs.map(s => [`Without ${s.label}`, valid.filter(r => r.site !== s.cityId), 'shade'])].map(([label, set, field, band]) => ({ label, ...share(set, field, band) }));
const boot = g => streetBootstrap(valid, set => average(keys.map(([d, h]) => explainedShare(set.map(r => F.shadeAt(r, d, h)), set.map(g))).filter(Number.isFinite)) * 100, { draws: 1000 });
save('sensitivity.svg', F.sensitivityFigure(tests.slice(0, 8)));
const best = F.bestConfigurations(valid), fmt = g => g ? `${g.label} ${g.mean.toFixed(1)}±${g.sd.toFixed(1)} (n ${g.n})` : 'none ≥10%';
const csv = r => r.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',');
save('best-configurations.csv', '\uFEFF' + [csv(['Date', 'Hour', 'All segments', 'Best orientation', 'Best H/W band', 'Best combination']), ...best.map(b => csv([b.label, b.hour, b.all.toFixed(1), fmt(b.axis), fmt(b.band), fmt(b.pair)]))].join('\r\n'));
save('sensitivity.csv', '\uFEFF' + [csv(['Test', 'Segments', 'Orientation %', 'H/W %', 'Joint %']), ...tests.map(t => csv([t.label, t.n, t.orientation.toFixed(1), t.hw.toFixed(1), t.joint.toFixed(1)]))].join('\r\n'));
save('coverage.csv', '\uFEFF' + [csv(['Site', 'Buildings', 'Built ha', 'Window ha', 'Coverage %', 'Density per ha', 'Median footprint m2']), ...coverage.map(c => csv([c.label, c.buildings, c.builtHa.toFixed(1), c.areaHa.toFixed(1), c.coverage.toFixed(1), c.density.toFixed(2), Math.round(c.median)]))].join('\r\n'));
const cond = valid.flatMap(r => F.DATES.flatMap(d => F.HOURS.map(h => csv([r.site, r.street, r.segment, d, h, r.angle?.toFixed(1), r.axis, r.hw?.toFixed(3), F.shadeAt(r, d, h, 'A')?.toFixed(2), F.shadeAt(r, d, h, 'B')?.toFixed(2), F.shadeAt(r, d, h)?.toFixed(2)]))));
save('segment-conditions.csv', '\uFEFF' + [csv(['Site', 'Street', 'Segment', 'Date', 'Hour GST', 'Bearing', 'Axis', 'H/W', 'Sidewalk A %', 'Sidewalk B %', 'Mean %']), ...cond].join('\r\n'));
const summary = { segments: valid.length, perAxis: AXES.map(a => valid.filter(r => r.axis === a).length), perBand: HW_LABELS.map((_, i) => valid.filter(r => hwBand(r.hw) === i).length),
  tests, bootstrap: { orientation: boot(r => r.axis), hw: boot(r => hwBand(r.hw)) }, best, coverage,
  byHour: F.HOURS.map(h => average(F.DATES.flatMap(d => valid.map(r => F.shadeAt(r, d, h))))), june: F.HOURS.map(h => average(valid.map(r => F.shadeAt(r, '2026-06-21', h)))),
  hwSplit: F.DATES.flatMap(d => F.HOURS.map(h => ({ d, h, high: average(valid.filter(r => r.hw >= 1).map(r => F.shadeAt(r, d, h))), low: average(valid.filter(r => r.hw < 1).map(r => F.shadeAt(r, d, h))) }))) };

// Main-text figures and appendix joint tables.
for (const site of refs) {
  const own = valid.filter(r => r.site === site.cityId);
  save(`${site.cityId}-axis-heat.svg`, F.axisHeatmap(own, { colour: F.SITE_COLOURS[site.cityId], title: `${site.label}: mean shade by street direction` }));
  save(`${site.cityId}-hw-pair.svg`, F.hwPairFigure(own, { title: `${site.label}: H/W of 1 or more against shallower streets` }));
}
save('all-axis-heat.svg', F.axisHeatmap(valid));
save('all-hw-pair.svg', F.hwPairFigure(valid));
save('joint-key.svg', F.jointFigure(valid, [{ date: '2026-06-21', hour: 9 }, { date: '2026-06-21', hour: 12 }, { date: '2026-06-21', hour: 15 }, { date: '2026-12-21', hour: 12 }], { title: 'Orientation and H/W together: 21 June and December noon' }));
F.DATES.forEach((date, i) => save(`joint-${date}.svg`, F.jointFigure(valid, F.HOURS.map(hour => ({ date, hour })), { columns: 3, title: `Orientation and H/W together, ${F.DATE_LABELS[i]}` })));
for (const site of refs) save(`${site.cityId}-hw-box.svg`, F.hwSeasonBox(valid.filter(r => r.site === site.cityId), { colour: F.SITE_COLOURS[site.cityId], title: `${site.label}: daily shade by H/W and date` }));
save('all-hw-box.svg', F.hwSeasonBox(valid, { title: 'Daily shade by H/W and date, five samples' }));
for (const site of refs) save(`${site.cityId}-axis-heat-tall.svg`, F.axisHeatmapTall(valid.filter(r => r.site === site.cityId), { colour: F.SITE_COLOURS[site.cityId], title: `${site.label}: mean shade by street direction` }));
save('compare-orientation.svg', F.orientationCompare(valid));
save('compare-hw-gain.svg', F.hwGainFigure(valid));
save('compare-sides-ew.svg', F.sidesCompare(valid));
save('segment-diagram.svg', F.segmentDiagram());
save('segment-diagram-wide.svg', F.segmentDiagram({ layout: 'wide' }));
save('compare-hw-box-june.svg', F.hwSampleBox(valid));
// Per-condition values used in the text (no averaging across dates or hours).
const perCondition = keys.map(([d, h]) => { const rowsOk = valid; const sh = g => explainedShare(rowsOk.map(r => F.shadeAt(r, d, h)), rowsOk.map(g)) * 100; return { d, h, orientation: sh(r => r.axis), hw: sh(r => hwBand(r.hw)) }; });
const byDateHour = F.DATES.flatMap(d => F.HOURS.map(h => ({ d, h, all: average(valid.map(r => F.shadeAt(r, d, h))), high: average(valid.filter(r => r.hw >= 1).map(r => F.shadeAt(r, d, h))), low: average(valid.filter(r => r.hw < 1).map(r => F.shadeAt(r, d, h))),
  axis: Object.fromEntries(AXES.map(a => [a, average(valid.filter(r => r.axis === a).map(r => F.shadeAt(r, d, h)))])) })));
const segments50 = Object.fromEntries(valid.map(r => [`${r.site}/${r.streetIndex}/${r.segment}`, F.DATES.flatMap(d => F.HOURS.map(h => F.shadeAt(r, d, h))).filter(v => v >= 50).length]));
save('per-condition.json', JSON.stringify({ perCondition, byDateHour, segments50 }, null, 1));
save('summary.json', JSON.stringify(summary, null, 1));
console.log(`Exported ${fs.readdirSync(out).length} files to ${out}`);