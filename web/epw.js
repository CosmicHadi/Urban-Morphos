import { distance } from './geometry.js';
export function parseEPW(text, meta = {}) {
  const lines = text.trim().split(/\r?\n/),
    loc = lines[0].split(',');
  if (loc[0] !== 'LOCATION') throw Error('Invalid EPW location header.');
  const val = (s, missing, min, max) => {
    let n = Number(s);
    return s !== '' && Number.isFinite(n) && n !== missing && n >= min && n <= max ? n : null;
  };
  const rows = lines
    .slice(8)
    .map((l) => l.split(','))
    .filter((c) => c.length >= 35)
    .map((c) => ({
      month: +c[1],
      day: +c[2],
      hour: +c[3],
      temperature: val(c[6], 99.9, -70, 70),
      humidity: val(c[8], 999, 0, 100),
      ghi: val(c[13], 9999, 0, 2000),
      dni: val(c[14], 9999, 0, 2000),
      dhi: val(c[15], 9999, 0, 2000),
      direction: val(c[20], 999, 0, 360),
      speed: val(c[21], 999, 0, 100),
    }));
  if (rows.length < 24) throw Error('EPW contains fewer than 24 hourly records.');
  const bins = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
  let n = 0;
  for (let r of rows)
    if (r.direction !== null && r.speed !== null) {
      bins[Math.floor(((r.direction + 11.25) % 360) / 22.5)][
        r.speed < 2 ? 0 : r.speed < 4 ? 1 : r.speed < 6 ? 2 : 3
      ]++;
      n++;
    }
  const mean = (key) => {
    let a = rows.map((r) => r[key]).filter((x) => x !== null);
    return a.length ? a.reduce((a, b) => a + b, 0) / a.length : null;
  };
  return {
    ...meta,
    rows,
    bins,
    n,
    meanTemperature: mean('temperature'),
    meanHumidity: mean('humidity'),
    meanWind: mean('speed'),
    station: loc[1],
    gridLocation: [+loc[7], +loc[6]],
    timezone: +loc[8],
    elevation: +loc[9],
    year: meta.period || 'EPW typical year',
    source: 'EPW / ' + loc[4],
    status: 'Inferred',
    spatialResolution: 'Station typical meteorological year; not current site weather',
  };
}
export function weatherHour(c, date, hour) {
  if (!c?.rows) return null;
  let [, m, d] = date.split('-').map(Number);
  return (
    c.rows.find((r) => r.month === m && r.day === d && r.hour === Math.floor(Number(hour)) + 1) ||
    null
  );
}
export async function loadEPW(study, { signal } = {}) {
  let catalog = await fetch('./weather/catalogue.json', { signal }).then((r) => r.json()),
    entry = catalog.find((x) => x.city === (study.id === 'lusail-city' ? 'doha' : study.id));
  if (!entry) throw Error('No bundled EPW for this city. Import an EPW below.');
  let r = await fetch('./weather/' + entry.file, { signal });
  if (!r.ok) throw Error('EPW unavailable.');
  let c = parseEPW(await r.text(), entry);
  c.stationDistance = distance(study.center, c.gridLocation) / 1000;
  return c;
}
