// Thesis figures: every chart keeps date and hour separate, uses the same axes for every site,
// prints n, and draws a group with fewer than five segments as dots only.
import { boxStats, quantile } from './box-plot.js';
import { AXES, HW_LABELS, hwBand, average, sampleSD } from './condition-statistics.js';

export const DATES = ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21'], HOURS = [9, 12, 15], MIN_GROUP = 5;
export const DATE_LABELS = ['20 March', '21 June', '23 September', '21 December'];
export const SITE_COLOURS = { 'dubai-marina': '#3B82C4', 'downtown-dubai': '#4CA36B', 'business-bay': '#E09A3E', 'al-barsha': '#9B7BC8', 'al-fahidi': '#3FB5AC' };
export const STREET_BLUES = ['#1d5a91', '#4a9ad3', '#93c5ea'], HW_ORANGES = ['#fbe0cb', '#f6bf98', '#ea935c', '#cf6730', '#9c431a'];
const INK = '#16242f', MUTED = '#5d6b76', GRID = '#e3e8ec', CORAL = '#e8483f';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const text = (x, y, value, size = 17, o = {}) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${o.anchor || 'start'}" font-weight="${o.weight || 400}" fill="${o.fill || INK}"${o.rotate ? ` transform="rotate(${o.rotate} ${x} ${y})"` : ''}>${esc(value)}</text>`;
const wrap = (w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
export const conditionKey = (date, hour) => `${date}/${hour}`;
// Daily shade: mean of both sidewalks over the hourly frames from 08:00 to 15:00 on that date.
export const dailyAt = (row, date) => Number.isFinite(row.daily?.[date]) ? row.daily[date] : null;
export const shadeAt = (row, date, hour, field = 'shade') => row.conditions[conditionKey(date, hour)]?.[field] ?? null;
export const validRows = rows => rows.filter(r => r.hw !== null && Number.isFinite(r.hw) && DATES.every(d => HOURS.every(h => shadeAt(r, d, h) !== null)));

export function groupStats(rows, date, hour, key, groups) {
  return groups.map((label, i) => {
    const values = rows.filter(r => key(r) === i).map(r => shadeAt(r, date, hour)).filter(Number.isFinite);
    return { label, index: i, values, n: values.length, mean: average(values), sd: sampleSD(values) };
  });
}
export const byAxis = r => AXES.indexOf(r.axis), byBand = r => hwBand(r.hw);
// A best group needs five segments and at least 10% mean shade, so near-zero conditions name none.
export function bestGroup(stats) {
  const eligible = stats.filter(s => s.n >= MIN_GROUP && s.mean >= 10);
  return eligible.length ? eligible.reduce((a, b) => b.mean > a.mean ? b : a) : null;
}
const PW = 212, PH = 168, L = 96, T = 62, GX = 14, GY = 40;
function panels(draw, title) {
  let body = '';
  DATE_LABELS.forEach((d, c) => { body += text(L + c * (PW + GX) + PW / 2, 26, d, 19, { anchor: 'middle', weight: 700 }); });
  HOURS.forEach((h, r) => {
    const y = T + r * (PH + GY);
    body += text(18, y + PH / 2, `${String(h).padStart(2, '0')}:00 GST`, 17, { anchor: 'middle', weight: 700, rotate: -90 });
    DATES.forEach((d, c) => {
      const x = L + c * (PW + GX), sy = v => y + PH - v / 100 * PH;
      for (const v of [0, 50, 100]) {
        body += `<path d="M${x} ${sy(v)}h${PW}" stroke="${GRID}"/>`;
        if (!c) body += text(x - 7, sy(v) + 6, v, 16, { anchor: 'end', fill: MUTED });
      }
      body += draw({ date: d, hour: h, x, y, sy, last: r === HOURS.length - 1 });
    });
  });
  body += text(46, T + (3 * PH + 2 * GY) / 2, 'Shaded sidewalk length (%)', 17, { anchor: 'middle', rotate: -90, fill: MUTED });
  return { body, bottom: T + 3 * PH + 2 * GY, title };
}
export function orientationFigure(input, { legend = [], colour, title = 'Orientation and shade by date and hour' } = {}) {
  const rows = validRows(input);
  const { body, bottom } = panels(({ date, hour, x, y, sy, last }) => {
    const sx = a => x + a / 180 * PW, stats = groupStats(rows, date, hour, byAxis, AXES), best = bestGroup(stats);
    const span = i => i === 0 ? [[0, 22.5], [157.5, 180]] : [[i * 45 - 22.5, i * 45 + 22.5]];
    let s = '';
    if (best) for (const [a, b] of span(best.index)) s += `<rect x="${sx(a)}" y="${y - 3}" width="${sx(b) - sx(a)}" height="${PH + 6}" fill="${CORAL}" fill-opacity=".09" stroke="${CORAL}" stroke-width="1.6"/>`;
    for (const r of rows) s += `<circle cx="${sx(r.angle).toFixed(1)}" cy="${sy(shadeAt(r, date, hour)).toFixed(1)}" r="3.2" fill="${colour(r)}" fill-opacity=".75"><title>${esc(`${r.street} segment ${r.segment}: ${r.angle.toFixed(1)}°, ${shadeAt(r, date, hour).toFixed(1)}%`)}</title></circle>`;
    for (const g of stats) if (g.n >= MIN_GROUP) for (const [a, b] of span(g.index)) s += `<path d="M${sx(a) + 2} ${sy(g.mean)}H${sx(b) - 2}" stroke="${INK}" stroke-width="2.6"/>`;
    s += text(x + PW / 2, y - 9, best ? `${best.label} ${best.mean.toFixed(1)} ±${best.sd.toFixed(1)}%` : 'No range reaches 10%', 16, { anchor: 'middle', weight: best ? 700 : 400, fill: best ? CORAL : MUTED });
    if (last) for (const a of [0, 45, 90, 135, 180]) s += text(sx(a), y + PH + 21, `${a}°`, 15, { anchor: a === 0 ? 'start' : a === 180 ? 'end' : 'middle', fill: MUTED });
    return s;
  }, title);
  const n = groupStats(rows, DATES[0], 9, byAxis, AXES).map(g => `${g.label} ${g.n}`).join(', ');
  let y = bottom + 48, out = body + text(L + 2 * PW + 21, y, 'Street bearing, clockwise from north', 17, { anchor: 'middle' });
  y += 30; let x = L;
  for (const item of legend) { out += `<circle cx="${x + 6}" cy="${y - 6}" r="6" fill="${item.colour}"/>` + text(x + 18, y, item.label, 16); x += 36 + item.label.length * 8.6; if (x > 800) { x = L; y += 26; } }
  y += x > L ? 28 : 2;
  out += `<path d="M${L} ${y - 6}h26" stroke="${INK}" stroke-width="2.6"/>` + text(L + 34, y, 'mean of a range (n ≥5)', 16) + `<rect x="${L + 238}" y="${y - 16}" width="22" height="18" fill="${CORAL}" fill-opacity=".09" stroke="${CORAL}" stroke-width="1.6"/>` + text(L + 268, y, 'best range, with its mean ± standard deviation', 16);
  y += 26; out += text(L, y, `Segments: ${n}. Each value is the mean of both sidewalks.`, 16, { fill: MUTED });
  return wrap(1000, y + 16, out, title);
}
export function hwFigure(input, { title = 'Daily shade by H/W band and date', colour = null } = {}) {
  const rows = validRows(input).filter(r => DATES.every(d => dailyAt(r, d) !== null)), scale = colourScale(colour || '#cf6730'), fills = [12, 30, 50, 72, 95].map(scale), dotc = colour ? scale(110) : '#7a3413';
  const pw = 220, gap = 20, x0 = 70, top = 96, ph = 300, sy = v => top + ph - v / 100 * ph, slot = pw / 5; let s = '';
  DATES.forEach((date, di) => {
    const px = x0 + di * (pw + gap);
    s += text(px + pw / 2, 26, DATE_LABELS[di], 18, { anchor: 'middle', weight: 700 });
    for (const v of [0, 25, 50, 75, 100]) { s += `<path d="M${px} ${sy(v)}h${pw}" stroke="${GRID}"/>`; if (!di) s += text(px - 8, sy(v) + 5, `${v}%`, 14, { anchor: 'end', fill: MUTED }); }
    const groups = [];
    HW_LABELS.forEach((label, i) => {
      const cx = px + slot * (i + .5), v = rows.filter(r => byBand(r) === i).map(r => dailyAt(r, date));
      if (v.length) { const b = whiskerRange(v); groups.push({ x: cx, half: 10, n: v.length, median: b.median, low: Math.min(b.low, ...v), high: Math.max(b.high, ...v), name: `H/W ${['< 0.25', '0.25\u20130.5', '0.5\u20131', '1\u20132', '\u2265 2'][i]}` }); }
      s += text(cx, top + ph + 18, ['<0.25', '0.25', '0.5', '1', '≥2'][i], 13, { anchor: 'middle', fill: MUTED }) + text(cx, top + ph + 34, `${v.length}`, 11, { anchor: 'middle', fill: MUTED });
      if (!v.length) return;
      if (v.length < MIN_GROUP) { v.forEach(p => { s += `<circle cx="${cx}" cy="${sy(p).toFixed(1)}" r="2.8" fill="${dotc}" fill-opacity=".8"/>`; }); return; }
      s += tukeyBox(cx, sy, v, { half: 10, fill: fills[i], dot: dotc }).svg;
    });
    s += markShadiest(groups, sy, { left: px, right: px + pw, top, short: true });
  });
  s += text(22, top + ph / 2, 'Daily shaded sidewalk length (%)', 16, { anchor: 'middle', rotate: -90, fill: MUTED });
  let y = top + ph + 62;
  s += text(x0, y, 'H/W band, labelled by its lower limit; small number = segments.', 15) + outlierKey(x0 + 560, y);
  y += 24; s += markKey(x0, y);
  y += 22; s += text(x0, y, BOX_NOTE, 13, { fill: MUTED }) + text(x0, y + 18, BOX_NOTE2, 13, { fill: MUTED });
  return wrap(x0 + 4 * pw + 3 * gap + 20, y + 32, s, title);
}
const blue = v => '#' + [[245, 63], [246, 74], [248, 165]].map(([a, b]) => Math.round(a + (b - a) * v / 100).toString(16).padStart(2, '0')).join('');
// Shade scale in one sample colour: near white at 0%, the colour darkened at 100%.
export function colourScale(hex) {
  if (!hex) return blue;
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  return v => '#' + c.map(x => Math.round(247 - (247 - x * .7) * Math.max(0, Math.min(100, v)) / 100).toString(16).padStart(2, '0')).join('');
}
// Dark text on light cells, white text on dark cells.
const inkFor = hex => { const n = parseInt(hex.slice(1), 16); return (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) < 150 ? '#fff' : INK; };
// Three street shades (dark, mid, light) of one sample colour.
export const streetTones = hex => { const t = seasonTones(hex); return [t[3], t[2], t[0]]; };
export function bestConfigurations(input) {
  const rows = validRows(input);
  return DATES.flatMap((date, di) => HOURS.map(hour => {
    const pairs = AXES.flatMap((a, i) => HW_LABELS.map((b, j) => ({ label: `${a}, H/W ${b}`, i, j }))).map(p => {
      const values = rows.filter(r => byAxis(r) === p.i && byBand(r) === p.j).map(r => shadeAt(r, date, hour)); return { ...p, n: values.length, mean: average(values), sd: sampleSD(values) }; });
    return { date, label: DATE_LABELS[di], hour, axis: bestGroup(groupStats(rows, date, hour, byAxis, AXES)), band: bestGroup(groupStats(rows, date, hour, byBand, HW_LABELS)), pair: bestGroup(pairs), all: average(rows.map(r => shadeAt(r, date, hour))) };
  }));
}
// Builds figure rows from saved comparison records (orientationSample + conditionSeasons), the
// same records the Comparison panel shows. Shade is the mean of sidewalks A and B.
export function rowsFromRecords(records) {
  return records.flatMap(record => (record.orientationSample?.rows || []).map(row => {
    const conditions = {}, daily = {};
    for (const season of record.conditionSeasons || []) {
      const item = season.rows.find(r => r.streetIndex === row.streetIndex && r.segment === row.segment);
      for (const hour of HOURS) {
        const a = item?.reporting?.[0]?.[hour]?.[0], b = item?.reporting?.[1]?.[hour]?.[0], both = [a, b].filter(Number.isFinite);
        conditions[conditionKey(season.period.date, hour)] = { A: a ?? null, B: b ?? null, shade: both.length ? average(both) : null };
      }
      const frames = (item?.sides || []).flatMap(side => side.map(f => f?.[0])).filter(Number.isFinite);
      daily[season.period.date] = frames.length ? average(frames) : null;
    }
    const axis = Number.isFinite(row.angle) ? AXES[Math.floor(((row.angle % 180 + 180 + 22.5) % 180) / 45)] : null;
    return { site: record.cityId, street: row.street, streetIndex: row.streetIndex, segment: row.segment, angle: row.angle, axis, hw: row.hw ?? null, coverage: Number.isFinite(row.coverage) ? row.coverage * 100 : null,
      heightProvenance: row.heightProvenance || '', conditions, daily };
  }));
}
export function coverageFigure(sites, { title = 'Building coverage, density and footprint size' } = {}) {
  const cols = [['Building coverage', '% of window', s => s.coverage, v => v.toFixed(1) + '%'], ['Building density', 'footprints per ha', s => s.density, v => v.toFixed(2)], ['Median footprint', 'm² per building', s => s.median, v => Math.round(v).toLocaleString('en')]];
  const cw = 270, x0 = 190, bh = 30, gap = 14; let s = '';
  cols.forEach(([name, unit, get, fmt], c) => {
    const x = x0 + c * (cw + 30), max = Math.max(...sites.map(get));
    s += text(x, 26, name, 19, { weight: 700 }) + text(x, 48, unit, 16, { fill: MUTED }) + `<path d="M${x} 62V${70 + sites.length * (bh + gap)}" stroke="${INK}"/>`;
    sites.forEach((site, i) => { const y = 70 + i * (bh + gap), w = get(site) / max * (cw - 70);
      if (!c) s += text(x0 - 12, y + 21, site.label, 17, { anchor: 'end', weight: site.colour ? 700 : 400, fill: site.colour ? INK : MUTED });
      s += `<rect x="${x}" y="${y}" width="${Math.max(2, w)}" height="${bh}" fill="${site.colour || '#a3abb3'}"/>` + text(x + Math.max(2, w) + 7, y + 21, fmt(get(site)), 16); });
  });
  const y = 70 + sites.length * (bh + gap) + 24;
  s += text(x0, y, 'Equal 500 m-radius windows (78.5 ha). Grey: Al Jaddaf before development. Coverage has no seasonal or hourly component.', 16, { fill: MUTED });
  return wrap(1100, y + 16, s, title);
}
export function sensitivityFigure(tests, { title = 'Share of shade variation explained' } = {}) {
  const x0 = 330, w = 560, rh = 46; let s = text(x0, 24, 'Mean of the 11 date–hour conditions with building shade (%)', 16, { fill: MUTED });
  const max = Math.max(30, ...tests.map(t => Math.max(t.orientation, t.hw)));
  tests.forEach((t, i) => { const y = 40 + i * rh;
    s += text(x0 - 12, y + 24, t.label, 17, { anchor: 'end', weight: i ? 400 : 700 }) + text(x0 - 12, y + 41, `n = ${t.n}`, 14, { anchor: 'end', fill: MUTED });
    [['orientation', '#1d5a91', 0], ['hw', '#cf6730', 1]].forEach(([k, c, j]) => { const bw = t[k] / max * w;
      s += `<rect x="${x0}" y="${y + 6 + j * 17}" width="${bw}" height="14" fill="${c}"/>` + text(x0 + bw + 6, y + 18 + j * 17, t[k].toFixed(1), 14); }); });
  const y = 40 + tests.length * rh + 20;
  s += `<rect x="${x0}" y="${y - 12}" width="14" height="14" fill="#1d5a91"/>` + text(x0 + 20, y, 'Orientation (4 classes)', 16) + `<rect x="${x0 + 230}" y="${y - 12}" width="14" height="14" fill="#cf6730"/>` + text(x0 + 250, y, 'H/W (5 bands)', 16);
  return wrap(1000, y + 18, s, title);
}
export function sideFigure(input, { title = 'Difference between the two sidewalks' } = {}) {
  const rows = validRows(input), x0 = 150, cw = 250; let s = '';
  HOURS.forEach((h, j) => { s += text(x0 + cw * j + cw / 2, 26, `${String(h).padStart(2, '0')}:00 GST`, 18, { anchor: 'middle', weight: 700 }); });
  AXES.forEach((a, i) => { const y = 44 + i * 52; s += text(x0 - 14, y + 30, a, 18, { anchor: 'end', weight: 700 });
    HOURS.forEach((h, j) => { const v = rows.filter(r => r.axis === a).flatMap(r => DATES.map(d => [shadeAt(r, d, h, 'A'), shadeAt(r, d, h, 'B')])).filter(([p, q]) => Number.isFinite(p) && Number.isFinite(q)).map(([p, q]) => Math.abs(p - q));
      const m = average(v), x = x0 + cw * j; s += `<rect x="${x + 4}" y="${y}" width="${cw - 8}" height="44" fill="${blue(Math.min(100, m * 1.6))}"/>` + text(x + cw / 2, y + 29, `${m.toFixed(1)} pp`, 18, { anchor: 'middle', fill: m > 34 ? '#fff' : INK }); }); });
  const y = 44 + AXES.length * 52 + 22;
  s += text(x0, y, 'Mean absolute difference in shade between sidewalks A and B, percentage points, over the four dates.', 16, { fill: MUTED });
  return wrap(1000, y + 16, s, title);
}
// Local coverage beside each selected street (50 m either side), with the window values.
export function siteCoverageFigure(input, streets, site, { title = 'Local building coverage beside the selected streets', colour = '#4fae8f' } = {}) {
  const tones = streetTones(colour), light = colourScale(colour)(25), rows = input.filter(r => Number.isFinite(r.coverage)), x0 = 400, w = 460, rh = 70; let s = '';
  const sx = v => x0 + v / 100 * w;
  for (const v of [0, 25, 50, 75, 100]) s += `<path d="M${sx(v)} 40V${40 + streets.length * rh}" stroke="${GRID}"/>` + text(sx(v), 30, `${v}%`, 15, { anchor: 'middle', fill: MUTED });
  streets.forEach((street, i) => {
    const v = rows.filter(r => r.streetIndex === i).map(r => r.coverage), y = 40 + i * rh + 18;
    s += text(x0 - 14, y + 18, street.name, 17, { anchor: 'end', weight: 700 }) + text(x0 - 14, y + 38, `n = ${v.length}`, 14, { anchor: 'end', fill: MUTED });
    if (!v.length) return;
    if (v.length < MIN_GROUP) { v.forEach(c => { s += `<circle cx="${sx(c).toFixed(1)}" cy="${y + 14}" r="3" fill="${tones[i]}" fill-opacity=".85"/>`; }); return; }
    const b = whiskerRange(v), out = b.outliers;
    s += `<path d="M${sx(b.low)} ${y + 14}H${sx(b.q1)}M${sx(b.q3)} ${y + 14}H${sx(b.high)}M${sx(b.low)} ${y + 6}v16M${sx(b.high)} ${y + 6}v16" stroke="${INK}" stroke-width="1.2"/><rect x="${sx(b.q1)}" y="${y - 1}" width="${Math.max(1.5, sx(b.q3) - sx(b.q1))}" height="30" fill="${light}" fill-opacity=".85" stroke="${INK}"/><path d="M${sx(b.median)} ${y - 1}v30" stroke="${INK}" stroke-width="2.6"/>`;
    countDots(out).forEach(([c, k]) => { s += `<circle cx="${sx(c).toFixed(1)}" cy="${y + 14}" r="3" fill="${tones[i]}" stroke="${INK}" stroke-width=".5"/>`; if (k > 1) s += text(sx(c), y + 34, `×${k}`, 11, { anchor: 'middle', fill: MUTED }); });
    s += text(sx(Math.max(b.high, ...out)) + 10, y + 19, `median ${b.median.toFixed(0)}%`, 15);
  });
  const y = 40 + streets.length * rh;
  s += `<path d="M${sx(site.coverage)} 40V${y}" stroke="${CORAL}" stroke-width="2" stroke-dasharray="6 4"/>` + text(sx(site.coverage) + 6, y + 18, `window ${site.coverage.toFixed(1)}%`, 15, { fill: CORAL });
  s += text(60, y + 70, 'Box = Q1–Q3, line = median, whiskers = furthest segment within 1.5 × IQR, dots = outliers; under five segments: dots only.', 15, { fill: MUTED });
  s += text(60, y + 46, `Window: ${site.buildings} buildings, ${site.density.toFixed(2)} per ha, median footprint ${Math.round(site.median).toLocaleString('en')} m². Constant through the year.`, 16, { fill: MUTED });
  return wrap(1000, y + 86, s, title);
}
export function bestFigure(input, { title = 'Best-performing configuration in each condition' } = {}) {
  const best = bestConfigurations(input), cols = [['All segments', 130], ['Best orientation', 255], ['Best H/W band', 255], ['Best combination', 300]], rh = 34;
  let s = '', x = 190;
  cols.forEach(([c, w]) => { s += text(x + 8, 26, c, 17, { weight: 700 }); x += w; });
  const cell = g => g ? `${g.label}  ${g.mean.toFixed(1)} ±${g.sd.toFixed(1)}  (n ${g.n})` : 'none reaches 10%';
  best.forEach((b, i) => { const y = 40 + i * rh + Math.floor(i / 3) * 8;
    if (i % 3 === 0) s += `<path d="M0 ${y - 4}H1150" stroke="${GRID}"/>` + text(0, y + 22, b.label, 16, { weight: 700 });
    s += text(180, y + 22, `${String(b.hour).padStart(2, '0')}:00`, 16, { anchor: 'end' });
    let x = 190;
    [b.all.toFixed(1) + '%', cell(b.axis), cell(b.band), cell(b.pair)].forEach((v, j) => { s += text(x + 8, y + 22, v, 15, { fill: v.startsWith('none') ? MUTED : INK }); x += cols[j][1]; });
  });
  const y = 40 + best.length * rh + 40;
  s += text(190, y, 'Mean shaded sidewalk length (%) ± standard deviation. A group needs n ≥5 and a mean of at least 10%.', 15, { fill: MUTED });
  return wrap(1150, y + 16, s, title);
}
// Main-text figures: one simple chart per parameter. The detailed versions above go to the appendix.
const CONDITIONS = DATES.flatMap((date, di) => HOURS.map(hour => ({ date, hour, label: DATE_LABELS[di] })));
const shortHour = h => `${String(h).padStart(2, '0')}:00`;
function conditionHeader(x0, cw, y) {
  let s = '';
  DATE_LABELS.forEach((d, i) => {
    const x = x0 + i * 3 * cw;
    s += text(x + 1.5 * cw, y, d, 18, { anchor: 'middle', weight: 700 }) + `<path d="M${x + 4} ${y + 8}h${3 * cw - 8}" stroke="${INK}" stroke-width="1"/>`;
    HOURS.forEach((h, j) => { s += text(x + (j + .5) * cw, y + 30, shortHour(h), 16, { anchor: 'middle', fill: MUTED }); });
  });
  return s;
}
// Rows: the four directions. Columns: twelve conditions. Coral outline: best direction (n >=5, >=10%).
// Two bars per condition: H/W of 1 or more against shallower streets.
export function hwPairFigure(input, { title = 'Shade on streets with an H/W of 1 or more and on shallower streets' } = {}) {
  const rows = validRows(input), deep = rows.filter(r => r.hw >= 1), shallow = rows.filter(r => r.hw < 1);
  const x0 = 70, cw = 78, top = 70, ph = 260, sy = v => top + ph - v / 100 * ph;
  let s = conditionHeader(x0, cw, top + ph + 24);
  for (const v of [0, 25, 50, 75, 100]) s += `<path d="M${x0} ${sy(v)}H${x0 + 12 * cw}" stroke="${GRID}"/>` + text(x0 - 8, sy(v) + 5, v, 15, { anchor: 'end', fill: MUTED });
  CONDITIONS.forEach((c, j) => {
    const x = x0 + j * cw, m = [deep, shallow].map(set => average(set.map(r => shadeAt(r, c.date, c.hour))));
    m.forEach((v, k) => {
      if (!Number.isFinite(v)) return;
      const bx = x + 12 + k * 28;
      s += `<rect x="${bx}" y="${sy(v)}" width="24" height="${Math.max(1, sy(0) - sy(v))}" fill="${k ? '#f6bf98' : '#cf6730'}"/>` + text(bx + 12, sy(v) - 6, v.toFixed(0), 14, { anchor: 'middle', weight: k ? 400 : 700 });
    });
  });
  s += text(22, top + ph / 2, 'Shaded sidewalk length (%)', 16, { anchor: 'middle', rotate: -90, fill: MUTED });
  const y = top + ph + 84;
  s += `<rect x="${x0}" y="${y - 13}" width="16" height="16" fill="#cf6730"/>` + text(x0 + 24, y, `H/W 1 or more (n = ${deep.length})`, 16) + `<rect x="${x0 + 260}" y="${y - 13}" width="16" height="16" fill="#f6bf98"/>` + text(x0 + 284, y, `H/W below 1 (n = ${shallow.length})`, 16);
  s += text(x0 + 520, y, 'Mean of both sidewalks.', 15, { fill: MUTED });
  return wrap(x0 + 12 * cw + 20, y + 16, s, title);
}
// H/W bands (rows) x directions (columns) for one condition.
// Several conditions side by side or in a grid: [{date, hour}], columns per row.
// H/W box plots: one colour per sample, light-to-dark gradient from March to December.
// Filled box = H/W of 1 or more; outlined box = H/W below 1. Groups under five: dots only.
export const SAMPLE_NEUTRAL = '#2f4b6e';
export function seasonTones(hex) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  return [0.55, 0.3, 0.05, -0.3].map(t => '#' + c.map(v => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)).toString(16).padStart(2, '0')).join(''));
}
// Tall heatmap for slides: rows are the twelve conditions, columns the four directions.
// Layout test: rows are tested layouts, columns the twelve conditions (mean of both sidewalks).
// Mapped facilities inside the 500 m window and in the nearby acquisition area.
export function facilityFigure(cats, { title = 'Mapped facilities around Al Jaddaf' } = {}) {
  const rows = Object.entries(cats).sort((a, b) => (b[1].inside + b[1].nearby) - (a[1].inside + a[1].nearby));
  const x0 = 230, w = 520, rh = 30, max = Math.max(...rows.map(([, c]) => c.inside + c.nearby));
  let s = text(x0, 24, 'Number of mapped features', 15, { fill: MUTED });
  rows.forEach(([name, c], i) => {
    const y = 40 + i * rh, a = c.inside / max * w, b = c.nearby / max * w;
    s += text(x0 - 12, y + 19, name, 16, { anchor: 'end' }) + `<rect x="${x0}" y="${y + 4}" width="${a}" height="20" fill="#cf6730"/><rect x="${x0 + a}" y="${y + 4}" width="${b}" height="20" fill="#9ab6cf"/>` +
      text(x0 + a + b + 8, y + 19, `${c.inside} / ${c.nearby}`, 14, { fill: MUTED });
  });
  const y = 40 + rows.length * rh + 24;
  s += `<rect x="${x0}" y="${y - 13}" width="16" height="16" fill="#cf6730"/>` + text(x0 + 22, y, 'inside the 500 m window', 15) + `<rect x="${x0 + 230}" y="${y - 13}" width="16" height="16" fill="#9ab6cf"/>` + text(x0 + 252, y, 'nearby acquisition area', 15);
  s += text(x0, y + 26, 'OpenStreetMap features; access and opening hours are not confirmed. Counts are places, not visitors.', 14, { fill: MUTED });
  return wrap(x0 + w + 140, y + 40, s, title);
}

// ---- shared cell, outline and legend rules for every heatmap and table
// Solid coral outline: highest mean with n >= 5 and at least 10%.
// Dashed grey outline: a higher mean that rests on fewer than five segments.
export function highestSmall(stats, best) {
  const small = stats.filter(s => s.n > 0 && s.n < MIN_GROUP && s.mean >= 10 && (!best || s.mean > best.mean));
  return small.length ? small.reduce((a, b) => b.mean > a.mean ? b : a) : null;
}
// One outline per date: the single highest group over its three hours (n >= 5, at least 10%),
// plus the single higher group that rests on fewer than five segments, if there is one.
export function dateOutlines(statsByHour) {
  const all = statsByHour.flat();
  const best = all.filter(s => s.n >= MIN_GROUP && s.mean >= 10).reduce((a, b) => !a || b.mean > a.mean + 1e-9 || (Math.abs(b.mean - a.mean) <= 1e-9 && b.n > a.n) ? b : a, null);
  const small = all.filter(s => s.n > 0 && s.n < MIN_GROUP && s.mean >= 10 && (!best || s.mean > best.mean)).reduce((a, b) => !a || b.mean > a.mean ? b : a, null);
  return { best, small };
}
const NO_PAIR = 'no paired segment: no segment in this group has buildings on both sides';
function heatCell(x, y, w, h, g, { best = false, small = false, label = null, size = 18, scale = blue } = {}) {
  if (!g || !g.n) return `<rect x="${x + 2}" y="${y}" width="${w - 4}" height="${h - 4}" fill="#f5f6f8"/>` + text(x + w / 2, y + h / 2 - 3, 'no paired', 11, { anchor: 'middle', fill: MUTED }) + text(x + w / 2, y + h / 2 + 10, 'segment', 11, { anchor: 'middle', fill: MUTED });
  const weak = g.n < MIN_GROUP, fillc = weak ? '#eef0f2' : scale(g.mean), dark = !weak && inkFor(fillc) === '#fff', ink = weak ? MUTED : dark ? '#fff' : INK, sub = weak ? MUTED : dark ? '#eef2f6' : MUTED;
  let s = `<rect x="${x + 2}" y="${y}" width="${w - 4}" height="${h - 4}" fill="${fillc}"/>`;
  s += text(x + w / 2, y + h * .42, label ?? `${g.mean.toFixed(0)}%`, size, { anchor: 'middle', weight: best ? 700 : 400, fill: ink });
  s += text(x + w / 2, y + h * .42 + 15, `n = ${g.n}`, 12, { anchor: 'middle', fill: sub });
  if (best) s += `<rect x="${x + 3.5}" y="${y + 1.5}" width="${w - 7}" height="${h - 7}" fill="none" stroke="${CORAL}" stroke-width="3.5"/>`;
  if (small) s += `<rect x="${x + 3}" y="${y + 1}" width="${w - 6}" height="${h - 6}" fill="none" stroke="#6b7682" stroke-width="2" stroke-dasharray="5 3"/>`;
  return s;
}
function shadeLegend(x, y, { best = 'best group (n ≥5, at least 10%)', scale = blue } = {}) {
  const id = 'shade-scale-' + Math.round(x) + '-' + Math.round(y);
  let s = `<defs><linearGradient id="${id}"><stop offset="0" stop-color="${scale(0)}"/><stop offset="1" stop-color="${scale(100)}"/></linearGradient></defs>`;
  s += text(x, y, 'Mean shaded sidewalk length', 14, { fill: MUTED }) + `<rect x="${x}" y="${y + 8}" width="220" height="14" fill="url(#${id})" stroke="#c9d0d6" stroke-width=".6"/>`;
  s += text(x, y + 38, '0%', 13, { fill: MUTED }) + text(x + 110, y + 38, '50%', 13, { anchor: 'middle', fill: MUTED }) + text(x + 220, y + 38, '100%', 13, { anchor: 'end', fill: MUTED });
  const k = x + 270;
  s += `<rect x="${k}" y="${y - 10}" width="20" height="16" fill="none" stroke="${CORAL}" stroke-width="3"/>` + text(k + 28, y + 3, best, 14);
  s += `<rect x="${k}" y="${y + 14}" width="20" height="16" fill="none" stroke="#6b7682" stroke-width="2" stroke-dasharray="5 3"/>` + text(k + 28, y + 27, 'higher value from fewer than five segments', 14);
  s += `<rect x="${k}" y="${y + 38}" width="20" height="16" fill="#eef0f2"/>` + text(k + 28, y + 51, 'grey cell: n < 5, too few to compare; n = segments in the group', 14);
  s += text(k + 28, y + 73, NO_PAIR, 14, { fill: MUTED });
  return s;
}
const LEGEND_H = 98;

export function conditionTable(input, { key = byBand, groups = HW_LABELS, title = 'Mean shade by H/W band', colour = null } = {}) {
  const scale = colourScale(colour), rows = validRows(input), cw = (1000 - 190) / groups.length, rh = 50; let s = '';
  groups.forEach((g, i) => { s += text(190 + cw * (i + .5), 30, g, 18, { anchor: 'middle', weight: 700 }); });
  let y = 46;
  DATES.forEach((d, di) => { const day = HOURS.map(h => groupStats(rows, d, h, key, groups)), { best, small } = dateOutlines(day); HOURS.forEach((h, hi) => {
    const stats = day[hi];
    if (hi === 1) s += text(0, y + 30, DATE_LABELS[di], 17, { weight: 700 });
    s += text(180, y + 30, `${String(h).padStart(2, '0')}:00`, 17, { anchor: 'end' });
    stats.forEach((g, i) => { s += heatCell(190 + cw * i, y, cw, rh, g, { best: best === g, small: small === g, label: g.n ? g.n > 1 ? `${g.mean.toFixed(1)}% ±${g.sd.toFixed(0)}` : `${g.mean.toFixed(1)}%` : null, size: 17, scale }); });
    y += rh; }); y += 8; });
  s += shadeLegend(190, y + 22, { best: 'highest mean on that date (n ≥5, at least 10%)', scale });
  s += text(190, y + 22 + LEGEND_H, '± = standard deviation in percentage points. Both sidewalks averaged.', 14, { fill: MUTED });
  return wrap(1000, y + LEGEND_H + 40, s, title);
}
export function axisHeatmap(input, { title = 'Mean shade by street direction at each date and hour', colour = null } = {}) {
  const scale = colourScale(colour), rows = validRows(input), x0 = 170, cw = 80, rh = 58, y0 = 60;
  let s = conditionHeader(x0, cw, 22);
  const n = AXES.map((_, i) => rows.filter(r => byAxis(r) === i).length);
  AXES.forEach((a, i) => { s += text(x0 - 16, y0 + i * rh + 27, a, 19, { anchor: 'end', weight: 700 }) + text(x0 - 16, y0 + i * rh + 46, `n = ${n[i]}`, 14, { anchor: 'end', fill: MUTED }); });
  const days = DATES.map(d => { const day = HOURS.map(h => groupStats(rows, d, h, byAxis, AXES)); return { day, ...dateOutlines(day) }; });
  CONDITIONS.forEach((c, j) => {
    const D = days[Math.floor(j / 3)], stats = D.day[j % 3];
    stats.forEach((g, i) => { s += heatCell(x0 + j * cw, y0 + i * rh, cw, rh, g, { best: D.best === g, small: D.small === g, scale }); });
  });
  const y = y0 + AXES.length * rh + 30;
  s += shadeLegend(x0, y, { best: 'highest direction on that date (n ≥5, at least 10%)', scale });
  return wrap(x0 + 12 * cw + 10, y + LEGEND_H, s, title);
}
export function axisHeatmapTall(input, { title = 'Mean shade by street direction', colour = null } = {}) {
  const scale = colourScale(colour), rows = validRows(input), x0 = 190, cw = 112, rh = 46, y0 = 64;
  let s = '';
  const n = AXES.map((_, i) => rows.filter(r => byAxis(r) === i).length);
  AXES.forEach((a, j) => { s += text(x0 + j * cw + cw / 2, 26, a, 19, { anchor: 'middle', weight: 700 }) + text(x0 + j * cw + cw / 2, 48, `n = ${n[j]}`, 14, { anchor: 'middle', fill: MUTED }); });
  const days = DATES.map(d => { const day = HOURS.map(h => groupStats(rows, d, h, byAxis, AXES)); return { day, ...dateOutlines(day) }; });
  CONDITIONS.forEach((c, i) => {
    const y = y0 + i * rh + Math.floor(i / 3) * 8, D = days[Math.floor(i / 3)], stats = D.day[i % 3];
    if (i % 3 === 1) s += text(0, y + 28, c.label, 17, { weight: 700 });
    s += text(x0 - 12, y + 28, shortHour(c.hour), 16, { anchor: 'end', fill: MUTED });
    stats.forEach((g, j) => { s += heatCell(x0 + j * cw, y, cw, rh, g, { best: D.best === g, small: D.small === g, size: 17, scale }); });
  });
  const y = y0 + 12 * rh + 24 + 30;
  s += text(0, y, 'Mean shaded sidewalk length, 0–100%:', 14, { fill: MUTED });
  const id = 'shade-scale-tall';
  s += `<defs><linearGradient id="${id}"><stop offset="0" stop-color="${scale(0)}"/><stop offset="1" stop-color="${scale(100)}"/></linearGradient></defs><rect x="250" y="${y - 12}" width="190" height="14" fill="url(#${id})" stroke="#c9d0d6" stroke-width=".6"/>`;
  s += `<rect x="0" y="${y + 14}" width="20" height="16" fill="none" stroke="${CORAL}" stroke-width="3"/>` + text(28, y + 27, 'highest on that date (n ≥5, ≥10%)', 14);
  s += `<rect x="300" y="${y + 14}" width="20" height="16" fill="none" stroke="#6b7682" stroke-width="2" stroke-dasharray="5 3"/>` + text(328, y + 27, 'higher, but n < 5', 14);
  s += `<rect x="0" y="${y + 40}" width="20" height="16" fill="#eef0f2"/>` + text(28, y + 53, 'grey: n < 5; n = segments', 14);
  s += text(0, y + 78, 'no paired segment: none in this group has', 14, { fill: MUTED }) + text(0, y + 96, 'buildings on both sides, so H/W cannot be measured', 14, { fill: MUTED });
  return wrap(x0 + 4 * cw + 10, y + 108, s, title);
}
function jointTable(rows, date, hour, x0, y0, label) {
  const cw = 104, rh = 50, lw = 118; let s = text(x0, y0, label, 18, { weight: 700 });
  AXES.forEach((a, j) => { s += text(x0 + lw + j * cw + cw / 2, y0 + 30, a, 16, { anchor: 'middle', weight: 700 }); });
  const cells = HW_LABELS.map((_, i) => AXES.map((_, j) => { const set = rows.filter(r => byBand(r) === i && byAxis(r) === j), v = set.map(r => shadeAt(r, date, hour)); return { n: v.length, mean: average(v), sd: sampleSD(v), sites: Object.keys(SITE_COLOURS).map(k => [SITE_COLOURS[k], set.filter(r => r.site === k).length]) }; }));
  const best = bestGroup(cells.flat()), small = highestSmall(cells.flat(), best);
  HW_LABELS.forEach((b, i) => {
    const y = y0 + 42 + i * rh;
    s += text(x0 + lw - 12, y + 26, b, 15, { anchor: 'end' });
    cells[i].forEach((c, j) => { const x = x0 + lw + j * cw; s += heatCell(x, y, cw, rh, c, { best: best === c, small: small === c, size: 16 });
      if (c.n) { let bx = x + 8; for (const [col, k] of c.sites) { if (!k) continue; const bw = (cw - 16) * k / c.n; s += `<rect x="${bx}" y="${y + rh - 10}" width="${bw}" height="4" fill="${col}"/>`; bx += bw; } } });
  });
  return { svg: s, width: lw + 4 * cw, height: 42 + HW_LABELS.length * rh + 10 };
}
export function jointFigure(input, conditions, { columns = 2, title = 'Orientation and H/W together' } = {}) {
  const rows = validRows(input), pw = 560, phh = 330; let s = '';
  conditions.forEach((c, k) => {
    const x = (k % columns) * pw, y = 26 + Math.floor(k / columns) * phh;
    s += jointTable(rows, c.date, c.hour, x, y, `${DATE_LABELS[DATES.indexOf(c.date)]}, ${shortHour(c.hour)} GST`).svg;
  });
  const y = 26 + Math.ceil(conditions.length / columns) * phh;
  s += shadeLegend(118, y, { best: 'highest mean in the table (n ≥5, at least 10%)' });
  return wrap(columns * pw, y + LEGEND_H, s, title);
}
export function layoutHeatmap(layouts, { title = 'Al Jaddaf layout test: mean sidewalk shade' } = {}) {
  const x0 = 230, cw = 80, rh = 58, y0 = 60;
  let s = conditionHeader(x0, cw, 22);
  layouts.forEach((l, i) => { s += text(x0 - 16, y0 + i * rh + 26, l.label, 18, { anchor: 'end', weight: 700 }) + text(x0 - 16, y0 + i * rh + 45, `coverage ${l.coverage.toFixed(0)}%`, 13, { anchor: 'end', fill: MUTED }); });
  const days = DATES.map(d => { const day = HOURS.map(h => layouts.map(l => ({ n: l.segments, mean: l.conditions[conditionKey(d, h)].mean }))); return { day, ...dateOutlines(day) }; });
  CONDITIONS.forEach((c, j) => {
    const D = days[Math.floor(j / 3)], stats = D.day[j % 3];
    stats.forEach((g, i) => { s += heatCell(x0 + j * cw, y0 + i * rh, cw, rh, g, { best: D.best === g }); });
  });
  const y = y0 + layouts.length * rh + 30;
  s += shadeLegend(x0, y, { best: 'highest layout on that date (first in reading order if tied)' });
  s += text(x0, y + LEGEND_H, 'Same blocks and 20 m height in every layout; n = measured segments. Both sidewalks averaged.', 14, { fill: MUTED });
  return wrap(x0 + 12 * cw + 10, y + LEGEND_H + 16, s, title);
}
// Standard box plot: box = Q1–Q3, line = median, whiskers stop at the furthest segment within
// 1.5 × IQR of the box; every segment beyond, above or below, is drawn only as a dot on the centre line
// (several segments at one value share one dot labelled ×n).
const BOX_NOTE = 'Each value = one segment\u2019s mean shade over the hourly frames 08:00–15:00 on that date. Box = Q1–Q3, line = median, small number = segments.', BOX_NOTE2 = 'Whiskers = furthest segment within 1.5 × IQR of the box; dots = outliers beyond them, above or below (×n = n segments). Under five: dots only.';
export function whiskerRange(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b), b = boxStats(v);
  return { ...b, outliers: v.filter(x => x < b.low - 1e-8 || x > b.high + 1e-8) };
}
export function countDots(values) { const m = new Map(); values.forEach(v => { const k = Math.round(v * 10) / 10; m.set(k, (m.get(k) || 0) + 1); }); return [...m]; }
function tukeyBox(x, sy, values, { half = 9, fill = '#fff', stroke = INK, sw = 1, dot = INK } = {}) {
  const b = whiskerRange(values); let s = '';
  s += `<path d="M${x} ${sy(b.low)}V${sy(b.q1)}M${x} ${sy(b.q3)}V${sy(b.high)}M${x - half * .6} ${sy(b.low)}h${half * 1.2}M${x - half * .6} ${sy(b.high)}h${half * 1.2}" stroke="${INK}" stroke-width="1.2"/>`;
  s += `<rect x="${x - half}" y="${sy(b.q3)}" width="${half * 2}" height="${Math.max(1.5, sy(b.q1) - sy(b.q3))}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  s += `<path d="M${x - half} ${sy(b.median)}h${half * 2}" stroke="${INK}" stroke-width="2.4"/>`;
  countDots(b.outliers).forEach(([v, c]) => { s += `<circle cx="${x}" cy="${sy(v).toFixed(1)}" r="2.8" fill="${dot}" fill-opacity=".8"/>`; if (c > 1) s += text(x + 5, sy(v) + 4, `×${c}`, 10, { fill: MUTED }); });
  return { svg: s, b, top: Math.max(b.high, b.q3, ...b.outliers) };
}
// Marks the box with the highest median in one panel (n >= 5, at least 10%) with a coral outline,
// and a higher box from fewer than five segments with a dashed grey outline. A two-line note in the
// band above the plot says what the marked box means, joined to it by a dotted leader.
// groups: { x, half, n, median, low, high, name }; name says which group it is.
function markShadiest(groups, sy, { left, right, top, short = false }) {
  const best = groups.filter(g => g.n >= MIN_GROUP && g.median >= 10).reduce((a, g) => !a || g.median > a.median + 1e-9 || (Math.abs(g.median - a.median) <= 1e-9 && g.n > a.n) ? g : a, null);
  const small = groups.filter(g => g.n < MIN_GROUP && g.median >= 10 && (!best || g.median > best.median)).reduce((a, g) => !a || g.median > a.median ? g : a, null);
  const ring = (g, style) => `<rect x="${g.x - g.half - 5}" y="${sy(g.high) - 7}" width="${2 * g.half + 10}" height="${sy(g.low) - sy(g.high) + 14}" rx="4" fill="none" ${style}/>`;
  const note = (g, lines, fill) => {
    const size = short ? 12 : 13, w = Math.max(...lines.map(l => l.length)) * size * .53, half = w / 2;
    const cx = Math.min(right - half, Math.max(left + half, g.x));
    return `<path d="M${g.x} ${top - 22}V${sy(g.high) - 7}" stroke="${fill}" stroke-width="1.2" stroke-dasharray="3 3"/>` +
      text(cx, top - 50, lines[0], size, { anchor: 'middle', weight: 700, fill }) + text(cx, top - 32, lines[1], size, { anchor: 'middle', fill });
  };
  const share = (g, words) => short ? `half have \u2265${g.median.toFixed(0)}% shaded` : `half its streets have \u2265${g.median.toFixed(0)}% of sidewalk in shade`;
  let s = '';
  if (best) s += ring(best, `stroke="${CORAL}" stroke-width="2.6"`) + note(best, [`Shadiest: ${best.name}`, share(best)], CORAL);
  if (small) s += ring(small, 'stroke="#6b7682" stroke-width="1.8" stroke-dasharray="5 3"') + note(small, [`Shadier, under five streets: ${small.name}`, share(small)], '#6b7682');
  return s;
}
const markKey = (x, y) => `<rect x="${x}" y="${y - 13}" width="16" height="16" rx="3" fill="none" stroke="${CORAL}" stroke-width="2.6"/>` + text(x + 22, y, 'highest median on that date (n \u22655), explained above it', 15);
const outlierKey = (x, y) => `<circle cx="${x + 8}" cy="${y - 5}" r="3" fill="${INK}" fill-opacity=".75"/>` + text(x + 20, y, 'outlier beyond 1.5 × IQR (×n = n segments)', 15);
export function hwSeasonBox(input, { colour = SAMPLE_NEUTRAL, title = 'Daily shade by H/W and date' } = {}) {
  const rows = validRows(input).filter(r => DATES.every(d => dailyAt(r, d) !== null)), tones = seasonTones(colour), deep = rows.filter(r => r.hw >= 1), shallow = rows.filter(r => r.hw < 1);
  const pw = 1060, x0 = 70, top = 94, ph = 320, sy = v => top + ph - v / 100 * ph, slot = pw / 4;
  let s = '';
  for (const v of [0, 25, 50, 75, 100]) s += `<path d="M${x0} ${sy(v)}h${pw}" stroke="${GRID}"/>` + text(x0 - 8, sy(v) + 5, `${v}%`, 14, { anchor: 'end', fill: MUTED });
  DATES.forEach((date, di) => {
    const cx = x0 + slot * (di + .5), groups = [];
    [[deep, -1], [shallow, 1]].forEach(([set, side]) => {
      const v = set.map(r => dailyAt(r, date)), x = cx + side * 40, half = 24, filled = side < 0;
      if (!v.length) return;
      { const b = whiskerRange(v); groups.push({ x, half, n: v.length, median: b.median, low: Math.min(b.low, ...v), high: Math.max(b.high, ...v), name: filled ? 'H/W \u2265 1' : 'H/W < 1' }); }
      s += text(x, top + ph + 18, `${v.length}`, 12, { anchor: 'middle', fill: MUTED });
      if (v.length < MIN_GROUP) { v.forEach(p => { s += `<circle cx="${x}" cy="${sy(p)}" r="3" fill="${tones[di]}" stroke="${INK}" stroke-width=".6"/>`; }); return; }
      s += tukeyBox(x, sy, v, { half, fill: filled ? tones[di] : '#fff', stroke: filled ? INK : tones[Math.min(3, di + 1)], sw: filled ? 1 : 2.4 }).svg;
    });
    s += text(cx, top + ph + 40, DATE_LABELS[di], 16, { anchor: 'middle', fill: MUTED, weight: 700 });
    s += markShadiest(groups, sy, { left: x0 + slot * di + 6, right: x0 + slot * (di + 1) - 6, top, short: true });
  });
  s += text(22, top + ph / 2, 'Daily shaded sidewalk length (%)', 16, { anchor: 'middle', rotate: -90, fill: MUTED });
  let y = top + ph + 74;
  s += `<rect x="${x0}" y="${y - 13}" width="16" height="16" fill="${tones[2]}" stroke="${INK}"/>` + text(x0 + 22, y, `filled: H/W 1 or more (n = ${deep.length})`, 15) +
    `<rect x="${x0 + 290}" y="${y - 13}" width="16" height="16" fill="#fff" stroke="${tones[3]}" stroke-width="2.4"/>` + text(x0 + 312, y, `outline: H/W below 1 (n = ${shallow.length})`, 15) + outlierKey(x0 + 560, y);
  y += 24; s += markKey(x0, y);
  y += 24; s += text(x0, y, 'Light to dark: March to December.', 13, { fill: MUTED });
  y += 20; s += text(x0, y, BOX_NOTE, 13, { fill: MUTED }) + text(x0, y + 18, BOX_NOTE2, 13, { fill: MUTED });
  return wrap(x0 + pw + 20, y + 32, s, title);
}

// ---- comparison of the five samples: every sample keeps its own colour
const SITE_LABELS = { 'dubai-marina': 'Dubai Marina', 'downtown-dubai': 'Downtown Dubai', 'business-bay': 'Business Bay', 'al-barsha': 'Al Barsha', 'al-fahidi': 'Al Fahidi' };
// Five orientation heatmaps side by side, each in shades of its sample colour.
export function orientationCompare(input, { title = 'Mean shade by street direction in each sample' } = {}) {
  const rows = validRows(input), sites = Object.keys(SITE_COLOURS).filter(k => rows.some(r => r.site === k));
  const cw = 64, rh = 44, pw = 4 * cw, gap = 26, x0 = 190, y0 = 92; let s = '';
  sites.forEach((site, k) => {
    const own = rows.filter(r => r.site === site), colour = SITE_COLOURS[site], scale = colourScale(colour), px = x0 + k * (pw + gap);
    s += text(px + pw / 2, 26, SITE_LABELS[site], 19, { anchor: 'middle', weight: 700, fill: colour });
    AXES.forEach((a, j) => { s += text(px + j * cw + cw / 2, 56, a, 14, { anchor: 'middle', weight: 700 }) + text(px + j * cw + cw / 2, 76, `n = ${own.filter(r => r.axis === a).length}`, 12, { anchor: 'middle', fill: MUTED }); });
    const days = DATES.map(d => { const day = HOURS.map(h => groupStats(own, d, h, byAxis, AXES)); return { day, ...dateOutlines(day) }; });
    CONDITIONS.forEach((c, i) => {
      const y = y0 + i * rh + Math.floor(i / 3) * 8, D = days[Math.floor(i / 3)], stats = D.day[i % 3], best = D.best, small = D.small;
      if (!k) { if (i % 3 === 1) s += text(0, y + 26, c.label, 16, { weight: 700 }); s += text(x0 - 12, y + 26, shortHour(c.hour), 15, { anchor: 'end', fill: MUTED }); }
      stats.forEach((g, j) => { s += heatCell(px + j * cw, y, cw, rh, g, { best: best === g, small: small === g, size: 15, scale }); });
    });
  });
  const y = y0 + 12 * rh + 24 + 34, kx = x0;
  s += `<rect x="${kx}" y="${y - 12}" width="20" height="16" fill="none" stroke="${CORAL}" stroke-width="3"/>` + text(kx + 28, y + 1, 'highest on that date in that sample (n ≥5, at least 10%)', 14);
  s += `<rect x="${kx + 420}" y="${y - 12}" width="20" height="16" fill="none" stroke="#6b7682" stroke-width="2" stroke-dasharray="5 3"/>` + text(kx + 448, y + 1, 'higher value from fewer than five segments', 14);
  s += `<rect x="${kx + 800}" y="${y - 12}" width="20" height="16" fill="#eef0f2"/>` + text(kx + 828, y + 1, 'grey: n < 5', 14);
  s += text(kx, y + 26, 'Mean shaded sidewalk length (%), both sidewalks; n = segments. Each sample is shaded in its own colour, from light (little shade) to dark (more shade).', 14, { fill: MUTED });
  s += text(kx, y + 48, NO_PAIR + ', so H/W cannot be measured.', 14, { fill: MUTED });
  return wrap(x0 + sites.length * (pw + gap), y + 62, s, title);
}
// H/W gain: mean of H/W >= 1 minus mean of H/W < 1, one dot per sample in each condition.
export function hwGainFigure(input, { title = 'How much shadier streets with an H/W of 1 or more are, by sample' } = {}) {
  const rows = validRows(input), sites = Object.keys(SITE_COLOURS).filter(k => rows.some(r => r.site === k));
  const x0 = 96, cw = 84, top = 30, ph = 320, lo = -20, hi = 80, sy = v => top + ph - (v - lo) / (hi - lo) * ph; let s = '';
  for (let v = lo; v <= hi; v += 20) s += `<path d="M${x0} ${sy(v)}H${x0 + 12 * cw}" stroke="${v ? GRID : '#8a96a1'}" stroke-width="${v ? 1 : 1.6}"/>` + text(x0 - 8, sy(v) + 5, `${v > 0 ? '+' : ''}${v} pp`, 14, { anchor: 'end', fill: MUTED });
  CONDITIONS.forEach((c, j) => {
    const x = x0 + j * cw + cw / 2;
    if (j % 3 === 0) s += text(x0 + j * cw + 1.5 * cw, top + ph + 50, c.label, 16, { anchor: 'middle', weight: 700 }) + `<path d="M${x0 + j * cw + 4} ${top + ph + 32}h${3 * cw - 8}" stroke="${INK}"/>`;
    s += text(x, top + ph + 22, shortHour(c.hour), 13, { anchor: 'middle', fill: MUTED });
    sites.forEach((site, k) => {
      const own = rows.filter(r => r.site === site), deep = own.filter(r => r.hw >= 1), sh = own.filter(r => r.hw < 1);
      if (deep.length < MIN_GROUP || sh.length < MIN_GROUP) return;
      const gain = average(deep.map(r => shadeAt(r, c.date, c.hour))) - average(sh.map(r => shadeAt(r, c.date, c.hour)));
      s += `<circle cx="${x - 24 + k * 12}" cy="${sy(Math.max(lo, Math.min(hi, gain))).toFixed(1)}" r="6" fill="${SITE_COLOURS[site]}" stroke="#fff" stroke-width="1.2"><title>${esc(`${SITE_LABELS[site]} ${c.label} ${shortHour(c.hour)}: ${gain.toFixed(1)} pp`)}</title></circle>`;
    });
  });
  s += text(24, top + ph / 2, 'H/W 1 or more minus H/W below 1 (pp)', 15, { anchor: 'middle', rotate: -90, fill: MUTED });
  let x = x0, y = top + ph + 86;
  sites.forEach(site => { const own = rows.filter(r => r.site === site), n1 = own.filter(r => r.hw >= 1).length, n0 = own.length - n1;
    s += `<circle cx="${x + 7}" cy="${y - 5}" r="7" fill="${SITE_COLOURS[site]}"/>` + text(x + 20, y, `${SITE_LABELS[site]} (n = ${n1} / ${n0})`, 15); x += 250; if (x > x0 + 760) { x = x0; y += 26; } });
  s += text(x0, y + 30, 'Above the 0 pp line: streets with an H/W of 1 or more are shadier in that sample and condition.', 14, { fill: MUTED }) + text(x0, y + 50, 'n = segments with H/W 1 or more / below 1; a sample needs at least five in each group.', 14, { fill: MUTED });
  return wrap(x0 + 12 * cw + 24, y + 64, s, title);
}
// Daily shade by sample: H/W 1 or more (filled) against below 1 (outline), one panel per date.
export function hwSampleBox(input, { title = 'Daily shade on streets with an H/W of 1 or more and below 1, by sample' } = {}) {
  const rows = validRows(input).filter(r => DATES.every(d => dailyAt(r, d) !== null)), sites = Object.keys(SITE_COLOURS).filter(k => rows.some(r => r.site === k));
  const short = { 'dubai-marina': 'Marina', 'downtown-dubai': 'Downtown', 'business-bay': 'Bus. Bay', 'al-barsha': 'Al Barsha', 'al-fahidi': 'Al Fahidi' };
  const pw = 330, gap = 24, x0 = 76, top = 122, ph = 300, sy = v => top + ph - v / 100 * ph, slot = pw / sites.length; let s = '';
  DATES.forEach((date, di) => {
    const px = x0 + di * (pw + gap);
    s += text(px + pw / 2, 40, DATE_LABELS[di], 19, { anchor: 'middle', weight: 700 });
    for (const v of [0, 25, 50, 75, 100]) { s += `<path d="M${px} ${sy(v)}h${pw}" stroke="${GRID}"/>`; if (!di) s += text(px - 8, sy(v) + 5, `${v}%`, 14, { anchor: 'end', fill: MUTED }); }
    const groups = [];
    sites.forEach((site, k) => {
      const own = rows.filter(r => r.site === site), cx = px + slot * (k + .5), col = SITE_COLOURS[site];
      [[own.filter(r => r.hw >= 1), -1], [own.filter(r => r.hw < 1), 1]].forEach(([set, side]) => {
        const v = set.map(r => dailyAt(r, date)), x = cx + side * 15, half = 11;
        if (!v.length) return;
        s += text(x, top + ph + 16, `${v.length}`, 11, { anchor: 'middle', fill: MUTED });
        const b = whiskerRange(v);
        groups.push({ x, half, n: v.length, median: b.median, low: Math.min(b.low, ...v), high: Math.max(b.high, ...v), name: SITE_LABELS[site], deep: side < 0 });
        if (v.length < MIN_GROUP) { v.forEach(p => { s += `<circle cx="${x}" cy="${sy(p)}" r="3" fill="${col}" stroke="${INK}" stroke-width=".6"/>`; }); return; }
        const filled = side < 0;
        s += tukeyBox(x, sy, v, { half, fill: filled ? col : '#fff', stroke: filled ? INK : col, sw: filled ? 1 : 2.6 }).svg;
      });
      s += text(cx, top + ph + 34, short[site], 12, { anchor: 'middle', fill: col, weight: 700 });
    });
    s += markShadiest(groups.map(g => ({ ...g, name: `${g.name}, H/W ${g.deep ? '\u2265 1' : '< 1'}` })), sy, { left: px, right: px + pw, top });
  });
  s += text(22, top + ph / 2, 'Daily shaded sidewalk length (%)', 16, { anchor: 'middle', rotate: -90, fill: MUTED });
  let y = top + ph + 66, x = x0;
  sites.forEach(site => { const own = rows.filter(r => r.site === site), n1 = own.filter(r => r.hw >= 1).length;
    s += `<rect x="${x}" y="${y - 13}" width="16" height="16" fill="${SITE_COLOURS[site]}"/>` + text(x + 22, y, `${SITE_LABELS[site]} (${n1} / ${own.length - n1})`, 15); x += 280; });
  y += 28;
  s += `<rect x="${x0}" y="${y - 13}" width="16" height="16" fill="#8a96a1" stroke="${INK}"/>` + text(x0 + 22, y, 'filled: H/W 1 or more', 15) +
    `<rect x="${x0 + 240}" y="${y - 13}" width="16" height="16" fill="#fff" stroke="#8a96a1" stroke-width="2.6"/>` + text(x0 + 262, y, 'outline: H/W below 1', 15) +
    text(x0 + 480, y, '(n with H/W 1 or more / below 1)', 15, { fill: MUTED }) + outlierKey(x0 + 800, y);
  y += 26;
  s += `<rect x="${x0}" y="${y - 13}" width="16" height="16" rx="3" fill="none" stroke="${CORAL}" stroke-width="2.6"/>` + text(x0 + 22, y, 'highest median on that date (n ≥5)', 15) +
    `<rect x="${x0 + 330}" y="${y - 13}" width="16" height="16" rx="3" fill="none" stroke="#6b7682" stroke-width="1.8" stroke-dasharray="5 3"/>` + text(x0 + 352, y, 'higher median from fewer than five segments', 15);
  y += 26; s += text(x0, y, BOX_NOTE, 13, { fill: MUTED }) + text(x0, y + 18, BOX_NOTE2, 13, { fill: MUTED });
  return wrap(x0 + 4 * pw + 3 * gap + 10, y + 32, s, title);
}
// Sidewalk difference on E–W streets: mean |A - B| per sample in each condition.
export function sidesCompare(input, { axis = 'E–W', title = 'Difference between the two sidewalks of E–W streets, by sample' } = {}) {
  const rows = validRows(input).filter(r => r.axis === axis), sites = Object.keys(SITE_COLOURS).filter(k => rows.filter(r => r.site === k).length >= MIN_GROUP);
  const x0 = 96, cw = 84, top = 30, ph = 260, sy = v => top + ph - v / 100 * ph; let s = '';
  for (let v = 0; v <= 100; v += 25) s += `<path d="M${x0} ${sy(v)}H${x0 + 12 * cw}" stroke="${GRID}"/>` + text(x0 - 8, sy(v) + 5, `${v} pp`, 14, { anchor: 'end', fill: MUTED });
  CONDITIONS.forEach((c, j) => {
    const x = x0 + j * cw + cw / 2;
    if (j % 3 === 0) s += text(x0 + j * cw + 1.5 * cw, top + ph + 50, c.label, 16, { anchor: 'middle', weight: 700 }) + `<path d="M${x0 + j * cw + 4} ${top + ph + 32}h${3 * cw - 8}" stroke="${INK}"/>`;
    s += text(x, top + ph + 22, shortHour(c.hour), 13, { anchor: 'middle', fill: MUTED });
    sites.forEach((site, k) => {
      const d = rows.filter(r => r.site === site).map(r => [shadeAt(r, c.date, c.hour, 'A'), shadeAt(r, c.date, c.hour, 'B')]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)).map(([a, b]) => Math.abs(a - b));
      if (d.length < MIN_GROUP) return;
      s += `<circle cx="${x - 18 + k * 12}" cy="${sy(average(d)).toFixed(1)}" r="6" fill="${SITE_COLOURS[site]}" stroke="#fff" stroke-width="1.2"/>`;
    });
  });
  s += text(24, top + ph / 2, 'Mean difference between sidewalks (pp)', 15, { anchor: 'middle', rotate: -90, fill: MUTED });
  let x = x0, y = top + ph + 86;
  sites.forEach(site => { s += `<circle cx="${x + 7}" cy="${y - 5}" r="7" fill="${SITE_COLOURS[site]}"/>` + text(x + 20, y, `${SITE_LABELS[site]} (n = ${rows.filter(r => r.site === site).length})`, 15); x += 230; });
  s += text(x0, y + 28, `Mean of |sidewalk A − sidewalk B| for ${axis} segments; samples with fewer than five ${axis} segments are not shown.`, 14, { fill: MUTED });
  return wrap(x0 + 12 * cw + 24, y + 44, s, title);
}
// General example of a street segment, drawn to scale (plan 12 px/m, section 14 px/m).
export function segmentDiagram({ title = 'How a street segment is defined and measured', layout = 'tall' } = {}) {
  const C = ['#3B82C4', '#E09A3E', '#4CA36B', '#9B7BC8', '#3FB5AC'], BLD = '#cfd8e0', EDGE = '#7d8b97', SHADOW = '#2f4b6e';
  const wide = layout === 'wide';
  let s = '';
  // a  plan
  const k = 12, px0 = 110, top = 70, dep = 8 * k, W = 18 * k, sw = 3 * k, X = m => px0 + m * k;
  const yN = top, yS0 = top + dep, yS1 = yS0 + W, yB = yS1 + dep, axis = (yS0 + yS1) / 2;
  s += text(20, 34, 'a  Plan: the street is divided where the facing buildings change', 26, { weight: 700 });
  const north = [[0, 30, 20], [30, 70, 26], [70, 95, 18]], south = [[0, 25, 16], [25, 60, 22], [60, 95, 14]], segs = [[0, 25], [25, 30], [30, 60], [60, 70], [70, 95]];
  segs.forEach(([a, b], i) => { s += `<rect x="${X(a)}" y="${yS0}" width="${(b - a) * k}" height="${W}" fill="${C[i]}" fill-opacity=".14"/>`; });
  s += `<rect x="${X(0)}" y="${yS0}" width="${95 * k}" height="${sw}" fill="${CORAL}" fill-opacity=".14"/><rect x="${X(0)}" y="${yS1 - sw}" width="${95 * k}" height="${sw}" fill="${CORAL}" fill-opacity=".14"/>`;
  north.forEach(([a, b, h]) => { s += `<rect x="${X(a) + 1}" y="${yN}" width="${(b - a) * k - 2}" height="${dep}" fill="${BLD}" stroke="${EDGE}"/>` + text((X(a) + X(b)) / 2, yN + dep / 2 + 8, `H = ${h} m`, 22, { anchor: 'middle' }); });
  south.forEach(([a, b, h]) => { s += `<rect x="${X(a) + 1}" y="${yS1}" width="${(b - a) * k - 2}" height="${dep}" fill="${BLD}" stroke="${EDGE}"/>` + text((X(a) + X(b)) / 2, yS1 + dep / 2 + 8, `H = ${h} m`, 22, { anchor: 'middle' }); });
  s += `<path d="M${X(0)} ${yS0 + sw / 2}H${X(95)}" stroke="${CORAL}" stroke-width="3"/><path d="M${X(0)} ${yS1 - sw / 2}H${X(95)}" stroke="${CORAL}" stroke-width="3" stroke-dasharray="10 6"/>`;
  for (let m = 2.5; m < 95; m += 5) s += `<circle cx="${X(m)}" cy="${axis + 26}" r="3.2" fill="${INK}"/>`;
  segs.forEach(([a, b], i) => { if (a) s += `<path d="M${X(a)} ${yS0}V${yS1}" stroke="${INK}" stroke-width="2.4"/>`; s += text((X(a) + X(b)) / 2, axis - 4, `S${i + 1}`, 26, { anchor: 'middle', weight: 700, fill: C[i] }); });
  s += `<path d="M${X(0)} ${yS0}V${yS1}M${X(95)} ${yS0}V${yS1}" stroke="${INK}" stroke-dasharray="4 4"/>`;
  s += `<path d="M${px0 - 30} ${yS0}V${yS1}M${px0 - 38} ${yS0}h16M${px0 - 38} ${yS1}h16" stroke="${INK}" stroke-width="1.6"/>` + text(px0 - 44, axis + 8, 'W = 18 m', 20, { anchor: 'middle', rotate: -90 });
  const lx = wide ? px0 : px0 + 95 * k + 40, ly = wide ? yB + 70 : top + 10, step = wide ? [0, 0] : [0, 46];
  const items = [
    [`<path d="M0 0h40" stroke="${CORAL}" stroke-width="3"/>`, 'Sidewalk A (3 m)'],
    [`<path d="M0 0h40" stroke="${CORAL}" stroke-width="3" stroke-dasharray="10 6"/>`, 'Sidewalk B (3 m)'],
    [`<circle cx="20" cy="0" r="3.2" fill="${INK}"/>`, 'probe every 5 m'],
    [`<path d="M20 -14v28" stroke="${INK}" stroke-width="2.4"/>`, 'segment boundary'],
    [`<rect x="0" y="-11" width="40" height="22" fill="${BLD}" stroke="${EDGE}"/>`, 'building, H = height']];
  items.forEach(([g, l], i) => { const ix = wide ? lx + i * 280 : lx, iy = wide ? ly : ly + i * 46; s += `<g transform="translate(${ix} ${iy})">${g}</g>` + text(ix + 52, iy + 7, l, 20); });
  const sbx = wide ? px0 : lx, sby = wide ? ly + 92 : ly + 5 * 46 + 6;
  s += `<path d="M${sbx} ${sby}h${20 * k}M${sbx} ${sby - 8}v16M${sbx + 10 * k} ${sby - 6}v12M${sbx + 20 * k} ${sby - 8}v16" stroke="${INK}" stroke-width="1.6"/>` + text(sbx, sby + 28, '0', 18) + text(sbx + 10 * k, sby + 28, '10', 18, { anchor: 'middle' }) + text(sbx + 20 * k, sby + 28, '20 m', 18, { anchor: 'middle' });
  const noteY = wide ? ly + 50 : yB + 40;
  s += text(px0, noteY, 'A new segment starts where the pair of facing buildings changes or the street turns by more than 15°.', 20, { fill: MUTED });
  // b  section through S1
  const q = 14, bx = wide ? 1640 : 20, by = wide ? 0 : noteY + 40;
  s += text(bx, by + 34, 'b  Section through segment S1', 26, { weight: 700 });
  const g0 = by + 150 + 20 * q, f1 = bx + 90 + 6 * q, f2 = f1 + 18 * q, shadowEnd = f1 + 16.2 * q;
  s += `<rect x="${f1 - 6 * q}" y="${g0 - 20 * q}" width="${6 * q}" height="${20 * q}" fill="${BLD}" stroke="${EDGE}"/><rect x="${f2}" y="${g0 - 16 * q}" width="${6 * q}" height="${16 * q}" fill="${BLD}" stroke="${EDGE}"/>`;
  s += `<polygon points="${f1},${g0 - 20 * q} ${shadowEnd},${g0} ${f1},${g0}" fill="${SHADOW}" fill-opacity=".28"/>`;
  s += `<path d="M${f1 - 6 * q - 20} ${g0}H${f2 + 6 * q + 20}" stroke="${INK}" stroke-width="2"/>`;
  const sunX = f1 - 0.25 * 16.2 * q, sunY = g0 - 20 * q - 0.25 * 20 * q;
  s += `<path d="M${sunX} ${sunY}L${shadowEnd} ${g0}" stroke="#e0a400" stroke-width="2" stroke-dasharray="7 5"/><circle cx="${sunX}" cy="${sunY}" r="13" fill="#f6c443"/>` + text(sunX + 22, sunY - 6, 'sun, altitude 51°', 20, { fill: '#a87300' });
  s += `<rect x="${f1}" y="${g0 + 4}" width="${3 * q}" height="12" fill="${CORAL}"/>`;
  s += `<rect x="${f2 - 3 * q}" y="${g0 + 4}" width="${3 * q}" height="12" fill="#f6d2cf"/><rect x="${f2 - 3 * q}" y="${g0 + 4}" width="${1.2 * q}" height="12" fill="${CORAL}"/>`;
  s += text(f1 + 1.5 * q, g0 + 40, 'A', 22, { anchor: 'middle', weight: 700 }) + text(f2 - 1.5 * q, g0 + 40, 'B', 22, { anchor: 'middle', weight: 700 });
  s += text(f1 - 3 * q, g0 - 20 * q - 12, 'H₁ = 20 m', 22, { anchor: 'middle' }) + text(f2 + 3 * q, g0 - 16 * q - 12, 'H₂ = 16 m', 22, { anchor: 'middle' });
  s += `<path d="M${f1} ${g0 + 56}H${f2}M${f1} ${g0 + 48}v16M${f2} ${g0 + 48}v16" stroke="${INK}" stroke-width="1.6"/>` + text((f1 + f2) / 2, g0 + 84, 'W = 18 m', 22, { anchor: 'middle' });
  s += text(f1 + 3 * q, g0 - 4 * q, 'shadow', 20, { fill: SHADOW });
  // section legend
  const sl = g0 + 120;
  s += `<rect x="${bx}" y="${sl - 16}" width="34" height="20" fill="${SHADOW}" fill-opacity=".28"/>` + text(bx + 44, sl, 'building shadow', 20);
  s += `<rect x="${bx + 230}" y="${sl - 12}" width="34" height="12" fill="${CORAL}"/>` + text(bx + 274, sl, 'shaded sidewalk', 20);
  s += `<rect x="${bx + 460}" y="${sl - 12}" width="34" height="12" fill="#f6d2cf"/>` + text(bx + 504, sl, 'sunlit sidewalk', 20);
  // c  values
  const cx = wide ? bx : 760, cy = wide ? sl + 50 : by + 90;
  s += text(cx, cy, 'c  Values for segment S1', 26, { weight: 700 });
  [['H/W = ((H₁ + H₂) / 2) / W', 400], ['     = ((20 + 16) / 2) / 18 = 1.0', 700], ['Sidewalk A: 3.0 of 3.0 m shaded = 100%', 400], ['Sidewalk B: 1.2 of 3.0 m shaded = 40%', 400], ['Segment shade = (100% + 40%) / 2 = 70%', 700]]
    .forEach(([l, w], i) => { s += text(cx, cy + 46 + i * 40, l, 24, { weight: w }); });
  // d  steps
  const stepsY = wide ? Math.max(sby + 40, cy + 250) + 40 : Math.max(sl, cy + 250) + 50, total = wide ? 2340 : 1660, bw = (total - 40 - 4 * 24) / 5;
  s += text(20, stepsY, 'd  From segment to result', 26, { weight: 700 });
  const steps = ['Street divided into segments', 'Bearing, H/W and local coverage measured', 'Shade on sidewalks A and B at 12 date–hour conditions', 'Segments grouped by direction or H/W band', 'Mean ± SD with n for each date and hour'];
  const split = tx => { const words = tx.split(' '), lines = []; let line = ''; for (const w of words) { if ((line + ' ' + w).length > Math.floor((bw - 60) / 11)) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; } lines.push(line); return lines; };
  const boxH = 30 + Math.max(...steps.map(tx => split(tx).length)) * 28;
  steps.forEach((tx, i) => {
    const x = 20 + i * (bw + 24), y = stepsY + 18;
    s += `<rect x="${x}" y="${y}" width="${bw}" height="${boxH}" rx="8" fill="#eef2f6" stroke="#b9c3ce"/>` + text(x + 16, y + 36, `${i + 1}`, 24, { weight: 700, fill: CORAL });
    split(tx).forEach((l, j) => { s += text(x + 46, y + 36 + j * 28, l, 21); });
    if (i < steps.length - 1) s += text(x + bw + 6, y + boxH / 2 + 10, '›', 30, { fill: CORAL });
  });
  return wrap(total, stepsY + boxH + 40, s, title);
}
