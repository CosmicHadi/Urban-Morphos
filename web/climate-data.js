import { loadEPW } from './epw.js';
import { distance } from './geometry.js';
import { sun } from './solar.js';

const cache = new Map();
const inFlight = new Map();
const store = (key, value) => {
  cache.set(key, value);
  while (cache.size > 8) cache.delete(cache.keys().next().value);
};
const mean = (values) => {
  const a = values.filter(Number.isFinite);
  return a.length ? a.reduce((sum, v) => sum + v, 0) / a.length : null;
};
const finite = (value, min = -Infinity, max = Infinity) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null;
export const CLIMATE_SOURCE_URL = 'https://open-meteo.com/en/docs/historical-weather-api';
export function historicalYear(studyDate, now = new Date()) {
  const year = Number(String(studyDate || '').slice(0, 4));
  return Math.max(
    1940,
    Math.min(Number.isInteger(year) ? year : now.getUTCFullYear() - 1, now.getUTCFullYear() - 1),
  );
}
export function climateKey(study, date, now = new Date()) {
  return study.center.map((v) => Number(v).toFixed(3)).join(',') + ':' + historicalYear(date, now);
}
export function historicalURL(study, year) {
  const u = new URL('https://archive-api.open-meteo.com/v1/archive');
  u.search = new URLSearchParams({
    latitude: String(study.center[1]),
    longitude: String(study.center[0]),
    start_date: year + '-01-01',
    end_date: year + '-12-31',
    hourly:
      'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,shortwave_radiation,direct_normal_irradiance,diffuse_radiation,precipitation,snowfall',
    wind_speed_unit: 'ms',
    timezone: 'auto',
    models: 'era5',
  });
  return u.href;
}
export function parseHistoricalWeather(data, study, year) {
  if (data?.error) throw Error(data.reason || 'Historical weather provider returned an error.');
  const h = data?.hourly;
  if (!Array.isArray(h?.time) || !h.time.length)
    throw Error('The historical weather response contains no hourly data.');
  const speedFactor = /km/.test(data.hourly_units?.wind_speed_10m || '')
    ? 1 / 3.6
    : /mph/.test(data.hourly_units?.wind_speed_10m || '')
      ? 0.44704
      : 1;
  const rows = h.time.map((time, i) => {
    const iso = String(time),
      temperature = finite(h.temperature_2m?.[i], -90, 65);
    return {
      date: iso.slice(0, 10),
      month: Number(iso.slice(5, 7)),
      day: Number(iso.slice(8, 10)),
      hour: Number(iso.slice(11, 13)) + 1,
      midHour: Number(iso.slice(11, 13)) - 0.5,
      temperature,
      humidity: finite(h.relative_humidity_2m?.[i], 0, 100),
      speed:
        finite(h.wind_speed_10m?.[i], 0, 400) === null ? null : h.wind_speed_10m[i] * speedFactor,
      direction: finite(h.wind_direction_10m?.[i], 0, 360),
      ghi: finite(h.shortwave_radiation?.[i], 0, 2000),
      dni: finite(h.direct_normal_irradiance?.[i], 0, 2500),
      dhi: finite(h.diffuse_radiation?.[i], 0, 2000),
      precipitation: finite(h.precipitation?.[i], 0, 1000),
      snowfall: finite(h.snowfall?.[i], 0, 1000),
    };
  });
  if (!rows.some((r) => Number.isFinite(r.temperature)))
    throw Error('Historical temperature data is unavailable for this location.');
  const bins = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
  for (const r of rows)
    if (Number.isFinite(r.direction) && Number.isFinite(r.speed))
      bins[Math.floor(((r.direction + 11.25) % 360) / 22.5)][
        r.speed < 2 ? 0 : r.speed < 4 ? 1 : r.speed < 6 ? 2 : 3
      ]++;
  return {
    rows,
    bins,
    station: 'ERA5 model grid',
    source: 'Open-Meteo / ECMWF ERA5',
    sourceURL: CLIMATE_SOURCE_URL,
    credit: 'Open-Meteo and Copernicus Climate Change Service / ECMWF ERA5 · CC BY 4.0',
    year: String(year),
    period: String(year),
    kind: 'reanalysis',
    status: 'Modelled',
    gridLocation: [data.longitude, data.latitude],
    requestedCenter: [...study.center],
    timezone: finite(data.utc_offset_seconds) !== null ? data.utc_offset_seconds / 3600 : 0,
    elevation: finite(data.elevation),
    spatialResolution: 'ERA5 0.25° model grid; not a site weather station',
    meanTemperature: mean(rows.map((r) => r.temperature)),
    meanHumidity: mean(rows.map((r) => r.humidity)),
    meanWind: mean(rows.map((r) => r.speed)),
    n: rows.length,
    method:
      'Completed calendar year; hourly means of solar radiation in W/m² are integrated over their one-hour interval to Wh/m².',
  };
}
async function requestJSON(url, fetcher, signal) {
  const controller = new AbortController(),
    abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const response = await fetcher(url, { signal: controller.signal });
    if (!response.ok) throw Error('Weather provider unavailable (HTTP ' + response.status + ').');
    return await response.json();
  } catch (e) {
    if (e.name === 'AbortError' && !signal?.aborted)
      throw Error('Weather request timed out. Please retry.');
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
async function acquireClimate(
  study,
  date,
  { fetcher = fetch, now = new Date(), preferEPW = true, signal } = {},
) {
  const key = climateKey(study, date, now);
  if (cache.has(key) && (preferEPW || cache.get(key).kind !== 'epw')) return cache.get(key);
  // City identifiers can survive a location search. Never accept a remote city's EPW.
  if (preferEPW && ['dubai', 'abu-dhabi', 'doha', 'lusail-city', 'riyadh'].includes(study.id))
    try {
      const epw = await loadEPW(study, { signal });
      signal?.throwIfAborted();
      if (distance(study.center, epw.gridLocation) <= 60000) {
        const result = {
          ...epw,
          kind: 'epw',
          requestedCenter: [...study.center],
          climateKey: key,
          credit: epw.credit || 'Climate.OneBuilding / Lawrie & Crawley',
          method:
            'Bundled typical meteorological year; hourly station data, not current site observations.',
        };
        store(key, result);
        return result;
      }
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  signal?.throwIfAborted();
  const year = historicalYear(date, now),
    json = await requestJSON(historicalURL(study, year), fetcher, signal);
  signal?.throwIfAborted();
  const result = { ...parseHistoricalWeather(json, study, year), climateKey: key };
  store(key, result);
  return result;
}
export function loadSiteClimate(study, date, options = {}) {
  const key =
      climateKey(study, date, options.now) +
      ':' +
      (options.preferEPW === false ? 'era5' : 'preferred'),
    signal = options.signal;
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  let entry = inFlight.get(key);
  if (!entry || entry.controller.signal.aborted) {
    const controller = new AbortController();
    entry = { controller, users: 0 };
    entry.task = acquireClimate(study, date, { ...options, signal: controller.signal });
    inFlight.set(key, entry);
    const done = () => {
      if (inFlight.get(key) === entry) inFlight.delete(key);
    };
    entry.task.then(done, done);
  }
  entry.users++;
  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => {
        if (finished) return false;
        finished = true;
        signal?.removeEventListener('abort', abort);
        entry.users--;
        return true;
      },
      abort = () => {
        if (!cleanup()) return;
        if (!entry.users) {
          entry.controller.abort();
          if (inFlight.get(key) === entry) inFlight.delete(key);
        }
        reject(new DOMException('Aborted', 'AbortError'));
      };
    signal?.addEventListener('abort', abort, { once: true });
    entry.task.then(
      (v) => {
        if (cleanup()) resolve(v);
      },
      (e) => {
        if (cleanup()) reject(e);
      },
    );
  });
}
export function temperatureBands(climate) {
  const bounds = [0, 9, 26, 32],
    colors = ['#5f8aa8', '#c7dce8', '#a9c6a6', '#efc9b6', '#a8452f'],
    names = ['Cold <0°C', 'Cool 0–9°C', 'Mild 9–26°C', 'Hot 26–32°C', 'Very hot ≥32°C'];
  return Array.from({ length: 12 }, (_, i) => {
    const values = climate.rows.filter((r) => r.month === i + 1 && Number.isFinite(r.temperature)),
      counts = Array(5).fill(0);
    for (const r of values)
      counts[
        bounds.findIndex((v) => r.temperature < v) === -1
          ? 4
          : bounds.findIndex((v) => r.temperature < v)
      ]++;
    return {
      month: i + 1,
      total: values.length,
      bands: counts.map((count, j) => ({
        name: names[j],
        color: colors[j],
        count,
        share: values.length ? count / values.length : null,
      })),
    };
  });
}
export function precipitationSeries(climate) {
  return Array.from({ length: 12 }, (_, i) => {
    const rows = climate.rows.filter((r) => r.month === i + 1),
      sum = (key) => {
        const vals = rows.map((r) => r[key]).filter(Number.isFinite);
        return vals.length ? vals.reduce((s, v) => s + v, 0) : null;
      };
    return { month: i + 1, precipitation: sum('precipitation'), snowfall: sum('snowfall') };
  });
}
export function radiationRose(climate, study) {
  // Isotropic diffuse sky + 0.2-albedo ground reflection on vertical surfaces.
  // This is unshaded solar resource, not a facade or pedestrian irradiance simulation.
  const directions = Array.from({ length: 16 }, (_, i) => ({
    direction: i * 22.5,
    value: 0,
    hours: 0,
  }));
  for (const row of climate.rows) {
    if (![row.dni, row.dhi, row.ghi].every(Number.isFinite)) continue;
    const date =
        row.date ||
        '2024-' + String(row.month).padStart(2, '0') + '-' + String(row.day || 15).padStart(2, '0'),
      s = sun(date, Number.isFinite(row.midHour) ? row.midHour : row.hour - 0.5, {
        ...study,
        tz: climate.timezone ?? study.tz ?? 0,
      });
    if (s.altitude <= 0) continue;
    for (const face of directions) {
      const beam = Math.max(
        0,
        Math.cos((s.altitude * Math.PI) / 180) *
          Math.cos(((s.azimuth - face.direction) * Math.PI) / 180),
      );
      face.value += (row.dni * beam + row.dhi * 0.5 + row.ghi * 0.1) / 1000;
      face.hours++;
    }
  }
  return directions.map((d) => ({ ...d, value: d.hours ? d.value : null }));
}
export function daylightHours(latitude, date) {
  const year = Number(date.slice(0, 4)),
    day = Math.round((Date.parse(date + 'T00:00:00Z') - Date.UTC(year, 0, 0)) / 86400000),
    declination = (23.44 * Math.sin((2 * Math.PI * (day - 80)) / 365) * Math.PI) / 180,
    cos = -Math.tan((latitude * Math.PI) / 180) * Math.tan(declination);
  return cos <= -1 ? 24 : cos >= 1 ? 0 : (24 * Math.acos(cos)) / Math.PI;
}
export async function loadAirQuality(study, { fetcher = fetch, signal } = {}) {
  const u = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  u.search = new URLSearchParams({
    latitude: String(study.center[1]),
    longitude: String(study.center[0]),
    hourly: 'pm2_5,pm10,nitrogen_dioxide',
    forecast_days: '5',
    timezone: 'auto',
    domains: 'cams_global',
  });
  const data = await requestJSON(u.href, fetcher, signal);
  if (data?.error) throw Error(data.reason || 'Air quality unavailable.');
  if (!data.hourly?.time?.length) throw Error('Air quality unavailable for this location.');
  const keys = ['pm2_5', 'pm10', 'nitrogen_dioxide'];
  return {
    kind: 'forecast',
    period: data.hourly.time[0].slice(0, 10) + ' – ' + data.hourly.time.at(-1).slice(0, 10),
    source: 'Open-Meteo / Copernicus CAMS global forecast',
    sourceURL: 'https://open-meteo.com/en/docs/air-quality-api',
    values: Object.fromEntries(
      keys.map((k) => [k, mean((data.hourly[k] || []).map((v) => finite(v, 0, 10000)))]),
    ),
  };
}
