import { solarTimestamp } from './solar-time.js';

const finite = Number.isFinite,
  esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  fmt = (v) => (finite(v) ? v.toFixed(1) : '—');
const clock = (h) => {
  const m = Math.round(h * 60);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};
const SIGMA = 5.670374419e-8;
export const RADIANT_METHOD = 'grey-environment-sphere-1.0';
/** Independent energy-balance scenario, not a SOLWEIG implementation.
 * Uniform longwave enclosure at air temperature, spherical direct projected-area
 * factor 0.25, isotropic diffuse/ground hemispheres, no surface heat storage.
 */
export function radiantMRT({
  temperature,
  dni,
  dhi,
  ghi,
  shade = 0,
  skyView = 1,
  albedo = 0.2,
  absorptivity = 0.7,
  emissivity = 0.97,
}) {
  if (
    ![temperature, dni, dhi, ghi, shade, skyView, albedo, absorptivity, emissivity].every(finite) ||
    temperature <= -273.15 ||
    [dni, dhi, ghi].some((v) => v < 0) ||
    [shade, skyView, albedo, absorptivity].some((v) => v < 0 || v > 1) ||
    !(emissivity > 0 && emissivity <= 1)
  )
    return null;
  const shortwave = (1 - shade) * dni * 0.25 + skyView * dhi * 0.5 + albedo * ghi * 0.5;
  return (
    Math.pow(
      Math.pow(temperature + 273.15, 4) + (absorptivity * shortwave) / (emissivity * SIGMA),
      0.25,
    ) - 273.15
  );
}
export function saturationVapourKPa(t) {
  if (!finite(t) || t <= -273.15) return null;
  const tk = t + 273.15,
    g = [
      -2836.5744, -6028.076559, 19.54263612, -0.02737830188, 0.000016261698, 7.0229056e-10,
      -1.8680009e-13,
    ];
  return (
    Math.exp(2.7150305 * Math.log(tk) + g.reduce((s, v, i) => s + v * Math.pow(tk, i - 2), 0)) *
    0.001
  );
}
export function utci(temperature, mrt, wind10m, humidity) {
  if (
    ![temperature, mrt, wind10m, humidity].every(finite) ||
    temperature < -50 ||
    temperature > 50 ||
    mrt - temperature < -30 ||
    mrt - temperature > 70 ||
    wind10m < 0.5 ||
    wind10m > 17 ||
    humidity < 0 ||
    humidity > 100
  )
    return null;
  const pa = (saturationVapourKPa(temperature) * humidity) / 100;
  if (pa < 0 || pa > 5) return null;
  return utciPolynomial(temperature, wind10m, mrt - temperature, pa);
}
export function utciCategory(v) {
  if (!finite(v)) return 'Outside supported input range';
  for (const [limit, label] of [
    [-40, 'Extreme cold stress'],
    [-27, 'Very strong cold stress'],
    [-13, 'Strong cold stress'],
    [0, 'Moderate cold stress'],
    [9, 'Slight cold stress'],
    [26, 'No thermal stress'],
    [32, 'Moderate heat stress'],
    [38, 'Strong heat stress'],
    [46, 'Very strong heat stress'],
  ])
    if (v <= limit) return label;
  return 'Extreme heat stress';
}
/** Map LAST to station/model standard civil time before selecting the hourly bin.
 * EPW/annual reference dates retain month/day; never relabel them as study-day observations.
 */
export function matchRadiantWeather(climate, date, hour, study, timeBasis = 'LAST') {
  if (!climate?.rows?.length || !study?.center || !finite(climate.timezone)) return null;
  const instant = timeBasis === 'Asia/Dubai'
    ? Date.parse(date + 'T00:00:00Z') + (hour - 4) * 3600000
    : solarTimestamp(date, hour, study);
  const local = instant + climate.timezone * 3600000,
    year = new Date(local).getUTCFullYear();
  let best = null,
    gap = Infinity;
  for (const r of climate.rows) {
    const mid = finite(r.midHour) ? r.midHour : r.hour - 0.5;
    for (const candidateYear of [year - 1, year, year + 1]) {
      const stamp = Date.UTC(candidateYear, r.month - 1, r.day) + mid * 3600000,
        d = Math.abs(stamp - local);
      if (d < gap) {
        gap = d;
        best = r;
      }
    }
  }
  return gap <= 1800000 + 1 ? best : null;
}
export function radiantExposure(prepared, result, climate, { albedo = 0.2, skyView = 1 } = {}) {
  const frames = (result?.frames || []).map((f, i) => {
    const row = matchRadiantWeather(climate, result.date, f.hour, prepared?.study, result.timeBasis),
      shade = finite(result.atTime?.[i]) ? result.atTime[i] : null;
    if (!row) return { hour: f.hour, reason: 'No matching climate reference hour' };
    const common = {
        temperature: row.temperature,
        dni: row.dni,
        dhi: row.dhi,
        ghi: row.ghi,
        albedo,
        skyView,
      },
      sun = radiantMRT({ ...common, shade: 0 }),
      protectedMRT = radiantMRT({ ...common, shade: 1 }),
      networkMRT = shade === null ? null : radiantMRT({ ...common, shade });
    return {
      hour: f.hour,
      sourceHour: row.hour,
      sourceMonth: row.month,
      sourceDay: row.day,
      temperature: row.temperature,
      humidity: row.humidity,
      wind10m: row.speed,
      sunMRT: sun,
      shadeMRT: protectedMRT,
      networkMRT,
      shadeFraction: shade,
      sunUTCI: utci(row.temperature, sun, row.speed, row.humidity),
      shadeUTCI: utci(row.temperature, protectedMRT, row.speed, row.humidity),
      reason: sun === null ? 'Missing supported temperature/radiation inputs' : null,
    };
  });
  return {
    method: RADIANT_METHOD,
    frames,
    source: climate?.source || null,
    period: climate?.period || climate?.year || null,
    kind: climate?.kind || null,
    assumptions: {
      albedo,
      skyView,
      absorptivity: 0.7,
      emissivity: 0.97,
      directProjectedFactor: 0.25,
      longwave: 'All longwave directions at source air temperature',
    },
    validMRT: frames.filter((f) => finite(f.sunMRT)).length,
    validUTCI: frames.filter((f) => finite(f.sunUTCI) && finite(f.shadeUTCI)).length,
  };
}
export function radiantExposureCSV(prepared, result, climate) {
  const d = radiantExposure(prepared, result, climate),
    q = (v) =>
      '"' +
      String(typeof v === 'string' && /^[=+@\t\r-]/.test(v) ? "'" + v : (v ?? '')).replaceAll(
        '"',
        '""',
      ) +
      '"';
  return (
    '\uFEFF' +
    [
      [
        'study_date',
        result.timeBasis === 'Asia/Dubai' ? 'hour_GST' : 'solar_hour_LAST',
        'reference_source',
        'reference_period',
        'reference_kind',
        'method',
        'source_month',
        'source_day',
        'source_hour_ending_convention',
        'air_temperature_c',
        'humidity_percent',
        'regional_10m_wind_ms',
        'sun_mrt_c',
        'shade_mrt_c',
        'network_energy_equivalent_mrt_c',
        'network_shaded_fraction',
        'sun_utci_c',
        'shade_utci_c',
        'shade_utci_category',
        'mrt_ready',
        'utci_ready',
        'albedo_assumed',
        'sky_view_assumed',
        'shortwave_absorptivity',
        'longwave_emissivity',
        'direct_projected_factor',
        'longwave_assumption',
        'source_time_note',
      ],
      ...d.frames.map((f) => [
        result.date,
        f.hour,
        d.source,
        d.period,
        d.kind,
        d.method,
        f.sourceMonth,
        f.sourceDay,
        f.sourceHour,
        f.temperature,
        f.humidity,
        f.wind10m,
        f.sunMRT,
        f.shadeMRT,
        f.networkMRT,
        f.shadeFraction,
        f.sunUTCI,
        f.shadeUTCI,
        utciCategory(f.shadeUTCI),
        finite(f.sunMRT),
        finite(f.sunUTCI) && finite(f.shadeUTCI),
        d.assumptions.albedo,
        d.assumptions.skyView,
        d.assumptions.absorptivity,
        d.assumptions.emissivity,
        d.assumptions.directProjectedFactor,
        d.assumptions.longwave,
        result.timeBasis === 'Asia/Dubai'
          ? 'Annual/TMY reference hour; nearest radiation midpoint within 30 min of Dubai clock time; not selected-day observation'
          : 'Annual/TMY reference hour; nearest radiation midpoint within 30 min after LAST conversion; not selected-day observation',
      ]),
    ]
      .map((r) => r.map(q).join(','))
      .join('\r\n')
  );
}
export function radiantExposureHTML(prepared, result, climate) {
  const data = radiantExposure(prepared, result, climate),
    fs = data.frames,
    all = fs.flatMap((f) => [f.sunMRT, f.shadeMRT, f.sunUTCI, f.shadeUTCI]).filter(finite),
    lo = Math.floor(Math.min(0, ...all) / 10) * 10,
    hi = Math.ceil(Math.max(40, ...all) / 10) * 10,
    x = (h) =>
      65 + ((h - (fs[0]?.hour || 0)) / ((fs.at(-1)?.hour || 1) - (fs[0]?.hour || 0) || 1)) * 690,
    y = (v) => 205 - ((v - lo) / (hi - lo)) * 160;
  const chart = (a, b, title, unit) =>
    '<svg viewBox="0 0 800 260" role="img" aria-label="' +
    title +
    '"><g font-family="Arial" fill="currentColor" font-size="11"><text x="20" y="20" font-size="14" font-weight="600">' +
    title +
    '</text><path d="M60 40V205H770" fill="none" stroke="currentColor"/>' +
    [lo, (lo + hi) / 2, hi]
      .map((v) => '<text x="52" y="' + (y(v) + 4) + '" text-anchor="end">' + fmt(v) + '</text>')
      .join('') +
    [
      [a, '#bd7347', 'Sun-exposed scenario'],
      [b, '#367e83', 'Direct-shade scenario'],
    ]
      .map(([key, color, label]) => {
        let d = '',
          previous = false;
        for (const f of fs) {
          if (!finite(f[key])) {
            previous = false;
            continue;
          }
          d += (previous ? 'L' : 'M') + x(f.hour) + ',' + y(f[key]);
          previous = true;
        }
        return (
          '<path d="' +
          d +
          '" fill="none" stroke="' +
          color +
          '" stroke-width="2.5"/>' +
          fs
            .filter((f) => finite(f[key]))
            .map(
              (f) =>
                '<circle cx="' +
                x(f.hour) +
                '" cy="' +
                y(f[key]) +
                '" r="3" fill="' +
                color +
                '"><title>' +
                fmt(f.hour) +
                ' LAST · ' +
                fmt(f[key]) +
                ' ' +
                unit +
                '</title></circle>',
            )
            .join('')
        );
      })
      .join('') +
    fs
      .map(
        (f) =>
          '<text x="' +
          x(f.hour) +
          '" y="225" text-anchor="middle">' +
          String(Math.floor(f.hour)).padStart(2, '0') +
          ':' +
          String(Math.round((f.hour % 1) * 60)).padStart(2, '0') +
          '</text>',
      )
      .join('') +
    '<text x="65" y="248" fill="#bd7347">Sun exposed</text><text x="220" y="248" fill="#367e83">Direct shade</text><text x="450" y="248">' +
    unit +
    ' · local apparent solar time</text></g></svg>';
  return (
    '<section class="radiant-exposure" data-radiant-exposure><h3>Radiant exposure & thermal stress</h3><p>Compare direct-sun and direct-shade radiation scenarios using the same regional climate reference. This isolates a radiation effect; it does not predict local cooling.</p>' +
    '<p class="shade-note">Supported samples: ' +
    data.validMRT +
    ' / ' +
    fs.length +
    ' MRT; ' +
    data.validUTCI +
    ' / ' +
    fs.length +
    ' paired UTCI. Blank cells are missing or outside the stated applicability range, never zero heat stress.</p>' +
    (data.validMRT
      ? chart(
          'sunMRT',
          'shadeMRT',
          'Mean radiant temperature · simplified radiation scenario',
          '°C MRT',
        )
      : '<p role="status">Radiant results need matching temperature, direct-normal, diffuse and global radiation records. Missing inputs are not replaced by zero.</p>') +
    (data.validUTCI
      ? chart('sunUTCI', 'shadeUTCI', 'UTCI · modelled reference-person scenario', '°C UTCI')
      : '<p>UTCI is not reported where supported inputs are missing or outside its applicability limits; calm wind is not silently raised to 0.5 m/s.</p>') +
    '<table><thead><tr><th>Solar time</th><th>Sun MRT °C</th><th>Shade MRT °C</th><th>Sun UTCI °C</th><th>Shade UTCI °C</th><th>Shade stress class</th></tr></thead><tbody>' +
    fs
      .map(
        (f) =>
          '<tr><td>' +
          clock(f.hour) +
          '</td><td>' +
          fmt(f.sunMRT) +
          '</td><td>' +
          fmt(f.shadeMRT) +
          '</td><td>' +
          fmt(f.sunUTCI) +
          '</td><td>' +
          fmt(f.shadeUTCI) +
          '</td><td>' +
          utciCategory(f.shadeUTCI) +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table><details><summary>Radiation input settings & source</summary><p>' +
    esc(data.source || 'Climate not loaded') +
    ' · ' +
    esc(data.period || 'period unavailable') +
    '. Nearest supported radiation interval midpoint within 30 minutes after LAST-to-standard-clock conversion. Source time-zone offset is required; annual/TMY month-day matching does not imply same-year observation. Typical-year or completed-year reference weather is not an observation of the selected study day.</p><p>Independent spherical-body screening: shortwave absorptivity 0.70; longwave emissivity 0.97; direct projected-area factor 0.25; albedo 0.20; sky-view factor 1.00. Both scenarios retain the same diffuse/reflected radiation and a uniform longwave environment at source air temperature. Direct shade blocks only the direct beam. Surface warming, material heat storage, multiple reflections, canopy transmission, evapotranspiration and detailed canyon longwave exchange are not solved. This is not SOLWEIG or field-validated MRT.</p><p>UTCI uses regional 10 m wind, humidity, air temperature and scenario MRT with its standard reference person/clothing input settings. Local LBM velocities are not substituted. Applicability: air −50 to 50°C; MRT−air −30 to 70°C; 10 m wind 0.5–17 m/s; humidity 0–100%; vapour pressure ≤5 kPa. Unsupported samples remain blank. Stress classification describes the modelled scenario, not certified pedestrian comfort.</p><p><a href="https://pythermalcomfort.readthedocs.io/en/latest/" target="_blank" rel="noopener">UTCI implementation and licence</a> · <a href="https://umep-dev.github.io/solweig/guide/basic-usage/" target="_blank" rel="noopener">Full radiation-model reference</a></p></details></section>'
  );
}

/* UTCI polynomial translated from pythermalcomfort/models/utci.py.
Source: https://github.com/pythermalcomfort/pythermalcomfort/blob/master/pythermalcomfort/models/utci.py
Retrieved 2026-11-14; upstream formula is the UTCI operational approximation.
MIT License

Copyright (c) 2019 Federico Tartarini

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice (including the next paragraph) shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/
function utciPolynomial(tdb, v, delta_t_tr, pa) {
  return (
    tdb +
    0.607562052 +
    -0.0227712343 * tdb +
    8.06470249 * 10 ** -4 * tdb * tdb +
    -1.54271372 * 10 ** -4 * tdb * tdb * tdb +
    -3.24651735 * 10 ** -6 * tdb * tdb * tdb * tdb +
    7.32602852 * 10 ** -8 * tdb * tdb * tdb * tdb * tdb +
    1.35959073 * 10 ** -9 * tdb * tdb * tdb * tdb * tdb * tdb +
    -2.2583652 * v +
    0.0880326035 * tdb * v +
    0.00216844454 * tdb * tdb * v +
    -1.53347087 * 10 ** -5 * tdb * tdb * tdb * v +
    -5.72983704 * 10 ** -7 * tdb * tdb * tdb * tdb * v +
    -2.55090145 * 10 ** -9 * tdb * tdb * tdb * tdb * tdb * v +
    -0.751269505 * v * v +
    -0.00408350271 * tdb * v * v +
    -5.21670675 * 10 ** -5 * tdb * tdb * v * v +
    1.94544667 * 10 ** -6 * tdb * tdb * tdb * v * v +
    1.14099531 * 10 ** -8 * tdb * tdb * tdb * tdb * v * v +
    0.158137256 * v * v * v +
    -6.57263143 * 10 ** -5 * tdb * v * v * v +
    2.22697524 * 10 ** -7 * tdb * tdb * v * v * v +
    -4.16117031 * 10 ** -8 * tdb * tdb * tdb * v * v * v +
    -0.0127762753 * v * v * v * v +
    9.66891875 * 10 ** -6 * tdb * v * v * v * v +
    2.52785852 * 10 ** -9 * tdb * tdb * v * v * v * v +
    4.56306672 * 10 ** -4 * v * v * v * v * v +
    -1.74202546 * 10 ** -7 * tdb * v * v * v * v * v +
    -5.91491269 * 10 ** -6 * v * v * v * v * v * v +
    0.398374029 * delta_t_tr +
    1.83945314 * 10 ** -4 * tdb * delta_t_tr +
    -1.7375451 * 10 ** -4 * tdb * tdb * delta_t_tr +
    -7.60781159 * 10 ** -7 * tdb * tdb * tdb * delta_t_tr +
    3.77830287 * 10 ** -8 * tdb * tdb * tdb * tdb * delta_t_tr +
    5.43079673 * 10 ** -10 * tdb * tdb * tdb * tdb * tdb * delta_t_tr +
    -0.0200518269 * v * delta_t_tr +
    8.92859837 * 10 ** -4 * tdb * v * delta_t_tr +
    3.45433048 * 10 ** -6 * tdb * tdb * v * delta_t_tr +
    -3.77925774 * 10 ** -7 * tdb * tdb * tdb * v * delta_t_tr +
    -1.69699377 * 10 ** -9 * tdb * tdb * tdb * tdb * v * delta_t_tr +
    1.69992415 * 10 ** -4 * v * v * delta_t_tr +
    -4.99204314 * 10 ** -5 * tdb * v * v * delta_t_tr +
    2.47417178 * 10 ** -7 * tdb * tdb * v * v * delta_t_tr +
    1.07596466 * 10 ** -8 * tdb * tdb * tdb * v * v * delta_t_tr +
    8.49242932 * 10 ** -5 * v * v * v * delta_t_tr +
    1.35191328 * 10 ** -6 * tdb * v * v * v * delta_t_tr +
    -6.21531254 * 10 ** -9 * tdb * tdb * v * v * v * delta_t_tr +
    -4.99410301 * 10 ** -6 * v * v * v * v * delta_t_tr +
    -1.89489258 * 10 ** -8 * tdb * v * v * v * v * delta_t_tr +
    8.15300114 * 10 ** -8 * v * v * v * v * v * delta_t_tr +
    7.5504309 * 10 ** -4 * delta_t_tr * delta_t_tr +
    -5.65095215 * 10 ** -5 * tdb * delta_t_tr * delta_t_tr +
    -4.52166564 * 10 ** -7 * tdb * tdb * delta_t_tr * delta_t_tr +
    2.46688878 * 10 ** -8 * tdb * tdb * tdb * delta_t_tr * delta_t_tr +
    2.42674348 * 10 ** -10 * tdb * tdb * tdb * tdb * delta_t_tr * delta_t_tr +
    1.5454725 * 10 ** -4 * v * delta_t_tr * delta_t_tr +
    5.2411097 * 10 ** -6 * tdb * v * delta_t_tr * delta_t_tr +
    -8.75874982 * 10 ** -8 * tdb * tdb * v * delta_t_tr * delta_t_tr +
    -1.50743064 * 10 ** -9 * tdb * tdb * tdb * v * delta_t_tr * delta_t_tr +
    -1.56236307 * 10 ** -5 * v * v * delta_t_tr * delta_t_tr +
    -1.33895614 * 10 ** -7 * tdb * v * v * delta_t_tr * delta_t_tr +
    2.49709824 * 10 ** -9 * tdb * tdb * v * v * delta_t_tr * delta_t_tr +
    6.51711721 * 10 ** -7 * v * v * v * delta_t_tr * delta_t_tr +
    1.94960053 * 10 ** -9 * tdb * v * v * v * delta_t_tr * delta_t_tr +
    -1.00361113 * 10 ** -8 * v * v * v * v * delta_t_tr * delta_t_tr +
    -1.21206673 * 10 ** -5 * delta_t_tr * delta_t_tr * delta_t_tr +
    -2.1820366 * 10 ** -7 * tdb * delta_t_tr * delta_t_tr * delta_t_tr +
    7.51269482 * 10 ** -9 * tdb * tdb * delta_t_tr * delta_t_tr * delta_t_tr +
    9.79063848 * 10 ** -11 * tdb * tdb * tdb * delta_t_tr * delta_t_tr * delta_t_tr +
    1.25006734 * 10 ** -6 * v * delta_t_tr * delta_t_tr * delta_t_tr +
    -1.81584736 * 10 ** -9 * tdb * v * delta_t_tr * delta_t_tr * delta_t_tr +
    -3.52197671 * 10 ** -10 * tdb * tdb * v * delta_t_tr * delta_t_tr * delta_t_tr +
    -3.3651463 * 10 ** -8 * v * v * delta_t_tr * delta_t_tr * delta_t_tr +
    1.35908359 * 10 ** -10 * tdb * v * v * delta_t_tr * delta_t_tr * delta_t_tr +
    4.1703262 * 10 ** -10 * v * v * v * delta_t_tr * delta_t_tr * delta_t_tr +
    -1.30369025 * 10 ** -9 * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    4.13908461 * 10 ** -10 * tdb * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    9.22652254 * 10 ** -12 * tdb * tdb * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    -5.08220384 * 10 ** -9 * v * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    -2.24730961 * 10 ** -11 * tdb * v * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    1.17139133 * 10 ** -10 * v * v * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    6.62154879 * 10 ** -10 * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    4.0386326 * 10 ** -13 * tdb * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    1.95087203 * 10 ** -12 * v * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr +
    -4.73602469 *
      10 ** -12 *
      delta_t_tr *
      delta_t_tr *
      delta_t_tr *
      delta_t_tr *
      delta_t_tr *
      delta_t_tr +
    5.12733497 * pa +
    -0.312788561 * tdb * pa +
    -0.0196701861 * tdb * tdb * pa +
    9.9969087 * 10 ** -4 * tdb * tdb * tdb * pa +
    9.51738512 * 10 ** -6 * tdb * tdb * tdb * tdb * pa +
    -4.66426341 * 10 ** -7 * tdb * tdb * tdb * tdb * tdb * pa +
    0.548050612 * v * pa +
    -0.00330552823 * tdb * v * pa +
    -0.0016411944 * tdb * tdb * v * pa +
    -5.16670694 * 10 ** -6 * tdb * tdb * tdb * v * pa +
    9.52692432 * 10 ** -7 * tdb * tdb * tdb * tdb * v * pa +
    -0.0429223622 * v * v * pa +
    0.00500845667 * tdb * v * v * pa +
    1.00601257 * 10 ** -6 * tdb * tdb * v * v * pa +
    -1.81748644 * 10 ** -6 * tdb * tdb * tdb * v * v * pa +
    -1.25813502 * 10 ** -3 * v * v * v * pa +
    -1.79330391 * 10 ** -4 * tdb * v * v * v * pa +
    2.34994441 * 10 ** -6 * tdb * tdb * v * v * v * pa +
    1.29735808 * 10 ** -4 * v * v * v * v * pa +
    1.2906487 * 10 ** -6 * tdb * v * v * v * v * pa +
    -2.28558686 * 10 ** -6 * v * v * v * v * v * pa +
    -0.0369476348 * delta_t_tr * pa +
    0.00162325322 * tdb * delta_t_tr * pa +
    -3.1427968 * 10 ** -5 * tdb * tdb * delta_t_tr * pa +
    2.59835559 * 10 ** -6 * tdb * tdb * tdb * delta_t_tr * pa +
    -4.77136523 * 10 ** -8 * tdb * tdb * tdb * tdb * delta_t_tr * pa +
    8.6420339 * 10 ** -3 * v * delta_t_tr * pa +
    -6.87405181 * 10 ** -4 * tdb * v * delta_t_tr * pa +
    -9.13863872 * 10 ** -6 * tdb * tdb * v * delta_t_tr * pa +
    5.15916806 * 10 ** -7 * tdb * tdb * tdb * v * delta_t_tr * pa +
    -3.59217476 * 10 ** -5 * v * v * delta_t_tr * pa +
    3.28696511 * 10 ** -5 * tdb * v * v * delta_t_tr * pa +
    -7.10542454 * 10 ** -7 * tdb * tdb * v * v * delta_t_tr * pa +
    -1.243823 * 10 ** -5 * v * v * v * delta_t_tr * pa +
    -7.385844 * 10 ** -9 * tdb * v * v * v * delta_t_tr * pa +
    2.20609296 * 10 ** -7 * v * v * v * v * delta_t_tr * pa +
    -7.3246918 * 10 ** -4 * delta_t_tr * delta_t_tr * pa +
    -1.87381964 * 10 ** -5 * tdb * delta_t_tr * delta_t_tr * pa +
    4.80925239 * 10 ** -6 * tdb * tdb * delta_t_tr * delta_t_tr * pa +
    -8.7549204 * 10 ** -8 * tdb * tdb * tdb * delta_t_tr * delta_t_tr * pa +
    2.7786293 * 10 ** -5 * v * delta_t_tr * delta_t_tr * pa +
    -5.06004592 * 10 ** -6 * tdb * v * delta_t_tr * delta_t_tr * pa +
    1.14325367 * 10 ** -7 * tdb * tdb * v * delta_t_tr * delta_t_tr * pa +
    2.53016723 * 10 ** -6 * v * v * delta_t_tr * delta_t_tr * pa +
    -1.72857035 * 10 ** -8 * tdb * v * v * delta_t_tr * delta_t_tr * pa +
    -3.95079398 * 10 ** -8 * v * v * v * delta_t_tr * delta_t_tr * pa +
    -3.59413173 * 10 ** -7 * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    7.04388046 * 10 ** -7 * tdb * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    -1.89309167 * 10 ** -8 * tdb * tdb * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    -4.79768731 * 10 ** -7 * v * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    7.96079978 * 10 ** -9 * tdb * v * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    1.62897058 * 10 ** -9 * v * v * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    3.94367674 * 10 ** -8 * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    -1.18566247 * 10 ** -9 * tdb * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    3.34678041 * 10 ** -10 * v * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    -1.15606447 * 10 ** -10 * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * pa +
    -2.80626406 * pa * pa +
    0.548712484 * tdb * pa * pa +
    -0.0039942841 * tdb * tdb * pa * pa +
    -9.54009191 * 10 ** -4 * tdb * tdb * tdb * pa * pa +
    1.93090978 * 10 ** -5 * tdb * tdb * tdb * tdb * pa * pa +
    -0.308806365 * v * pa * pa +
    0.0116952364 * tdb * v * pa * pa +
    4.95271903 * 10 ** -4 * tdb * tdb * v * pa * pa +
    -1.90710882 * 10 ** -5 * tdb * tdb * tdb * v * pa * pa +
    0.00210787756 * v * v * pa * pa +
    -6.98445738 * 10 ** -4 * tdb * v * v * pa * pa +
    2.30109073 * 10 ** -5 * tdb * tdb * v * v * pa * pa +
    4.1785659 * 10 ** -4 * v * v * v * pa * pa +
    -1.27043871 * 10 ** -5 * tdb * v * v * v * pa * pa +
    -3.04620472 * 10 ** -6 * v * v * v * v * pa * pa +
    0.0514507424 * delta_t_tr * pa * pa +
    -0.00432510997 * tdb * delta_t_tr * pa * pa +
    8.99281156 * 10 ** -5 * tdb * tdb * delta_t_tr * pa * pa +
    -7.14663943 * 10 ** -7 * tdb * tdb * tdb * delta_t_tr * pa * pa +
    -2.66016305 * 10 ** -4 * v * delta_t_tr * pa * pa +
    2.63789586 * 10 ** -4 * tdb * v * delta_t_tr * pa * pa +
    -7.01199003 * 10 ** -6 * tdb * tdb * v * delta_t_tr * pa * pa +
    -1.06823306 * 10 ** -4 * v * v * delta_t_tr * pa * pa +
    3.61341136 * 10 ** -6 * tdb * v * v * delta_t_tr * pa * pa +
    2.29748967 * 10 ** -7 * v * v * v * delta_t_tr * pa * pa +
    3.04788893 * 10 ** -4 * delta_t_tr * delta_t_tr * pa * pa +
    -6.42070836 * 10 ** -5 * tdb * delta_t_tr * delta_t_tr * pa * pa +
    1.16257971 * 10 ** -6 * tdb * tdb * delta_t_tr * delta_t_tr * pa * pa +
    7.68023384 * 10 ** -6 * v * delta_t_tr * delta_t_tr * pa * pa +
    -5.47446896 * 10 ** -7 * tdb * v * delta_t_tr * delta_t_tr * pa * pa +
    -3.5993791 * 10 ** -8 * v * v * delta_t_tr * delta_t_tr * pa * pa +
    -4.36497725 * 10 ** -6 * delta_t_tr * delta_t_tr * delta_t_tr * pa * pa +
    1.68737969 * 10 ** -7 * tdb * delta_t_tr * delta_t_tr * delta_t_tr * pa * pa +
    2.67489271 * 10 ** -8 * v * delta_t_tr * delta_t_tr * delta_t_tr * pa * pa +
    3.23926897 * 10 ** -9 * delta_t_tr * delta_t_tr * delta_t_tr * delta_t_tr * pa * pa +
    -0.0353874123 * pa * pa * pa +
    -0.22120119 * tdb * pa * pa * pa +
    0.0155126038 * tdb * tdb * pa * pa * pa +
    -2.63917279 * 10 ** -4 * tdb * tdb * tdb * pa * pa * pa +
    0.0453433455 * v * pa * pa * pa +
    -0.00432943862 * tdb * v * pa * pa * pa +
    1.45389826 * 10 ** -4 * tdb * tdb * v * pa * pa * pa +
    2.1750861 * 10 ** -4 * v * v * pa * pa * pa +
    -6.66724702 * 10 ** -5 * tdb * v * v * pa * pa * pa +
    3.3321714 * 10 ** -5 * v * v * v * pa * pa * pa +
    -0.00226921615 * delta_t_tr * pa * pa * pa +
    3.80261982 * 10 ** -4 * tdb * delta_t_tr * pa * pa * pa +
    -5.45314314 * 10 ** -9 * tdb * tdb * delta_t_tr * pa * pa * pa +
    -7.96355448 * 10 ** -4 * v * delta_t_tr * pa * pa * pa +
    2.53458034 * 10 ** -5 * tdb * v * delta_t_tr * pa * pa * pa +
    -6.31223658 * 10 ** -6 * v * v * delta_t_tr * pa * pa * pa +
    3.02122035 * 10 ** -4 * delta_t_tr * delta_t_tr * pa * pa * pa +
    -4.77403547 * 10 ** -6 * tdb * delta_t_tr * delta_t_tr * pa * pa * pa +
    1.73825715 * 10 ** -6 * v * delta_t_tr * delta_t_tr * pa * pa * pa +
    -4.09087898 * 10 ** -7 * delta_t_tr * delta_t_tr * delta_t_tr * pa * pa * pa +
    0.614155345 * pa * pa * pa * pa +
    -0.0616755931 * tdb * pa * pa * pa * pa +
    0.00133374846 * tdb * tdb * pa * pa * pa * pa +
    0.00355375387 * v * pa * pa * pa * pa +
    -5.13027851 * 10 ** -4 * tdb * v * pa * pa * pa * pa +
    1.02449757 * 10 ** -4 * v * v * pa * pa * pa * pa +
    -0.00148526421 * delta_t_tr * pa * pa * pa * pa +
    -4.11469183 * 10 ** -5 * tdb * delta_t_tr * pa * pa * pa * pa +
    -6.80434415 * 10 ** -6 * v * delta_t_tr * pa * pa * pa * pa +
    -9.77675906 * 10 ** -6 * delta_t_tr * delta_t_tr * pa * pa * pa * pa +
    0.0882773108 * pa * pa * pa * pa * pa +
    -0.00301859306 * tdb * pa * pa * pa * pa * pa +
    0.00104452989 * v * pa * pa * pa * pa * pa +
    2.47090539 * 10 ** -4 * delta_t_tr * pa * pa * pa * pa * pa +
    0.00148348065 * pa * pa * pa * pa * pa * pa
  );
}
