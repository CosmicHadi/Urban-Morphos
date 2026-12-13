export function coverageShadePoints(records) {
  return records.flatMap((r) => {
    const x = r.values?.building_coverage,
      y = r.values?.pedestrian_shade_percent;
    return Number.isFinite(x) && Number.isFinite(y)
      ? [
          {
            x,
            y,
            label: r.label || r.city,
            date: r.analysisProvenance?.shade?.date || 'date unrecorded',
          },
        ]
      : [];
  });
}
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function coverageShadePlot(records) {
  const points = coverageShadePoints(records);
  if (!points.length) return '';
  return (
    '<figure><figcaption>Footprint coverage × pedestrian shade · site observations n=' +
    points.length +
    '</figcaption><svg viewBox="0 0 700 290" role="img" aria-label="Building footprint coverage versus pedestrian shade, both percent"><path d="M65 20V235H660" fill="none" stroke="currentColor"/>' +
    [0, 25, 50, 75, 100]
      .map(
        (v) =>
          '<text x="52" y="' +
          (239 - 2.1 * v) +
          '" text-anchor="end">' +
          v +
          '</text><text x="' +
          (65 + 5.9 * v) +
          '" y="255" text-anchor="middle">' +
          v +
          '</text>',
      )
      .join('') +
    points
      .map(
        (p) =>
          '<circle cx="' +
          (65 + 5.9 * p.x) +
          '" cy="' +
          (235 - 2.1 * p.y) +
          '" r="5" fill="#487b86"><title>' +
          esc(p.label) +
          ' · ' +
          esc(p.date) +
          ' · coverage ' +
          p.x.toFixed(1) +
          '% · shade ' +
          p.y.toFixed(1) +
          '%</title></circle>',
      )
      .join('') +
    '<text x="360" y="280" text-anchor="middle">Building footprint coverage %</text><text x="15" y="130" transform="rotate(-90 15 130)" text-anchor="middle">Pedestrian shade %</text></svg><p>Each dot is a selected-site observation. All finite observations, including extremes, are retained. Inspect dates, windows and source support before comparison; no pooled fit or causal effect is inferred. Equal coverage may contain different footprint arrangements.</p></figure>'
  );
}
