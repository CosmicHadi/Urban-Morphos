import { project, unproject, parseMetres } from './geometry.js';
export const WORKFLOW_VERSION = 'study-workflow-1';
export const defaults = Object.freeze({
  defaultHeight: 9,
  storeyHeight: 4,
  walkingSpeed: 80,
  interval: 60,
  solarWindow: [8, 16],
  coordinateSystem: 'EPSG:4326',
  workingCoordinates: 'Local metric projection',
});
export function workflow(state) {
  return (state.workflow ||= {
    version: WORKFLOW_VERSION,
    assumptions: structuredClone(defaults),
    corrections: [],
    assessments: [],
    periods: [],
    cases: [],
    runs: [],
    alternatives: [],
    calculationRevision: 0,
  });
}
const stable = (v) =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, stable(v[k])]),
        )
      : v;
export function calculationKey(state, options = {}) {
  const w = workflow(state);
  return JSON.stringify(
    stable({
      site: state.boundaryId,
      geometryRevision: state.revision,
      calculationRevision: w.calculationRevision,
      assumptions: w.assumptions,
      periods: w.periods,
      assessments: w.assessments,
      date: options.date || state.date,
      dates: options.dates || [options.date || state.date],
      location: options.location || state.study?.center,
      alternative: options.alternative || null,
      method: WORKFLOW_VERSION,
    }),
  );
}
export function invalidateWorkflow(state, reason) {
  const w = workflow(state);
  w.calculationRevision++;
  w.invalidatedBecause = reason;
  for (const run of w.runs) if (run.status === 'Complete') run.status = 'Recalculate';
  documentEvent('urban-workflow-update');
}
export function documentEvent(name) {
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(name));
}
export function runStatus(state, run) {
  return !run
    ? 'Not started'
    : run.status === 'In progress'
      ? 'In progress'
      : run.key === calculationKey(state, run.options) && run.status === 'Complete'
        ? 'Complete'
        : 'Recalculate';
}
export function rebaseRestoredRuns(state, previousRevision) {
  for (const r of workflow(state).runs || []) {
    if (r.status !== 'Complete') continue;
    try {
      const key = JSON.parse(r.key);
      if (key.geometryRevision === previousRevision) {
        key.geometryRevision = state.revision;
        r.key = JSON.stringify(stable(key));
      }
    } catch {
      r.status = 'Recalculate';
    }
  }
}
export function validateAssumptions(value) {
  const next = { ...defaults, ...value };
  for (const [key, lo, hi] of [
    ['defaultHeight', 0.1, 500],
    ['storeyHeight', 1.8, 8],
    ['walkingSpeed', 10, 200],
    ['interval', 10, 180],
  ])
    if (!Number.isFinite(next[key]) || next[key] < lo || next[key] > hi)
      throw Error('Invalid ' + key + ' input setting.');
  if (
    next.solarWindow?.length !== 2 ||
    !next.solarWindow.every(Number.isFinite) ||
    next.solarWindow[0] < 0 ||
    next.solarWindow[1] > 24 ||
    next.solarWindow[0] >= next.solarWindow[1]
  )
    throw Error('Choose an increasing solar-time window within 00:00–24:00.');
  if (next.coordinateSystem !== 'EPSG:4326')
    throw Error(
      'Import geometry in EPSG:4326; working dimensions use the local metric projection.',
    );
  return next;
}
export function applyAssumptions(state, value) {
  const w = workflow(state),
    before = w.assumptions,
    next = validateAssumptions(value);
  if (JSON.stringify(stable(before)) === JSON.stringify(stable(next))) return false;
  w.assumptions = next;
  const heightChanged =
    before.defaultHeight !== next.defaultHeight || before.storeyHeight !== next.storeyHeight;
  if (heightChanged && state.data?.features) {
    w.heightPolicyConfigured = true;
    w.originalData ||= state.data;
    state.data = {
      ...state.data,
      features: state.data.features.map((f) => {
        const p = f.properties || {};
        if (p.kind !== 'building' || (parseMetres(p.height) > 0 && !p.sourceHeightMissing))
          return f;
        const levels = Number(p['building:levels']),
          height = levels > 0 ? levels * next.storeyHeight : next.defaultHeight;
        return {
          ...f,
          properties: {
            ...p,
            displayHeight: height,
            heightBasis: 'configured-default',
            metrics: {
              ...p.metrics,
              height: {
                value: height,
                unit: 'm',
                method: 'Configured default; source tags preserved',
              },
            },
          },
        };
      }),
    };
    state.revision++;
  }
  w.corrections.push({
    kind: 'assumptions',
    before,
    after: next,
    at: new Date().toISOString(),
    evidence: 'assumed',
  });
  if (state.studyProtocol) state.studyProtocol.solarWindow = [...next.solarWindow];
  invalidateWorkflow(state, 'Calculation input settings changed');
  return true;
}
export function correctFeature(state, id, field, value, evidence = 'observed') {
  if (!['height', 'width', 'building:levels', 'building:use'].includes(field))
    throw Error('Unsupported correction field.');
  if (!['observed', 'scheduled', 'assumed'].includes(evidence))
    throw Error('Choose correction evidence.');
  const numeric = field !== 'building:use',
    v = numeric ? Number(value) : String(value).trim();
  if (numeric && (!Number.isFinite(v) || v <= 0 || v > 10000))
    throw Error('Enter a valid positive dimension.');
  const w = workflow(state),
    found = state.data.features.find((f) => String(f.id) === String(id));
  if (!found) throw Error('Choose an existing mapped feature.');
  w.originalData ||= state.data;
  state.data = {
    ...state.data,
    features: state.data.features.map((f) => {
      if (f !== found) return f;
      const p = { ...f.properties, [field]: v, correctionEvidence: evidence };
      if (field === 'height') {
        p.displayHeight = v;
        p.sourceHeightEstimated = evidence === 'assumed';
        p.heightStatus = evidence === 'assumed' ? 'Estimated' : 'Corrected';
        p.metrics = {
          ...p.metrics,
          height: { value: v, unit: 'm', method: 'User correction (' + evidence + ')' },
        };
      }
      return { ...f, properties: p };
    }),
  };
  w.corrections.push({
    featureId: id,
    field,
    before: found.properties?.[field] ?? null,
    after: v,
    evidence,
    at: new Date().toISOString(),
  });
  state.revision++;
  invalidateWorkflow(state, 'Mapped input corrected');
}
export function relocateStudy(input, location) {
  if (!location?.center?.every(Number.isFinite)) throw Error('Reference location is invalid.');
  const original = input.study.center,
    move = (p) => unproject(project(p, original), location.center),
    coordinates = (v) => (typeof v[0] === 'number' ? move(v) : v.map(coordinates)),
    data = (d) => ({
      ...d,
      features: d.features.map((f) => ({
        ...f,
        geometry: f.geometry
          ? { ...f.geometry, coordinates: coordinates(f.geometry.coordinates) }
          : null,
      })),
    });
  return {
    ...input,
    study: { ...input.study, ...location },
    data: data(input.data),
    sourceData: data(input.sourceData || input.data),
    boundary: input.boundary.map(move),
    originalLocation: original,
  };
}
export function periodHours(period) {
  const hour = (v) =>
    /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v)
      ? Number(v.slice(0, 2)) + Number(v.slice(3)) / 60
      : NaN;
  const start = hour(period.start),
    end = hour(period.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 24 || end <= start)
    throw Error('Use a same-day activity period with an end after its start.');
  return [start, end];
}
export function compareRuns(a, b) {
  const differences = [];
  for (const key of [
    'date',
    'dates',
    'interval',
    'timeBasis',
    'solarWindow',
    'method',
    'outputScope',
    'assessmentDefinition',
    'assumptions',
  ])
    if (JSON.stringify(stable(a?.settings?.[key])) !== JSON.stringify(stable(b?.settings?.[key])))
      differences.push(key);
  if (JSON.stringify(a?.location) !== JSON.stringify(b?.location)) differences.push('location');
  if (a?.extentKey !== b?.extentKey) differences.push('extent');
  return { compatible: !differences.length, differences };
}
export function observedGuidance(runs) {
  const valid = runs.filter(
    (r) => r.status === 'Complete' && Number.isFinite(r.metrics?.shadePercent),
  );
  return valid.map((r) => ({
    runId: r.id,
    label: r.label,
    date: r.settings?.date,
    shade: r.metrics.shadePercent,
    hw: r.metrics.hwRange || null,
    coverage: r.metrics.coveragePercent ?? null,
    conditions: r.settings,
    claim:
      'Observed configuration under the recorded settings; not a universal optimum or causal effect.',
  }));
}
