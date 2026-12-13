import { spearman, quantile } from './research-statistics.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const n = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
export function shadeResearchHTML(result) {
  const routes = (result.routes || []).filter(
      (r) => Number.isFinite(r.fraction) && r.sampledLength > 0,
    ),
    colours = ['#367e83', '#a86ca7', '#cc874c', '#758b48'],
    axes = ['N–S', 'NE–SW', 'E–W', 'NW–SE'];
  const total = routes.reduce((s, r) => s + r.sampledLength, 0),
    bins = Array.from({ length: 5 }, (_, i) =>
      routes
        .filter(
          (r) => r.fraction >= i * 0.2 && (i === 4 ? r.fraction <= 1 : r.fraction < (i + 1) * 0.2),
        )
        .reduce((s, r) => s + r.sampledLength, 0),
    );
  let bars =
    '<svg viewBox="0 0 660 220" role="img" aria-label="Length-weighted distribution of daily pedestrian shade"><g font-family="Arial" font-size="12" fill="currentColor"><text x="15" y="20">How much walking network receives sustained shade?</text><path d="M45 35V175H640" stroke="currentColor" fill="none"/>';
  for (let i = 0; i < 5; i++) {
    const share = total ? (bins[i] / total) * 100 : 0,
      x = 70 + i * 112,
      h = share * 1.15;
    bars +=
      '<rect x="' +
      x +
      '" y="' +
      (175 - h) +
      '" width="68" height="' +
      h +
      '" fill="' +
      ['#d8e7e3', '#afd2c6', '#74b4a0', '#408f80', '#24685e'][i] +
      '"><title>' +
      n(bins[i]) +
      ' m · ' +
      n(share) +
      '% of eligible length</title></rect><text x="' +
      (x + 34) +
      '" y="' +
      (166 - h) +
      '" text-anchor="middle">' +
      n(share) +
      '%</text><text x="' +
      (x + 34) +
      '" y="198" text-anchor="middle">' +
      i * 20 +
      '–' +
      (i + 1) * 20 +
      '%</text>';
  }
  bars +=
    '<text x="350" y="217" text-anchor="middle">Daily shaded length–time fraction · upper bound exclusive except 100%</text></g></svg>';
  const rows = axes.map((axis, i) => {
    const a = routes.filter((r) => r.bucket === axis && Number.isFinite(r.hw)),
      rho = spearman(a.map((r) => ({ x: r.hw, y: r.fraction * 100 })));
    return {
      axis,
      i,
      a,
      rho,
      q1: quantile(
        a.map((r) => r.fraction * 100),
        0.25,
      ),
      q3: quantile(
        a.map((r) => r.fraction * 100),
        0.75,
      ),
    };
  });
  const pairs = rows.flatMap((g) => g.a.map((r) => ({ ...r, colour: colours[g.i] }))),
    maxX = Math.max(1, ...pairs.map((r) => r.hw));
  let scatter =
    '<svg viewBox="0 0 660 280" role="img" aria-label="H W ratio versus daily shade, coloured by street orientation"><g font-family="Arial" font-size="12" fill="currentColor"><text x="15" y="20">Does canyon enclosure explain shade within each orientation?</text><path d="M55 35V230H635" stroke="currentColor" fill="none"/>';
  for (const y of [0, 25, 50, 75, 100])
    scatter += '<text x="48" y="' + (234 - y * 1.9) + '" text-anchor="end">' + y + '%</text>';
  for (const r of pairs)
    scatter +=
      '<circle data-shade-route="' +
      esc(r.id) +
      '" tabindex="0" role="button" aria-label="Inspect ' +
      esc(r.name) +
      '" cx="' +
      (55 + (r.hw / maxX) * 560) +
      '" cy="' +
      (230 - r.fraction * 190) +
      '" r="3.5" fill="' +
      r.colour +
      '"><title>' +
      esc(r.name) +
      ' · ' +
      r.bucket +
      ' · H/W ' +
      n(r.hw) +
      ' · shade ' +
      n(r.fraction * 100) +
      '%</title></circle>';
  scatter +=
    '<text x="55" y="250">0</text><text x="615" y="250">' +
    n(maxX) +
    '</text><text x="335" y="275" text-anchor="middle">H/W · supported flanking pairs only</text></g></svg>';
  const low = routes.filter((r) => r.fraction < 0.2).reduce((s, r) => s + r.sampledLength, 0);
  return (
    '<section class="shade-research"><h3>Shade patterns</h3><p><strong>Question:</strong> Is shade concentrated in a few protected links, or distributed across the usable walking network?</p>' +
    bars +
    '<p><strong>Finding:</strong> ' +
    n(total ? (low / total) * 100 : null) +
    '% of eligible mapped length receives less than 20% daily shade. The longest connected peak-period sun-exposed gap is ' +
    n(result.longestSpatialGapMetres) +
    ' m. These describe different aspects of exposure and should be interpreted together.</p>' +
    scatter +
    '<p data-shade-relationship-selection class="shade-note">Select a point to highlight its street on the shadow maps; select a mapped street to identify its graph point.</p><div class="analysis-key">' +
    axes
      .map((a, i) => '<span><i style="background:' + colours[i] + '"></i>' + a + '</span>')
      .join('') +
    '</div><table><thead><tr><th>Orientation</th><th>Paired links n</th><th>Spearman ρ</th><th>Shade IQR</th></tr></thead><tbody>' +
    rows
      .map(
        (g) =>
          '<tr><td>' +
          g.axis +
          '</td><td>' +
          g.a.length +
          '</td><td>' +
          (g.rho === null ? 'Undefined' : g.rho.toFixed(3)) +
          '</td><td>' +
          n(g.q1) +
          '–' +
          n(g.q3) +
          '%</td></tr>',
      )
      .join('') +
    '</tbody></table><p><strong>Design implication:</strong> Compare high-access links with low shade and long exposed runs. Test canopies, gaps or massing as controlled alternatives, retaining winter solar access and airflow as separate outcomes. Stronger enclosure is not automatically preferable.</p><p class="shade-note">One selected site; source links are spatially nested, not independent neighbourhood replicates. IQR describes spread; it is not a confidence interval. ρ is undefined for fewer than three supported pairs or constant values. Mixed dates, missing heights, tree shade and local MRT require separate treatment. No causal optimum or thermal-stress reduction is inferred.</p></section>'
  );
}
