import { sunPathProof, windRoseProof } from './plate-climate-graphics.js';
import { shadeDrawing } from './shade-drawing.js';
import { plateEvidenceChart } from './plate-evidence-graphics.js';
import { createPlate, siteOverview } from './plates.js';
import { ensureStudyProtocol, escapeHTML as esc } from './research-contract.js';
import { heightAudit } from './academic-protocol.js';
import { ratioSections } from './site-insights.js';
import { orientationPlot, relationshipRows } from './orientation-graphics.js';
import { streetAnalysisDrawing } from './section-sim-drawing.js';
import { exportApparatus } from './export-apparatus.js';
import { project } from './geometry.js';
export const plateStages = [
  'Site Setup',
  'Urban Form',
  'Spatial Access',
  'Environmental Exposure',
  'Comparative Synthesis',
];
const fmt = (v, u = '') => (Number.isFinite(v) ? v.toFixed(1) + u : 'Not run / unsupported'),
  inner = (svg) => svg.replace(/^.*?<svg[^>]*>/s, '').replace(/<\/svg>\s*$/, '');
const lines = (text, x, y, width = 42, size = 12) => {
  const words = String(text).split(/\s+/),
    out = [];
  let row = '';
  for (const word of words) {
    if ((row + ' ' + word).length > width && row) {
      out.push(row);
      row = word;
    } else row += (row ? ' ' : '') + word;
  }
  if (row) out.push(row);
  return out
    .map(
      (l, i) =>
        '<text x="' +
        x +
        '" y="' +
        (y + i * size * 1.5) +
        '" font-size="' +
        size +
        '">' +
        esc(l) +
        '</text>',
    )
    .join('');
};
function embed(d, x, y, w, h, id, transparent = false) {
  if (!d?.svg) return lines('No completed evidence for this panel.', x, y + 20, 35);
  let body = inner(d.svg);
  body = body
    .replace(/id="([^"]+)"/g, (_, key) => 'id="' + id + '-' + key + '"')
    .replace(/url\(#([^)]*)\)/g, (_, key) => 'url(#' + id + '-' + key + ')');
  if (transparent) body = body.replace(/<rect\b[^>]*\bwidth="(?:512|900|1200)"[^>]*\/>/, '');
  return (
    '<g id="' +
    id +
    '" inkscape:groupmode="layer" inkscape:label="' +
    id +
    '"><svg x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    (d.width || 512) +
    ' ' +
    (d.height || 512) +
    '">' +
    body +
    '</svg></g>'
  );
}
function evidence(stage, state, p) {
  const v = state.researchArtifacts?.values || {},
    r = state.latestShadeStudy?.result,
    a = heightAudit(state.data.features),
    o = siteOverview(state),
    index = state.scenePreparation?.index;
  return [
    [
      [
        'HEIGHT EVIDENCE',
        fmt(a.percent.reported, '% source-reported'),
        fmt(a.percent.estimated, '% estimated'),
        fmt(a.percent.missing, '% missing / excluded'),
      ],
      [
        'SPATIAL COHORT',
        p.syntheticBenchmark
          ? 'Synthetic reference · empirical Site N=0'
          : 'One selected case · Site N=1',
        'Serial cuts remain nested within one street.',
      ],
      ['TEMPORAL PROTOCOL', 'LAST ' + p.solarWindow.join('–'), 'Civil clock is a secondary label.'],
    ],
    [
      [
        'MORPHOLOGY',
        fmt(o.siteArea / 1e4, ' ha selected area'),
        fmt(o.coverage, '% building coverage'),
        o.units + ' footprint / part units',
      ],
      [
        'VARIABLES',
        'H/W = supported façade height / façade gap',
        'Stratify by street orientation; never average to a global optimum.',
      ],
    ],
    [
      [
        'NETWORK',
        index ? index.counts.streetEdges + ' mapped links' : 'Network indexing not complete',
        index ? index.counts.streetNodes + ' mapped nodes' : 'No node count invented',
      ],
      [
        'EVIDENCE STATUS',
        'Configurational Movement Potential / Uncalibrated Scenarios',
        'Reach is computed on mapped accessible links, not measured foot traffic.',
      ],
    ],
    [
      [
        'ENVIRONMENTAL OUTCOMES',
        'Sg = shaded open-ground area / eligible open ground',
        'Sp(t) = shaded eligible length / eligible pedestrian length',
        'Sp-bar = Σ(Lshaded × Δt) / (Leligible × ΣΔt)',
      ],
      [
        'COMPLETED RESULT',
        fmt(v.pedestrian_shade_percent, '% pedestrian shade'),
        fmt(v.ground_shade_percent, '% ground shade'),
        fmt(r?.longestSpatialGapMetres, ' m longest sun gap'),
      ],
      [
        'MODEL NOTICE',
        'Input setting sensitivity is not a confidence interval.',
        'Airflow: analytical screening / unvalidated CFD.',
      ],
    ],
    [
      [
        'COMPARABLE CASES',
        'Site N and source streets must be stated separately.',
        'Serial cuts and times are not independent neighbourhoods.',
      ],
      [
        'RELATIONSHIPS',
        'Orientation-specific H/W vs. pedestrian shade',
        'No causal design optimum is inferred from descriptive associations.',
      ],
      [
        'DESIGN USE',
        'Measured result → orientation relationship → conditional implication',
        'Evaluate summer shade, winter sun and airflow trade-offs.',
      ],
    ],
  ][stage - 1];
}
export function academicPlate(
  state,
  { stage = 1, format = 'a3', orientation = 'landscape', transparent = false } = {},
) {
  if (!state.boundary || !state.loaded)
    throw Error('Select and load a case study before composing plates.');
  stage = Math.max(1, Math.min(5, Number(stage) || 1));
  let [width, height] =
    format === 'slide' ? [1600, 900] : format === 'square' ? [1200, 1200] : [1191, 842];
  if (orientation === 'portrait' && format === 'a3') [width, height] = [height, width];
  const p = ensureStudyProtocol(state),
    a = exportApparatus({ ...state, protocol: p }),
    margin = 28,
    header = height * 0.08,
    bottom = height * 0.22,
    mainY = header + 20,
    mainH = height - header - bottom - 44,
    mapW = (width - margin * 2) * 0.68,
    evidenceX = margin + mapW + 22,
    evidenceW = width - evidenceX - margin;
  let body = '';
  const mapID = stage === 1 ? 'base' : stage === 2 ? 'buildings' : stage === 3 ? 'walk' : 'base',
    base = createPlate(mapID, state),
    d =
      stage === 4 && state.researchDrawings?.combined
        ? { ...state.researchDrawings.combined }
        : { ...base, width: 512, height: 512 };
  if (stage === 4 && state.latestShadeStudy) {
    Object.assign(
      d,
      shadeDrawing(state.latestShadeStudy.prepared, state.latestShadeStudy.result, {
        combined: true,
        projection: 'plan',
        theme: 'light',
        showNetwork: false,
      }),
    );
    a.date = state.latestShadeStudy.result.date;
    a.time =
      'LAST ' +
      state.latestShadeStudy.result.window.start.toFixed(1) +
      '–' +
      state.latestShadeStudy.result.window.end.toFixed(1);
  }
  const metricPoints = state.boundary.map((p) => project(p, state.study.center)),
    extent = Math.max(
      Math.max(...metricPoints.map((p) => p[0])) - Math.min(...metricPoints.map((p) => p[0])),
      Math.max(...metricPoints.map((p) => p[1])) - Math.min(...metricPoints.map((p) => p[1])),
    ),
    scale = d.cartography?.metersPerUnit ? 1 / d.cartography.metersPerUnit : 440 / extent,
    nominal = extent * 0.15,
    power = 10 ** Math.floor(Math.log10(nominal)),
    metres =
      [1, 2, 5, 10]
        .map((v) => v * power)
        .filter((v) => v <= nominal)
        .at(-1) || power;
  d.svg = d.svg.replace(
    '</svg>',
    '<g id="Metric_scale"><path d="M36 ' +
      (d.height - 25) +
      'h' +
      metres * scale +
      'm-' +
      metres * scale +
      ' -3v6m' +
      metres * scale +
      ' -6v6" fill="none" stroke="#18181b"/><text x="36" y="' +
      (d.height - 32) +
      '" font-size="10" fill="#18181b">' +
      metres +
      ' m / ground scale</text></g></svg>',
  );
  body += embed(d, margin, mainY, mapW, mainH, 'B_Primary_spatial_canvas', transparent);
  let y = mainY + 18;
  for (const [heading, ...items] of evidence(stage, state, p)) {
    body +=
      '<g id="C_' +
      heading.replace(/[^a-zA-Z]/g, '') +
      '"><text x="' +
      evidenceX +
      '" y="' +
      y +
      '" font-size="11" font-weight="700" letter-spacing="1">' +
      heading +
      '</text>';
    y += 24;
    for (const text of items) {
      const rows = Math.ceil(text.length / Math.max(24, Math.floor(evidenceW / 6)));
      body += lines(text, evidenceX, y, Math.max(24, Math.floor(evidenceW / 6)), 11);
      y += Math.max(1, rows) * 17 + 10;
    }
    body += '</g>';
    y += 14;
  }
  const chart = plateEvidenceChart(stage, state);
  if (chart)
    body += embed(
      chart,
      evidenceX,
      Math.min(y, mainY + mainH - 125),
      evidenceW,
      125,
      'C_Quantitative_chart',
      transparent,
    );
  const legend = base.legend || [];
  legend.slice(0, 6).forEach((item, i) => {
    const xx = margin + i * (mapW / 6);
    body +=
      '<rect x="' +
      xx +
      '" y="' +
      (mainY + mainH - 8) +
      '" width="10" height="7" fill="' +
      item.color +
      '"/>' +
      lines(item.label || item.name || '', xx + 14, mainY + mainH, 15, 8);
  });
  const stripY = height - bottom + 12;
  body +=
    '<path d="M' + margin + ' ' + (stripY - 12) + 'H' + (width - margin) + '" stroke="#d7d5cd"/>';
  const slotW = (width - 2 * margin - 24) / 3;
  if (stage === 1) {
    body += embed(
      sunPathProof(state.study, Number(state.date.slice(0, 4))),
      margin,
      stripY,
      slotW,
      bottom - 28,
      'D_Solar_paths',
      transparent,
    );
    body += embed(
      windRoseProof(state),
      margin + slotW + 12,
      stripY,
      slotW,
      bottom - 28,
      'D_Regional_wind_rose',
      transparent,
    );
    body += lines(
      'Source dates: ' +
        (state.data.metadata?.observationDate ||
          state.data.metadata?.acquiredAt ||
          'not supplied') +
        '. Nested case; source-reported heights are not independently surveyed.',
      margin + 2 * (slotW + 12),
      stripY + 18,
      Math.floor(slotW / 6),
      11,
    );
  } else if (stage === 2) {
    for (const [i, id] of ['buildings', 'use', 'land-cover'].entries())
      body += embed(
        {
          ...createPlate(
            id,
            id === 'land-cover' && state.analysisEvidence?.['program:cover']?.features?.length
              ? {
                  ...state,
                  data: {
                    ...state.data,
                    features: state.analysisEvidence['program:cover'].features,
                  },
                }
              : state,
          ),
          width: 512,
          height: 512,
        },
        margin + i * (slotW + 12),
        stripY,
        slotW,
        bottom - 30,
        'D_' + id,
        transparent,
      );
  } else if (stage === 4 && state.researchStreet?.sections?.length) {
    for (const [i, s] of state.researchStreet.sections.entries()) {
      const f = s.frames.reduce(
          (b, v) => (Math.abs(v.hour - 12) < Math.abs((b?.hour ?? Infinity) - 12) ? v : b),
          null,
        ),
        heightExtent = Math.max(
          ...state.researchStreet.sections.flatMap((c) =>
            c.profile.buildings.map((b) => (b.height || 0) * 1.3),
          ),
        ),
        widthExtent = Math.max(...state.researchStreet.sections.map((c) => c.profile.length));
      for (const [j, kind] of ['shade', 'wind'].entries()) {
        const drawing = streetAnalysisDrawing(s, f, {
          kind,
          theme: 'light',
          compact: true,
          fullHeight: true,
          physicalHeightExtent: heightExtent,
          physicalWidthExtent: widthExtent,
        });
        body += embed(
          drawing,
          margin + i * (slotW + 12),
          stripY + (j * (bottom - 30)) / 2,
          slotW,
          (bottom - 30) / 2,
          'D_Cut_' + String.fromCharCode(65 + i) + '_' + kind,
          transparent,
        );
      }
    }
  } else if (stage === 5) {
    const records = state.academicShadeRecords || [],
      plot = orientationPlot(
        relationshipRows(
          state.comparisonRecords?.length
            ? state.comparisonRecords
            : [
                {
                  caseId: p.caseId,
                  caseUID: p.caseUID,
                  protocol: p,
                  cityId: state.study.id,
                  relationshipRecords: records,
                },
              ],
        ),
      );
    body += embed(
      plot,
      margin,
      stripY,
      width - margin * 2,
      bottom - 28,
      'D_Orientation_stratified_relationships',
      transparent,
    );
  } else
    body += lines(
      stage === 1
        ? 'Source dates: ' +
            (state.data.metadata?.observationDate ||
              state.data.metadata?.acquiredAt ||
              'not supplied') +
            '. Missing heights remain unknown; source-reported is not independently surveyed. One selected area; measured streets and repeated cuts form nested cohorts.'
        : stage === 3
          ? 'Walking reach and scenario assignment depend on mapped network completeness, barriers, destination tags and the chosen walking budget. They are not observed counts.'
          : 'No completed secondary proof has been recorded for this plate.',
      margin,
      stripY + 18,
      Math.floor((width - 2 * margin) / 6),
      12,
    );
  const audit = p.heightAudit,
    top = 'PLATE 0' + stage + ' / ' + plateStages[stage - 1] + ' / ' + p.caseId;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '">' +
    (!transparent ? '<rect width="' + width + '" height="' + height + '" fill="#F8F7F4"/>' : '') +
    '<g font-family="Arial,sans-serif" fill="#18181b"><g id="A_Protocol_and_provenance" inkscape:groupmode="layer" inkscape:label="Protocol and provenance"><text x="28" y="25" font-size="15" font-weight="700">' +
    esc('PLATE 0' + stage + ' / ' + plateStages[stage - 1]) +
    '</text><text x="' +
    (width - 28) +
    '" y="25" text-anchor="end" font-size="11">' +
    esc(p.caseId) +
    '</text><text x="28" y="44" font-size="9">' +
    esc(a.centroid + ' · ' + a.date + ' · ' + a.time + ' · ' + a.support) +
    '</text><text x="28" y="59" font-size="8">' +
    esc(
      'Extent ≤2 km · ' +
        (extent / 1000).toFixed(2) +
        ' km max span · source date ' +
        (state.data.metadata?.observationDate ||
          state.data.metadata?.acquiredAt ||
          'not supplied') +
        ' · ' +
        a.denominator,
    ) +
    '</text><path d="M28 ' +
    header +
    'H' +
    (width - 28) +
    '" stroke="#a8aaa4"/></g>' +
    body +
    '<text x="28" y="' +
    (height - 12) +
    '" font-size="8">' +
    esc(a.nested + ' · ' + (state.data.metadata?.source || 'Source unspecified')) +
    '</text></g></svg>';
  return {
    title: top,
    width,
    height,
    svg,
    stage,
    physical: {
      unit: 'mm',
      width:
        format === 'a3'
          ? orientation === 'portrait'
            ? 297
            : 420
          : format === 'slide'
            ? 338.67
            : 254,
      height:
        format === 'a3'
          ? orientation === 'portrait'
            ? 420
            : 297
          : format === 'slide'
            ? 190.5
            : 254,
    },
    protocol: p,
    apparatus: a,
  };
}
