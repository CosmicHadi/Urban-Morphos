import { esc, number } from './orientation-results.js';
import { boxPlotSVG } from './box-plot.js';

export const variableThemes = {
  hw: { name: 'H/W ratio', field: 'hw', unit: 'ratio', colours: ['#a84a1f','#e0844f','#f6c6a3'], step: .5 },
  coverage: { name: 'Building coverage', field: 'coverage', unit: '%', colours: ['#1f6e56','#4fae8f','#b5e2d2'], step: .2 },
};
const quantile = (sorted, q) => { const at = (sorted.length - 1) * q, a = Math.floor(at); return sorted[a] + (sorted[Math.ceil(at)] - sorted[a]) * (at - a); };
const value = (row, type) => type === 'coverage' ? (Number.isFinite(row.coverage) ? row.coverage * 100 : null) : row.hw;
const formatted = (v, type) => number(v, type === 'coverage' ? 1 : 2) + (type === 'coverage' ? '%' : '');
const validRows = (result, type) => result.rows.filter(r => Number.isFinite(value(r,type)) && Number.isFinite(r.shade) && r.eligibleLength > 0);

export function variableSummary(result, type) {
  const rows = validRows(result,type), values = rows.map(r => value(r,type)).sort((a,b) => a-b);
  if (!values.length) return null;
  const q1 = quantile(values,.25), q3 = quantile(values,.75), inside = rows.filter(r => value(r,type) >= q1-1e-8 && value(r,type) <= q3+1e-8);
  const weight = inside.reduce((s,r) => s+r.eligibleLength,0);
  return { q1, q3, n: rows.length, centralCount: inside.length, shade: weight ? inside.reduce((s,r) => s+r.shade*r.eligibleLength,0)/weight : null };
}
export function variableBins(rows,type) {
  const sorted = [...rows].sort((a,b) => value(a,type)-value(b,type));
  if (!sorted.length) return [];
  const groups = [], target = Math.min(4, Math.max(1, Math.floor(sorted.length/3)));
  for (const row of sorted) {
    const last = groups.at(-1);
    if (!last || (last.length >= Math.ceil(sorted.length/target) && value(row,type) > value(last.at(-1),type)+1e-8 && groups.length < target)) groups.push([row]);
    else last.push(row);
  }
  for (let i=groups.length-1;i>0;i--) if (groups[i].length<3) { groups[i-1].push(...groups[i]); groups.splice(i,1); }
  return groups;
}
const svgStart = title => `<svg viewBox="0 0 550 340" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>`;
function variableScatter(rows,streets,type) {
  const theme = variableThemes[type], max = Math.max(...rows.map(r => value(r,type)));
  const axisMax = type === 'coverage' ? Math.min(100,Math.max(20,Math.ceil((max+10)/10)*10)) : Math.max(.5,Math.ceil((max+.25)/.5)*.5);
  const x = v => 65+v/axisMax*440, y = v => 280-v/100*235;
  let svg = svgStart(`${theme.name} and pedestrian shade`);
  for (let n=0;n<=100;n+=20) svg += `<path class="orientation-grid" d="M65 ${y(n)}H505"/><text x="54" y="${y(n)+4}" text-anchor="end">${n}</text>`;
  for (let i=0;i<=4;i++) { const n=axisMax*i/4; svg += `<path class="orientation-grid" d="M${x(n)} 45V280"/><text x="${x(n)}" y="301" text-anchor="middle">${number(n,2)}</text>`; }
  svg += `<text transform="translate(17 164) rotate(-90)" text-anchor="middle">Pedestrian shade [%]</text><text x="285" y="329" text-anchor="middle">${theme.name} [${theme.unit}]</text>`;
  rows.forEach((r,i) => { const colour=theme.colours[r.streetIndex]||theme.colours[0]; svg += `<circle cx="${x(value(r,type))}" cy="${y(r.shade*100)}" r="4.1" fill="${colour}" stroke="white" stroke-width=".8" tabindex="0"><title>${esc(`${r.street} · segment ${r.segment}\n${theme.name}: ${formatted(value(r,type),type)}\nShade: ${number(r.shade*100)}%`)}</title></circle>`; });
  svg += '</svg>';
  return `<article><h3>01 / Shade and ${theme.name.toLowerCase()}</h3>${svg}<div class="orientation-legend">${streets.map((s,i)=>`<span><i style="background:${theme.colours[i]}"></i>${esc(s.name)}</span>`).join('')}</div></article>`;
}
function variableBoxes(rows,type) {
  const theme=variableThemes[type], bins=variableBins(rows,type);
  const ramp=[theme.colours[2],theme.colours[1],theme.colours[0],theme.colours[0]];
  const groups=bins.map((group,i)=>{
    const a=value(group[0],type),b=value(group.at(-1),type);
    return { label:`${formatted(a,type)}–${formatted(b,type)}`, sublabel:`n = ${group.length}`, colour:ramp[Math.min(i,3)],
      values:group.map(r=>r.shade*100), tips:group.map(row=>`${row.street} · segment ${row.segment}\n${theme.name}: ${formatted(value(row,type),type)}\nShade: ${number(row.shade*100)}%`) };
  });
  const svg=boxPlotSVG(groups,{ title:`Pedestrian shade by ${theme.name} range`, yTitle:'Pedestrian shade [%]', xTitle:`${theme.name} range [${theme.unit}]`, floor:0, ceil:100, format:v=>number(v) });
  return `<article><h3>02 / Shade by ${theme.name.toLowerCase()} range</h3>${svg}</article>`;
}
export function variableResults(result,type) {
  const theme=variableThemes[type], rows=validRows(result,type), summary=variableSummary(result,type);
  const sentence=summary ? `${theme.name} range (25th–75th percentile): ${formatted(summary.q1,type)}–${formatted(summary.q3,type)} · Average pedestrian shade within this range: ${number(summary.shade*100)}%` : `No valid ${theme.name.toLowerCase()} and shade observations for this study period.`;
  return `<div class="orientation-results-header"><div><h2>${theme.name} & pedestrian shade</h2><p>${esc(result.date)} · ${number(result.start)}–${number(result.end)} local solar time · ${rows.length}/${result.rows.length} valid segments</p></div><button data-action="excel">Export Excel</button></div>
    ${rows.length?`<div class="orientation-charts">${variableScatter(rows,result.streets,type)}${variableBoxes(rows,type)}</div>`:'<p class="orientation-empty">No matched geometry and shade observations to plot.</p>'}
    <article class="orientation-table-card"><h3>03 / Segment data</h3><p class="orientation-result"><strong>${esc(sentence)}</strong></p><p>${type==='hw'?'H/W = representative height on both sides ÷ clear façade gap. Missing opposite façades or heights are excluded.':'Building coverage = union of mapped building footprints ÷ area in a 50 m corridor on each side of the segment, clipped to the selected site.'}</p>
    <details class="orientation-table-details"><summary>View ${result.rows.length} segment values</summary><div class="orientation-table-scroll"><table><thead><tr><th>Street / segment</th><th>Length [m]</th>${type==='hw'?'<th>Height [m]</th><th>Façade gap [m]</th><th>H/W [ratio]</th><th>Height provenance</th><th>Building IDs</th>':'<th>Corridor [m²]</th><th>Footprints [m²]</th><th>Coverage [%]</th>'}<th>Shade [%]</th><th>Street source IDs</th></tr></thead><tbody>${result.rows.map(r=>`<tr><th scope="row"><i class="orientation-dot" style="background:${theme.colours[r.streetIndex]}"></i>${esc(r.street)} / ${r.segment}</th><td>${number(r.length)}</td>${type==='hw'?`<td>${number(r.canyonHeight)}</td><td>${number(r.canyonWidth)}</td><td>${number(r.hw,2)}</td><td>${esc(r.heightProvenance||'unavailable')}</td><td>${esc((r.canyonBuildingIds||[]).join(', '))}</td>`:`<td>${number(r.coverageArea)}</td><td>${number(r.footprintArea)}</td><td>${number(Number.isFinite(r.coverage)?r.coverage*100:null)}</td>`}<td>${number(Number.isFinite(r.shade)?r.shade*100:null)}</td><td>${esc(r.sourceIds.join(', '))}</td></tr>`).join('')}</tbody></table></div></details></article>`;
}
