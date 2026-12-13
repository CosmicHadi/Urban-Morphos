import { insideStudyCity } from './site-policy.js';

// A selected local calendar day is never replaced by a TMY or another year.
const zones = {
  dubai: 'Asia/Dubai',
  doha: 'Asia/Qatar',
  riyadh: 'Asia/Riyadh',
  muscat: 'Asia/Muscat',
  manama: 'Asia/Bahrain',
};
const cache = new Map(),
  DAY = 86400000;
const parts = (instant, zone) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
const localDate = (instant, zone) => {
  const p = parts(instant, zone);
  return p.year + '-' + p.month + '-' + p.day;
};
function validate(study, date) {
  const timezone = zones[study?.id];
  if (!timezone || !insideStudyCity(study?.center, study.id))
    throw Error('Choose a site in one of the five study cities.');
  const instant = new Date(String(date) + 'T12:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString().slice(0, 10) !== date ||
    Number(date.slice(0, 4)) < 1940
  )
    throw Error('Choose a valid wind study date from 1940 onwards.');
  return timezone;
}
export function dayWindURL(study, date, { now = new Date() } = {}) {
  const timezone = validate(study, date),
    today = localDate(now, timezone),
    offset = Math.round((Date.parse(date) - Date.parse(today)) / DAY);
  if (offset > 15)
    throw Error(
      'Wind forecasts are available only within the next 15 days. Choose a historical date or a nearer forecast day.',
    );
  // ERA5 is published with a five-day delay; recent days use archived forecasts.
  const historical = offset < -5,
    url = new URL(
      historical
        ? 'https://archive-api.open-meteo.com/v1/archive'
        : 'https://api.open-meteo.com/v1/forecast',
    );
  url.search = new URLSearchParams({
    latitude: String(study.center[1]),
    longitude: String(study.center[0]),
    start_date: date,
    end_date: date,
    hourly: 'wind_speed_10m,wind_direction_10m',
    wind_speed_unit: 'ms',
    timezone,
    timeformat: 'unixtime',
    ...(historical ? { models: 'era5' } : {}),
  });
  return {
    url: url.href,
    timezone,
    date,
    today,
    historical,
    kind: historical ? 'reanalysis' : offset < 0 ? 'archived forecast' : 'forecast',
  };
}
export function parseDayWind(data, study, date, request = dayWindURL(study, date)) {
  const timezone = validate(study, date);
  if (data?.error)
    throw Error(data.reason || 'The selected-day weather provider returned an error.');
  const h = data?.hourly;
  if (!Array.isArray(h?.time))
    throw Error('The selected-day weather response has no hourly wind series.');
  const unit = data.hourly_units?.wind_speed_10m || 'm/s',
    factor = /km/.test(unit)
      ? 1 / 3.6
      : /mph/.test(unit)
        ? 0.44704
        : /kn/.test(unit)
          ? 0.514444
          : 1,
    seen = new Set(),
    rows = [];
  for (let i = 0; i < h.time.length; i++) {
    const stamp = h.time[i];
    if (typeof stamp !== 'number' || !Number.isFinite(stamp) || seen.has(stamp)) continue;
    const instant = new Date(stamp * 1000);
    if (!Number.isFinite(instant.getTime())) continue;
    const p = parts(instant, timezone),
      day = p.year + '-' + p.month + '-' + p.day;
    if (day !== date) continue;
    seen.add(stamp);
    const raw = h.wind_speed_10m?.[i],
      speed =
        typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw * factor <= 150
          ? raw * factor
          : null,
      d = h.wind_direction_10m?.[i],
      direction =
        typeof d === 'number' && Number.isFinite(d) && d >= 0 && d <= 360 ? d % 360 : null;
    rows.push({
      date: day,
      time: day + 'T' + p.hour + ':' + p.minute,
      timestamp: stamp * 1000,
      hour: Number(p.hour),
      speed,
      direction,
    });
  }
  rows.sort((a, b) => a.timestamp - b.timestamp);
  if (rows.length > 25)
    throw Error('The selected-day response contains more than 25 distinct hourly records.');
  const valid = rows.filter(
    (r) => Number.isFinite(r.speed) && (r.speed === 0 || Number.isFinite(r.direction)),
  );
  if (!valid.length)
    throw Error(
      'No supported wind records were returned for ' +
        date +
        '. No other day or year is substituted.',
    );
  const source = request.historical
    ? 'Open-Meteo / ECMWF ERA5 selected-day reanalysis'
    : 'Open-Meteo selected-day ' + request.kind;
  return {
    kind: 'daily-wind',
    weatherKind: request.kind,
    date,
    period: date,
    rows,
    validHours: valid.length,
    returnedHours: rows.length,
    timezoneName: timezone,
    source,
    sourceURL: request.historical
      ? 'https://open-meteo.com/en/docs/historical-weather-api'
      : 'https://open-meteo.com/en/docs',
    requestURL: request.url,
    requestedCenter: [...study.center],
    gridLocation: [data.longitude, data.latitude],
    acquiredAt: new Date().toISOString(),
    credit: 'Open-Meteo / contributing weather models · CC BY 4.0',
    method:
      'Hourly 10 m wind for ' +
      date +
      ' in ' +
      timezone +
      '. Local-day filtering uses UTC timestamps converted with the city IANA timezone; DST repeated hours retain distinct instants. This is regional model weather, not measured pedestrian wind.',
  };
}
export async function loadDayWind(
  study,
  date,
  { signal, fetcher = fetch, now = new Date(), refresh = false } = {},
) {
  signal?.throwIfAborted();
  const request = dayWindURL(study, date, { now }),
    key =
      study.id +
      ':' +
      study.center.map((n) => n.toFixed(6)).join(',') +
      ':' +
      date +
      ':' +
      (request.historical ? 'archive' : 'forecast'),
    old = cache.get(key),
    ttl = request.historical ? 7 * DAY : 15 * 60000;
  if (!refresh && old && Date.now() - old.at < ttl) return old.value;
  const controller = new AbortController(),
    abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const target =
      typeof window !== 'undefined'
        ? '/api/day-wind?' +
          new URLSearchParams({
            city: study.id,
            lat: String(study.center[1]),
            lon: String(study.center[0]),
            date,
          })
        : request.url;
    let response = await fetcher(target, {
      signal: controller.signal,
      credentials: 'same-origin',
    });
    if (typeof window !== 'undefined' && [429, 502, 503].includes(response.status)) {
      await response.body?.cancel();
      response = await fetcher(request.url, { signal: controller.signal, credentials: 'omit' });
    }
    if (!response.ok)
      throw Error('Selected-day wind provider returned HTTP ' + response.status + '.');
    if (Number(response.headers?.get('content-length')) > 256000)
      throw Error('Selected-day wind response exceeded its size limit.');
    const raw = await response.text();
    if (new TextEncoder().encode(raw).length > 256000)
      throw Error('Selected-day wind response exceeded its size limit.');
    controller.signal.throwIfAborted();
    signal?.throwIfAborted();
    const value = parseDayWind(JSON.parse(raw), study, date, request);
    controller.signal.throwIfAborted();
    signal?.throwIfAborted();
    cache.set(key, { at: Date.now(), value });
    while (cache.size > 16) cache.delete(cache.keys().next().value);
    return value;
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted)
      throw Error('The selected-day wind request timed out. Retry this date.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
