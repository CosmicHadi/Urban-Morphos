import { quantile } from './research-statistics.js';
const finite = Number.isFinite,
  mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = (v, d = 1) => (finite(v) ? v.toFixed(d) : '—');
export const THERMAL_METHOD = 'thermal-diagnostics-1.0';
export function thermalResearchCSV(climate, options = {}) {
  const d = thermalDiagnostics(climate, options),
    quote = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"',
    rows = [
      [
        'source',
        'period',
        'method',
        'threshold_air_temperature_c',
        'month',
        'temperature_records_n',
        'hot_hours',
        'hot_percent',
        'air_temperature_p50_c',
        'air_temperature_p95_c',
        'compound_hours',
        'joint_supported_records_n',
      ],
      ...d.months.map((m) => [
        climate.source,
        climate.year,
        THERMAL_METHOD,
        d.thresholds.temperature,
        m.month,
        m.n,
        m.hotHours,
        m.hotPercent,
        m.p50,
        m.p95,
        m.compoundHours,
        m.jointN,
      ]),
    ];
  return '\uFEFF' + rows.map((r) => r.map(quote).join(',')).join('\r\n');
}
// These are declared environmental screening thresholds, never UTCI categories.
export function thermalDiagnostics(
  climate,
  { temperature = 32, humidity = 60, wind = 1, radiation = 600 } = {},
) {
  const rows = climate?.rows || [],
    valid = rows.filter((r) => finite(r.temperature)),
    thresholds = { temperature, humidity, wind, radiation };
  const hot = (r) => finite(r.temperature) && r.temperature >= temperature;
  const joint = rows.filter((r) =>
    ['temperature', 'humidity', 'speed', 'ghi'].every((k) => finite(r[k])),
  );
  const compound = (r) => hot(r) && r.humidity >= humidity && r.speed < wind && r.ghi >= radiation;
  // Never bridge missing hours, dates, or separate TMY source-month boundaries.
  let longest = 0,
    run = 0,
    previous = null;
  for (const r of rows) {
    const stamp = Date.UTC(2000, r.month - 1, r.day, (r.hour || 1) - 1),
      continuous = previous !== null && stamp - previous === 3600000;
    run = hot(r) ? (continuous ? run : 0) + 1 : 0;
    longest = Math.max(longest, run);
    previous = stamp;
  }
  const months = Array.from({ length: 12 }, (_, i) => {
    const a = rows.filter((r) => r.month === i + 1),
      v = a.filter((r) => finite(r.temperature)),
      j = a.filter((r) => ['temperature', 'humidity', 'speed', 'ghi'].every((k) => finite(r[k])));
    return {
      month: i + 1,
      n: v.length,
      p50: quantile(
        v.map((r) => r.temperature),
        0.5,
      ),
      p95: quantile(
        v.map((r) => r.temperature),
        0.95,
      ),
      hotHours: v.filter(hot).length,
      hotPercent: v.length ? (v.filter(hot).length / v.length) * 100 : null,
      compoundHours: j.filter(compound).length,
      jointN: j.length,
    };
  });
  const diurnal = Array.from({ length: 24 }, (_, hour) => {
    const a = rows.filter((r) => Number(r.hour) - 1 === hour && finite(r.temperature));
    return {
      hour,
      n: a.length,
      p10: quantile(
        a.map((r) => r.temperature),
        0.1,
      ),
      p50: quantile(
        a.map((r) => r.temperature),
        0.5,
      ),
      p90: quantile(
        a.map((r) => r.temperature),
        0.9,
      ),
    };
  });
  const night = valid.filter((r) => r.hour - 1 >= 20 || r.hour - 1 < 6),
    hotN = valid.filter(hot).length;
  return {
    method: THERMAL_METHOD,
    thresholds,
    n: valid.length,
    total: rows.length,
    coverage: rows.length ? valid.length / rows.length : null,
    p95: quantile(
      valid.map((r) => r.temperature),
      0.95,
    ),
    hotHours: hotN,
    hotPercent: valid.length ? (hotN / valid.length) * 100 : null,
    longestHotHours: longest,
    nightN: night.length,
    nightHotPercent: night.length ? (night.filter(hot).length / night.length) * 100 : null,
    jointN: joint.length,
    compoundHours: joint.filter(compound).length,
    months,
    diurnal,
  };
}
function monthlyPlot(d) {
  const max = Math.max(1, ...d.months.map((r) => r.hotHours)),
    x = (i) => 47 + i * 32,
    y = (v) => 180 - (v / max) * 140;
  return (
    '<svg viewBox="0 0 450 230" role="img" aria-label="Monthly hours above the selected air-temperature threshold"><g font-family="Arial" font-size="10" fill="currentColor"><text x="15" y="15">Supported hourly records ≥ ' +
    d.thresholds.temperature +
    '°C</text><path d="M42 30V180H435" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map(
        (p) =>
          '<text x="36" y="' +
          (y(max * p) + 3) +
          '" text-anchor="end">' +
          Math.round(max * p) +
          '</text>',
      )
      .join('') +
    d.months
      .map(
        (m, i) =>
          '<rect x="' +
          x(i) +
          '" y="' +
          y(m.hotHours) +
          '" width="19" height="' +
          (180 - y(m.hotHours)) +
          '" fill="#b66b48"><title>Month ' +
          m.month +
          ': ' +
          m.hotHours +
          ' hours; ' +
          fmt(m.hotPercent) +
          '% of ' +
          m.n +
          ' temperature records</title></rect><text x="' +
          (x(i) + 10) +
          '" y="198" text-anchor="middle">' +
          m.month +
          '</text>',
      )
      .join('') +
    '<text x="240" y="220" text-anchor="middle">Month · annual/typical-year climate, not site temperature</text></g></svg>'
  );
}
function diurnalPlot(d) {
  const a = d.diurnal.filter((r) => r.n),
    min = Math.min(0, ...a.map((r) => r.p10)),
    max = Math.max(d.thresholds.temperature + 2, ...a.map((r) => r.p90)),
    x = (h) => 45 + h * 16,
    y = (v) => 180 - ((v - min) / (max - min)) * 140;
  const path = (k) => a.map((r, i) => (i ? 'L' : 'M') + x(r.hour) + ',' + y(r[k])).join(' ');
  return (
    '<svg viewBox="0 0 450 230" role="img" aria-label="Hourly air-temperature distribution, median and 10th to 90th percentile"><g font-family="Arial" font-size="10" fill="currentColor"><text x="15" y="15">Diurnal temperature · median and P10–P90</text><path d="M40 30V180H435" fill="none" stroke="currentColor"/><path d="' +
    path('p90') +
    ' ' +
    [...a]
      .reverse()
      .map((r) => 'L' + x(r.hour) + ',' + y(r.p10))
      .join(' ') +
    'Z" fill="#d6e0d8"/><path d="' +
    path('p50') +
    '" fill="none" stroke="#327b78" stroke-width="2.5"/><path d="M40 ' +
    y(d.thresholds.temperature) +
    'H435" stroke="#b66b48" stroke-dasharray="4 3"/><text x="432" y="' +
    (y(d.thresholds.temperature) - 5) +
    '" text-anchor="end">' +
    d.thresholds.temperature +
    '°C threshold</text>' +
    [0, 6, 12, 18, 23]
      .map((h) => '<text x="' + x(h) + '" y="198" text-anchor="middle">' + h + ':00</text>')
      .join('') +
    '<text x="8" y="35">' +
    fmt(max, 0) +
    '°C</text><text x="8" y="180">' +
    fmt(min, 0) +
    '°C</text><text x="240" y="220" text-anchor="middle">Source hourly bins; descriptive distribution, not confidence interval</text></g></svg>'
  );
}
export function thermalResearchHTML(climate, options = {}) {
  const d = thermalDiagnostics(climate, options),
    t = d.thresholds,
    peak = [...d.months].sort((a, b) => b.hotHours - a.hotHours)[0];
  const metric = (title, value, unit) =>
    '<div class="reference-metric"><strong>' +
    fmt(value) +
    '</strong><small>' +
    unit +
    '</small><span>' +
    title +
    '</span></div>';
  return (
    '<details class="reference-card thermal-research" open><summary>Thermal exposure · climate diagnostics</summary><p class="analysis-decision"><strong>Analysis question:</strong> When does regional heat coincide with moisture, weak wind and high solar load, and does the mapped pedestrian network offer protection during those periods?</p><label class="thermal-threshold">Air-temperature screening threshold <select data-thermal-threshold>' +
    [26, 30, 32, 35, 38, 40]
      .map(
        (v) =>
          '<option value="' +
          v +
          '" ' +
          (v === t.temperature ? 'selected' : '') +
          '>' +
          v +
          '°C</option>',
      )
      .join('') +
    '</select></label><p class="method-note">A declared sensitivity threshold, not a physiological stress category. All counts use supported hourly records; no missing value is treated as zero.</p><div class="reference-metrics">' +
    metric('Hours ≥ ' + t.temperature + '°C', d.hotHours, 'h') +
    metric('Share of supported hours', d.hotPercent, '%') +
    metric('Longest continuous hot run', d.longestHotHours, 'h') +
    metric('Night hot-hour share · 20:00–06:00', d.nightHotPercent, '%') +
    metric('Hourly air temperature P95', d.p95, '°C') +
    metric('Temperature record coverage', d.coverage === null ? null : d.coverage * 100, '%') +
    '</div>' +
    monthlyPlot(d) +
    diurnalPlot(d) +
    '<p class="analysis-decision"><strong>Interpretation:</strong> ' +
    (d.hotHours
      ? 'Month ' +
        peak.month +
        ' contains the most threshold-exceeding records (' +
        peak.hotHours +
        ' h). Test the seasonal shade window against this climatic burden; examine long exposed routes rather than relying on a site-wide mean.'
      : 'No supported record crosses this threshold. Review seasonal sun access and lower-threshold sensitivity before inferring low thermal exposure.') +
    ' ' +
    (d.nightHotPercent > 0
      ? 'Hot night-time records also occur: daytime shade cannot resolve overnight heat retention.'
      : 'Night-time records require separate review of cooling and longwave exchange.') +
    '</p><button data-thermal-csv>Download monthly thermal diagnostics CSV</button><h3>Compound environmental conditions</h3><p>' +
    d.compoundHours +
    ' of ' +
    d.jointN +
    ' jointly supported hours meet all four declared criteria: Tair ≥ ' +
    t.temperature +
    '°C, RH ≥ ' +
    t.humidity +
    '%, 10 m regional wind &lt; ' +
    t.wind +
    ' m/s, and horizontal solar radiation ≥ ' +
    t.radiation +
    ' W/m². These screening criteria identify coincident drivers; they are not an additive risk score or proof of pedestrian heat stress.</p><h3>What the thermal model supports</h3><table><thead><tr><th>Mechanism</th><th>Evidence / implication</th></tr></thead><tbody><tr><td>Direct solar exposure</td><td>Geometric building shadows and length–time shade. Link the critical season to pedestrian duration and exposed gaps.</td></tr><tr><td>Radiant heat load</td><td>Regional radiation is available; local MRT requires shortwave and longwave exchange, sky view, materials and surface temperatures. Shade is not a measured MRT reduction.</td></tr><tr><td>Convection / ventilation</td><td>Regional 10 m forcing and uncalibrated canyon screening. Report section orientation and along-street component; a vortex is not a comfort score.</td></tr><tr><td>Evaporative cooling</td><td>Humidity constrains evaporation; a humid hot hour differs from an equally hot dry hour. Activity, clothing and acclimatisation need a stated human model.</td></tr><tr><td>Heat storage / recovery</td><td>Night-time burden is screened separately. Surface heat storage, vegetation cooling and anthropogenic heat require additional measured or modelled inputs.</td></tr></tbody></table><h3>UTCI inputs</h3><p>Local UTCI is not calculated from these regional temperature bands. UTCI requires air temperature, humidity, mean radiant temperature and wind at its specified reference height, within the model validity domain. Do not substitute surface temperature for MRT or section velocity for 10 m reference wind.</p><p class="method-note">Validation protocol: compare paired sun/shade sensor locations and matched dates, report source support and height sensitivity, calibrate wind independently, and retain orientation-specific site samples. Three cuts on one street are repeated observations. Use within-case changes before making causal or city-wide claims.</p><p class="analysis-source">Methods: <a href="https://www.utci.org/resources/develop_utci.pdf" target="_blank" rel="noopener">UTCI development framework</a> · <a href="https://docs.ladybug.tools/hb-energy-primer/components/7_thermalmap/utci_comfort_map" target="_blank" rel="noopener">Radiant and wind inputs for outdoor comfort maps</a>. ' +
    esc(climate.source) +
    ' · ' +
    esc(climate.year) +
    ' · ' +
    THERMAL_METHOD +
    '</p></details>'
  );
}
