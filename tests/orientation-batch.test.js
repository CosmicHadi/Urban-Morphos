import test from 'node:test';
import assert from 'node:assert/strict';
import { unproject } from '../web/geometry.js';
import { axisAngle, streetCatalogue, sampleStreet, orientationSummary, defaultStreets } from '../web/orientation-model.js';
import { prepareOrientation, orientationFrames, evaluateOrientation } from '../web/orientation-batch.js';
import { orientationResults, orientationCSV } from '../web/orientation-results.js';
import { scatterChart, boxCharts } from '../web/orientation-charts.js';
const study = { center: [55, 25], name: 'Synthetic test', tz: 4 };
const geo = p => unproject(p, study.center);
const ring = [[-600,-600],[600,-600],[600,600],[-600,600],[-600,-600]];
const boundary = ring.map(geo);
const road = (id, name, points) => ({ type:'Feature', id, properties:{kind:'road', highway:'residential', name}, geometry:{type:'LineString', coordinates:points.map(geo)} });
const collection = features => ({type:'FeatureCollection', features});
test('sampling merges connected edges, never bridges same-name gaps, and conserves length', () => {
  const data = collection([road('1','A', [[-500,0],[-300,0],[0,0]]), road('2','A',[[0,0],[100,0]]), road('3','A',[[200,0],[400,0]])]);
  const streets = streetCatalogue(data, study, boundary);
  assert.equal(streets.length, 2);
  const long = streets.find(s => s.length > 500), rows = sampleStreet(long, 0);
  assert.equal(rows.length, 30);
  assert.ok(rows.every(r => r.length >= 20 && Math.abs(r.angle - 90) < 1e-5));
  assert.ok(Math.abs(rows.reduce((s,r) => s+r.length,0) - long.length) < 1e-6);
  assert.ok(rows.every(r => Math.abs(r.pieces.reduce((s,p) => s+p.length,0) - r.length) < 1e-6));
});
test('three streets create no more than 90 observations; short streets produce fewer', () => {
  const data = collection([road('1','A',[[-550,0],[550,0]]),road('2','B',[[0,-400],[0,400]]),road('3','C',[[100,100],[220,100]]),road('4','Tiny',[[0,200],[20,200]])]);
  const streets = streetCatalogue(data,study,boundary), chosen = defaultStreets(streets);
  assert.equal(chosen.length,3);
  const rows = chosen.flatMap((id,i) => sampleStreet(streets.find(s=>s.id===id),i));
  assert.equal(rows.length,66); assert.ok(rows.every(r=>r.length>=20));
});
test('only real streets are offered when the site has at least three', () => {
  const path = (id, name, highway, points) => ({ ...road(id, name, points), properties: { kind: 'road', highway, name } });
  const data = collection([path('1','A','primary',[[-500,0],[500,0]]), path('2','B','residential',[[0,-400],[0,400]]),
    path('3','C','tertiary',[[-300,-300],[300,300]]), path('4','Walk','footway',[[-500,100],[500,100]]), path('5','Lane','service',[[-500,200],[500,200]])]);
  const names = streetCatalogue(data, study, boundary).map(s => s.name);
  assert.deepEqual(names.sort(), ['A','B','C']);
  const boulevard = { ...path('6','Boulevard','primary',[[-500,-200],[500,-200]]) };
  boulevard.properties = { ...boulevard.properties, foot: 'no', sidewalk: 'right' };
  const noWalk = { ...path('7','Carriageway','primary',[[-500,-250],[500,-250]]) };
  noWalk.properties = { ...noWalk.properties, foot: 'no' };
  const withBoulevard = streetCatalogue(collection([...data.features, boulevard, noWalk]), study, boundary).map(s => s.name);
  assert.ok(withBoulevard.includes('Boulevard')); assert.ok(!withBoulevard.includes('Carriageway'));
  const fewer = collection([path('1','A','primary',[[-500,0],[500,0]]), path('4','Walk','footway',[[0,-400],[0,400]])]);
  assert.equal(streetCatalogue(fewer, study, boundary).length, 2);
});
test('default streets prefer different directions over a third parallel street', () => {
  const data = collection([road('1','A',[[-550,0],[550,0]]), road('2','B',[[-550,100],[550,100]]), road('3','C',[[-550,-100],[550,-100]]), road('4','D',[[0,-300],[0,300]])]);
  const streets = streetCatalogue(data, study, boundary), chosen = defaultStreets(streets).map(id => streets.find(s => s.id === id));
  assert.equal(chosen.length, 3);
  assert.ok(chosen.some(s => s.name === 'D'));
});
test('street bearing is axial and north wrap does not produce an east–west median', () => {
  assert.equal(axisAngle([0,0],[1,1]),axisAngle([1,1],[0,0]));
  const rows = [178,179,1,2].map(angle=>({angle,shade:.5,eligibleLength:100}));
  const s = orientationSummary(rows);
  assert.equal(s.q1,178.75); assert.equal(s.q3,181.25); assert.equal(s.median,180); assert.equal(s.wraps,true);
  assert.equal(s.shade,.5);
  // Unwrapped values that stay on one side of north are not reported as crossing it.
  const shifted = orientationSummary([10,30,40,50,60,70,110,160].map(angle=>({angle,shade:.5,eligibleLength:100})));
  assert.equal(shifted.wraps,false);
});
test('associated shade is length weighted, invalid observations excluded, extremes retained', () => {
  const s = orientationSummary([{angle:10,shade:0,eligibleLength:1},{angle:20,shade:.2,eligibleLength:100},{angle:30,shade:.8,eligibleLength:300},{angle:40,shade:1,eligibleLength:1},{angle:null,shade:1,eligibleLength:10}]);
  assert.equal(s.n,4); assert.equal(s.centralCount,2); assert.equal(s.shade,.65);
  assert.equal(orientationSummary([{angle:10,shade:null,eligibleLength:10}]),null);
});
test('one shared frame batch produces exact eligible-length shade for all rows', () => {
  const data=collection([road('1','A',[[-100,0],[100,0]])]);
  const streets=streetCatalogue(data,study,boundary);
  const open=[[ring]], shadow=[[[[-100,-50],[0,-50],[0,50],[-100,50],[-100,-50]]]];
  const prepared={open,buildings:[],sourceSupport:{}};
  const batch={frames:[{solar:{altitude:50},weight:1,shadow},{solar:{altitude:50},weight:3,shadow:[]}],hours:4,start:8,end:12};
  const r=evaluateOrientation(prepared,streets,[streets[0].id],batch);
  assert.equal(r.rows.length,10);
  assert.ok(Math.abs(r.rows.reduce((s,x)=>s+x.shade,0)/10-.125)<1e-6);
  assert.throws(()=>evaluateOrientation(prepared,streets,[streets[0].id,streets[0].id],batch),/different streets/);
});
test('no daylight produces unavailable values, not false zero shade; dates are validated', () => {
  const data=collection([road('1','A',[[-100,0],[100,0]])]);
  const prepared=prepareOrientation({data,sourceData:data,study,boundary});
  assert.equal(prepared.routes.length,0); assert.equal(prepared.points.length,0);
  const batch=orientationFrames(prepared,'2026-03-20',[0,1],60);
  const streets=streetCatalogue(data,study,boundary);
  const result=evaluateOrientation(prepared,streets,[streets[0].id],batch);
  assert.equal(batch.hours,0); assert.equal(result.summary,null); assert.ok(result.rows.every(r=>r.shade===null));
  assert.throws(()=>orientationFrames(prepared,'2026-02-30',[8,16],60),/valid date/);
  assert.throws(()=>orientationFrames(prepared,'2026-03-20',[16,8],60),/end time/);
  assert.throws(()=>orientationFrames(prepared,'2026-03-20',[8,16],30),/1, 2 or 3 hour/);
  assert.ok(orientationFrames(prepared,'2026-03-20',[8,16],120).frames.length > 0);
});
test('outputs show percentile range above collapsible values and true axis units', () => {
  const rows=[10,20,30,40].map((angle,i)=>({angle,shade:.5,eligibleLength:100,length:100,street:'A',streetIndex:0,segment:i+1,direction:'N–S',sourceIds:['1'],concentration:1}));
  const r={rows,summary:orientationSummary(rows),streets:[{name:'A'}],heights:{tagged:2},date:'2026-03-20',start:8,end:16,hours:8,window:[8,16],interval:60};
  const html=orientationResults(r),csv=orientationCSV(r);
  assert.match(html,/17.5°–32.5°/); assert.match(html,/Average pedestrian shade within this range: 50%/);
  assert.equal((html.match(/<strong>Orientation range/g)||[]).length,1);
  assert.ok(html.indexOf('<strong>Orientation range') < html.indexOf('<details class="orientation-table-details"'));
  assert.match(html,/View 4 segment values/);
  assert.match(html,/rotate\(-90\).*Street-axis bearing \[° clockwise from north\]/);
  assert.match(html,/Average pedestrian shade \[%\]/);
  assert.equal((html.match(/<svg/g)||[]).length,2);
  assert.doesNotMatch(html,/Route exposure|shade-map/);
  assert.match(csv,/Eligible_length_m/); assert.match(csv,/RESULT/);
});
test('scatter ends near observed shade, uses 22.5-degree ticks and only display-offsets overlaps', () => {
  const rows = [1,1.02,1.04,1.06].map((shade,i) => ({ street:'Straight', streetIndex:0, segment:i+1, angle:117, shade:shade/10, eligibleLength:100 }));
  const html = scatterChart(rows,[{name:'Straight'}]);
  assert.match(html,/22.5°/); assert.match(html,/Average pedestrian shade \[%\]/);
  assert.match(html,/display offset separates overlapping dots/);
  assert.match(html,/stroke-dasharray="1.5 1.5"/);
  assert.doesNotMatch(html,/>100<\/text>/);
});
test('each selected street has a reference-style box: median, whiskers, mean label, no inlier dots', () => {
  const rows = [0,1,2].flatMap((streetIndex) => [20,30,40,50].map((angle,segment) => ({ streetIndex, street:'Street '+streetIndex, segment:segment+1, angle:angle+streetIndex*10, shade:.4, eligibleLength:100 })));
  const html = boxCharts(rows,[0,1,2].map(i=>({name:'Street '+i})),orientationSummary(rows));
  assert.equal((html.match(/<rect class="box-plot-box"/g)||[]).length,3); // one panel per street
  assert.equal((html.match(/class="box-plot-panel"/g)||[]).length,3);
  assert.equal((html.match(/class="box-plot-whisker"/g)||[]).length,3);
  assert.equal((html.match(/class="box-plot-mean"/g)||[]).length,3);
  assert.match(html,/class="box-plot-mean"[^>]*>35°/); // mean of 20,30,40,50
  assert.equal((html.match(/<circle/g)||[]).length,0);
  assert.match(html,/>Street 0 \(°\)<\/text>/);
  assert.doesNotMatch(html,/Less shade|More shade|Each box spans|25th–75th percentile|Q1–Q3:/);
});
test('box whiskers stop at observed inliers and hollow dots retain extreme observations', () => {
  const angles = [0,1,2,3,4,5,6,20];
  const rows = angles.map((angle, segment) => ({ streetIndex:0, street:'A', segment:segment+1, angle, shade:.5, eligibleLength:100 }));
  const stats = orientationSummary(rows);
  assert.equal(stats.high, 6);
  const html = boxCharts(rows,[{name:'A'}],stats);
  assert.equal((html.match(/data-outlier="true"/g)||[]).length,1);
  assert.match(html,/Potential outlier/);
});

test('tall-street selection keeps only streets fronted by buildings with a median height of at least 15 m', async () => {
  const { tallStreets, frontageHeights } = await import('../web/orientation-model.js');
  const street = (id, y, angle = 90) => ({ id, name: id, named: true, angle, length: 600, pieces: [{ a: [0, y], b: [600, y], length: 600 }] });
  const block = (x, y, h) => ({ shadeKind: 'building', method: 'tagged', height: h, rings: [[[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20], [x, y]]], bounds: [x, y, x + 20, y + 20] });
  const buildings = [];
  for (let x = 0; x < 600; x += 60) { buildings.push(block(x, 10, 40), block(x, 1010, 6), block(x, 2010, 18)); }
  const streets = [street('Tower Rd', 0), street('Villa Rd', 1000), street('Mid Rd', 2000)];
  assert.equal(frontageHeights(streets[0], buildings).median, 40);
  assert.deepEqual(tallStreets(streets, buildings).map(s => s.id), ['Tower Rd', 'Mid Rd']);
});
