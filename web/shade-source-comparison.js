import { shadowFootprint, shadeBoolean, multiArea } from './shade-engine.js';
import { lineExposure } from './line-exposure.js';
const finite = Number.isFinite,
  fmt = (v) => (finite(v) ? (v * 100).toFixed(1) + '%' : '—');
const modes = [
  ['buildings', 'Buildings only'],
  ['overhead', 'Buildings + overhead structures'],
  ['combined', 'Buildings + overhead + tree crowns'],
];
/** Exact shadow unions; nested marginals are not independent causal contributions. */
export function compareShadeSources(prepared, result, combinedBuildings, onProgress = () => {}) {
  const p = prepared,
    support = p.sourceSupport || {},
    valid = result.frames.filter((f) => f.solar.altitude > 0),
    duration = valid.reduce((s, f) => s + f.weight, 0),
    hasExtra = combinedBuildings.some((b) => b.shadeKind !== 'building' && b.height > 0),
    rows = [];
  for (const [mode, label] of modes) {
    const allowed = combinedBuildings.filter(
      (b) =>
        b.shadeKind === 'building' ||
        mode === 'combined' ||
        (mode === 'overhead' && b.shadeKind === 'overhead'),
    );
    const same = mode === (p.settings.shadeSources || 'buildings') || !hasExtra;
    const frames = result.frames.map((f, i) => {
      onProgress(
        rows.length * result.frames.length + i + 1,
        modes.length * result.frames.length,
        f.hour,
      );
      if (same)
        return {
          hour: f.hour,
          weight: f.weight,
          daylight: f.solar.altitude > 0,
          pedestrianFraction: f.solar.altitude > 0 ? result.atTime[i] : null,
          groundFraction: p.openArea && f.solar.altitude > 0 ? f.area / p.openArea : null,
          eligibleLength: result.totalLength,
        };
      let shadow = shadowFootprint(allowed, f.solar, p.ring);
      if (shadow.length) shadow = shadeBoolean('intersection', shadow, p.open);
      const exposure = p.routes.map((route) => lineExposure(route, shadow, p.open)),
        length = exposure.reduce((s, e) => s + e.eligibleLength, 0),
        shaded = exposure.reduce((s, e) => s + e.shadedLength, 0);
      return {
        hour: f.hour,
        weight: f.weight,
        daylight: f.solar.altitude > 0,
        pedestrianFraction: length && f.solar.altitude > 0 ? shaded / length : null,
        groundFraction: p.openArea && f.solar.altitude > 0 ? multiArea(shadow) / p.openArea : null,
        eligibleLength: length,
      };
    });
    const avg = (key) =>
      duration > 0 && frames.every((f) => !f.daylight || finite(f[key]))
        ? frames.reduce((s, f) => s + (f.daylight ? f[key] * f.weight : 0), 0) / duration
        : null;
    const meanFraction = avg('pedestrianFraction'),
      previous = rows.at(-1)?.meanFraction;
    rows.push({
      mode,
      label,
      frames,
      meanFraction,
      groundMean: avg('groundFraction'),
      marginalPercentagePoints:
        finite(previous) && finite(meanFraction) ? (meanFraction - previous) * 100 : null,
    });
  }
  return {
    rows,
    support,
    denominator: result.totalLength,
    openArea: p.openArea,
    date: result.date,
    duration,
    hasAdditionalGeometry: hasExtra,
    method:
      'Same eligible pedestrian centreline and open-ground denominators, sampled solar times and time weights. Nested opaque geometry sets; union removes shadow overlaps. Marginal increases depend on order (overhead first, then crowns), not independent cooling effects.',
    limitations:
      'Only explicitly dimensioned mapped structures and crowns are included. Missing crown height/base/diameter is not invented. Tree envelopes are opaque prisms, not measured leaf transmission, evapotranspiration or comfort.',
  };
}
export function shadeSourceComparisonHTML(result) {
  const c = result?.sourceComparison;
  if (!c) return '';
  const colours = ['#64748b', '#397e91', '#3a8b66'],
    x = (h) =>
      60 +
      ((h - (result.window?.start || 0)) /
        Math.max(0.1, (result.window?.end || 24) - (result.window?.start || 0))) *
        680,
    y = (v) => 195 - v * 150;
  return (
    '<details class="shade-source-comparison"><summary>Shade-source comparison</summary><h3>What provides the shade?</h3><p>Compare the same paths under buildings, supported overhead structures and dimensioned tree crowns.</p><svg viewBox="0 0 800 250" role="img" aria-label="Hourly pedestrian shade by mapped source set"><g font-family="Arial" font-size="11" fill="currentColor"><path d="M60 40V195H740" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map((v) => '<text x="50" y="' + (y(v) + 4) + '" text-anchor="end">' + v * 100 + '%</text>')
      .join('') +
    c.rows
      .map(
        (r, i) =>
          '<path d="' +
          r.frames
            .filter((f) => finite(f.pedestrianFraction))
            .map((f, j) => (j ? 'L' : 'M') + x(f.hour) + ' ' + y(f.pedestrianFraction))
            .join(' ') +
          '" fill="none" stroke="' +
          colours[i] +
          '" stroke-width="' +
          (3 - i * 0.5) +
          '" ' +
          (i ? 'stroke-dasharray="' + (i === 1 ? '7 3' : '2 3') + '"' : '') +
          '/>',
      )
      .join('') +
    result.frames
      .map(
        (f) =>
          '<text x="' +
          x(f.hour) +
          '" y="216" text-anchor="middle">' +
          f.hour.toFixed(1) +
          '</text>',
      )
      .join('') +
    '<text x="400" y="240" text-anchor="middle">Local apparent solar time · shaded share of eligible pedestrian length</text></g></svg><table><thead><tr><th>Source set</th><th>Daily pedestrian shade</th><th>Additional shade</th></tr></thead><tbody>' +
    c.rows
      .map(
        (r, i) =>
          '<tr><th><span style="color:' +
          colours[i] +
          '">●</span> ' +
          r.label +
          '</th><td>' +
          fmt(r.meanFraction) +
          '</td><td>' +
          (finite(r.marginalPercentagePoints)
            ? r.marginalPercentagePoints.toFixed(1) + ' percentage points'
            : 'Baseline') +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table><p class="shade-note">Supported overhead structures: ' +
    (c.support.overheadSupported || 0) +
    ' / ' +
    (c.support.overheadCandidates || 0) +
    ' mapped candidates. Dimensioned crowns: ' +
    (c.support.treeSupported || 0) +
    ' / ' +
    (c.support.treeCandidates || 0) +
    '. ' +
    (!c.hasAdditionalGeometry
      ? 'No supported additional geometry is present; identical curves mean no computable addition, not absence of real trees or shade structures. '
      : '') +
    c.method +
    ' ' +
    c.limitations +
    '</p></details>'
  );
}
