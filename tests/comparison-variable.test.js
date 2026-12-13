import test from 'node:test';
import assert from 'node:assert/strict';
import { comparisonVariableCases, comparisonVariableHTML, comparisonVariableCSV } from '../web/comparison-variable.js';

const record = (cityId, values) => ({ cityId, city:cityId, label:`${cityId} site`, orientationSample:{
  period:{ date:'2026-03-20', window:[8,16], interval:60 }, streets:[{name:'Street A'}],
  rows:values.map((angle,i)=>({ streetIndex:0, segment:i+1, angle, hw:.4+i*.1, coverage:.2+i*.05,
    shade:.2+i*.1, eligibleLength:100, sourceIds:['way/1'] })),
} });

test('comparison uses observed samples and one shared box graph for all cities', () => {
  const records=[record('dubai',[20,40,60]),record('doha',[80,100,120])];
  const cases=comparisonVariableCases(records,'orientation');
  assert.equal(cases[0].rows.length,3);
  assert.equal(cases[0].stats.q1,30);
  assert.ok(Math.abs(cases[0].shade-30)<1e-9);
  const html=comparisonVariableHTML(records,'orientation');
  assert.match(html,/One shared scale/);
  assert.equal((html.match(/<svg /g)||[]).length,2);
  assert.match(html,/30–50°/);
  assert.match(html,/Street-axis bearing \[° clockwise from north\]/);
  const csv=comparisonVariableCSV(cases,'orientation');
  assert.equal(csv.trim().split('\r\n').length,7);
});

test('missing H/W is excluded without deleting the city or turning it into zero', () => {
  const city=record('dubai',[20,40]); city.orientationSample.rows[0].hw=null;
  const cases=comparisonVariableCases([city], 'hw');
  assert.equal(cases[0].rows.length,1);
  assert.match(comparisonVariableHTML([city],'hw'),/1 \/ 2/);
});

test('trend fits least squares and refuses a city whose shade never varies', async () => {
  const { trend } = await import('../web/comparison-variable.js');
  const fit = trend([[0,10],[10,30],[20,50],[30,70]]);
  assert.ok(Math.abs(fit.slope-2)<1e-9 && Math.abs(fit.intercept-10)<1e-9 && Math.abs(fit.r2-1)<1e-9);
  assert.equal(trend([[0,10],[0,80],[0,120]]), null);
});

test('combined summary pools every site and weights shade by walking length inside the range', async () => {
  const { combinedSummary, comparisonVariables } = await import('../web/comparison-variable.js');
  const row = (angle, shade, eligibleLength = 10) => ({ angle, shade, eligibleLength });
  const cases = [{ rows: [row(0,0),row(40,.2),row(60,.4)] }, { rows: [row(80,.6,30),row(100,1)] }];
  const c = combinedSummary(cases, comparisonVariables.orientation);
  assert.equal(c.n, 5); assert.equal(c.sites, 2);
  assert.equal(c.stats.q1, 40); assert.equal(c.stats.q3, 80);
  assert.ok(Math.abs(c.stats.low - 52) < 1e-9); assert.ok(Math.abs(c.stats.high - 68) < 1e-9);
  assert.equal(c.inside, 1); assert.ok(Math.abs(c.shade - 40) < 1e-9);
});
