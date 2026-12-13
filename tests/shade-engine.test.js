import { bindShadeMapInteractions } from '../web/shade-workspace.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sourceBuildings,
  shadowFootprint,
  inMulti,
  multiArea,
  shadeTimes,
  shadeDaylight,
  shadeOverlapZones,
  weightedShade,
  prepareShadeStudy,
  analyseShadeDay,
  shadeCSV,
  seasonalDays,
  shadeCoverageShapes,
  shadeBoolean,
} from '../web/shade-engine.js';
import { shadeDrawing, linkedShadeDrawing } from '../web/shade-drawing.js';
import { panShadeCamera, zoomShadeCamera } from '../web/orientation-maps.js';
import { unproject, measure } from '../web/geometry.js';
import { assignHeights } from '../web/heights.js';
const origin = [55, 25],
  study = { name: 'Test city', center: origin, tz: 4 },
  geo = (ring) => ring.map((p) => unproject(p, origin));

test('combined shade keeps duration mode and offers a separate translucent two-hour union', () => {
  const p = prepared(),
    r = analyseShadeDay(p, '2026-03-20'),
    shapes = shadeCoverageShapes(r),
    core = shapes.length ? shadeBoolean('union', ...shapes) : [];
  const original = shadeDrawing(p, r, { combined: true }),
    coverage = shadeDrawing(p, r, { combined: true, coverageOutline: true, core });
  assert.match(original.svg, /data-shadow-zone/);
  assert.doesNotMatch(coverage.svg, /data-shadow-zone|data-selected-shadow/);
  if (core.length) assert.match(coverage.svg, /data-shade-coverage-outline="2h"/);
  assert.match(coverage.svg, /≥2 h cumulative shade/);
  assert.match(coverage.svg, /fill-opacity=".22"/);
  assert.doesNotMatch(coverage.svg, /NaN|Infinity/);
});
const rect = (a, b, c, d) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
  [a, b],
];
function building(id, ring, properties = {}, holes = []) {
  return measure(
    {
      type: 'Feature',
      id,
      properties: { kind: 'building', ...properties },
      geometry: { type: 'Polygon', coordinates: [ring, ...holes].map(geo) },
    },
    origin,
  );
}
function road(id, a, b, properties = {}) {
  return measure(
    {
      type: 'Feature',
      id,
      properties: { kind: 'road', highway: 'footway', ...properties },
      geometry: { type: 'LineString', coordinates: [a, b].map((p) => unproject(p, origin)) },
    },
    origin,
  );
}
function prepared(extra = {}) {
  const fs = [
    building('west', rect(-35, -40, -10, 40), { height: '20' }),
    building('east', rect(10, -40, 35, 40), { height: '40' }),
    building('missing', rect(70, 10, 80, 20)),
    road('walk', [0, -70], [0, 70], { width: '3', name: 'Test path' }),
  ];
  assignHeights(fs);
  return prepareShadeStudy({
    data: { features: fs, metadata: { source: 'Generated test fixture' } },
    study,
    boundary: geo(rect(-100, -100, 100, 100)),
    start: 8,
    end: 16,
    interval: 60,
    gridSize: 20,
    ...extra,
  });
}
test('prism shadows point away from the sun, clip to boundary and do not double-count coincident buildings', () => {
  const b = sourceBuildings([building('a', rect(-5, -5, 5, 5), { height: '10' })], origin),
    solar = { altitude: 45, vector: [1, 0] },
    boundary = rect(-100, -100, 100, 100),
    shadow = shadowFootprint(b, solar, boundary);
  assert.ok(inMulti([-12, 0], shadow));
  assert.ok(!inMulti([12, 0], shadow));
  assert.ok(Math.abs(multiArea(shadow) - 200) < 0.01);
  assert.ok(
    Math.abs(multiArea(shadowFootprint([...b, ...b], solar, boundary)) - multiArea(shadow)) < 0.01,
  );
  assert.equal(shadowFootprint(b, { ...solar, altitude: -1 }, boundary).length, 0);
});
test('courtyard remains open at near-vertical sun; missing and proxy-only heights cast no shadow', () => {
  const features = [
      building('court', rect(-20, -20, 20, 20), { height: '10' }, [rect(-8, -8, 8, 8)]),
      building('missing', rect(30, 30, 40, 40), { displayHeight: 9, heightProxy: true }),
    ],
    bs = sourceBuildings(features, origin);
  assert.equal(bs[1].height, 0);
  const shadow = shadowFootprint(
    bs,
    { altitude: 89.9999, vector: [1, 0] },
    rect(-100, -100, 100, 100),
  );
  assert.ok(!inMulti([0, 0], shadow));
  assert.ok(inMulti([15, 0], shadow));
  assert.ok(!inMulti([35, 35], shadow));
});
test('time weights sum to the exact window, preserve partial intervals and exclude night', () => {
  const times = shadeTimes(8, 10.25, 60);
  assert.equal(
    times.reduce((s, t) => s + t.weight, 0),
    2.25,
  );
  const value = weightedShade(
    times.map(() => true),
    times,
    times.map((_, i) => i > 0),
  );
  assert.equal(value.fraction, 1);
  assert.equal(value.daylightHours, 1.25);
  assert.equal(
    weightedShade(
      times.map(() => false),
      times,
      times.map(() => false),
    ).fraction,
    null,
  );
  assert.throws(() => shadeTimes(18, 8, 30));
});
test('street H/W uses the shared perpendicular section and façade gap, not road width tag', () => {
  const p = prepared();
  assert.equal(p.missing, 0);
  assert.equal(p.routes.length, 1);
  assert.ok(Math.abs(p.routes[0].canyonWidth - 20) < 0.01);
  assert.ok(Math.abs(p.routes[0].height - 30) < 0.01);
  assert.ok(Math.abs(p.routes[0].hw - 1.5) < 0.01);
  assert.equal(p.routes[0].width, 3);
  assert.ok(p.cells.every((c) => !inMulti(c.point, p.footprints)));
});
test('full shade study keeps duration, overlap and pedestrian denominators bounded; exports retain actual method', () => {
  const p = prepared(),
    r = analyseShadeDay(p, '2026-12-21');
  assert.ok(r.frames.every((f) => Number.isInteger(f.hour * 2)));
  assert.ok(Math.abs(r.daylightHours - r.window.hours) < 1e-8);
  assert.ok(r.meanFraction >= 0 && r.meanFraction <= 1);
  assert.ok(r.commonArea >= 0 && r.commonArea <= p.openArea);
  assert.ok(r.cellValues.every((c) => c.hours <= r.daylightHours + 1e-8));
  assert.ok(Math.abs(r.totalLength - 140) < 0.01);
  const csv = shadeCSV(p, [r]);
  assert.match(csv, /h_w_min/);
  assert.doesNotMatch(csv, /flanking_height_median_m|tagged_road_width_median_m/);
  assert.match(csv, /length_time_percent/);
  assert.match(csv, /Solid vertical building prisms/);
  const left = shadeDrawing(p, r),
    right = shadeDrawing(p, r, { combined: true, index: 2, colorMode: 'colour', core: r.common });
  assert.match(left.svg, /data-sun-dome="site"/);
  assert.match(left.svg, /Sun path around the selected site model/);
  assert.match(left.svg, /data-sun-dome="site"[^>]*pointer-events="none"/);
  assert.ok(left.svg.indexOf('data-sun-dome="site"') > left.svg.indexOf('data-shadow-coverage="entire-selected-site"'));
  const groupsBeforeDome = [];
  for (const tag of left.svg.slice(0, left.svg.indexOf('<g data-sun-dome')).match(/<\/?g\b[^>]*>/g) || []) {
    if (tag.startsWith('</')) groupsBeforeDome.pop();
    else groupsBeforeDome.push(tag);
  }
  assert.ok(groupsBeforeDome.some((tag) => tag.includes('data-shade-viewport="true"')),
    'sun path must share the model viewport so pan and zoom move them together');
  assert.doesNotMatch(left.svg, /SUN PATH ·/);
  assert.doesNotMatch(right.svg, /data-sun-dome="site"/);
  assert.match(right.svg, /data-selected-shadow="2"/);
  assert.doesNotMatch(right.svg, /NaN|Infinity/);
  assert.match(right.svg, /data-shadow-zone/);
  assert.equal(linkedShadeDrawing(left, right).width, 1800);
  // Compact drawings are shown as <img>: they must be strict XML (every attribute has a value)
  // and carry no per-building tooltips; walls are merged into few paths.
  const compact = shadeDrawing(p, r, { combined: true, index: 2, compact: true });
  for (const tag of compact.svg.match(/<[a-zA-Z][^>]*>/g))
    assert.doesNotMatch(tag, /\s[a-zA-Z-]+(?=\s|\/?>)(?![^"]*"[^"]*$)/, 'valueless attribute in ' + tag.slice(0, 80));
  assert.doesNotMatch(compact.svg, /<title>[^<]*· /);
  assert.ok(compact.svg.length < right.svg.length);
  assert.equal(seasonalDays(2026)[2].date, '2026-09-23');
});
test('shadow camera keeps the cursor location fixed while both maps share pan and zoom', () => {
  const camera = { zoom: 1, panX: 0, panY: 0, bearing: 35 };
  const point = () => (300 - 450 - camera.panX) / camera.zoom + 450;
  const before = point();
  zoomShadeCamera(camera, 150, 120, 450, -300);
  assert.ok(Math.abs(point() - before) < 1e-9);
  panShadeCamera(camera, 20, 10, 450);
  assert.ok(Math.abs(camera.panX - (40 + (300 - 450) * (1 - camera.zoom))) < 1e-9);
  assert.ok(Math.abs(camera.panY - (20 + (240 - 335) * (1 - camera.zoom))) < 1e-9);
});
test('no mapped pedestrian network and polar night stay unavailable, not invented percentages', () => {
  const p = prepared({
    network: 'paths',
    study: { ...study, center: origin.map((v, i) => (i ? v : 55)) },
  });
  p.points = [];
  p.routes = [];
  const r = analyseShadeDay(p, '2026-06-21');
  assert.equal(r.meanFraction, null);
  assert.equal(r.totalLength, 0);
});

test('exact shadow partition conserves areas and weighted duration', () => {
  const open = [[rect(0, 0, 10, 10)]],
    frames = [
      { solar: { altitude: 30 }, weight: 1, shadow: [[rect(0, 0, 6, 10)]] },
      { solar: { altitude: 30 }, weight: 2, shadow: [[rect(4, 0, 10, 10)]] },
    ],
    zones = shadeOverlapZones(open, frames);
  assert.equal(
    zones.reduce((s, z) => s + z.area, 0),
    100,
  );
  assert.equal(zones.find((z) => z.hours === 3).area, 20);
  assert.equal(zones.find((z) => z.hours === 1).area, 40);
  assert.equal(zones.find((z) => z.hours === 2).area, 40);
  assert.equal(
    zones.reduce((s, z) => s + z.area * z.hours, 0),
    180,
  );
});
test('automatic city daylight responds to season and latitude; only1/2/3h intervals', () => {
  const london = { center: [0, 51.5], tz: 0 },
    summer = shadeDaylight('2026-06-21', london),
    winter = shadeDaylight('2026-12-21', london),
    dubai = shadeDaylight('2026-06-21', study);
  assert.ok(summer.hours > 16);
  assert.ok(winter.hours < 9);
  assert.ok(summer.hours > dubai.hours);
  for (const interval of [60, 120, 180])
    assert.ok(
      Math.abs(
        shadeTimes(summer.start, summer.end, interval).reduce((s, t) => s + t.weight, 0) -
          summer.hours,
      ) < 1e-8,
    );
  for (const interval of [15, 30, 90]) assert.throws(() => shadeTimes(6, 18, interval));
});
test('both plan and axonometric vector exports retain exact zones under linked camera', () => {
  const p = prepared(),
    r = analyseShadeDay(p, '2026-12-21');
  p.cells = [{ polygon: [rect(123456, 123456, 123457, 123457)] }];
  for (const projection of ['plan', 'isometric']) {
    const d = shadeDrawing(p, r, {
      combined: true,
      colorMode: 'colour',
      projection,
      zoom: 2,
      panX: 12,
      panY: 34,
      bearing: 60,
    });
    assert.match(d.svg, /translate\(12 34\).*scale\(2\)/);
    assert.match(d.svg, /data-shadow-zone/);
    assert.doesNotMatch(d.svg, /123456|ground cells/);
    assert.doesNotMatch(d.svg, /NaN|Infinity/);
  }
});

test('interactive camera persists through redraw/rebinding and shares pan/zoom/rotation', () => {
  const view = { panX: 0, panY: 0, zoom: 1, bearing: 35 },
    host = {
      setAttribute() {},
      setPointerCapture() {},
      getBoundingClientRect: () => ({ width: 450 }),
    },
    other = { ...host };
  let count = 0;
  const redraw = () => {
      count++;
      bindShadeMapInteractions(host, view, redraw);
      bindShadeMapInteractions(other, view, redraw);
    },
    event = (p = {}) => ({
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      preventDefault() {},
      ...p,
    });
  redraw();
  host.onpointerdown(event());
  host.onpointermove(event({ clientX: 10, clientY: 5 }));
  host.onpointermove(event({ clientX: 20, clientY: 10 }));
  assert.equal(view.panX, 40);
  assert.equal(view.panY, 20);
  host.onpointerup();
  other.onpointerdown(event({ shiftKey: true }));
  other.onpointermove(event({ clientX: 20 }));
  assert.equal(view.bearing, 45);
  other.onpointerup();
  host.onwheel(event({ deltaY: -100 }));
  assert.ok(view.zoom > 1);
  const pan = view.panX;
  other.onkeydown(event({ key: 'ArrowRight' }));
  assert.equal(view.panX, pan + 20);
  assert.ok(count >= 6);
});

test('full-site shadows remain visible without pedestrian geometry or its overlay in either theme', () => {
  const p = prepared();
  p.routes = [];
  p.points = [];
  const r = analyseShadeDay(p, '2026-12-21');
  assert.equal(r.totalLength, 0);
  assert.ok(r.frames.some((f) => f.area > 100));
  for (const theme of ['light', 'dark'])
    for (const combined of [false, true]) {
      const d = shadeDrawing(p, r, { combined, theme, projection: 'plan' });
      assert.match(d.svg, /data-shadow-coverage="entire-selected-site"/);
      assert.match(d.svg, /Full-site/);
      assert.ok(
        combined
          ? d.svg.includes('data-shadow-zone')
          : d.svg.includes('data-building-shadow="full-area"'),
      );
      assert.doesNotMatch(d.svg, /NaN|Infinity/);
      if (theme === 'dark') assert.match(d.svg, /#74add1|#414d6b|#00224e/);
    }
});

test('route-focused calculation preserves full shade route outcomes', () => {
  const p = prepared(),
    full = analyseShadeDay(p, '2026-03-20'),
    focused = analyseShadeDay(p, '2026-03-20', undefined, { durationZones: false });
  assert.equal(focused.meanFraction, full.meanFraction);
  assert.deepEqual(focused.routes, full.routes);
  assert.equal(focused.frames.length, full.frames.length);
  assert.equal(focused.durationZonesComputed, false);
});

test('background map drawing matches synchronous geometry and symbology', async () => {
  const p = prepared(),
    r = analyseShadeDay(p, '2026-03-20');
  let response;
  globalThis.self = {
    postMessage: (value) => {
      response = value;
    },
  };
  await import('../web/shade-render-worker.js');
  const config = { index: 0 },
    mapViews = { left: { projection: 'plan' }, right: { projection: 'isometric' } };
  self.onmessage({
    data: {
      id: 1,
      prepared: p,
      result: { ...r, frames: [] },
      index: 0,
      frame: r.frames[0],
      config,
      mapViews,
    },
  });
  assert.equal(response.error, undefined);
  assert.equal(
    response.left.svg,
    shadeDrawing(p, r, { ...config, ...mapViews.left, coverageOutline: false }).svg,
  );
  assert.equal(
    response.right.svg,
    shadeDrawing(p, r, { ...config, ...mapViews.right, combined: true }).svg,
  );
  delete globalThis.self;
});

test('source geometry skeleton remains usable and cached while large maps load',async()=>{const{shadeSkeleton}=await import('../web/shade-skeleton.js'),p=prepared(),svg=shadeSkeleton(p);assert.equal(typeof svg,'string');assert.match(svg,/<svg/);assert.equal(shadeSkeleton(p),svg);});
