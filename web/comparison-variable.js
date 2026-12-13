import { boxStats } from './box-plot.js';
import { conditionComparisonHTML } from './condition-comparison.js';
import { rowsFromRecords, validRows, orientationFigure, hwFigure, conditionTable, byAxis, SITE_COLOURS, axisHeatmap, hwSeasonBox, jointFigure } from './condition-figures.js';
import { AXES } from './condition-statistics.js';
// Date-hour figures used in the thesis: one panel per date and hour, both sidewalks averaged.
export function conditionFiguresHTML(records, variable) {
  if (variable === 'coverage') return '';
  const rows = validRows(rowsFromRecords(records.filter(r => r.conditionSeasons?.length)));
  if (!rows.length) return '';
  const sites = [...new Set(rows.map(r => r.site))], legend = records.filter(r => sites.includes(r.cityId)).map(r => ({ label: r.city || r.label || r.cityId, colour: SITE_COLOURS[r.cityId] || '#8795a3' }));
  const figures = variable === 'orientation'
    ? axisHeatmap(rows) + orientationFigure(rows, { legend, colour: r => SITE_COLOURS[r.site] || '#8795a3' })
    : hwSeasonBox(rows, sites.length === 1 ? { colour: SITE_COLOURS[sites[0]] } : {}) + jointFigure(rows, [{ date: '2026-06-21', hour: 9 }, { date: '2026-06-21', hour: 12 }, { date: '2026-06-21', hour: 15 }, { date: '2026-12-21', hour: 12 }]) + conditionTable(rows);
  return `<div class="comparison-variable-card comparison-condition-figures"><h3>${variable === 'orientation' ? 'Orientation' : 'H/W'} by date and hour</h3><p>Both sidewalks averaged · mean ± standard deviation · groups under five segments shown as dots only.</p>${figures}</div>`;
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
const fmt = (value, digits = 1) => Number.isFinite(value) ? value.toLocaleString('en', { maximumFractionDigits: digits }) : '—';
export const comparisonColours = { 'dubai-marina':'#539dd2', 'downtown-dubai':'#75bb82', 'business-bay':'#e6a74f', 'al-barsha':'#b18bd1', 'al-fahidi':'#55b9b4', 'al-jaddaf':'#ed674f', dubai:'#539dd2', doha:'#75bb82', riyadh:'#e6a74f', muscat:'#b18bd1', manama:'#55b9b4' };
export const comparisonVariables = {
  orientation:{ name:'Orientation', field:'angle', unit:'° clockwise from north', short:'°', factor:1, digits:1, max:180 },
  hw:{ name:'H/W ratio', field:'hw', unit:'ratio', short:'', factor:1, digits:2 },
  coverage:{ name:'Building coverage', field:'coverage', unit:'%', short:'%', factor:100, digits:1, max:100 },
};
const value = (row,def) => Number.isFinite(row[def.field]) ? row[def.field]*def.factor : null;
export function comparisonVariableCases(records,variable) {
  const def=comparisonVariables[variable];
  return records.map(record=>{
    const sample=record.orientationSample;
    const rows=(sample?.rows||[]).filter(row=>Number.isFinite(value(row,def)) && Number.isFinite(row.shade) && row.eligibleLength>0);
    const stats=boxStats(rows.map(row=>value(row,def)));
    const central=stats ? rows.filter(row=>value(row,def)>=stats.q1-1e-8 && value(row,def)<=stats.q3+1e-8) : [];
    const length=central.reduce((sum,row)=>sum+row.eligibleLength,0);
    const shade=length ? central.reduce((sum,row)=>sum+row.shade*row.eligibleLength,0)/length*100 : null;
    return { record, sample, rows, stats, shade, streets:new Set(rows.map(row=>row.streetIndex)).size };
  });
}
// Ordinary least squares y = a + b·x; null when x has no spread (e.g. every segment 0% shade).
export function trend(points) {
  const p=points.filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)); if(p.length<3) return null;
  const mx=p.reduce((s,q)=>s+q[0],0)/p.length,my=p.reduce((s,q)=>s+q[1],0)/p.length;
  const sxx=p.reduce((s,q)=>s+(q[0]-mx)**2,0),sxy=p.reduce((s,q)=>s+(q[0]-mx)*(q[1]-my),0),syy=p.reduce((s,q)=>s+(q[1]-my)**2,0);
  if(sxx<1e-9) return null; const slope=sxy/sxx;
  return { slope, intercept:my-slope*mx, r2:syy>0?sxy*sxy/(sxx*syy):0, at:v=>my+slope*(v-mx) };
}
// Descriptive pooled distribution only. A mixed-site percentile is not a
// configuration recommendation, because sidewalk, season and local context differ.
const quantile=(sorted,p)=>{const i=(sorted.length-1)*p,lo=Math.floor(i);return sorted[lo]+(sorted[Math.min(lo+1,sorted.length-1)]-sorted[lo])*(i-lo);};
export function combinedSummary(cases,def) {
  const rows=cases.flatMap(item=>item.rows), values=rows.map(row=>value(row,def)), stats=boxStats(values);
  if(!stats) return null;
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  stats.low=quantile(sorted,0.4); stats.high=quantile(sorted,0.6);
  const inside=rows.filter(row=>{const v=value(row,def);return v>=stats.low-1e-8&&v<=stats.high+1e-8;});
  const length=inside.reduce((s,row)=>s+row.eligibleLength,0);
  return { stats, sites:cases.filter(item=>item.rows.length).length, n:rows.length, inside:inside.length,
    shade:length?inside.reduce((s,row)=>s+row.shade*row.eligibleLength,0)/length*100:null };
}
// Street shades within a city colour: darker, base, lighter.
const tone=(hex,k)=>{const n=parseInt(hex.slice(1),16),c=[n>>16,n>>8&255,n&255],m=k===0?c.map(v=>v*.62):k===2?c.map(v=>v+(255-v)*.5):c;return '#'+m.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');};
const niceMax = (value,step) => Math.max(step,Math.ceil(value/step)*step);
function scatter(cases,def,variable) {
  const rows=cases.flatMap(item=>item.rows.map(row=>({row,city:item.record.cityId})));
  if(!rows.length) return '';
  const variableOnY=variable==='orientation';
  const maxShade=niceMax(Math.min(100,Math.max(...rows.map(item=>item.row.shade*100))+10),10);
  const maxVariable=def.max ?? niceMax(Math.max(...rows.map(item=>value(item.row,def)))*1.1,.5);
  const xMax=variableOnY?maxShade:maxVariable, yMax=variableOnY?maxVariable:100;
  const x=v=>75+v/xMax*850,y=v=>315-v/yMax*265;
  let svg=`<svg viewBox="0 0 1000 380" role="img" aria-label="${esc(def.name)} and pedestrian shade across selected sites"><title>${esc(def.name)} and pedestrian shade</title>`;
  for(let i=0;i<=4;i++) { const xv=xMax*i/4,yv=yMax*i/4; svg+=`<path class="comparison-variable-grid" d="M${x(xv)} 50V315M75 ${y(yv)}H925"/><text x="${x(xv)}" y="338" text-anchor="middle">${fmt(xv,1)}</text><text x="65" y="${y(yv)+4}" text-anchor="end">${fmt(yv,1)}</text>`; }
  svg+=`<text x="500" y="370" text-anchor="middle">${variableOnY?'Pedestrian shade [%]':`${def.name} [${def.unit}]`}</text><text transform="translate(17 183) rotate(-90)" text-anchor="middle">${variableOnY?`Street-axis bearing [${def.unit}]`:'Pedestrian shade [%]'}</text>`;
  // Every segment at its exact position; small translucent dots so dense clusters read as darker areas.
  rows.forEach(({row,city})=>{ const vx=value(row,def), sx=variableOnY?row.shade*100:vx, sy=variableOnY?vx:row.shade*100;
    svg+=`<circle cx="${x(sx)}" cy="${y(sy)}" r="3.2" fill="${comparisonColours[city]||'#8795a3'}" fill-opacity=".4"><title>${esc(`${city} · street ${row.streetIndex+1}, segment ${row.segment}\n${def.name}: ${fmt(vx,def.digits)}${def.short}\nShade: ${fmt(row.shade*100)}%`)}</title></circle>`;
  });
  // One least-squares trend line per city over its own shade range, drawn on top of the dots in a
  // darker shade of the city colour with a white halo so it stays visible.
  for(const item of cases){ const pts=item.rows.map(row=>{const v=value(row,def);return variableOnY?[row.shade*100,v]:[v,row.shade*100];});
    const fit=trend(pts); if(!fit) continue; const xs=pts.map(p=>p[0]),a=Math.min(...xs),b=Math.max(...xs);
    const clampY=v=>Math.max(0,Math.min(yMax,v)), d=`M${x(a)} ${y(clampY(fit.at(a)))}L${x(b)} ${y(clampY(fit.at(b)))}`;
    svg+=`<path d="${d}" stroke="var(--ui-panel,#fff)" stroke-width="6" stroke-linecap="round" fill="none"/><path d="${d}" stroke="${tone(comparisonColours[item.record.cityId]||'#8795a3',0)}" stroke-width="3.2" stroke-dasharray="9 5" stroke-linecap="round" fill="none"><title>${esc(`${item.record.city||item.record.cityId} trend: slope ${fmt(fit.slope,2)} per %, r² ${fmt(fit.r2,2)}`)}</title></path>`; }
  return svg+'</svg>';
}
// Grouped like the reference figure: sites on the x-axis, one box per selected street in shades of
// that city's colour, a shared y-axis, the mean printed above each box's highest point and outliers
// (beyond 1.5 × IQR) as dots. Street names are listed in a legend under the chart.
function boxes(cases,def,variable) {
  const valid=cases.filter(item=>item.stats);
  if(!valid.length) return '';
  const ink='var(--ui-text, #24313d)';
  const sites=valid.map(item=>{
    const n=Math.max(0,...item.rows.map(r=>r.streetIndex??0))+1, colour=comparisonColours[item.record.cityId]||'#8795a3';
    const groups=Array.from({length:n},(_,k)=>{const rows=item.rows.filter(r=>(r.streetIndex??0)===k);let vals=rows.map(r=>value(r,def)).filter(Number.isFinite);
      // A north–south street straddles 0°/180°; plot it continuously when that is clearly tighter.
      if(variable==='orientation'&&vals.length){const w=vals.map(v=>v<90?v+180:v),sp=v=>Math.max(...v)-Math.min(...v);if(sp(w)<sp(vals)-30)vals=w;}
      return {k,vals,s:boxStats(vals),colour:tone(colour,k%3),name:item.sample?.streets?.[k]?.name||`Street ${k+1}`};}).filter(g=>g.s);
    return {item,groups};
  });
  const all=sites.flatMap(x=>x.groups.flatMap(g=>g.vals));
  const axisMax=def.max??niceMax(Math.max(...all)*1.1,.5), ymin=0, ymax=Math.max(axisMax,Math.max(...all))+axisMax*.1; // headroom keeps mean labels inside the frame
  const L=105,R=975,T=60,B=322,y=v=>B-(v-ymin)/(ymax-ymin)*(B-T),slot=(R-L)/sites.length;
  let svg=`<svg viewBox="0 0 1000 385" role="img" aria-label="${esc(def.name)} by street and selected site"><title>${esc(def.name)} by street and selected site</title>`;
  svg+=`<rect x="${L}" y="${T}" width="${R-L}" height="${B-T}" fill="none" stroke="${ink}" stroke-opacity=".5"/>`;
  // Ticks continue above 180° for north–south streets plotted across north; those read modulo 180.
  const wrapped=variable==='orientation'&&Math.max(...all)>180;
  for(let v=0;v<=ymax+1e-9;v+=axisMax/4){const label=variable==='orientation'&&v>180?fmt(v-180,1):wrapped&&v===180?'180/0':fmt(v,1);
    svg+=`<path class="comparison-variable-grid" d="M${L} ${y(v)}H${R}"/><text x="${L-10}" y="${y(v)+4}" text-anchor="end">${label}</text>`;}
  svg+=`<text transform="translate(19 ${(T+B)/2}) rotate(-90)" text-anchor="middle">${def.name} [${def.unit}]</text>`;
  sites.forEach(({item,groups},i)=>{
    const c0=L+slot*(i+.5),bw=Math.min(36,slot/(groups.length+1)*.85);
    groups.forEach((g,j)=>{const s=g.s,cx=c0+(j-(groups.length-1)/2)*bw*1.3;
      svg+=`<path fill="none" stroke="${ink}" stroke-width="1.2" d="M${cx} ${y(s.low)}V${y(s.q1)}M${cx} ${y(s.q3)}V${y(s.high)}"/>`;
      svg+=`<rect x="${cx-bw/2}" y="${y(s.q3)}" width="${bw}" height="${Math.max(1.5,y(s.q1)-y(s.q3))}" fill="${g.colour}" stroke="${ink}" stroke-width="1"><title>${esc(`${item.record.city} · ${g.name}\nQ1 ${fmt(s.q1,def.digits)} · median ${fmt(s.median,def.digits)} · Q3 ${fmt(s.q3,def.digits)}\nMean ${fmt(s.mean,def.digits)} · n ${s.n}`)}</title></rect>`;
      svg+=`<path fill="none" stroke="${ink}" stroke-width="2.6" d="M${cx-bw/2} ${y(s.median)}H${cx+bw/2}"/>`;
      g.vals.forEach(v=>{if(v<s.low-1e-8||v>s.high+1e-8)svg+=`<circle data-outlier="true" fill="${ink}" fill-opacity=".75" cx="${cx}" cy="${y(v)}" r="2.6"><title>${esc(`${g.name}: ${fmt(v>180&&variable==='orientation'?v-180:v,def.digits)}${def.short} · outlier`)}</title></circle>`;});
      // Above the highest point (outliers included), clear of the top dot; may sit above the frame.
      const mean=variable==='orientation'&&s.mean>180?s.mean-180:s.mean;
      svg+=`<text x="${cx}" y="${y(s.max)-9}" text-anchor="middle" font-size="12">${fmt(mean,def.digits)}</text>`;
    });
    svg+=`<text x="${c0}" y="346" text-anchor="middle">${esc(item.record.city||item.record.cityId)}</text><text x="${c0}" y="365" text-anchor="middle">n=${item.rows.length}</text>`;
  });
  svg+='</svg>';
  const legend=`<div class="comparison-variable-street-legend" style="display:grid;grid-template-columns:repeat(${sites.length},minmax(0,1fr));gap:10px 22px;margin-top:10px;font-size:12px;color:var(--ui-text,#26313d)">${sites.map(({item,groups})=>`<div><strong>${esc(item.record.city||item.record.cityId)}</strong>${groups.map(g=>`<div style="display:flex;align-items:center;gap:8px;margin-top:4px"><i style="flex:none;width:15px;height:13px;background:${g.colour};border:1px solid var(--ui-text,#24313d)"></i>${esc(g.name)}</div>`).join('')}</div>`).join('')}</div>`;
  return svg+legend;
}export function comparisonVariableCSV(cases,variable) {
  const def=comparisonVariables[variable],q=v=>'"'+String(v??'').replaceAll('"','""')+'"';
  return [['City','Selected site','Street','Segment',`${def.name} [${def.unit}]`,'Pedestrian shade [%]','Eligible walking length [m]','Study date','Start [LAST]','End [LAST]','Street source IDs'].join(','),...cases.flatMap(item=>item.rows.map(row=>[item.record.city,item.record.selectedSiteLabel||item.record.label,item.sample.streets[row.streetIndex]?.name,row.segment,value(row,def),row.shade*100,row.eligibleLength,item.sample.period.date,item.sample.period.window[0],item.sample.period.window[1],(row.sourceIds||[]).join(';')].map(q).join(',')))].join('\r\n');
}
export function comparisonVariableHTML(records,variable,selection={date:'2026-03-20',hour:12}) {
  const def=comparisonVariables[variable],cases=comparisonVariableCases(records,variable),valid=cases.filter(item=>item.rows.length),periods=new Set(valid.map(item=>JSON.stringify(item.sample.period)));
  const first=valid[0]?.sample.period;
  const table=cases.map(item=>`<tr><th><i style="background:${comparisonColours[item.record.cityId]||'#8795a3'}"></i>${esc(item.record.city||item.record.cityId)}<small>${esc(item.record.selectedSiteLabel||item.record.label)}</small></th><td>${item.stats?`${fmt(item.stats.q1,def.digits)}–${fmt(item.stats.q3,def.digits)}${def.short}`:'—'}</td><td>${item.shade==null?'—':fmt(item.shade)+'%'}</td><td>${item.rows.length} / ${item.sample?.rows.length||0}</td><td>${item.streets}</td><td>${variable==='hw'?`${item.rows.filter(row=>row.heightProvenance?.includes('estimate')).length} segments include estimated height`:variable==='coverage'?'Mapped street and footprint geometry':'Mapped street geometry'}</td></tr>`).join('');
  return `<section class="comparison-variable" aria-label="Primary variable comparison"><header><div><span class="research-kicker">COMPARATIVE ANALYSIS</span><h2>${records.length} selected ${records.length===1?'site':'sites'}</h2><p>Selected sites, not entire cities · one dot per sampled street segment</p></div></header><nav aria-label="Select primary variable">${Object.entries(comparisonVariables).map(([id,item])=>`<button data-comparison-variable="${id}" aria-current="${id===variable?'page':'false'}">${item.name}</button>`).join('')}</nav>
    <div class="comparison-variable-period">${first?`Reference dates: 20 Mar · 21 Jun · 23 Sep · 21 Dec · ${fmt(first.window[0])}–${fmt(first.window[1])} local solar time · ${first.interval} min interval · up to 3 streets/site · configuration segments where available`: 'Open Project 1 or add cases with completed Solar & Shade segments.'}</div>
    ${variable==='orientation'?'<details class="method-note"><summary>How this is calculated</summary><p>Street axes use 0–180° clockwise from north. The 0° and 180° ends describe the same north–south axis; read a range crossing that boundary with care.</p></details>':''}
    ${periods.size>1?'<p class="comparison-variable-warning">Study dates or time windows differ. These observations are shown but should not be treated as a matched-period comparison.</p>':''}
    ${valid.length?`<div class="comparison-variable-card"><h3>01 / ${def.name} and pedestrian shade</h3>${scatter(valid,def,variable)}<div class="comparison-variable-legend">${valid.map(item=>`<span><i style="background:${comparisonColours[item.record.cityId]||'#8795a3'}"></i>${esc(item.record.city||item.record.cityId)}</span>`).join('')}<span><i style="background:none;border-top:2px dashed var(--ui-text,#24313d);height:0;border-radius:0"></i>Dashed: linear trend per site (least squares); none where shade does not vary</span></div></div><div class="comparison-variable-card"><h3>02 / ${def.name} by street and selected site</h3><p>One shared scale · one box per selected street · box: 25th–75th percentile · bold line: median · number above: mean · whiskers: furthest values within 1.5 × IQR · dots: outliers</p>${boxes(valid,def,variable)}</div>`:'<p class="comparison-variable-empty">No saved segment-level Solar & Shade results are available for these sites. Run the individual-city analysis and save its case to compare it here.</p>'}
    ${conditionFiguresHTML(records,variable)}${conditionComparisonHTML(records,selection)}<div class="comparison-variable-card"><h3>03 / Site distributions</h3><p>These ranges describe sampled observations within each selected window. They are not recommended design inputs.</p><div class="comparison-variable-table-scroll"><table><thead><tr><th>Neighbourhood / selected site</th><th>${def.name} range [${def.short||def.unit}]</th><th>Shade in range [%]</th><th>Valid segments [n]</th><th>Streets [n]</th><th>Input provenance</th></tr></thead><tbody>${table}</tbody></table></div><details><summary>View segment data and method</summary><p>The range is the segment 25th–75th percentile. Shade inside the range is weighted by eligible walking length. Building coverage uses a site-clipped corridor 50 m on each side of the segment; H/W needs facing building geometry and usable heights. Missing values are excluded, never set to zero.</p><button data-comparison-variable-csv ${valid.length?'':'disabled'}>Download segment CSV</button></details></div></section>`;
}
