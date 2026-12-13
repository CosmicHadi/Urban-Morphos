import { parseMetres } from './geometry.js';
export const ACADEMIC_VERSION = 'urban-morphos-method-4';
const codes = { dubai: 'DXB', doha: 'DOH', riyadh: 'RUH', muscat: 'MCT', manama: 'BAH' };
export const slug = (value) =>
  String(value || 'Unclassified')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .slice(0, 40) || 'Unclassified';
export function caseStudyID(study, protocol = {}) {
  return [
    codes[study.id] || 'SITE',
    slug(protocol.neighbourhood || protocol.label || 'SelectedSite'),
    slug(protocol.syntheticBenchmark ? 'SyntheticBenchmark' : protocol.fabric),
    slug(protocol.sampleId || '01'),
  ].join('_');
}
export function caseStudyUID(study, boundary) {
  return (
    study.id +
    ':' +
    (boundary || []).map((p) => p.map((v) => Number(v).toFixed(7)).join(',')).join(';')
  );
}
export function heightEvidence(p = {}) {
  const height =
      parseMetres(p.height) ??
      (p.metrics?.height?.status === 'Detected' && Number(p.metrics?.height?.value) > 0
        ? Number(p.metrics.height.value)
        : null),
    levels = Number(p['building:levels']);
  if (height > 0 && p.sourceHeightEstimated === true)
    return {
      state: 'estimated',
      height,
      verified: false,
      rule: p.sourceHeightMethod || 'Provider height estimate; not a surveyed measurement',
    };
  if (height > 0)
    return {
      state: 'reported',
      height,
      verified: p.height_verified === true || p.height_verification === 'surveyed',
      rule:
        p.sourceHeightMethod || 'Reported source height; independent source review not established',
    };
  if (levels > 0 && levels <= 250)
    return {
      state: 'estimated',
      height: levels * 4,
      levels,
      verified: false,
      rule: 'Reported storeys × stated 3 m/storey input setting',
    };
  return {
    state: 'missing',
    height: null,
    verified: false,
    rawHeight: p.height ?? null,
    rule:
      p.height !== null &&
      p.height !== undefined &&
      /^0(?:\.0+)?\s*(?:m)?$/.test(String(p.height).trim())
        ? 'Explicit zero-height tag is invalid as a positive building height; excluded, footprint remains occupied'
        : 'Excluded from baseline occlusion; footprint remains occupied/unknown-height',
  };
}
export function heightAudit(features = []) {
  const buildings = features.filter(
      (f) =>
        f.properties?.kind === 'building' && ['Polygon', 'MultiPolygon'].includes(f.geometry?.type),
    ),
    counts = { reported: 0, estimated: 0, missing: 0, verified: 0 };
  for (const f of buildings) {
    const e = heightEvidence(f.properties);
    counts[e.state]++;
    if (e.verified) counts.verified++;
  }
  const total = buildings.length;
  return {
    ...counts,
    total,
    percent: Object.fromEntries(
      ['reported', 'estimated', 'missing'].map((k) => [k, total ? (counts[k] / total) * 100 : 0]),
    ),
    meaning:
      'Source-reported is not independently surveyed. Storey-derived heights are estimates. Missing heights are not zero-height open lots.',
  };
}
export function orientationBin(angle) {
  if (!Number.isFinite(angle)) return null;
  const a = ((angle % 180) + 180) % 180;
  return a < 22.5 || a >= 157.5 ? 'N–S' : a < 67.5 ? 'NE–SW' : a < 112.5 ? 'E–W' : 'NW–SE';
}
export const orientationBins = [
  { id: 'N–S', range: '[157.5°,180°) ∪ [0°,22.5°)' },
  { id: 'NE–SW', range: '[22.5°,67.5°)' },
  { id: 'E–W', range: '[67.5°,112.5°)' },
  { id: 'NW–SE', range: '[112.5°,157.5°)' },
];
export function spatialTiers(records = []) {
  const empirical = records.filter((r) => !r.protocol?.syntheticBenchmark && !r.syntheticBenchmark),
    benchmarks = records.length - empirical.length,
    sites = new Set(empirical.map((r) => r.caseUID || r.id)),
    streets = new Set(),
    cuts = new Set();
  for (const r of empirical)
    for (const c of r.analysisProvenance?.street?.cuts || []) {
      streets.add((r.caseUID || r.id) + ':' + c.roadId);
      cuts.add((r.caseUID || r.id) + ':' + c.roadId + ':' + c.chainage);
    }
  return {
    sites: sites.size,
    streets: streets.size,
    cuts: cuts.size,
    benchmarks,
    caption:
      'Site N=' +
      sites.size +
      '; connected study streets N=' +
      streets.size +
      '; nested cut observations n=' +
      cuts.size +
      '. Synthetic benchmark records excluded from empirical N: ' +
      benchmarks +
      '. Repeated cuts/time steps are not independent sites. Degrees of freedom require a specified statistical model.',
  };
}
export const variablePipeline = [
  {
    tier: 1,
    name: 'Inputs / evidence',
    items: [
      'Footprints and source height/storey attributes',
      'Street centre-lines and mapped pedestrian provision',
      'Regional weather, source dates and context coverage',
    ],
  },
  {
    tier: 2,
    name: 'Explanatory / configuration',
    items: [
      'Façade-gap H/W; axial street orientation',
      'Building coverage and functional composition',
      'Network connectivity and configurational measures',
    ],
  },
  {
    tier: 3,
    name: 'Outcomes / performance',
    items: [
      'Open-ground shade Sg and pedestrian length–time shade Sp',
      'Spatial sun-exposure gap (m), temporal gap (h)',
      'Reachable mapped destinations and scenario movement',
    ],
  },
];
export function flowRegime({ hw, heightLeft, heightRight, crossSpeed } = {}) {
  if (!Number.isFinite(hw) || hw <= 0)
    return { name: 'Unsupported geometry', status: 'Not classified' };
  if (Number.isFinite(crossSpeed) && Math.abs(crossSpeed) < 0.1)
    return {
      name: 'Weak cross-canyon inflow',
      status: 'Ratio regime not asserted for along-street/calm forcing',
    };
  const asymmetry =
    Number.isFinite(heightLeft) &&
    Number.isFinite(heightRight) &&
    Math.min(heightLeft, heightRight) > 0
      ? Math.max(heightLeft, heightRight) / Math.min(heightLeft, heightRight)
      : null;
  return {
    name: hw < 0.3 ? 'Isolated roughness' : hw < 0.65 ? 'Wake interference' : 'Skimming tendency',
    asymmetry,
    status: 'Analytical flow-regime heuristic / unvalidated CFD',
    note:
      'Approximate H/W transition bands for idealized perpendicular-flow canyons; building length/spacing, asymmetry and thermal forcing alter regimes. ' +
      (asymmetry > 1.2
        ? 'Height asymmetry is substantial; step-up/down depends on inflow direction.'
        : ''),
  };
}

export function widthAudit(features = []) {
  const roads = features.filter((f) => f.properties?.kind === 'road'),
    counts = { reported: 0, estimated: 0, missing: 0, pedestrianWidthReported: 0 };
  for (const f of roads) {
    const p = f.properties || {},
      width = parseMetres(p.width);
    if (width > 0)
      counts[p.width_estimated || p.widthMethod === 'assumed' ? 'estimated' : 'reported']++;
    else counts.missing++;
    if (
      ['sidewalk:width', 'sidewalk:left:width', 'sidewalk:right:width', 'sidewalk:both:width'].some(
        (k) => parseMetres(p[k]) > 0,
      ) ||
      (['footway', 'pedestrian', 'path'].includes(p.highway) && width > 0)
    )
      counts.pedestrianWidthReported++;
  }
  return {
    ...counts,
    total: roads.length,
    percent: Object.fromEntries(
      ['reported', 'estimated', 'missing'].map((k) => [
        k,
        roads.length ? (counts[k] / roads.length) * 100 : 0,
      ]),
    ),
    meaning:
      'Tagged carriageway/path width is not façade gap or source-confirmed pedestrian clear width. Unknown widths remain null.',
  };
}
