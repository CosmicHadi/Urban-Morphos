import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectStreetSections,
  computeStreetStudy,
  streetSolarHours,
  pedestrianPathEvidence,
} from '../web/section-sim-engine.js';
import { solveSectionWind, sectionWindFrame } from '../web/section-sim-wind.js';
import { project, unproject } from '../web/geometry.js';
import { sourceBuildings } from '../web/shade-engine.js';
import { sun, shadeAt } from '../web/solar.js';
const study = { id: 'dubai', name: 'Dubai', center: [55.2708, 25.2048], tz: 4 },
  geo = (p) => unproject(p, study.center),
  ring = (x0, y0, x1, y1) =>
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ].map(geo);
const road = (id, type, a, b, width) => ({
    type: 'Feature',
    id,
    properties: { kind: 'road', name: 'QA ' + id, highway: type, width, sidewalk: 'both' },
    geometry: { type: 'LineString', coordinates: [a, b].map(geo) },
  }),
  building = (id, x0, y0, x1, y1, height = 20) => ({
    type: 'Feature',
    id,
    properties: { kind: 'building', building: 'yes', ...(height === null ? {} : { height }) },
    geometry: { type: 'Polygon', coordinates: [ring(x0, y0, x1, y1)] },
  });
const context = () => ({
  study,
  boundary: ring(-400, -400, 400, 400),
  features: [
    road('north', 'residential', [-200, -300], [-200, 300], 20),
    road('east', 'secondary', [-300, 150], [300, 150], 24),
    road('local', 'service', [100, -180], [300, -180], 12),
    building('n1', -240, -130, -220, 130, 15),
    building('n2', -180, -130, -160, 130, 24),
    building('e1', -30, 100, 30, 125, 18),
    building('e2', -30, 175, 30, 200, 24),
    building('l1', 170, -220, 230, -205, 9),
    building('l2', 170, -155, 230, -130, 12),
  ],
});
const date = '2026-06-21',
  weather = (hours = [8, 12, 16]) => ({
    date,
    source: 'Generated QA hourly wind — not observations',
    timezoneName: 'Asia/Dubai',
    rows: streetSolarHours(study, date)
      .filter((r) => hours.includes(r.hour))
      .map((r, i) => ({ ...r, speed: 3, direction: i % 2 ? 270 : 90 })),
  });

test('selects three measured perpendicular cuts on the same street, retaining metre coordinates and context', () => {
  const c = context(),
    sections = selectStreetSections(c);
  assert.equal(sections.length, 3);
  assert.equal(new Set(sections.map((s) => s.roadId)).size, 1);
  assert.equal(new Set(sections.map((s) => s.typology)).size, 1);
  assert.equal(sections[1].relativeChainage - sections[0].relativeChainage, 30);
  assert.equal(sections[2].relativeChainage - sections[1].relativeChainage, 30);
  for (const s of sections) {
    assert.ok(s.profile.length <= 250.001 && s.profile.length < 800);
    assert.equal(s.profile.coordinateUnit, 'm');
    assert.ok(Math.abs(s.axis[0] * s.tangent[0] + s.axis[1] * s.tangent[1]) < 1e-9);
    assert.ok(s.profile.buildings.every((b) => b.lo >= 0 && b.hi <= s.profile.length + 0.001));
    assert.ok(s.profile.buildings.some((b) => b.hi > 1));
    assert.ok(s.localFeatures.length > 0);
    assert.ok(s.hw > 0 && s.width > 0);
    assert.ok(s.localFeatures.length <= c.features.length * 3);
  }
});
test('one, two or three sections are selected geometrically rather than requiring a hidden triplet', () => {
  for (const count of [1, 2, 3]) {
    const cuts = selectStreetSections(context(), { count, spacing: 30 });
    assert.equal(cuts.length, count);
    for (let i = 1; i < cuts.length; i++)
      assert.ok(Math.abs(cuts[i].chainage - cuts[i - 1].chainage - 30) < 1e-6);
  }
});
test('does not invent other roads, and missing nearest façade height uses the accepted model default', () => {
  const c = context();
  c.features = c.features.filter((f) => f.id === 'north' || f.id.startsWith('n'));
  c.features.find((f) => f.id === 'n1').properties.height = undefined;
  const sections = selectStreetSections(c);
  assert.equal(sections.length, 3);
  assert.equal(new Set(sections.map((s) => s.roadId)).size, 1);
  assert.equal(sections[0].width > 0, true);
  assert.equal(sections[0].height, 16.5);
  assert.ok(Number.isFinite(sections[0].hw));
  assert.ok(sections[0].occupiedIntervals.length === 2);
});
test('UTC weather instants give the correct shared sun, night missingness and exact ground intervals', () => {
  const c = context(),
    w = weather([0, 8, 12, 16]),
    r = computeStreetStudy(c, { date }, w);
  assert.equal(r.sections.length, 3);
  assert.equal(r.hours.length, 24);
  for (const s of r.sections) {
    assert.equal(s.frames.length, 24);
    for (const frame of s.frames) {
      const utc = new Date(frame.timestamp),
        reference = sun(utc.toISOString().slice(0, 10), utc.getUTCHours(), { ...study, tz: 0 });
      assert.ok(Math.abs(frame.sun.altitude - reference.altitude) < 1e-8);
      assert.ok(
        frame.shadeIntervals.every(
          (p) => p.lo >= -0.001 && p.hi <= s.profile.length + 0.001 && p.hi >= p.lo,
        ),
      );
      if (frame.sun.altitude <= 0) {
        assert.equal(frame.shadedFraction, null);
        assert.equal(frame.shadeIntervals.length, 0);
      } else
        assert.ok(
          frame.shadedFraction === null || (frame.shadedFraction >= 0 && frame.shadedFraction <= 1),
        );
    }
  }
});
test('section shadow intervals agree with an independent 3D ray test for oblique sun', () => {
  const c = context(),
    s = selectStreetSections(c)[0],
    r = computeStreetStudy(c, { date, sections: [s] }, weather([8])),
    frame = r.sections[0].frames.find((f) => f.hour === 8),
    b = sourceBuildings(c.features, study.center).map((b) => ({
      ...b,
      ring: b.rings[0],
      holes: b.rings.slice(1),
    })),
    a = project(s.start, study.center),
    end = project(s.end, study.center);
  let compared = 0;
  for (let i = 0; i < 1000; i++) {
    const x = ((i + 0.5) / 1000) * s.profile.length;
    if (s.occupiedIntervals.some((p) => x >= p.lo && x <= p.hi)) continue;
    const t = x / s.profile.length,
      p = [a[0] + (end[0] - a[0]) * t, a[1] + (end[1] - a[1]) * t],
      expected = shadeAt(p, frame.sun, b),
      actual = frame.shadeIntervals.some((p) => x >= p.lo && x <= p.hi);
    assert.equal(actual, expected, 'ground distance ' + x);
    compared++;
  }
  assert.ok(compared > 300);
});
test('missing weather preserves astronomical shade and marks wind unavailable; DST instants stay real', () => {
  const c = context(),
    r = computeStreetStudy(c, { date: '2027-06-21' }, { error: 'Outside forecast horizon' });
  assert.equal(r.weatherUnavailable, true);
  assert.equal(r.sections.length, 3);
  assert.equal(r.hours.length, 24);
  assert.ok(r.sections.every((s) => s.frames.every((f) => f.wind.status === 'unavailable')));
  assert.ok(r.sections[0].frames.some((f) => f.sun.altitude > 0));
  const nyc = { id: 'nyc', center: [-74, 40.7] };
  assert.equal(streetSolarHours(nyc, '2026-11-01').length, 25);
  assert.equal(streetSolarHours(nyc, '2026-03-08').length, 23);
});
test('vertical cross-section flow uses metre obstacles, roof deflection and actual projected hourly speed', () => {
  const s = {
      axis: [1, 0],
      tangent: [0, -1],
      profile: { length: 100, buildings: [{ lo: 25, hi: 40, height: 15, baseHeight: 0 }] },
    },
    positive = solveSectionWind(s, 1);
  assert.equal(positive.status, 'modelled');
  assert.ok(positive.cells.length > 100);
  assert.ok(positive.cells.some((c) => Math.abs(c.vz) > 0.03));
  assert.ok(positive.cells.every((c) => !(c.x >= 25 && c.x <= 40 && c.z <= 15)));
  const cache = new Map(),
    a = sectionWindFrame(s, { speed: 2, direction: 270 }, cache),
    b = sectionWindFrame(s, { speed: 4, direction: 270 }, cache),
    reverse = sectionWindFrame(s, { speed: 2, direction: 90 }, cache);
  assert.equal(cache.size, 2);
  assert.equal(a.crossSpeed, 2);
  assert.ok(Math.abs(reverse.crossSpeed + 2) < 1e-8);
  assert.ok(Math.abs(b.maxSpeed - a.maxSpeed * 2) < 1e-8);
  assert.equal(a.unit, 'm/s (2D cross-section estimate)');
});
test('calm and along-street wind cannot be replaced by arbitrary cross-section motion', () => {
  const s = { axis: [1, 0], tangent: [0, -1], profile: { length: 100, buildings: [] } },
    calm = sectionWindFrame(s, { speed: 0, direction: null }),
    along = sectionWindFrame(s, { speed: 3, direction: 0 }),
    missing = sectionWindFrame(s, { speed: null, direction: null });
  assert.equal(calm.status, 'calm');
  assert.equal(along.status, 'along-street');
  assert.equal(along.alongSpeed, 3);
  assert.ok(along.cells.every((c) => c.vx === 0 && c.vz === 0 && c.value === 0));
  assert.equal(missing.status, 'unavailable');
  assert.equal(missing.cells.length, 0);
});

test('three parallel streets yield individual canyon cuts rather than one neighbourhood section', () => {
  const c = { study, boundary: ring(-400, -400, 400, 400), features: [] };
  for (const [i, y] of [-80, 0, 80].entries()) {
    c.features.push(
      road('parallel-' + i, ['residential', 'secondary', 'service'][i], [-100, y], [100, y], 18),
      building('left-' + i, -30, y - 40, 30, y - 18, 15),
      building('right-' + i, -30, y + 18, 30, y + 40, 18),
    );
  }
  const sections = selectStreetSections(c);
  assert.equal(sections.length, 3);
  for (const section of sections) {
    assert.ok(section.profile.length < 160);
    assert.equal(section.profile.roads.length, 1);
    assert.ok(section.width > 35 && section.width < 37);
  }
});

test('partial wind records never remove the remaining daylight frames', () => {
  const r = computeStreetStudy(context(), { date }, weather([8, 12, 16]));
  assert.equal(r.hours.length, 24);
  assert.equal(r.availableWeatherHours, 3);
  assert.match(r.weatherWarning, /3 of 24/);
  assert.ok(
    r.sections.every((s) => s.frames.filter((f) => f.wind.status === 'unavailable').length === 21),
  );
});

test('pedestrian eligibility requires positive pathway evidence and respects walking restrictions', () => {
  const s = { streetTags: { highway: 'residential' }, center: study.center, tangent: [0, 1] };
  assert.equal(pedestrianPathEvidence(s), null);
  assert.equal(
    pedestrianPathEvidence({
      ...s,
      streetTags: { highway: 'residential', sidewalk: 'both', foot: 'no' },
    }),
    null,
  );
  assert.match(
    pedestrianPathEvidence({ ...s, streetTags: { highway: 'residential', sidewalk: 'left' } }),
    /sidewalk/,
  );
  assert.match(pedestrianPathEvidence({ ...s, streetTags: { highway: 'footway' } }), /footway/);
  assert.equal(
    pedestrianPathEvidence({ ...s, streetTags: { highway: 'motorway', sidewalk: 'both' } }),
    null,
  );
});

test('subhour playback recalculates solar shadows while retaining actual hourly weather and hourly table samples', () => {
  const c = context(),
    section = selectStreetSections(c)[0],
    r = computeStreetStudy(c, { date, sections: [section], animationMinutes: 10 }, weather()),
    f = r.sections[0].frames;
  assert.equal(f.length, 144);
  assert.equal(f.filter((f) => f.isHourly).length, 24);
  const a = f.find((f) => f.label === '08:00'),
    b = f.find((f) => f.label === '08:10');
  assert.notEqual(a.sun.azimuth, b.sun.azimuth);
  assert.equal(a.wind.referenceSpeed, b.wind.referenceSpeed);
  assert.equal(b.windSampleTimestamp, a.timestamp);
  assert.notDeepEqual(a.shadeIntervals, b.shadeIntervals);
  assert.equal(b.timestamp - a.timestamp, 600000);
});

test('explicit street and chainage controls retain one route and exact50m spacing', () => {
  const c = context(),
    s = selectStreetSections(c, { spacing: 50 });
  assert.equal(s.length, 3);
  assert.equal(s[1].chainage - s[0].chainage, 50);
  assert.equal(s[2].chainage - s[1].chainage, 50);
  const shifted = selectStreetSections(c, {
    spacing: 30,
    streetId: s[0].surveyId,
    startChainage: s[0].chainage + 5,
  });
  assert.equal(shifted.length, 3);
  assert.equal(shifted[0].chainage, s[0].chainage + 5);
  assert(shifted.every((x) => x.surveyId === s[0].surveyId));
  assert.deepEqual(selectStreetSections(c, { streetId: 'not-a-mapped-street' }), []);
});

test('extended vertical screening produces resolved reverse flow inside a high canyon, without decorative vortices', () => {
  const s = {
      profile: {
        length: 100,
        buildings: [
          { lo: 0, hi: 30, height: 40 },
          { lo: 70, hi: 100, height: 40 },
        ],
      },
    },
    field = solveSectionWind(s),
    canyon = field.cells.filter((c) => c.x > 30 && c.x < 70 && c.z < 40);
  assert.equal(field.status, 'modelled');
  assert.equal(field.steps, 800);
  assert.ok(canyon.filter((c) => c.vx < 0).length > 20);
  assert.ok(canyon.some((c) => Math.abs(c.vz) > 0.02));
  assert.ok(field.cells.some((c) => c.z > 40 && c.vx > 0.5));
});
