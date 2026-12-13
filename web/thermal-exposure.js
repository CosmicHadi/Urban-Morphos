import { utciCategory } from './radiant-exposure.js';

const one = value => Number.isFinite(value) ? value.toFixed(1) : '—';
const clock = hour => {
  const minutes = Math.round(hour * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
export function thermalRows(result, radiant) {
  return (radiant?.frames || []).filter(frame => Number.isFinite(frame.shadeUTCI) &&
    Number.isFinite(frame.sunUTCI) && Number.isFinite(frame.shadeFraction) &&
    Number.isFinite(frame.temperature) && Number.isFinite(frame.wind10m))
    .map(frame => ({ date: result.date, hour: frame.hour, shade: frame.shadeFraction * 100,
      air: frame.temperature, wind: frame.wind10m, sun: frame.sunUTCI,
      sheltered: frame.shadeUTCI, stress: utciCategory(frame.shadeUTCI) }));
}
export function thermalExposureHTML(result, radiant) {
  const rows = thermalRows(result, radiant);
  return `<section class="thermal-exposure" aria-label="Pedestrian thermal exposure"><h3>Pedestrian thermal exposure</h3>
    <p>Regional weather and radiation provide the UTCI values shown below.</p>
    ${rows.length ? `<div class="shade-table-scroll"><table><thead><tr><th>Date and time [${result.timeBasis === 'Asia/Dubai' ? 'GST' : 'LAST'}]</th><th>Walking shade [%]</th><th>Air [°C]</th><th>Regional wind [m/s]</th><th>Exposed UTCI [°C]</th><th>Shaded UTCI [°C]</th><th>Shaded stress</th></tr></thead><tbody>${rows.map(row => `<tr><th>${row.date} · ${clock(row.hour)}</th><td>${one(row.shade)}</td><td>${one(row.air)}</td><td>${one(row.wind)}</td><td>${one(row.sun)}</td><td>${one(row.sheltered)}</td><td>${row.stress}</td></tr>`).join('')}</tbody></table></div>` : '<p>Hourly thermal results appear when weather and radiation records cover the selected date.</p>'}
    </section>`;
}
export function thermalExposureCSV(result, radiant) {
  const q = value => {
    const raw = String(value ?? '');
    return `"${(/^[=+@\-\t\r]/.test(raw) && !Number.isFinite(Number(raw)) ? "'" + raw : raw).replaceAll('"', '""')}"`;
  };
  const headers = ['Site','Date','Time basis','Time','Walking shade [%]','Air [°C]',
    'Regional wind [m/s]','Exposed UTCI [°C]','Shaded UTCI [°C]','Shaded stress'];
  const rows = thermalRows(result, radiant).map(row => [result.studyName || '', row.date,
    result.timeBasis === 'Asia/Dubai' ? 'GST' : 'LAST', clock(row.hour), row.shade,
    row.air, row.wind, row.sun, row.sheltered, row.stress]);
  return '\uFEFF' + [headers, ...rows].map(row => row.map(q).join(',')).join('\r\n');
}
