import { openChartDetail } from './chart-detail.js';
import { download } from './map-export-ui.js';
import { thermalResearchHTML, thermalDiagnostics, thermalResearchCSV } from './thermal-research.js';
import { loadKeyMapData, keyMapsSVG } from './key-maps.js';
import { siteOverview } from './plates.js';
import { median } from './geometry.js';
import { solarAt } from './map-model.js';
import { climateSeries } from './site-insights.js';
import { monthlyGraphic, windGraphic, sunGraphic } from './analysis-graphics.js';
import { layerRequirement } from './map-layers.js';
import {
  loadSiteClimate,
  climateKey,
  temperatureBands,
  precipitationSeries,
  radiationRose,
  daylightHours,
  loadAirQuality,
} from './climate-data.js';

const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const num = (x, d = 1) =>
  Number.isFinite(x) ? x.toLocaleString('en', { maximumFractionDigits: d }) : '—';
const average = (a) => {
  a = a.filter(Number.isFinite);
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
};
const sum = (a) => {
  a = a.filter(Number.isFinite);
  return a.length ? a.reduce((s, v) => s + v, 0) : null;
};
const card = (title, body, note = '') =>
  '<details class="reference-card" open><summary>' +
  esc(title) +
  '</summary>' +
  body +
  (note ? '<p class="method-note">' + esc(note) + '</p>' : '') +
  '</details>';
const metric = (label, value, unit = '', digits = 1) =>
  '<div class="reference-metric"><strong>' +
  (typeof value === 'string' ? esc(value) : num(value, digits)) +
  '</strong><small>' +
  esc(unit) +
  '</small><span>' +
  esc(label) +
  '</span></div>';
const metrics = (body) => '<div class="reference-metrics">' + body + '</div>';
const note = (s) => '<p class="method-note">' + esc(s) + '</p>';

function bandsGraphic(months) {
  const width = 312,
    height = 184,
    legend = months[0].bands;
  let body = '';
  for (let i = 0; i < months.length; i++) {
    let x = 37 + i * 22,
      y = 132;
    for (let b of months[i].bands) {
      if (!Number.isFinite(b.share)) continue;
      const h = b.share * 110;
      y -= h;
      body +=
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="14" height="' +
        h +
        '" fill="' +
        b.color +
        '"><title>' +
        b.name +
        ': ' +
        num(b.share * 100) +
        '%</title></rect>';
    }
    body += '<text x="' + (x + 7) + '" y="147" text-anchor="middle">' + (i + 1) + '</text>';
  }
  for (let i = 0; i <= 4; i++) {
    let y = 132 - i * 27.5;
    body +=
      '<path d="M31 ' +
      y +
      'H304" stroke="#ffffff" opacity=".7"/><text x="26" y="' +
      (y + 3) +
      '" text-anchor="end">' +
      i * 25 +
      '</text>';
  }
  body += '<text x="13" y="12">%</text>';
  return (
    '<svg class="insight-chart" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img" aria-label="Monthly outdoor air temperature bands">' +
    body +
    '</svg><div class="analysis-key">' +
    legend
      .map((b) => '<span><i style="background:' + b.color + '"></i>' + esc(b.name) + '</span>')
      .join('') +
    '</div>'
  );
}
function precipitationGraphic(rows) {
  const max = Math.max(1, ...rows.map((r) => r.precipitation).filter(Number.isFinite)),
    h = 145;
  let body = '';
  for (let i = 0; i <= 4; i++) {
    let y = 118 - i * 23;
    body +=
      '<path d="M30 ' +
      y +
      'H304" stroke="#eeeeee"/><text x="25" y="' +
      (y + 3) +
      '" text-anchor="end">' +
      num((max * i) / 4, 0) +
      '</text>';
  }
  for (let i = 0; i < 12; i++) {
    const v = rows[i].precipitation;
    if (Number.isFinite(v))
      body +=
        '<rect x="' +
        (36 + i * 22) +
        '" y="' +
        (118 - (v / max) * 92) +
        '" width="13" height="' +
        (v / max) * 92 +
        '" fill="#7aa4c0"><title>' +
        num(v) +
        ' mm</title></rect>';
    body += '<text x="' + (42 + i * 22) + '" y="134" text-anchor="middle">' + (i + 1) + '</text>';
  }
  body += '<text x="30" y="12">mm</text>';
  return (
    '<svg class="insight-chart" viewBox="0 0 312 ' +
    h +
    '" role="img" aria-label="Monthly precipitation totals">' +
    body +
    '</svg>'
  );
}
function resourceRoseGraphic(rows) {
  const max = Math.max(1, ...rows.map((r) => r.value).filter(Number.isFinite)),
    p = (degrees, r) => [
      156 + Math.sin((degrees * Math.PI) / 180) * r,
      126 - Math.cos((degrees * Math.PI) / 180) * r,
    ];
  let body = '';
  for (let i = 1; i <= 4; i++)
    body += '<circle cx="156" cy="126" r="' + i * 23 + '" fill="none" stroke="#ececec"/>';
  for (let r of rows) {
    if (!Number.isFinite(r.value)) continue;
    let a = p(r.direction - 8, (92 * r.value) / max),
      b = p(r.direction + 8, (92 * r.value) / max);
    body +=
      '<path d="M156 126L' +
      a.join(' ') +
      'A' +
      (92 * r.value) / max +
      ' ' +
      (92 * r.value) / max +
      ' 0 0 1 ' +
      b.join(' ') +
      'Z" fill="#df9f44"><title>' +
      r.direction +
      '°: ' +
      num(r.value) +
      ' kWh/m²</title></path>';
  }
  for (let i = 0; i < 8; i++) {
    let q = p(i * 45, 108);
    body +=
      '<text x="' +
      q[0] +
      '" y="' +
      q[1] +
      '" text-anchor="middle">' +
      ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i] +
      '</text>';
  }
  return (
    '<svg class="wind-rose" viewBox="0 0 312 250" role="img" aria-label="Approximate unshaded annual vertical-surface solar resource">' +
    body +
    '</svg>'
  );
}

function setupStyle() {
  if (document.getElementById('analysis-panel-style')) return;
  const style = document.createElement('style');
  style.id = 'analysis-panel-style';
  style.textContent =
    '.analysis-key{display:flex;flex-wrap:wrap;gap:5px 10px;font-size:9px;color:var(--muted)}.analysis-key span{white-space:nowrap}.analysis-key i{display:inline-block;width:9px;height:9px;margin-right:3px}.analysis-source{font-size:10px;line-height:1.6;color:var(--muted)}.analysis-source a{text-decoration:underline}.analysis-pending{padding:22px 0;color:var(--muted);font-size:11px}.analysis-source-row{display:flex;gap:6px;align-items:center;justify-content:space-between;margin-top:12px}.analysis-source-row button{font-size:10px;padding:5px 8px}.analysis-copy{font-size:11px;line-height:1.65}.analysis-panel .reference-card>summary{margin-bottom:10px}.analysis-panel .reference-card svg text{font-family:Arial,sans-serif;font-size:9px;fill:#939393}.analysis-panel .reference-card svg{max-width:100%;height:auto}.analysis-panel .reference-metrics{margin-bottom:5px}';
  document.head.append(style);
}

export function setupAnalysisPanel(api) {
  const { state, scene, tell, safeExport } = api;
  let thermalThreshold = 32;
  let lastPaintState=null;
  let container = null,
    season = 'all',
    pending = false,
    error = '',
    requestId = 0,
    requestKey = null,
    controller = null,
    disposed = false,
    airPending = false,
    airError = '',
    airKey = null,
    air = null,
    airController = null,
    airRequest = 0,
    keyMapData = null,
    keyMapPending = false;
  setupStyle();
  const currentKey = () => climateKey(state.study, state.date);
  const active = () =>
    !disposed &&
    state.loaded &&
    (!state.program || state.program === 'site') &&
    state.info === 'analysis' &&
    container?.isConnected;
  function paintIfActive() {
    if (active()) render(container);
  }
  async function weather(force = false) {
    const key = currentKey();
    if ((pending && requestKey === key) || (!force && state.climate?.climateKey === key)) return;
    pending = true;
    requestKey = key;
    error = '';
    const id = ++requestId,
      revision = state.revision;
    controller?.abort();
    controller = new AbortController();
    try {
      const c = await loadSiteClimate(
        { ...state.study, center: [...state.study.center] },
        state.date,
        { signal: controller.signal },
      );
      if (!disposed && id === requestId && revision === state.revision && key === currentKey()) {
        state.climate = c;
      }
    } catch (e) {
      if (!disposed && id === requestId && key === currentKey() && e.name !== 'AbortError')
        error = e.message;
    } finally {
      if (id === requestId) {
        pending = false;
        paintIfActive();
      }
    }
  }
  async function airQuality() {
    if (airPending) return;
    airKey = currentKey();
    airPending = true;
    airError = '';
    const id = ++airRequest,
      key = currentKey(),
      revision = state.revision;
    airController = new AbortController();
    paintIfActive();
    try {
      const result = await loadAirQuality(
        { ...state.study, center: [...state.study.center] },
        { signal: airController.signal },
      );
      if (!disposed && id === airRequest && revision === state.revision && key === currentKey()) {
        air = result;
        airKey = key;
      }
    } catch (e) {
      if (id === airRequest && key === currentKey() && e.name !== 'AbortError')
        airError = e.message;
    } finally {
      if (id === airRequest) {
        airPending = false;
        paintIfActive();
      }
    }
  }
  function exportPanel() {
    if (!container) return;
    const pages = [];
    let y = 70,
      parts = [
        '<text x="35" y="35" font-size="23">Urban Morphos · Site analysis</text>',
        '<text x="35" y="56" font-size="12">' +
          esc(state.study.name + ' · ' + state.date) +
          '</text>',
      ];
    for (let c of container.querySelectorAll('.reference-card[open]')) {
      const start = parts.length,
        top = y;
      const title = c.querySelector('summary')?.textContent || '',
        svgs = c.querySelectorAll('svg');
      parts.push(
        '<path d="M35 ' +
          y +
          'H665" stroke="#ddd"/><text x="35" y="' +
          (y + 26) +
          '" font-size="18">' +
          esc(title) +
          '</text>',
      );
      y += 40;
      for (const svg of svgs) {
        const vb = (svg.getAttribute('viewBox') || '0 0 312 154').split(/\s+/).map(Number),
          h = Math.min(300, vb[3] * 1.5);
        parts.push(
          '<svg x="40" y="' +
            y +
            '" width="620" height="' +
            h +
            '" viewBox="' +
            vb.join(' ') +
            '">' +
            svg.innerHTML +
            '</svg>',
        );
        y += h + 15;
      }
      for (const m of c.querySelectorAll('.reference-metric')) {
        parts.push(
          '<text x="40" y="' + y + '" font-size="12">' + esc(m.textContent.trim()) + '</text>',
        );
        y += 22;
      }
      for (const key of c.querySelectorAll('.analysis-key span')) {
        const color = key.querySelector('i')?.style.backgroundColor || '#607d8b';
        parts.push(
          '<rect x="40" y="' +
            (y - 9) +
            '" width="9" height="9" fill="' +
            esc(color) +
            '"/><text x="55" y="' +
            y +
            '" font-size="10">' +
            esc(key.textContent.trim()) +
            '</text>',
        );
        y += 17;
      }
      for (const p of c.querySelectorAll('.method-note,.analysis-source'))
        for (const line of p.textContent.trim().match(/.{1,95}(?:\s|$)/g) || []) {
          parts.push(
            '<text x="40" y="' + y + '" font-size="10" fill="#777">' + esc(line) + '</text>',
          );
          y += 17;
        }
      y += 25;
      pages.push({
        title: state.study.name + ' · ' + title,
        width: 700,
        height: y - top + 50,
        svg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="' +
          (y - top + 50) +
          '" viewBox="0 0 700 ' +
          (y - top + 50) +
          '"><rect width="700" height="' +
          (y - top + 50) +
          '" fill="white"/><g font-family="Arial" fill="#333" transform="translate(0 ' +
          (20 - top) +
          ')">' +
          parts.slice(start).join('') +
          '</g></svg>',
      });
    }
    safeExport({
      pages,
      title: 'Urban Morphos Analysis',
      width: 700,
      height: y + 30,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="' +
        (y + 30) +
        '" viewBox="0 0 700 ' +
        (y + 30) +
        '"><rect width="700" height="' +
        (y + 30) +
        '" fill="white"/><g font-family="Arial" fill="#333">' +
        parts.join('') +
        '</g></svg>',
    });
  }
  function render(node) {
    container = node;
    container.classList.add('analysis-panel');
    const key = currentKey(),
      c = state.climate?.climateKey === key ? state.climate : null;
    if (requestKey !== null && requestKey !== key) {
      controller?.abort();
      requestId++;
      pending = false;
      requestKey = null;
      error = '';
    }
    if (airKey !== key) {
      air = null;
      airError = '';
    }
    const paintState=[key,state.revision,state.boundaryId,state.units,c,season,pending,error,air,airPending,airError,keyMapData,thermalThreshold,document.documentElement.dataset.theme];
    if(lastPaintState&&paintState.every((v,i)=>v===lastPaintState[i])&&container.querySelector('#analysis-panel-export'))return;
    lastPaintState=paintState;
    const o = siteOverview(scene()),
      bs = state.data.features.filter((f) => f.properties.kind === 'building'),
      hs = bs
        .filter((f) => !f.properties.heightProxy && Number.isFinite(f.properties.displayHeight))
        .map((f) => f.properties.displayHeight),
      lat = state.study.center[1],
      lon = state.study.center[0];
    let html =
      '<div class="reference-actions"><button id="analysis-panel-export">Export</button></div>' +
      (state.units === 'imperial'
        ? note(
            'Analysis values remain in SI units, as labelled, independently of map display units.',
          )
        : '') +
      card(
        'Coordinates',
        (keyMapData
          ? '<div class="coordinate-vector-map">' +
            keyMapsSVG(state, keyMapData) +
            '</div><p class="method-note">Illustrated vector location maps · click to enlarge.</p>'
          : '<p class="method-note">Loading regional key maps…</p>') +
          '<p class="analysis-copy"><b>' +
          esc(state.study.name) +
          '</b><br>' +
          Math.abs(lat).toFixed(5) +
          '° ' +
          (lat < 0 ? 'S' : 'N') +
          ' / ' +
          Math.abs(lon).toFixed(5) +
          '° ' +
          (lon < 0 ? 'W' : 'E') +
          '</p>',
      ) +
      card(
        'Site summary',
        metrics(
          metric('Site area', o.siteArea / 1e6, 'km²', 3) +
            metric('Building coverage', o.coverage, '%') +
            metric('Building units', bs.length, '', 0) +
            metric('Height data coverage', bs.length ? (hs.length / bs.length) * 100 : null, '%') +
            metric('Mapped street length', o.roadLength / 1000, 'km') +
            metric('Supported height records', hs.length + ' / ' + bs.length),
        ),
        'Mapped geometry inside the selected boundary. Missing heights are excluded.',
      );
    if (!c) {
      html += card(
        'Climate',
        '<div class="analysis-pending" role="status">' +
          esc(error || 'Loading weather for this location…') +
          '</div>' +
          (error ? '<button id="analysis-weather-retry">Retry weather</button>' : ''),
        'Nearby bundled EPW stations are preferred; other locations use a completed calendar year of ERA5. No unrelated city is substituted.',
      );
    } else {
      const a = climateSeries(c, season),
        ms = a.months,
        temps = c.rows.map((r) => r.temperature).filter(Number.isFinite),
        bands = temperatureBands(c),
        mild = sum(bands.map((m) => m.bands[2].count)),
        validTemps = sum(bands.map((m) => m.total)),
        rose = radiationRose(c, state.study),
        radiation = rose.filter((r) => Number.isFinite(r.value)),
        peak = radiation.length ? radiation.reduce((a, b) => (a.value > b.value ? a : b)) : null,
        wet = precipitationSeries(c),
        precip = sum(wet.map((m) => m.precipitation)),
        snow = sum(wet.map((m) => m.snowfall)),
        windValues = c.rows.filter((r) => Number.isFinite(r.speed)),
        windBins = climateSeries(c).wind,
        dominant = windBins.reduce((a, b) => (a.count > b.count ? a : b)),
        dates = ['06-21', '03-20', '12-21'],
        year = state.date.slice(0, 4);
      state.thermalDiagnostics = thermalDiagnostics(c, { temperature: thermalThreshold });
      html += card(
        'Temperature',
        monthlyGraphic(ms, 'temperature') +
          metrics(
            metric('Annual hourly mean', average(temps), '°C') +
              metric(
                'Warmest monthly mean',
                Math.max(...ms.map((m) => m.temperature).filter(Number.isFinite)),
                '°C',
              ),
          ),
        'Weather at ' +
          c.station +
          ' · ' +
          c.year +
          '. Pale range shows hourly extrema, not a forecast interval.',
      );
      html += card(
        'Outdoor air temperature',
        bandsGraphic(bands) +
          metrics(
            metric('Hours in the mild band', validTemps ? (mild / validTemps) * 100 : null, '%'),
          ) +
          '<p class="analysis-copy">Mild band: 9–26°C</p>',
        'Temperature-only descriptive bands, not UTCI or pedestrian comfort.',
      );
      html += card(
        'Wind',
        '<div class="reference-actions">' +
          [
            ['all', 'All'],
            ['spring', 'Spr'],
            ['summer', 'Sum'],
            ['autumn', 'Aut'],
            ['winter', 'Win'],
          ]
            .map(
              ([k, label]) =>
                '<button data-analysis-season="' +
                k +
                '" class="' +
                (season === k ? 'on' : '') +
                '">' +
                label +
                '</button>',
            )
            .join('') +
          '</div>' +
          windGraphic(a) +
          metrics(
            metric('Prevailing direction', dominant.count ? dominant.direction : null, '°') +
              metric('Annual mean speed', average(windValues.map((r) => r.speed)), 'm/s') +
              metric(
                'Calm hours (<0.5 m/s)',
                windValues.length
                  ? (windValues.filter((r) => r.speed < 0.5).length / windValues.length) * 100
                  : null,
                '%',
              ) +
              metric('Selected seasonal records', a.rows, 'hours', 0),
          ),
        'Meteorological wind-from direction at station/model-grid scale, not street CFD.',
      );
      html += card(
        'Humidity',
        monthlyGraphic(ms, 'humidity') +
          metrics(metric('Annual hourly mean RH', average(c.rows.map((r) => r.humidity)), '%')),
      );
      html += card(
        'Solar radiation',
        monthlyGraphic(ms, 'ghi') +
          metrics(
            metric('Annual GHI', sum(ms.map((m) => m.ghi)), 'kWh/m²') +
              metric('Annual DNI', sum(ms.map((m) => m.dni)), 'kWh/m²') +
              metric('Annual DHI', sum(ms.map((m) => m.dhi)), 'kWh/m²'),
          ),
        'Solar resource over one-hour intervals. This does not include shading by local buildings.',
      );
      html += card(
        'Radiation rose',
        resourceRoseGraphic(rose) +
          metrics(
            metric('Peak face azimuth', peak?.direction, '°') +
              metric('Peak annual vertical resource', peak?.value, 'kWh/m²'),
          ),
        'Approximate unshaded vertical surfaces: DNI projection, isotropic diffuse sky and 0.2-albedo ground reflection. A resource comparison, not a facade simulation.',
      );
      html += card(
        'Sun path',
        sunGraphic(state.study, year) +
          metrics(
            dates
              .map(
                (d, i) =>
                  metric(
                    [
                      'June-solstice noon altitude',
                      'Equinox noon altitude',
                      'December-solstice noon altitude',
                    ][i],
                    solarAt(year + '-' + d, 12, state.study).altitude,
                    '°',
                  ) +
                  metric(
                    ['June-solstice daylight', 'Equinox daylight', 'December-solstice daylight'][i],
                    daylightHours(lat, year + '-' + d),
                    'h',
                  ),
              )
              .join(''),
          ),
        'Solar noon and geometric daylight; civil time and obstructions are separate.',
      );
      html += card(
        'Precipitation & snow',
        precip === null
          ? '<p class="no-data">These variables are not present in this EPW. Use ERA5 weather to compare precipitation at this location.</p>'
          : precipitationGraphic(wet) +
              metrics(
                metric('Annual precipitation', precip, 'mm') +
                  metric('Annual snowfall', snow, 'cm'),
              ),
        'Precipitation is the hourly total; snowfall depth is in centimetres. Snowfall is not snow-water equivalent.',
      );
      html += card(
        'Weather source',
        '<div class="analysis-source"><b>' +
          esc(c.station) +
          '</b><br>' +
          esc(c.year) +
          ' · ' +
          esc(c.source) +
          '<br>' +
          esc(c.spatialResolution) +
          '<br>' +
          esc(c.credit || '') +
          '<br><a href="' +
          esc(c.sourceURL || 'https://climate.onebuilding.org/') +
          '" target="_blank" rel="noopener">Source documentation ↗</a></div>' +
          note(c.method || '') +
          (c.kind === 'epw'
            ? '<div class="analysis-source-row"><span>Station ' +
              num(c.stationDistance) +
              ' km away</span><button id="analysis-use-era5">Use ERA5 instead</button></div>'
            : ''),
      );
    }
    html += card(
      'Air quality',
      air
        ? metrics(
            metric('PM2.5 period mean', air.values.pm2_5, 'µg/m³') +
              metric('PM10 period mean', air.values.pm10, 'µg/m³') +
              metric('NO₂ period mean', air.values.nitrogen_dioxide, 'µg/m³'),
          ) +
            '<p class="analysis-source">' +
            esc(air.period) +
            '<br>' +
            esc(air.source) +
            '</p>'
        : '<p class="no-data">' +
            esc(
              airPending
                ? 'Loading CAMS forecast…'
                : airError || 'Loading current regional air-quality forecast…',
            ) +
            '</p><button id="analysis-load-air" ' +
            (airPending ? 'disabled' : '') +
            '>' +
            esc(airError ? 'Retry air quality' : 'Load air quality') +
            '</button>',
      'Current regional forecast only. It is not annual historical exposure or a street-level observation.',
    );

    container.innerHTML = html;
    const cards = [...container.querySelectorAll('.reference-card')],
      airCard = cards.find((c) => c.querySelector('summary')?.textContent === 'Air quality'),
      sunCard = cards.find((c) => c.querySelector('summary')?.textContent === 'Sun path');
    if (airCard && sunCard) sunCard.after(airCard);
    for (const svg of container.querySelectorAll('.reference-card svg')) {
      const card = svg.closest('.reference-card'),
        title = card.querySelector('summary')?.textContent || 'Graph detail';
      svg.tabIndex = 0;
      svg.setAttribute('role', 'button');
      svg.setAttribute('aria-label', 'Open ' + title + ' detail');
      svg.style.cursor = 'zoom-in';
      const open = () =>
        openChartDetail(svg, {
          title,
          note:
            card.querySelector('.method-note')?.textContent ||
            'Vector illustration of the selected coordinates and mapped geometry.',
        });
      svg.onclick = open;
      svg.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      };
    }
    container
      .querySelector('[data-thermal-csv]')
      ?.addEventListener('click', () =>
        download(
          thermalResearchCSV(c, { temperature: thermalThreshold }),
          'urban-morphos-thermal-diagnostics.csv',
          'text/csv;charset=utf-8',
        ),
      );
    const thermal = container.querySelector('.thermal-research');
    if (thermal) container.querySelector('.reference-card')?.before(thermal);
    container.querySelector('[data-thermal-threshold]')?.addEventListener('change', (e) => {
      thermalThreshold = Number(e.target.value);
      render(container);
    });
    container.querySelector('#analysis-panel-export').onclick = exportPanel;
    container.querySelector('#analysis-weather-retry')?.addEventListener('click', () => {
      error = '';
      weather(true);
      render(container);
    });
    container.querySelector('#analysis-load-air')?.addEventListener('click', airQuality);
    container.querySelector('#analysis-use-era5')?.addEventListener('click', async () => {
      const id = ++requestId,
        revision = state.revision;
      requestKey = key;
      pending = true;
      error = '';
      state.climate = null;
      render(container);
      controller?.abort();
      controller = new AbortController();
      try {
        const c = await loadSiteClimate(
          { ...state.study, center: [...state.study.center] },
          state.date,
          { preferEPW: false, signal: controller.signal },
        );
        if (id === requestId && revision === state.revision && key === currentKey())
          state.climate = c;
      } catch (e) {
        if (id === requestId && key === currentKey()) error = e.message;
      } finally {
        if (id === requestId) {
          pending = false;
          paintIfActive();
        }
      }
    });
    for (const b of container.querySelectorAll('[data-analysis-season]'))
      b.onclick = () => {
        season = b.dataset.analysisSeason;
        render(container);
      };
    for (const b of container.querySelectorAll('[data-analysis-layer]'))
      b.onclick = async () => {
        const l = state.groups
            .flatMap((g) => g.leaves)
            .find((l) => l.id === b.dataset.analysisLayer),
          need = layerRequirement(l, state.data.features);
        if (need) return tell(need);
        try {
          l.visible = !l.visible;
          await api.ensureLayer(l);
          api.renderMap();
          api.renderTree();
          render(container);
        } catch (e) {
          l.visible = false;
          tell(e.message);
        }
      };
    if (!c && !pending && !error) weather();
    if (airKey !== key && !airPending && !airError) airQuality();
    if (!keyMapData && !keyMapPending) {
      keyMapPending = true;
      loadKeyMapData()
        .then((data) => {
          keyMapData = data;
          paintIfActive();
        })
        .catch(() => {})
        .finally(() => (keyMapPending = false));
    }
  }
  function suspend() {
    requestId++;
    airRequest++;
    controller?.abort();
    airController?.abort();
    pending = false;
    airPending = false;
    if (!air) airKey = null;
    requestKey = null;
    container = null;
  }
  return {
    render,
    suspend,
    destroy() {
      suspend();
      disposed = true;
      requestId++;
      controller?.abort();
      container = null;
    },
  };
}
