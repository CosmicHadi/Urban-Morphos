import { walkable } from './network.js';
import { orientationBin } from './academic-protocol.js';
import { ensureStudyProtocol } from './research-contract.js';
import { assertSiteScope } from './site-policy.js';
export function canonicalJSON(value) {
  if (Array.isArray(value))
    return '[' + value.map((v) => canonicalJSON(v === undefined ? null : v)).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonicalJSON(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export async function snapshotHash(value) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalJSON(value)),
  );
  return [...new Uint8Array(bytes)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
export async function researchProtocol(state) {
  const protocol = structuredClone(ensureStudyProtocol(state)),
    input = {
      study: structuredClone(state.study),
      boundary: structuredClone(state.boundary),
      data: structuredClone(state.data),
      sourceData: structuredClone(state.raw?.features?.length ? state.raw : state.data),
      date: state.date,
    },
    sourceSnapshotHash = await snapshotHash(input);
  const record = {
    schema: 'urban-morphos-protocol-1',
    application: 'Urban Morphos',
    protocol: { ...protocol, randomSeed: protocol.randomSeed ?? 17, sourceSnapshotHash },
    input,
    artifacts: structuredClone(state.researchArtifacts || null),
    analysisEvidence: structuredClone(state.analysisEvidence || null),
    countCalibration: structuredClone(state.flowCalibration?.rows || []),
    routeDesign:
      state.routeDesignComparison &&
      state.routeDesignComparisonSiteKey === state.boundaryId + ':' + state.revision
        ? {
            date: state.routeDesignComparison.date,
            routeId: state.routeDesignComparison.routeId,
            options: structuredClone(state.routeDesignComparison.options),
            seasons: structuredClone(state.routeDesignComparison.seasons),
            method: state.routeDesignComparison.method,
          }
        : null,
    designTest: state.designTestResult
      ? {
          options: structuredClone(state.designTestResult.options),
          results: structuredClone(state.designTestResult.results),
        }
      : null,
    workspace: {
      section: state.researchSection || 'setup',
      tool: state.researchTool || 'setup',
      projection: state.projection || 'plan',
      windDate: state.windDate || null,
      selectedCut: state.selectedCut || 0,
    },
    annotations: String(protocol.annotations || ''),
  };
  return { ...record, recordHash: await snapshotHash(record) };
}
export async function restoreResearchProtocol(record) {
  if (record.schema !== 'urban-morphos-protocol-1')
    throw Error('Unsupported analysis configuration.');
  const { recordHash, ...unsigned } = record;
  if (!recordHash || (await snapshotHash(unsigned)) !== recordHash)
    throw Error('Protocol integrity review failed: file content differs from its recorded hash.');
  if ((await snapshotHash(record.input)) !== record.protocol.sourceSnapshotHash)
    throw Error('Input snapshot hash does not match.');
  assertSiteScope(record.input.boundary, record.input.study.id);
  if (
    !Array.isArray(record.input.sourceData?.features) ||
    record.input.sourceData.features.length > 100000
  )
    throw Error('Unsupported source geometry size.');
  validateProtocolParameters(record.protocol, record.input);
  if (
    record.countCalibration &&
    (!Array.isArray(record.countCalibration) ||
      record.countCalibration.length > 50000 ||
      record.countCalibration.some(
        (r) =>
          typeof r.segment_key !== 'string' ||
          !Number.isFinite(r.hourly) ||
          r.hourly < 0 ||
          !r.source,
      ))
  )
    throw Error('Invalid count calibration records.');
  return {
    researchProtocolImport: true,
    application: 'UrbanMorphos',
    version: 2,
    study: record.input.study,
    boundary: record.input.boundary,
    data: record.input.sourceData,
    date: record.input.date,
    hour: 12,
    studyProtocol: record.protocol,
    researchArtifacts: record.artifacts,
    countCalibration: record.countCalibration || [],
    designTest: record.designTest,
    analysisEvidence: record.analysisEvidence,
    workspace: record.workspace,
    annotations: record.annotations,
  };
}
const quote = (v) => {
  const s = String(v ?? '');
  return (
    '"' +
    (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""') +
    '"'
  );
};
export const csv = (rows) => '\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n');
export function networkDataset(state) {
  const records = state.academicShadeRecords || [],
    header = [
      'case_id',
      'case_uid',
      'city',
      'date',
      'time_basis',
      'solar_window',
      'source_street_id',
      'segment_id',
      'length_m',
      'orientation_deg',
      'orientation_bin',
      'supported_height_m',
      'facade_gap_m',
      'ped_clear_width_m',
      'h_w',
      'daily_length_time_shade_percent',
      'max_spatial_sun_gap_m',
      'mean_shade_hours',
      'height_support_percent',
      'connectivity_access_scenario',
      'sampled_Sp_percent_by_LAST_hour',
    ];
  const fallback = records.length
    ? []
    : (state.data?.features || [])
        .filter((f) => f.geometry?.type === 'LineString' && walkable(f.properties))
        .map((f) => {
          const p = ensureStudyProtocol(state),
            m = f.properties.metrics || {};
          return [
            p.caseId,
            p.caseUID,
            state.study.name,
            null,
            'LAST',
            JSON.stringify(p.solarWindow),
            f.properties.parentId || f.id,
            f.id,
            m.length?.value,
            m.orientation?.value,
            orientationBin(m.orientation?.value),
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            '[]',
          ];
        });
  return csv([
    header,
    ...fallback,
    ...records.flatMap((record) =>
      record.routes.map((r) => [
        record.caseId,
        record.caseUID,
        state.study.name,
        record.date,
        'LAST',
        JSON.stringify(record.window),
        r.parentId,
        r.id,
        r.sampledLength,
        r.orientation,
        r.bucket,
        r.height,
        r.canyonWidth,
        r.pedestrianWidth ?? null,
        r.hw,
        r.fraction === null ? null : r.fraction * 100,
        r.longestGapMetres,
        r.hours,
        record.heightSupport,
        r.accessScore ?? null,
        JSON.stringify(
          record.times.map((t, i) => ({
            LAST: t.hour,
            shadePercent: r.atTime[i] === null ? null : r.atTime[i] * 100,
          })),
        ),
      ]),
    ),
  ]);
}
export function sectionDataset(state) {
  const s = state.researchStreet,
    p = ensureStudyProtocol(state);
  return csv([
    [
      'case_id',
      'city',
      'street_id',
      'cut_id',
      'chainage_m',
      'spacing_m',
      'orientation_deg',
      'facade_gap_m',
      'carriageway_width_m',
      'ped_clear_width_m',
      'h_w',
      'date',
      'time_basis',
      'frame_hour',
      'shade_fraction',
      'pedestrian_shade_fraction',
      'cross_wind_m_s',
      'airflow_regime',
      'nested_scale',
    ],
    ...(s?.sections || []).flatMap((c) =>
      c.frames.map((f) => [
        p.caseId,
        state.study.name,
        c.surveyId,
        c.id,
        c.chainage,
        s.spacing,
        c.roadBearing,
        c.facadeWidth,
        c.roadWidth,
        c.pedestrianWidth,
        c.hw,
        s.date,
        s.timeBasis || 'civil',
        f.hour,
        f.shadedFraction,
        f.pedestrianShadedFraction ?? null,
        f.wind?.crossSpeed,
        f.regime?.name || null,
        'one selected site / one street / repeated cuts and times',
      ]),
    ),
  ]);
}

export function validateProtocolParameters(protocol, input) {
  const window = protocol?.solarWindow;
  if (
    !Array.isArray(window) ||
    window.length !== 2 ||
    !window.every(Number.isFinite) ||
    window[0] < 0 ||
    window[1] > 24 ||
    window[1] <= window[0]
  )
    throw Error('Invalid LAST study window.');
  const rules = protocol.sensitivity;
  if (
    rules &&
    (![rules.storeyLow, rules.storeyHigh, rules.missingHigh].every(Number.isFinite) ||
      rules.storeyLow < 2 ||
      rules.storeyHigh > 6 ||
      rules.storeyLow > rules.storeyHigh ||
      rules.missingHigh < 3 ||
      rules.missingHigh > 300)
  )
    throw Error('Invalid height sensitivity input settings.');
  if (
    rules &&
    ((rules.providerLowFactor ?? 0.8) < 0.1 ||
      (rules.providerLowFactor ?? 0.8) > 1 ||
      (rules.providerHighFactor ?? 1.2) < 1 ||
      (rules.providerHighFactor ?? 1.2) > 3)
  )
    throw Error('Invalid provider-height sensitivity bracket.');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
    !Number.isFinite(Date.parse(input.date + 'T00:00:00Z')) ||
    new Date(input.date + 'T00:00:00Z').toISOString().slice(0, 10) !== input.date
  )
    throw Error('Invalid study date.');
  if (!input.study.center?.every(Number.isFinite) || input.study.center.length !== 2)
    throw Error('Invalid study origin.');
}
