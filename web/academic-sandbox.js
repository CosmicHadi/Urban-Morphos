import { sectionShadowVolume } from './section-shadow-volume.js';
import { sourceBuildings, shadowFootprint, shadeTimes, shadeDaylight } from './shade-engine.js';
import { solarAt } from './map-model.js';
import { project, unproject, parseMetres } from './geometry.js';
import {
  lineInMulti,
  mergeIntervals,
  subtractIntervals,
  intersectIntervals,
  intervalLength,
} from './line-exposure.js';
import { flowRegime } from './academic-protocol.js';
const pc = () => globalThis.polygonClipping;
function rectangle(section, lo, hi, halfLength, origin) {
  const centre = project(section.center, origin),
    t = section.tangent,
    axis = section.axis,
    at = (x, y) =>
      unproject([centre[0] + axis[0] * x + t[0] * y, centre[1] + axis[1] * x + t[1] * y], origin);
  return [
    [lo, -halfLength],
    [hi, -halfLength],
    [hi, halfLength],
    [lo, halfLength],
    [lo, -halfLength],
  ].map(([x, y]) => at(x, y));
}
function flankIDs(cuts) {
  return new Set(
    cuts.flatMap((c) => {
      const left = c.profile.buildings
          .filter((b) => b.hi <= c.centerDistance + 0.01)
          .sort((a, b) => b.hi - a.hi)[0],
        right = c.profile.buildings
          .filter((b) => b.lo >= c.centerDistance - 0.01)
          .sort((a, b) => a.lo - b.lo)[0];
      return [left?.id, right?.id].filter((v) => v !== undefined);
    }),
  );
}
function modifySource(context, cuts, options) {
  const source = structuredClone(context.sourceFeatures || context.features),
    ids = flankIDs(cuts),
    reference = cuts[0],
    width = reference.facadeWidth || reference.width;
  if (options.type === 'height') {
    if (!(width > 0 && options.targetHW > 0 && options.targetHW <= 5))
      throw Error('A supported façade gap and a stated H/W target0–5 are required.');
    const height = width * options.targetHW;
    return source.map((f) =>
      ids.has(f.id)
        ? {
            ...f,
            properties: {
              ...f.properties,
              height,
              displayHeight: height,
              heightProxy: false,
              scenario: true,
              sourceHeightMethod:
                'Controlled test: common flank height from first-cut façade gap × target H/W',
            },
          }
        : f,
    );
  }
  if (options.type === 'opening') {
    if (!(options.openingWidth >= 3 && options.openingWidth <= 50))
      throw Error('Set an opening width between3and50m.');
    const ring = rectangle(
      cuts[1] || reference,
      -150,
      150,
      options.openingWidth / 2,
      context.study.center,
    );
    return source.flatMap((f) => {
      if (!ids.has(f.id) || !['Polygon', 'MultiPolygon'].includes(f.geometry.type)) return [f];
      const shape = pc().difference(
        f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates,
        [ring],
      );
      return shape.length
        ? [
            {
              ...f,
              properties: { ...f.properties, scenario: true },
              geometry: { type: 'MultiPolygon', coordinates: shape },
            },
          ]
        : [];
    });
  }
  if (options.type === 'canopy') {
    if (
      !(
        options.canopyWidth > 0 &&
        options.canopyWidth <= 10 &&
        options.canopyHeight >= 2 &&
        options.canopyHeight <= 8
      )
    )
      throw Error('State a canopy width0–10m and height2–8m.');
    return [
      ...source,
      ...cuts.map((c, i) => {
        const start = (c.streetInterval?.lo ?? c.centerDistance) - c.centerDistance;
        return {
          type: 'Feature',
          id: 'test-canopy-' + i,
          properties: {
            kind: 'building',
            building: 'roof',
            height: options.canopyHeight,
            min_height: options.canopyHeight - 0.2,
            scenario: true,
            scenario_canopy: true,
          },
          geometry: {
            type: 'Polygon',
            coordinates: [
              rectangle(c, start, start + options.canopyWidth, 10, context.study.center),
            ],
          },
        };
      }),
    ];
  }
  throw Error('Choose a controlled geometric test.');
}
function scenarioSections(source, cuts, origin) {
  const buildings = source.flatMap((f) =>
      f.geometry?.type === 'MultiPolygon'
        ? f.geometry.coordinates.map((coordinates, i) => ({
            ...f,
            id: f.id + '/piece-' + i,
            geometry: { type: 'Polygon', coordinates },
          }))
        : [f],
    ),
    model = sourceBuildings(buildings, origin);
  return cuts.map((c) => {
    const slices = model
        .filter((b) => !buildings.find((f) => f.id === b.id)?.properties.scenario_canopy)
        .flatMap((b) =>
          lineInMulti(c.localStart, c.localEnd, [b.rings]).map((s) => ({
            id: b.id,
            lo: s.lo * c.profile.length,
            hi: s.hi * c.profile.length,
            height: b.height || null,
            baseHeight: b.baseHeight,
          })),
        )
        .sort((a, b) => a.lo - b.lo),
      left = slices.filter((s) => s.hi <= c.centerDistance + 0.01).sort((a, b) => b.hi - a.hi)[0],
      right = slices.find((s) => s.lo >= c.centerDistance - 0.01),
      width = left && right ? right.lo - left.hi : null,
      height = left?.height && right?.height ? (left.height + right.height) / 2 : null;
    return {
      ...c,
      facadeWidth: width,
      width,
      hw: width > 0 && height > 0 ? height / width : null,
      profile: { ...c.profile, buildings: slices },
      height,
    };
  });
}
export function testDesignScenario(context, streetStudy, options, protocol, progress = () => {}) {
  if (!streetStudy?.sections?.length) throw Error('Run the three-cut street study first.');
  const cuts = streetStudy.sections,
    source = context.sourceFeatures || context.features,
    proposed = modifySource(context, cuts, options),
    sourceModels = [source, proposed].map((fs) => {
      const normalized = fs.flatMap((f) =>
        f.geometry?.type === 'MultiPolygon'
          ? f.geometry.coordinates.map((coordinates, i) => ({
              ...f,
              id: f.id + '/piece-' + i,
              geometry: { type: 'Polygon', coordinates },
            }))
          : [f],
      );
      return sourceBuildings(normalized, context.study.center);
    }),
    modifiedCuts = scenarioSections(proposed, cuts, context.study.center),
    allPoints = cuts.flatMap((c) => c.window || [c.localStart, c.localEnd]),
    x = allPoints.map((p) => p[0]),
    y = allPoints.map((p) => p[1]),
    ring = [
      [Math.min(...x), Math.min(...y)],
      [Math.max(...x), Math.min(...y)],
      [Math.max(...x), Math.max(...y)],
      [Math.min(...x), Math.max(...y)],
      [Math.min(...x), Math.min(...y)],
    ],
    year = protocol.studyYear || String(streetStudy.date).slice(0, 4),
    days = [
      ['Summer', year + '-06-21'],
      ['Equinox', year + '-03-20'],
      ['Winter', year + '-12-21'],
    ],
    results = [],
    frames = [];
  let done = 0;
  for (const [season, date] of days) {
    const daylight = shadeDaylight(date, context.study),
      window = protocol.solarWindow || [8, 16],
      times = shadeTimes(
        Math.max(window[0], daylight.start),
        Math.max(Math.max(window[0], daylight.start), Math.min(window[1], daylight.end)),
        60,
      ),
      values = [[], []];
    for (let version = 0; version < 2; version++) {
      for (const time of times) {
        const solar = solarAt(date, time.hour, context.study),
          shadow = shadowFootprint(sourceModels[version], solar, ring);
        values[version].push(
          cuts.map((c, i) => {
            const eligible = c.pedestrianIntervals?.length
                ? c.pedestrianIntervals
                : options.assumedPedWidth > 0 && c.streetInterval
                  ? [
                      {
                        lo: c.streetInterval.lo,
                        hi: Math.min(
                          c.streetInterval.hi,
                          c.streetInterval.lo + options.assumedPedWidth,
                        ),
                      },
                    ]
                  : [],
              s = lineInMulti(c.localStart, c.localEnd, shadow).map((p) => ({
                lo: p.lo * c.profile.length,
                hi: p.hi * c.profile.length,
              })),
              shaded = intersectIntervals(eligible, s),
              den = intervalLength(eligible),
              fraction = den ? intervalLength(shaded) / den : null;
            frames.push({
              season,
              version,
              cut: i,
              hour: time.hour,
              section: version ? modifiedCuts[i] : c,
              frame: {
                date,
                timeBasis: 'LAST',
                hour: time.hour,
                label: time.hour.toFixed(1) + ' LAST',
                timestamp: date + ':' + time.hour,
                solar,
                sun: solar,
                shadowVolume: sectionShadowVolume(
                  version ? modifiedCuts[i] : c,
                  solar,
                  sourceModels[version],
                ),
                shadeIntervals: s,
                shadedFraction: fraction,
                facadeShadows: [],
                wind: { cells: [] },
              },
            });
            return fraction;
          }),
        );
      }
      progress(++done, 6);
    }
    for (let i = 0; i < cuts.length; i++) {
      const average = (version) => {
        let n = 0,
          d = 0;
        for (let t = 0; t < times.length; t++)
          if (Number.isFinite(values[version][t][i])) {
            n += values[version][t][i] * times[t].weight;
            d += times[t].weight;
          }
        return d ? n / d : null;
      };
      const baseline = average(0),
        proposal = average(1);
      results.push({
        season,
        date,
        cut: i + 1,
        baselineShade: baseline,
        proposalShade: proposal,
        shadeDelta: baseline !== null && proposal !== null ? (proposal - baseline) * 100 : null,
        winterSolarAccessDelta:
          season === 'Winter' && baseline !== null && proposal !== null
            ? (baseline - proposal) * 100
            : null,
        baselineHW: cuts[i].hw,
        proposalHW: modifiedCuts[i].hw,
        baselineRegime: flowRegime({ hw: cuts[i].hw }).name,
        proposalRegime: flowRegime({ hw: modifiedCuts[i].hw }).name,
      });
    }
  }
  return {
    caseId: protocol.caseId,
    options,
    results,
    frames,
    cutCount: cuts.length,
    siteN: protocol.syntheticBenchmark ? 0 : 1,
    syntheticBenchmark: !!protocol.syntheticBenchmark,
    modifiedFeatureIds: [...flankIDs(cuts)],
    assumptions:
      'Controlled geometry only. Baseline/proposed use the same pedestrian assessment intervals, source snapshot, solar window and time samples. Supplied widths are preferred; an explicitly entered specified left-frontage width is a scenario, not surveyed data. Summer/winter are reference dates for these northern-hemisphere cases. Wind delta is a ratio-regime heuristic, not CFD or thermal comfort. No feasibility, ownership or planning approval is implied.',
  };
}
