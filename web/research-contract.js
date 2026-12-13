import {
  ACADEMIC_VERSION,
  caseStudyID,
  caseStudyUID,
  heightAudit,
  variablePipeline,
} from './academic-protocol.js';
import { boundaryArea } from './boundary.js';
import { parseMetres } from './geometry.js';
export const APP_VERSION = '4.0.0',
  METHOD_VERSION = ACADEMIC_VERSION;
export const escapeHTML = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const researchQuestions = {
  program: 'How are recorded land and building functions distributed?',
  activity: 'Where are mapped activity destinations concentrated?',
  publicspaces: 'Where are mapped public spaces and what is known about access?',
  access: 'Which service categories can be reached on the mapped walking network?',
  walkability: 'Which mapped network and destination conditions support walking?',
  syntax: 'Which links are more accessible or prominent in the selected network model?',
  pedflow: 'How does the stated pedestrian-demand scenario distribute across connected routes?',
  carflow: 'How does the stated vehicle-demand scenario distribute across permitted routes?',
  transit: 'Where are mapped stops and what can the available service evidence establish?',
  cycling: 'Where is cycling provision or a stated stress proxy supported?',
  isochrones: 'How far can a pedestrian travel from the chosen origin within the stated budget?',
  insolation: 'Where and when do buildings intercept direct sunlight?',
  wind: 'How does regional inflow interact with the simplified mapped building model?',
  noise: 'Where do observations or the stated road-proximity proxy indicate exposure?',
  heat: 'Where do dated observations or the stated cover proxy indicate thermal differences?',
};
export function studyReadiness(state) {
  const fs = state.data?.features || [],
    bs = fs.filter(
      (f) =>
        f.properties?.kind === 'building' && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type),
    ),
    supported = bs.filter(
      (f) => !f.properties.heightProxy && Number(f.properties.displayHeight) > 0,
    ),
    tagged = supported.filter(
      (f) =>
        !f.properties.sourceHeightEstimated &&
        (f.properties.heightStatus === 'Detected' || parseMetres(f.properties.height) !== null),
    ),
    inferred = supported.length - tagged.length,
    roads = fs.filter((f) => f.properties?.highway),
    metadata = state.data?.metadata || {};
  return {
    buildings: bs.length,
    supported: supported.length,
    tagged: tagged.length,
    inferred,
    unknown: bs.length - supported.length,
    heightSupport: bs.length ? (supported.length / bs.length) * 100 : 0,
    roads: roads.length,
    source: metadata.source || 'Source not supplied',
    sourceDate: metadata.observationDate || metadata.acquiredAt || null,
    dateKind: metadata.observationDate
      ? 'Observation date'
      : 'Acquisition date; observation age not documented',
    area: state.boundary ? boundaryArea(state.boundary, state.study.center) : 0,
  };
}
export function ensureStudyProtocol(state) {
  const study = state.study || { id: 'unknown', name: 'Unspecified case', center: [0, 0] };
  if (state.studyProtocol?.boundaryId !== state.boundaryId)
    state.studyProtocol = {
      boundaryId: state.boundaryId,
      label: study.name + ' · selected site',
      fabric: 'unclassified',
      question: 'How do urban form and street configuration affect pedestrian exposure?',
      version: METHOD_VERSION,
    };
  const p = state.studyProtocol;
  p.syntheticBenchmark = !!state.data?.metadata?.benchmark;
  p.caseRole ||= 'reference';
  p.neighbourhood ||= p.label || 'SelectedSite';
  p.sampleId ||= '01';
  p.caseId = caseStudyID(study, p);
  p.caseUID = (p.syntheticBenchmark ? 'synthetic:' : '') + caseStudyUID(study, state.boundary);
  p.syntheticBenchmark = !!state.data?.metadata?.benchmark;
  p.timeBasis = study.tz === 4 && study.center?.[0] >= 54 && study.center?.[0] <= 57
    ? 'Asia/Dubai' : 'LAST';
  p.solarWindow ||= [8, 16];
  p.heightAudit = heightAudit(state.data?.features);
  p.variablePipeline = variablePipeline;
  p.bufferMetres = 250;
  p.sensitivity ||= {
    enabled: true,
    providerLowFactor: 0.8,
    providerHighFactor: 1.2,
    storeyLow: 2.5,
    storeyHigh: 3.5,
    missingHigh: 30,
  };
  return p;
}
export function evidenceType(result) {
  if (!result) return 'Not run';
  if (['pedflow', 'carflow', 'syntax'].includes(result.id))
    return 'Configurational potential / scenario';
  if (['unavailable', 'unsupported', 'error'].includes(result.status)) return 'Unsupported';
  if (result.status === 'observed') return 'Observed';
  if (
    /proxy|scenario|estimated/i.test(result.status || '') ||
    /proxy|scenario/i.test(result.title || '')
  )
    return 'Estimated';
  if (result.status === 'mapped') return 'Mapped';
  return 'Derived';
}
export function evidenceHTML(result, { tool, source, date } = {}) {
  const type = evidenceType(result),
    question = researchQuestions[tool] || 'What does this mapped result establish?',
    esc = escapeHTML;
  return (
    '<div class="research-evidence"><span class="evidence-tag">' +
    esc(type) +
    '</span><p>' +
    esc(question) +
    '</p><small>' +
    esc(result?.source || source || 'Source not supplied') +
    ' · ' +
    esc(result?.date || date || 'Date not supplied') +
    '</small><small>Input support is not a confidence score. ' +
    (tool === 'wind'
      ? 'Uncalibrated environmental screening; not validated CFD.'
      : tool === 'pedflow' || tool === 'carflow'
        ? 'Modelled assignment is not an observed movement count.'
        : 'Review source coverage and the stated denominator.') +
    '</small></div>'
  );
}
export function metricGroup(key) {
  if (/shade|daylight|canyon|cut_/.test(key)) return 'Shade & street studies';
  if (/^climate_/.test(key)) return 'Regional climate';
  if (/landuse|building|footprint|height|floor|far|unbuilt/.test(key)) return 'Urban form';
  return 'Networks & access';
}
export function resultStatus(record, key) {
  if (Number.isFinite(record?.values?.[key])) return 'Calculated';
  const p = record?.analysisProvenance || {};
  if (
    (/shade|daylight|canyon/.test(key) && !p.shade) ||
    (/^cut_/.test(key) && !p.street) ||
    (/^climate_/.test(key) && !p.climate)
  )
    return 'Study not run';
  return 'Insufficient input';
}
export function comparisonChecks(records, metric) {
  if (records.length < 2)
    return [{ level: 'info', text: 'Add another site to begin a matched comparison.' }];
  const warnings = [],
    first = records[0],
    different = (f) => new Set(records.map(f)).size > 1,
    areas = records.map((r) => r.area).filter((v) => v > 0);
  if (records.some((r) => r.protocol?.syntheticBenchmark))
    warnings.push(
      'Synthetic benchmark geometry is included; it is not an empirical city sample and is excluded from empirical Site N.',
    );
  if (Math.max(...areas) / Math.min(...areas) > 1.1)
    warnings.push(
      'Boundary areas differ by more than10%; use normalized measures and inspect truncation.',
    );
  if (records.some((r) => !r.protocol || r.protocol.fabric === 'unclassified'))
    warnings.push('Urban-fabric classification has not been recorded for every sample.');
  else if (different((r) => r.protocol.fabric))
    warnings.push(
      'Different urban fabrics are being compared; treat this as an explicit study variable.',
    );
  if (different((r) => r.methodVersion))
    warnings.push(
      'Calculation versions differ; recalculate matched samples before drawing a comparison conclusion.',
    );
  if (
    /shade|daylight|canyon/.test(metric) &&
    different((r) => r.analysisProvenance?.shade?.date || 'not-run')
  )
    warnings.push(
      'Shade study dates or availability differ. Match the intended seasonal protocol.',
    );
  if (
    /^cut_/.test(metric) &&
    different((r) =>
      JSON.stringify([r.analysisProvenance?.street?.date, r.analysisProvenance?.street?.spacing]),
    )
  )
    warnings.push('Street dates or cut spacing differ.');
  if (different((r) => r.sourceDateKind || 'unknown'))
    warnings.push('Observation and acquisition-date evidence differ.');
  if (records.some((r) => resultStatus(r, metric) !== 'Calculated'))
    warnings.push('The chosen metric is unsupported or not calculated for at least one sample.');
  if (records.some((r) => Number(r.coverage?.[metric]) < 80))
    warnings.push(
      'At least one sample has limited loaded-field support; inspect missing inputs.80% is a review flag, not a validation threshold.',
    );
  return warnings.length
    ? warnings.map((text) => ({ level: 'review', text }))
    : [
        {
          level: 'info',
          text: 'Recorded protocols are consistent on the checks above. Sampling representativeness and source accuracy still require review.',
        },
      ];
}
export function provenanceHTML(provenance = {}) {
  const esc = escapeHTML,
    entries = Object.entries(provenance);
  return entries.length
    ? entries
        .map(
          ([name, p]) =>
            '<section class="provenance-study"><strong>' +
            esc(
              name === 'shade'
                ? 'Building-shade study'
                : name === 'street'
                  ? 'Repeated street study'
                  : 'Regional climate',
            ) +
            '</strong><dl>' +
            Object.entries(p)
              .filter(([k]) => k !== 'cuts')
              .map(
                ([k, v]) =>
                  '<div><dt>' +
                  esc(
                    {
                      date: 'Study day',
                      intervalMinutes: 'Sample interval · minutes',
                      spacing: 'Cut spacing · metres',
                      source: 'Source',
                      period: 'Period',
                      kind: 'Dataset type',
                      station: 'Station',
                      street: 'Street',
                      weatherSource: 'Regional weather',
                      method: 'Method',
                    }[k] || k,
                  ) +
                  '</dt><dd>' +
                  esc(v) +
                  '</dd></div>',
              )
              .join('') +
            '</dl></section>',
        )
        .join('')
    : '<p>No additional study has run for this boundary yet.</p>';
}
