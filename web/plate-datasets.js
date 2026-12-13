import { comparisonCSV } from './comparison-engine.js';
import { csv, networkDataset, sectionDataset } from './protocol-io.js';
import { heightEvidence } from './academic-protocol.js';
import { ensureStudyProtocol } from './research-contract.js';
import { exportGeometry } from './research-data.js';
import { project } from './geometry.js';
export function plateDatasets(state) {
  const p = ensureStudyProtocol(state),
    buildings = state.data.features.filter((f) => f.properties.kind === 'building'),
    rows = buildings.map((f) => {
      const e = heightEvidence(f.properties);
      return [p.caseId, f.id, e.state, e.height, e.rule, e.verified, f.properties.height ?? null];
    });
  return new Map([
    [
      '01_data_audit.csv',
      csv([
        [
          'case_id',
          'feature_id',
          'height_evidence',
          'height_m',
          'rule',
          'explicitly_verified',
          'raw_source_height_tag',
        ],
        ...rows,
      ]),
    ],
    [
      '02_morphology.csv',
      csv([
        [
          'case_id',
          'feature_id',
          'kind',
          'area_m2',
          'orientation_deg',
          'height_m',
          'height_evidence',
        ],
        ...state.data.features.map((f) => {
          const m = f.properties.metrics || {},
            e = heightEvidence(f.properties);
          return [
            p.caseId,
            f.id,
            f.properties.kind,
            m.area?.value,
            m.orientation?.value,
            f.properties.kind === 'building' ? e.height : null,
            f.properties.kind === 'building' ? e.state : null,
          ];
        }),
      ]),
    ],
    ['03_network_access.csv', networkDataset(state)],
    ['04_pedestrian_exposure.csv', networkDataset(state)],
    ['04_street_cuts_3x.csv', sectionDataset(state)],
    [
      '05_comparative_matrix.csv',
      state.comparisonRecords?.length
        ? comparisonCSV(state.comparisonRecords)
        : csv([
            ['case_id', 'metric', 'value', 'unit', 'spatial_tier', 'status'],
            ...Object.entries(state.researchArtifacts?.values || {}).map(([key, v]) => [
              p.caseId,
              key,
              v,
              /percent/.test(key) ? '%' : /hours/.test(key) ? 'h' : 'see protocol',
              'selected case / nested links and cuts',
              v === null ? 'missing' : 'derived',
            ]),
          ]),
    ],
    [
      'case_geometry.geojson',
      JSON.stringify(
        exportGeometry(state.data, {
          caseId: p.caseId,
          origin: state.study.center,
          coordinateReferenceSystem: 'EPSG:4326',
          denominator: 'Selected case boundary only',
        }),
        null,
        2,
      ),
    ],
    ['case_geometry.dxf', planDXF(state)],
    ['Summary_Tables.html', summaryTables(state)],
    ['Summary_Tables.tex', latexTable(state)],
  ]);
}
export function planDXF(state) {
  const lines = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '6',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];
  const append = (coords, closed, layer) => {
    const points = coords.map((p) => project(p, state.study.center));
    lines.push(
      '0',
      'LWPOLYLINE',
      '8',
      layer,
      '90',
      String(points.length),
      '70',
      closed ? '1' : '0',
    );
    for (const p of points) lines.push('10', p[0].toFixed(4), '20', p[1].toFixed(4));
  };
  append(state.boundary, true, 'CASE_BOUNDARY');
  for (const f of state.data.features) {
    const g = f.geometry,
      layer = String(f.properties.kind || 'FEATURE')
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_');
    if (g.type === 'Polygon') g.coordinates.forEach((r) => append(r, true, layer));
    if (g.type === 'MultiPolygon')
      g.coordinates.forEach((p) => p.forEach((r) => append(r, true, layer)));
    if (g.type === 'LineString') append(g.coordinates, false, layer);
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\r\n');
}
const html = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
function summaryTables(state) {
  const p = ensureStudyProtocol(state);
  return (
    '<!doctype html><meta charset="utf-8"><title>Analysis summary</title><h1>' +
    html(p.caseId) +
    '</h1><p>Word-compatible HTML table; copy or open in Word. Case-specific derived results; not independent repeated samples.</p><table border="1"><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>' +
    Object.entries(state.researchArtifacts?.values || {})
      .map(
        ([k, v]) =>
          '<tr><td>' + html(k) + '</td><td>' + html(v ?? 'Missing / not run') + '</td></tr>',
      )
      .join('') +
    '</tbody></table><p>DXF uses local east/north metres about ' +
    html(state.study.center.join(', ')) +
    '; GeoJSON retains EPSG:4326. No 3D model.</p>'
  );
}
function latexTable(state) {
  const escape = (s) => String(s).replace(/[\\%_&#$]/g, (c) => '\\' + c),
    rows = Object.entries(state.researchArtifacts?.values || {});
  return (
    '\\begin{tabular}{ll}\nMetric & Value \\\\\n\\hline\n' +
    rows
      .map(([k, v]) => escape(k) + ' & ' + escape(v ?? 'Missing / not run') + ' \\\\')
      .join('\n') +
    '\n\\end{tabular}\n% Source/method and nested spatial cohort are in the manifest.\n'
  );
}
