import { scatterChart, boxCharts, orientationColours } from './orientation-charts.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const number = (v, digits = 1) => Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: digits }) : '—';
const colours = orientationColours;
const angle = v => ((v % 180) + 180) % 180;
export const orientationRange = s => s ? `${number(angle(s.q1))}°–${number(angle(s.q3))}°${s.wraps ? ' (across north)' : ''}` : 'Unavailable';
const resultSentence = s => s ? `Orientation range (25th–75th percentile): ${orientationRange(s)} · Average pedestrian shade within this range: ${number(s.shade * 100)}%` : 'No valid orientation and shade observations for this study period.';
function sidewalkDetail(result) {
  const rows=result.rows.filter(row=>row.sidewalks?.A&&row.sidewalks?.B);
  if(!rows.length) return '<p>Sidewalk-specific results are unavailable in this saved batch. Run the batch again to calculate them.</p>';
  return `<details class="orientation-table-details"><summary>View sidewalk A/B shade and exposure gaps</summary><p>A is left of the digitized street direction; B is right. Each line follows a mapped footway where one runs along the street; elsewhere it is constructed 2 m outside the road edge. Activity-period protection is available when a journey has a documented use period in Access &amp; Activity.</p><div class="orientation-table-scroll"><table><thead><tr><th>Street / segment</th><th>Sidewalk</th><th>Average shade [%]</th><th>Largest exposed gap [m]</th><th>Hourly shade [%] · ${result.timeBasis === 'Asia/Dubai' ? 'GST' : 'LAST'}</th><th>Geometry origin</th></tr></thead><tbody>${rows.flatMap(row=>['A','B'].map(side=>{const s=row.sidewalks[side];return `<tr><th>${esc(row.street)} / ${row.segment}</th><td>${side}</td><td>${number(s.shadePercent)}</td><td>${number(s.maximumExposureGapMetres)}</td><td>${s.frames.map(frame=>`${number(frame.hour,0)}: ${number(frame.shadePercent)}`).join(' · ')}</td><td>${esc(s.geometrySource)} · ${number(s.offsetMetres)} m offset</td></tr>`;})).join('')}</tbody></table></div></details>`;
}

export function orientationResults(result) {
  const rows = result.rows, valid = rows.filter(r => Number.isFinite(r.angle) && Number.isFinite(r.shade) && r.eligibleLength > 0), s = result.summary;
  const heightInfo = Object.entries(result.heights).map(([k, count]) => `${esc(k)}: ${count}`).join(' · ') || 'No building height inputs';
  return `<div class="orientation-results-header"><div><h2>Orientation & pedestrian shade</h2><p>${esc(result.date)} · ${number(result.start)}–${number(result.end)} ${result.timeBasis === 'Asia/Dubai' ? 'Dubai clock time' : 'local solar time'} · ${number(result.hours)} daylight hours · ${valid.length}/${rows.length} valid segments</p></div><div class="orientation-export-actions"><button data-action="excel">Export Excel</button><button data-action="csv">CSV</button></div></div>
    ${valid.length ? `<div class="orientation-charts">${scatterChart(rows, result.streets)}${boxCharts(rows, result.streets, s)}</div>` : '<p class="orientation-empty">No valid daylight exposure to plot. Review the selected streets, period and source coverage.</p>'}
    <article class="orientation-table-card"><h3>03 / Segment data</h3><p class="orientation-result"><strong>${esc(resultSentence(s))}</strong></p><p>Shade is the time-weighted share of eligible mapped walking length in shade. Bearings on curved segments are length-weighted axial means.</p>
    <details class="orientation-table-details"><summary>View ${rows.length} segment values</summary><div class="orientation-table-scroll"><table><thead><tr><th>Street / segment</th><th>Bearing [°]</th><th>Direction</th><th>Length [m]</th><th>Eligible length [m]</th><th>Shade [%]</th><th>Geometry source IDs</th></tr></thead><tbody>${rows.map(r => `<tr><th scope="row"><i class="orientation-dot" style="background:${colours[r.streetIndex]}"></i>${esc(r.street)} / ${r.segment}</th><td>${number(r.angle)}${r.concentration < .8 ? ' *' : ''}</td><td>${r.direction}</td><td>${number(r.length)}</td><td>${number(r.eligibleLength)}</td><td>${number(r.shade === null ? null : r.shade * 100)}</td><td>${esc([...new Set(r.sourceIds.map(id => String(id).replace(/\/site-[\w-]*$/, '')))].join(', '))}</td></tr>`).join('')}</tbody></table></div></details>
    ${sidewalkDetail(result)}<p>Range: unweighted segment quartiles. Associated shade: eligible-length-weighted mean of the ${s?.centralCount || 0} observations inside that range. ${s?.limited ? 'Small or widely dispersed sample: interpret this range cautiously.' : ''} ${rows.some(r => r.concentration < .8) ? '* Curved or mixed-axis segment; inspect its geometry before interpreting one bearing.' : ''}</p>
    <p>Height provenance for the source building context: ${heightInfo}. Missing unsupported heights do not become shadow obstacles. This is a three-street sample, not a whole-city estimate or a causal orientation effect.</p></article>`;
}
export function orientationCSV(result) {
  const quote = v => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const basis = result.timeBasis === 'Asia/Dubai' ? 'GST' : 'LAST';
  const matrix = [['Street', 'Segment', 'Bearing_deg_clockwise_from_north', 'Direction', 'Length_m', 'Eligible_length_m', 'Average_shade_percent', 'Source_geometry_ids', 'Date', `Window_start_${basis}`, `Window_end_${basis}`, 'Interval_minutes', 'Height_context_provenance'],
    ...result.rows.map(r => [r.street, r.segment, r.angle, r.direction, r.length, r.eligibleLength, r.shade === null ? '' : r.shade * 100, r.sourceIds.join(';'), result.date, ...result.window, result.interval, JSON.stringify(result.heights)]),
    ['RESULT', resultSentence(result.summary)]];
  return matrix.map(row => row.map(quote).join(',')).join('\r\n');
}
