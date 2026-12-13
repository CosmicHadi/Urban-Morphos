import { orientationSummary } from './orientation-model.js';
import { boxPanelsSVG } from './box-plot.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const number = (v, digits = 1) => Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: digits }) : '—';
export const orientationColours = ['#1d5a91', '#4a9ad3', '#a8d4f2'];
const streetColours = orientationColours;
const streetLegend = streets => `<div class="orientation-legend">${streets.map((s,i) => `<span><i style="background:${streetColours[i]}"></i>${esc(s.name)}</span>`).join('')}</div>`;
const label = row => `${row.street} · segment ${row.segment}\nStreet axis ${number(row.angle)}° clockwise from north\nAverage pedestrian shade ${number(row.shade * 100)}%\nEligible walking length ${number(row.eligibleLength)} m`;
const svgStart = (title,height=340) => `<svg viewBox="0 0 550 ${height}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>`;

export function scatterChart(rows, streets) {
  const valid = rows.filter(r => Number.isFinite(r.angle) && Number.isFinite(r.shade) && r.eligibleLength > 0);
  if (!valid.length) return '';
  const highest = Math.max(...valid.map(r => r.shade * 100));
  const xmax = Math.min(100, Math.max(20, Math.ceil((highest + 20) / 10) * 10));
  const x = v => 65 + v / xmax * 440, y = v => 280 - v / 180 * 235;
  let svg = svgStart('Average pedestrian shade and mapped street-axis bearing');
  for (let i = 0; i <= 180; i += 22.5) svg += `<path class="orientation-grid" d="M65 ${y(i)}H505"/><text x="54" y="${y(i) + 4}" text-anchor="end">${i}°</text>`;
  const tick = xmax <= 40 ? 10 : 20;
  for (let i = 0; i <= xmax; i += tick) svg += `<path class="orientation-grid" d="M${x(i)} 45V280"/><text x="${x(i)}" y="301" text-anchor="middle">${i}</text>`;
  if (xmax % tick) svg += `<text x="505" y="301" text-anchor="middle">${xmax}</text>`;
  svg += '<text transform="translate(17 164) rotate(-90)" text-anchor="middle">Street-axis bearing [° clockwise from north]</text><text x="285" y="329" text-anchor="middle">Average pedestrian shade [%]</text>';
  // A straight street has repeated true bearings. A bounded, display-only beeswarm reveals
  // overlapping observations while the tooltip and table retain the exact measured angle.
  const ordered = [...valid].sort((a, b) => a.streetIndex - b.streetIndex || a.shade - b.shade || a.segment - b.segment);
  const positions = [];
  for (const row of ordered) {
    const cx = x(row.shade * 100), trueY = y(row.angle);
    let cy = trueY;
    if (positions.some(p => Math.hypot(p.x - cx, p.y - cy) < 10)) {
      for (const d of [5,-5,10,-10,15,-15]) if (trueY + d >= 45 && trueY + d <= 280 &&
        positions.every(p => Math.hypot(p.x - cx, p.y - (trueY + d)) >= 10)) { cy = trueY + d; break; }
    }
    positions.push({ x: cx, y: cy });
    if (Math.abs(cy - trueY) > .5) svg += `<path d="M${cx} ${trueY}V${cy}" stroke="${streetColours[row.streetIndex]}" stroke-width=".7" stroke-dasharray="1.5 1.5"/>`;
    svg += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${streetColours[row.streetIndex]}" stroke="white" stroke-width=".8" tabindex="0"><title>${esc(label(row))}</title></circle>`;
  }
  svg += '</svg>';
  return `<article><h3>01 / Shade and orientation</h3>${svg}${streetLegend(streets)}<p>Each dot uses its measured shade and bearing. A small display offset separates overlapping dots from straight streets; exact values are in the table.</p></article>`;
}

export const shortName = (name, max = 18) => { const s = String(name ?? ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
export function boxCharts(rows, streets, pooled) {
  if (!pooled) return '';
  const unwrap = a => a < pooled.cut - 1e-8 ? a + 180 : a;
  const groups = streets.map((street, i) => {
    const own = rows.filter(r => r.streetIndex === i && Number.isFinite(r.angle) && Number.isFinite(r.shade) && r.eligibleLength > 0);
    // Use the plain 0–180° values unless wrapping across north makes this street clearly tighter;
    // a wrapped axis (…170°, 0°, 10°…) is only worth its oddness when it removes a real split.
    const raw = own.map(r => r.angle), wrapped = raw.map(unwrap);
    const span = v => Math.max(...v) - Math.min(...v);
    const values = span(wrapped) < span(raw) - 30 ? wrapped : raw;
    return { label: shortName(street.name, 16), colour: streetColours[i], values, tips: own.map(label) };
  }).filter(g => g.values.length);
  if (!groups.length) return '';
  const deg = v => `${number(v >= 0 && v <= 180 ? v : ((v % 180) + 180) % 180)}°`;
  // Axis ticks: on a wrapped axis the 180° line is also 0°, so say both.
  const tick = v => Math.abs(v - 180) < 1e-6 && groups.some(g => g.values.some(x => x > 180)) ? '180°/0°' : deg(v);
  const svg = boxPanelsSVG(groups.map(g => ({ ...g, label: `${g.label} (°)` })), {
    title: 'Box plots of street-axis bearing, one panel per selected street',
    xTitle: 'Street-axis bearing [° clockwise from north], one panel per selected street',
    format: deg, tick, minSpan: 10, bounds: [0, 180], steps: [1, 2, 5, 10, 15, 30, 45, 90],
  });
  return `<article><h3>02 / Bearing by street</h3>${svg}</article>`;
}
