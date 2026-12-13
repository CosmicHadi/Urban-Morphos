import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseEPW, weatherHour } from '../web/epw.js';
import { composeVector, sizeVector } from '../web/vector-export.js';
test('bundled Gulf EPWs have complete hourly weather and correct stations', () => {
  for (let city of ['dubai', 'abu-dhabi', 'doha', 'riyadh']) {
    let c = parseEPW(
      fs.readFileSync(new URL('../web/weather/' + city + '.epw', import.meta.url), 'utf8'),
    );
    assert.equal(c.rows.length, 8760);
    assert.ok(c.meanTemperature > 15 && c.meanTemperature < 40);
    assert.ok(c.n > 8500);
    assert.equal(
      c.bins.flat().reduce((a, b) => a + b, 0),
      c.n,
    );
    assert.ok(weatherHour(c, '2026-07-21', 14).temperature !== null);
    if (city === 'riyadh') assert.match(c.station, /Khalid/);
  }
});
test('EPW missing sentinels stay missing and hour uses end-of-hour convention', () => {
  let source = fs.readFileSync(new URL('../web/weather/dubai.epw', import.meta.url), 'utf8'),
    c = parseEPW(source);
  let row = c.rows.find((r) => r.month === 7 && r.day === 21 && r.hour === 15);
  assert.equal(weatherHour(c, '2026-07-21', 14.5), row);
  assert.equal(weatherHour(c, '2026-02-29', 14), null);
  let lines = source.split(/\r?\n/),
    first = lines[8].split(',');
  first[6] = '99.9';
  first[8] = '999';
  first[13] = '9999';
  first[20] = '999';
  first[21] = '999';
  lines[8] = first.join(',');
  let missing = parseEPW(lines.join('\n')).rows[0];
  for (let key of ['temperature', 'humidity', 'ghi', 'direction', 'speed'])
    assert.equal(missing[key], null);
});
test('export contains paths and readable legend; resolution sets exact longest edge', () => {
  let state = {
      siteName: 'Dubai',
      metricLabel: 'Height',
      study: { name: 'Dubai' },
      date: '2026-07-21',
      time: '14:00',
    },
    p = {
      svg: '<svg width="512" height="512"><path d="M 0 0 L 512 512"/></svg>',
      legend: [{ label: 'Building height / m', color: '#123456' }],
    };
  let c = composeVector(state, p, ['map']);
  assert.match(c.svg, /<path/);
  assert.doesNotMatch(c.svg, /<image/);
  assert.match(c.svg, /font-size="20"/);
  for (let px of [1024, 2048, 4096, 8192]) {
    let out = sizeVector(c, px);
    assert.equal(Math.max(out.width, out.height), px);
    assert.match(out.svg, new RegExp('width="' + out.width + '" height="' + out.height + '"'));
  }
});
