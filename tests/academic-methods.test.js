import { siteCentroid, exportApparatus } from '../web/export-apparatus.js';
import { layoutPrintPages } from '../web/print-layout.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  caseStudyID,
  heightAudit,
  orientationBin,
  spatialTiers,
  flowRegime,
} from '../web/academic-protocol.js';
import { lineExposure, lineInMulti, connectedSourceGapDetail } from '../web/line-exposure.js';
import { spearman, quantile, orientationStatistics } from '../web/research-statistics.js';
import { solarTimestamp, civilLabel, equationOfTime } from '../web/solar-time.js';
import { solarAt } from '../web/map-model.js';
import { parseCountsCSV, calibrateMovement } from '../web/movement-calibration.js';
import {
  canonicalJSON,
  snapshotHash,
  researchProtocol,
  restoreResearchProtocol,
  networkDataset,
} from '../web/protocol-io.js';
import { studyCities } from '../web/site-policy.js';
import { square } from '../web/boundary.js';
import { benchmarkGeoJSON } from '../web/research-benchmark.js';
import { fromGeoJSON } from '../web/osm.js';
import { assignHeights } from '../web/heights.js';
import {
  prepareShadeStudy,
  analyseShadeDay,
  sourceBuildings,
  shadowFootprint,
  inMulti,
  multiArea,
  weightedShade,
  shadeSensitivity,
} from '../web/shade-engine.js';
import { selectStreetSections, computeStreetStudy } from '../web/section-sim-engine.js';
import { testDesignScenario } from '../web/academic-sandbox.js';
import { vectorContourPaths } from '../web/vector-contours.js';
import { bufferBBox } from '../web/analysis-context.js';
import { streetDimensions } from '../web/street-dimensions.js';
import { contextLegend } from '../web/context-map.js';
const rect = (a, b, c, d) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
  [a, b],
];
const study = studyCities[0],
  boundary = square(study.center, 500);
const fixture = () => {
  const data = fromGeoJSON(benchmarkGeoJSON(study), study);
  assignHeights(data.features);
  return { study, boundary, data, raw: data, boundaryId: 'qa', revision: 1, date: '2026-06-21' };
};

test('case IDs retain city, neighbourhood, fabric and sample; source tags are not field verification', () => {
  assert.equal(
    caseStudyID(study, { neighbourhood: 'Al Barsha 1', fabric: 'Suburban Grid', sampleId: '01' }),
    'DXB_AlBarsha1_SuburbanGrid_01',
  );
  const fs = [
    { height: 20 },
    { 'building:levels': 4 },
    { height: null },
    { height: 12, height_verified: true },
  ].map((properties) => ({
    properties: { kind: 'building', ...properties },
    geometry: { type: 'Polygon' },
  }));
  const a = heightAudit(fs);
  assert.deepEqual([a.reported, a.estimated, a.missing, a.verified], [2, 1, 1, 1]);
  assert.equal(a.percent.missing, 25);
});
test('axial orientation bins wrap north and respect exact boundaries', () => {
  assert.deepEqual([0, 22.499, 22.5, 67.5, 112.5, 157.5, 179.99, 180, -1].map(orientationBin), [
    'N–S',
    'N–S',
    'NE–SW',
    'E–W',
    'NW–SE',
    'N–S',
    'N–S',
    'N–S',
    'N–S',
  ]);
  assert.equal(orientationBin(null), null);
});
test('nested scale counts deduplicate repeated sites/cuts and exclude synthetic cases', () => {
  const r = {
    caseUID: 'same-boundary',
    analysisProvenance: {
      street: {
        cuts: [
          { roadId: 'r', chainage: 0 },
          { roadId: 'r', chainage: 30 },
          { roadId: 'r', chainage: 50 },
        ],
      },
    },
  };
  const n = spatialTiers([
    r,
    structuredClone(r),
    { ...r, caseUID: 'synthetic', protocol: { syntheticBenchmark: true } },
  ]);
  assert.deepEqual([n.sites, n.streets, n.cuts, n.benchmarks], [1, 1, 3, 1]);
  assert.match(n.caption, /not independent/);
});
test('exact line intersections subtract holes and preserve the denominator independently of display samples', () => {
  const open = [[rect(0, -1, 100, 1), rect(40, -0.5, 60, 0.5)]],
    shadow = [[rect(0, -2, 30, 2)]],
    r = { a: [0, 0], b: [100, 0], length: 100 };
  assert.deepEqual(lineInMulti(r.a, r.b, open), [
    { lo: 0, hi: 0.4 },
    { lo: 0.6, hi: 1 },
  ]);
  const e = lineExposure(r, shadow, open);
  assert.equal(e.eligibleLength, 80);
  assert.equal(e.shadedLength, 30);
  assert.equal(e.fraction, 0.375);
  assert.equal(e.longestGap, 40);
});
test('sun gap joins only contiguous segments of the same source route and retains drawable geometry', () => {
  const routes = [
      { id: 'r/0', parentId: 'r', a: [0, 0], b: [10, 0], length: 10 },
      { id: 'r/1', parentId: 'r', a: [10, 0], b: [20, 0], length: 10 },
      { id: 's', parentId: 's', a: [20, 0], b: [30, 0], length: 10 },
    ],
    e = [{ sun: [{ lo: 0.5, hi: 1 }] }, { sun: [{ lo: 0, hi: 0.7 }] }, { sun: [{ lo: 0, hi: 1 }] }],
    gap = connectedSourceGapDetail(routes, e);
  assert.equal(gap.length, 12);
  assert.deepEqual(
    gap.pieces.map((p) => [p.a, p.b]),
    [
      [
        [5, 0],
        [10, 0],
      ],
      [
        [10, 0],
        [17, 0],
      ],
    ],
  );
  routes[1].a = [11, 0];
  assert.equal(connectedSourceGapDetail(routes, e).length, 10);
});
test('held-sample temporal duration includes the first interval; no daylight is undefined', () => {
  const times = [{ weight: 1 }, { weight: 1 }, { weight: 0.5 }];
  assert.equal(weightedShade([false, false, false], times, [true, true, true]).longestSun, 2.5);
  assert.equal(weightedShade([true], times.slice(0, 1), [false]).fraction, null);
});
test('Spearman handles ties and rejects constant/insufficient data; quartiles are interpolated', () => {
  assert.equal(
    spearman([
      { x: 1, y: 4 },
      { x: 2, y: 3 },
      { x: 2, y: 3 },
      { x: 3, y: 1 },
    ]),
    -1,
  );
  assert.equal(
    spearman([
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
    ]),
    null,
  );
  assert.equal(spearman([{ x: 1, y: 1 }]), null);
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  const groups = orientationStatistics(
    Array.from({ length: 6 }, (_, i) => ({
      orientation: 0,
      hw: i + 1,
      shadePercent: i * 10,
      caseUID: 'one',
      streetId: 'street',
    })),
  );
  assert.equal(groups[0].siteN, 1);
  assert.equal(groups[0].streetN, 1);
  assert.equal(groups[0].rho, 1);
  assert.ok(groups[0].fit);
  assert.equal(groups[1].fit, null);
});
test('LAST timestamp solves the solar-time equation across all five cities and DST dates', () => {
  for (const city of studyCities)
    for (const date of ['2026-03-08', '2026-06-21', '2026-11-01']) {
      const stamp = solarTimestamp(date, 12, city),
        utc = (stamp - Date.parse(date + 'T00:00:00Z')) / 3600000;
      assert.ok(Math.abs(utc + city.center[0] / 15 + equationOfTime(date, utc) / 60 - 12) < 1e-6);
      assert.ok(civilLabel(date, 12, city).length > 4);
    }
  const a = solarAt('2026-06-21', 12, study),
    b = solarAt('2026-06-21', 12, { ...study, tz: -8 });
  assert.ok(Math.abs(a.altitude - b.altitude) < 1e-8);
});
test('count imports preserve observed zero, reject blanks, invalid calendar dates and duplicate keys', () => {
  const header = 'segment_key,observed_count,duration_minutes,observation_date,source\n';
  assert.equal(parseCountsCSV(header + 'a,0,30,2026-06-21,"Manual, count"')[0].hourly, 0);
  for (const row of [
    'a,,30,2026-06-21,source',
    'a,2,0,2026-06-21,source',
    'a,2,30,2026-02-30,source',
    'a,-1,30,2026-06-21,source',
  ])
    assert.throws(() => parseCountsCSV(header + row));
  assert.throws(() => parseCountsCSV(header + 'a,1,60,2026-06-21,s\na,2,60,2026-06-21,s'));
});
test('movement calibration recovers a known scale but keeps unmeasured values labelled modelled', () => {
  const r = {
      features: [1, 2, 3, 4].map((value, i) => ({ properties: { segmentKey: String(i), value } })),
    },
    counts = [0, 1, 2].map((i) => ({ segment_key: String(i), hourly: (i + 1) * 2 })),
    fit = calibrateMovement(r, counts);
  assert.equal(fit.calibration.factor, 2);
  assert.equal(fit.calibration.trainingRMSE, 0);
  assert.equal(fit.features[3].properties.value, 8);
  assert.equal(fit.features[3].properties.observedHourly, null);
  assert.match(fit.status, /not observed/);
  assert.equal(calibrateMovement(r, counts.slice(0, 2)).calibration.matched, 2);
});
test('protocol hashes are canonical; self-contained import detects tampering and retains synthetic provenance', async () => {
  assert.equal(canonicalJSON({ b: 2, a: 1 }), canonicalJSON({ a: 1, b: 2 }));
  assert.equal(await snapshotHash({ a: 1, b: 2 }), await snapshotHash({ b: 2, a: 1 }));
  const s = fixture(),
    record = await researchProtocol(s),
    restored = await restoreResearchProtocol(record);
  assert.equal(restored.study.id, 'dubai');
  assert.equal(restored.studyProtocol.syntheticBenchmark, true);
  assert.equal(restored.data.metadata.benchmark, true);
  record.input.date = '2026-06-22';
  await assert.rejects(() => restoreResearchProtocol(record), /integrity/);
});
test('all-city source buffers expand computation without changing the selected case extent', () => {
  for (const city of studyCities) {
    const [x, y] = city.center,
      b = [y - 0.001, x - 0.001, y + 0.001, x + 0.001],
      q = bufferBBox(b, city);
    assert.ok(q[0] < b[0] && q[1] < b[1] && q[2] > b[2] && q[3] > b[3]);
    assert.deepEqual(b, [y - 0.001, x - 0.001, y + 0.001, x + 0.001]);
  }
});
test('raised roof shadow does not project an imaginary wall down to the ground', () => {
  const b = {
      id: 'canopy',
      height: 4,
      baseHeight: 3.8,
      bounds: [0, 0, 10, 10],
      rings: [rect(0, 0, 10, 10)],
    },
    shape = shadowFootprint([b], { altitude: 45, vector: [1, 0] }, rect(-100, -100, 100, 100));
  assert.ok(inMulti([-3, 5], shape));
  assert.ok(!inMulti([9, 5], shape));
  assert.ok(Math.abs(multiArea(shape) - 102) < 1e-6);
});
test('benchmark exact length shade remains bounded and source-height sensitivity is not a CI', () => {
  const s = fixture(),
    p = prepareShadeStudy({
      ...s,
      sourceData: s.raw,
      studyWindow: [8, 16],
      sensitivity: { enabled: true, storeyLow: 2.5, storeyHigh: 3.5, missingHigh: 30 },
    }),
    r = analyseShadeDay(p, s.date);
  assert.ok(Math.abs(r.totalLength - 220) < 0.01);
  assert.equal(r.timeBasis, 'Asia/Dubai');
  assert.ok(r.meanFraction >= 0 && r.meanFraction <= 1);
  assert.ok(r.spatialGapByTime.every((g) => g.pieces && g.metres >= 0));
  assert.ok(r.daylightHours <= 8.000001);
  assert.match(
    networkDataset({
      ...s,
      academicShadeRecords: [
        {
          caseId: 'qa',
          caseUID: 'qa',
          date: s.date,
          window: r.window,
          times: r.times,
          routes: r.routes,
        },
      ],
    }),
    /max_spatial_sun_gap_m/,
  );
});
test('street clear widths remain unknown without tags and known disjoint sidewalk intervals are explicit', () => {
  const a = streetDimensions({
    streetTags: { highway: 'residential' },
    profile: { length: 100 },
    hw: 1,
    width: 30,
    centerDistance: 50,
  });
  assert.equal(a.pedestrianWidth, null);
  assert.deepEqual(a.pedestrianIntervals, []);
  const b = streetDimensions({
    streetTags: {
      highway: 'residential',
      width: 10,
      sidewalk: 'both',
      'sidewalk:left:width': 3,
      'sidewalk:right:width': 2,
    },
    profile: { length: 100 },
    hw: 1,
    width: 30,
    centerDistance: 50,
  });
  assert.equal(b.pedestrianWidth, 5);
  assert.deepEqual(b.pedestrianIntervals, [
    { lo: 55, hi: 58 },
    { lo: 43, hi: 45 },
  ]);
  assert.equal(flowRegime({ hw: 1, crossSpeed: 0 }).name, 'Weak cross-canyon inflow');
});
test('controlled height test uses the same three cuts, reports seasonal deltas and leaves unknown pedestrian widths undefined', () => {
  const s = fixture(),
    context = { study, features: s.data.features, sourceFeatures: s.raw.features, boundary },
    sections = selectStreetSections(context),
    street = { date: s.date, sections };
  assert.equal(sections.length, 3);
  const result = testDesignScenario(
    context,
    street,
    { type: 'height', targetHW: 1.5 },
    { caseId: 'synthetic', solarWindow: [8, 16] },
  );
  assert.equal(result.results.length, 9);
  assert.equal(result.siteN, 1);
  assert.ok(result.results.every((r) => r.proposalHW > r.baselineHW));
  assert.ok(result.frames.some((f) => f.season === 'Winter'));
  assert.match(result.assumptions, /not CFD/);
  const unknown = structuredClone(street);
  unknown.sections.forEach((c) => (c.pedestrianIntervals = []));
  const noWidth = testDesignScenario(
    context,
    unknown,
    { type: 'height', targetHW: 1.5 },
    { caseId: 'synthetic', solarWindow: [8, 16] },
  );
  assert.ok(noWidth.results.every((r) => r.proposalShade === null));
});
test('LAST street frames have exact solar timestamps and never infer wind for missing forcing', () => {
  const s = fixture(),
    result = computeStreetStudy(
      { study, features: s.data.features, boundary },
      { date: s.date, timeBasis: 'LAST' },
      { error: 'Controlled no-weather fixture' },
    );
  const f = result.sections[0].frames.find((f) => f.hour === 12);
  assert.equal(f.timeBasis, 'LAST');
  assert.equal(f.timestamp, solarTimestamp(s.date, 12, study));
  assert.equal(f.wind.status, 'unavailable');
});
test('vector contours contain real vector paths, preserve source values and omit missing triangles', () => {
  const values = [0, 1, 0, 1],
    field = { width: 2, height: 2, values, legend: { min: 0, max: 1 } },
    paths = vectorContourPaths(field, { steps: 5 });
  assert.equal(paths.length, 5);
  assert.match(paths[2].path, /M/);
  assert.doesNotMatch(JSON.stringify(paths), /NaN|Infinity|data:image/);
  assert.deepEqual(values, [0, 1, 0, 1]);
});
test('difference legends use a zero-centred diverging domain', () => {
  const legend = contextLegend({
    id: 'shade-difference',
    isDifference: true,
    unit: 'percentage points',
    features: [{ properties: { value: -2 } }, { properties: { value: 5 } }],
  });
  assert.equal(legend.min, -5);
  assert.equal(legend.max, 5);
});

test('missing-height assumption envelope brackets the baseline and reports no fake confidence interval', () => {
  const s = fixture();
  for (const data of [s.data]) {
    delete data.features[0].properties.height;
    delete data.features[0].properties['building:levels'];
    data.features[0].properties.metrics.height.value = null;
  }
  assignHeights(s.data.features);
  const p = prepareShadeStudy({
      ...s,
      sourceData: s.raw,
      studyWindow: [8, 16],
      sensitivity: { storeyLow: 2.5, storeyHigh: 3.5, missingHigh: 60 },
    }),
    day = analyseShadeDay(p, s.date),
    band = shadeSensitivity(p, s.date, day);
  assert.ok(band.lower <= day.meanFraction && band.upper >= day.meanFraction);
  assert.ok(band.upper > band.lower);
  assert.match(band.kind, /not confidence/);
  assert.equal(day.window.hours, day.daylightHours);
});
test('canopy and opening tests compute finite seasonal deltas without changing the assessment cohort', () => {
  const s = fixture(),
    context = { study, features: s.data.features, sourceFeatures: s.raw.features, boundary },
    sections = selectStreetSections(context).map((s) => ({ ...s, ...streetDimensions(s) }));
  for (const options of [
    { type: 'canopy', canopyWidth: 3, canopyHeight: 3 },
    { type: 'opening', openingWidth: 15 },
  ]) {
    const result = testDesignScenario(context, { date: s.date, sections }, options, {
      caseId: 'qa',
      solarWindow: [8, 16],
    });
    assert.equal(result.results.length, 9);
    assert.ok(result.results.every((r) => Number.isFinite(r.shadeDelta)));
    assert.ok(
      result.results.every(
        (r) =>
          r.baselineShade >= 0 &&
          r.baselineShade <= 1 &&
          r.proposalShade >= 0 &&
          r.proposalShade <= 1,
      ),
    );
  }
});
test('night-only study window returns undefined exposure, not a false zero', () => {
  const s = fixture(),
    p = prepareShadeStudy({ ...s, studyWindow: [0, 2] }),
    day = analyseShadeDay(p, s.date);
  assert.equal(day.frames.length, 0);
  assert.equal(day.meanFraction, null);
  assert.equal(day.daylightHours, 0);
});

test('paper apparatus uses the actual drawing date and solar window rather than stale workspace controls', () => {
  const drawing = {
    title: 'Shade',
    width: 100,
    height: 100,
    svg: '<svg><path d="M0 0H100"/></svg>',
    studyDate: '2026-06-21',
    studyWindow: [8, 16],
    metricDenominator: 'Eligible line length (m)',
    apparatus: {
      caseId: 'QA',
      centroid: '0,0',
      date: '2026-11-01',
      time: 'wrong period',
      support: 'Reported100%',
      denominator: 'Generic',
      nested: 'Site N=1',
      method: 'QA',
    },
  };
  const page = layoutPrintPages(drawing)[0];
  assert.match(page.svg, /2026-06-21/);
  assert.doesNotMatch(page.svg, /wrong period|2026-11-01/);
  assert.match(page.svg, /Eligible line length/);
});
test('reported case centroid follows polygon area instead of a bounding-box centre', () => {
  const c = siteCentroid(
    [
      [55, 25],
      [55.003, 25],
      [55, 25.003],
      [55, 25],
    ],
    [55, 25],
  );
  assert.ok(Math.abs(c[0] - 55.001) < 1e-8 && Math.abs(c[1] - 25.001) < 1e-8);
});
