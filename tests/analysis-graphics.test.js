import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultLayerGroups } from '../web/map-layers.js';
import { layerColour, layerLegend } from '../web/map-output.js';
import { climateSeries } from '../web/site-insights.js';
import { monthlyGraphic, windGraphic, sunGraphic } from '../web/analysis-graphics.js';
test('thematic legend bins agree with map colours including both end points', () => {
  const layer = defaultLayerGroups()
    .find((g) => g.id === 'building-info')
    .leaves.find((l) => l.key === 'height');
  const fs = [10, 20, 30, 40].map((v) => ({
    properties: { kind: 'building', displayHeight: v },
    geometry: { type: 'Polygon' },
  }));
  let legend = layerLegend(layer, fs);
  assert.equal(legend.length, layer.ramp.length);
  assert.equal(layerColour(layer, fs[0], fs), legend[0].color);
  assert.equal(layerColour(layer, fs.at(-1), fs), legend.at(-1).color);
  assert.ok(legend.every((r) => r.name.endsWith(' m')));
});
test('wind graphic preserves observed speed-bin counts and season filtering', () => {
  let c = { rows: [0, 1, 3, 5, 7].map((speed) => ({ month: 1, speed, direction: 0 })) };
  let s = climateSeries(c, 'winter');
  assert.deepEqual(s.wind[0].bins, [1, 1, 1, 1, 1]);
  assert.equal(
    s.wind.reduce((n, b) => n + b.bins.reduce((a, v) => a + v, 0), 0),
    5,
  );
  let svg = windGraphic(s);
  assert.doesNotMatch(svg, /NaN|Infinity/);
  assert.match(svg, /Wind speed/);
});
test('climate and solar graphics retain vector marks and missing data without invalid coordinates', () => {
  let s = climateSeries({ rows: [{ month: 1, temperature: 15, humidity: 50, ghi: 200, dhi: 50 }] });
  for (let key of ['temperature', 'humidity', 'ghi']) {
    let svg = monthlyGraphic(s.months, key);
    assert.match(svg, /<svg/);
    assert.doesNotMatch(svg, /NaN|Infinity|<image/);
  }
  let solar = sunGraphic({ center: [55, 25], tz: 4 }, '2026');
  assert.match(solar, /Solstice and equinox/);
  assert.doesNotMatch(solar, /NaN|Infinity/);
});
