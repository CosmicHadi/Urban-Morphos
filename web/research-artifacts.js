import { ensureStudyProtocol } from './research-contract.js';
const definition = (key, label, unit, method) => ({
  key,
  label,
  unit,
  method,
  status: 'modelled',
  design:
    'Compare matched study dates, sources and supported samples. Treat this as evidence for a design option, not a causal optimum.',
});
export const artifactMetricDefinitions = [
  definition(
    'pedestrian_shade_percent',
    'Pedestrian shade · study day',
    '%',
    'Completed shade study: pedestrian length × sampled daylight duration shaded fraction.',
  ),
  definition(
    'ground_shade_percent',
    'Open-ground shade · study day',
    '%',
    'Completed shade study: time-weighted shaded open-ground area / supported open-ground area.',
  ),
  definition(
    'shade_daylight_hours',
    'Shade-study daylight',
    'h',
    'Actual geometric sunrise–sunset window of the completed study.',
  ),
  definition(
    'canyon_hw_min',
    'Observed canyon H/W minimum',
    'ratio',
    'Minimum supported H/W among the completed pedestrian study segments.',
  ),
  definition(
    'canyon_hw_max',
    'Observed canyon H/W maximum',
    'ratio',
    'Maximum supported H/W among the completed pedestrian study segments.',
  ),
  definition(
    'climate_temperature_mean',
    'Climate-period mean air temperature',
    '°C',
    'Mean supported hourly temperatures from the loaded EPW/ERA5 baseline; period/source retained.',
  ),
  definition(
    'climate_wind_mean',
    'Climate-period regional wind',
    'm/s',
    'Mean supported regional hourly wind from the loaded climate baseline, not pedestrian wind.',
  ),
  ...[1, 2, 3].flatMap((i) => [
    definition(
      'cut_' + i + '_hw',
      'Street cut ' + i + ' · H/W',
      'ratio',
      'Supported façade height / façade gap at the saved measured cut.',
    ),
    definition(
      'cut_' + i + '_shade_noon',
      'Street cut ' + i + ' · noon shade',
      '%',
      'Completed street study: solar12:00 ground-shaded fraction (civil-time studies labelled separately) at the measured cut; not whole-day comfort.',
    ),
  ]),
];
const finite = Number.isFinite,
  mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
export const artifactSiteKey = (state) => state.boundaryId + ':' + state.revision;
export function recordResearchArtifact(state, kind, result, prepared) {
  const key = artifactSiteKey(state);
  if (state.researchArtifacts?.siteKey !== key)
    state.researchArtifacts = { siteKey: key, values: {}, coverage: {}, provenance: {} };
  const a = state.researchArtifacts;
  if (kind === 'shade') {
    state.exposureLookup = {
      segmentIDs: (result.routes || []).map((r) => r.id),
      times: (result.times || []).map((t) => t.hour),
      values: new Float32Array(
        (result.routes || []).flatMap((r) => (r.atTime || []).map((v) => (v === null ? NaN : v))),
      ),
      stride: result.times?.length || 0,
      unit: 'shaded eligible length fraction',
      timeBasis: 'LAST',
    };
    const protocol = ensureStudyProtocol(state);
    state.academicShadeRecords = (state.academicShadeRecords || []).filter(
      (r) => r.caseUID === protocol.caseUID && r.date !== result.date,
    );
    state.academicShadeRecords.push({
      caseId: protocol.caseId,
      caseUID: protocol.caseUID,
      date: result.date,
      window: result.window,
      times: result.times,
      heightSupport: prepared?.buildings.length
        ? (prepared.supported / prepared.buildings.length) * 100
        : 0,
      routes: result.routes,
      longestSpatialGapMetres: result.longestSpatialGapMetres,
      sensitivity: result.sensitivity,
      timeBasis: 'LAST',
    });
    state.latestShadeStudy = { prepared, result };
    a.values.pedestrian_shade_percent = finite(result.meanFraction)
      ? result.meanFraction * 100
      : null;
    a.values.ground_shade_percent = finite(result.areaMean) ? result.areaMean * 100 : null;
    a.values.shade_daylight_hours = result.daylightHours;
    a.coverage.shade_daylight_hours = 100;
    const ranges = (result.streetGroups || []).flatMap((g) => [g.hwMin, g.hwMax]).filter(finite);
    a.values.canyon_hw_min = ranges.length ? Math.min(...ranges) : null;
    a.values.canyon_hw_max = ranges.length ? Math.max(...ranges) : null;
    const coverage = prepared?.buildings.length
      ? (prepared.supported / prepared.buildings.length) * 100
      : 0;
    for (const key of [
      'pedestrian_shade_percent',
      'ground_shade_percent',
      'canyon_hw_min',
      'canyon_hw_max',
    ])
      a.coverage[key] = coverage;
    a.provenance.shade = {
      shadeSources: prepared?.settings.shadeSources || 'buildings',
      sourceSupport: prepared?.sourceSupport
        ? 'Supported overhead ' +
          prepared.sourceSupport.overheadSupported +
          '/' +
          prepared.sourceSupport.overheadCandidates +
          '; dimensioned crowns ' +
          prepared.sourceSupport.treeSupported +
          '/' +
          prepared.sourceSupport.treeCandidates
        : 'Not supplied',
      date: result.date,
      intervalMinutes: prepared?.settings.interval,
      source: prepared?.source?.source || 'Loaded geometry',
      caseId: ensureStudyProtocol(state).caseId,
      timeBasis: 'LAST',
      window: result.window,
      denominator: result.pedestrianDenominator,
      groundDenominator: result.groundDenominator,
      sensitivity: result.sensitivity || null,
      method:
        'Exact line/polygon intersection; time-weighted samples; unknown-height occlusion unresolved in baseline.',
    };
  }
  if (kind === 'street') {
    for (const [i, s] of result.sections.entries()) {
      const noon = s.frames.reduce(
        (best, f) => (Math.abs(f.hour - 12) < Math.abs((best?.hour ?? Infinity) - 12) ? f : best),
        null,
      );
      a.values['cut_' + (i + 1) + '_hw'] = s.hw;
      a.values['cut_' + (i + 1) + '_shade_noon'] = finite(noon?.shadedFraction)
        ? noon.shadedFraction * 100
        : null;
      a.coverage['cut_' + (i + 1) + '_hw'] = finite(s.hw) ? 100 : 0;
      a.coverage['cut_' + (i + 1) + '_shade_noon'] = s.missingHeights
        ? 0
        : finite(noon?.shadedFraction)
          ? 100
          : 0;
    }
    a.provenance.street = {
      date: result.date,
      street: result.sections[0]?.name,
      spacing: result.spacing,
      timeBasis: result.timeBasis || 'civil',
      cuts: result.sections.map((s) => ({
        chainage: s.chainage,
        roadId: s.roadId,
        start: s.start,
        end: s.end,
        center: s.center,
        widths: { facade: s.facadeWidth, road: s.roadWidth, pedestrian: s.pedestrianWidth },
      })),
      weatherSource: result.source,
      method:
        'Three repeated cuts on one street; solar noon (LAST) when stated; wind uncalibrated 2D screening. Repeated cuts are nested within one street.',
    };
  }
  a.records = state.academicShadeRecords || [];
  a.updatedAt = Date.now();
  globalThis.document?.dispatchEvent(new Event('urban-research-update'));
}
export function availableResearchArtifacts(state) {
  const stored =
      state.researchArtifacts?.siteKey === artifactSiteKey(state)
        ? state.researchArtifacts
        : { values: {}, coverage: {}, provenance: {} },
    a = {
      values: { ...stored.values },
      coverage: { ...stored.coverage },
      provenance: { ...stored.provenance },
    };
  const climate = state.climate;
  if (climate?.rows?.length) {
    a.values.climate_temperature_mean = mean(climate.rows.map((r) => r.temperature).filter(finite));
    a.values.climate_wind_mean = mean(climate.rows.map((r) => r.speed).filter(finite));
    a.coverage.climate_temperature_mean =
      (climate.rows.filter((r) => finite(r.temperature)).length / climate.rows.length) * 100;
    a.coverage.climate_wind_mean =
      (climate.rows.filter((r) => finite(r.speed)).length / climate.rows.length) * 100;
    a.provenance.climate = {
      source: climate.source,
      period: climate.year,
      kind: climate.kind,
      station: climate.station,
    };
  }
  a.records = state.academicShadeRecords || [];
  return a;
}
