const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f=(v,d=1)=>Number.isFinite(v)?v.toLocaleString('en',{maximumFractionDigits:d}):'—';
export const COMMON_HW_BANDS=[[0,.25],[.25,.5],[.5,1],[1,2],[2,Infinity]];
export const axisGroup=angle=>{
  if(!Number.isFinite(angle)) return null;
  const axis=((angle%180)+180)%180;
  return ['N–S','NE–SW','E–W','NW–SE'][Math.floor(((axis+22.5)%180)/45)];
};
const bandName=band=>Number.isFinite(band[1])?`${band[0]}–${band[1]}`:`≥${band[0]}`;

export function conditionObservations(records,{date='2026-03-20',hour=12}={}) {
  const output=[];
  for(const record of records) {
    const season=record.conditionSeasons?.find(item=>item.period.date===date);
    if(!season) continue;
    const byKey=new Map((record.orientationSample?.rows||[]).map(row=>[`${row.streetIndex}/${row.segment}`,row]));
    for(const item of season.rows) {
      const base=byKey.get(`${item.streetIndex}/${item.segment}`);
      if(!base||!(base.eligibleLength>0)||!Number.isFinite(base.hw)||!Number.isFinite(base.angle)) continue;
      const band=COMMON_HW_BANDS.find(([low,high])=>base.hw>=low&&base.hw<high);
      if(!band) continue;
      for(const [index,side] of ['A','B'].entries()) {
        const values=item.reporting?.[index]?.[hour];
        if(!values||!Number.isFinite(values[0])) continue;
        output.push({record,base,side,band,axis:axisGroup(base.angle),date,hour,
          shade:values[0],exposureGap:values[1],windSpeed:item.wind?.[0],windAngle:item.wind?.[1],windN:item.wind?.[2]});
      }
    }
  }
  return output;
}

export function groupedConditions(records,selection) {
  const groups=new Map();
  for(const observation of conditionObservations(records,selection)) {
    const {record,band,axis,side}=observation;
    const key=[record.cityId,bandName(band),axis,side].join('|');
    if(!groups.has(key)) groups.set(key,{record,band,axis,side,items:[],pairKeys:new Set(),weight:0,shadeWeight:0,gap:0,windSpeedWeight:0,windAngleWeight:0,windWeight:0});
    const group=groups.get(key),row=observation.base,w=row.eligibleLength;
    group.items.push(observation); group.weight+=w; group.shadeWeight+=observation.shade*w;
    group.gap=Math.max(group.gap,observation.exposureGap||0);
    const pair=row.buildingPairKey||(row.canyonBuildingIds?.length>=2?[...row.canyonBuildingIds].sort().join('|'):null);
    if(pair&&pair!=='open-or-unsupported') group.pairKeys.add(pair);
    if(Number.isFinite(observation.windSpeed)&&Number.isFinite(observation.windAngle)) {
      group.windSpeedWeight+=observation.windSpeed*w;group.windAngleWeight+=observation.windAngle*w;group.windWeight+=w;
    }
  }
  return [...groups.values()].map(group=>({...group,n:group.items.length,pairs:group.pairKeys.size,
    meanShade:group.items.reduce((sum,item)=>sum+item.shade,0)/group.items.length,
    shadeSD:group.items.length>1?Math.sqrt(group.items.reduce((sum,item)=>sum+(item.shade-group.items.reduce((a,b)=>a+b.shade,0)/group.items.length)**2,0)/(group.items.length-1)):null,
    shade:group.weight?group.shadeWeight/group.weight:null,
    stationSpeed:group.windWeight?group.windSpeedWeight/group.windWeight:null,
    windAngle:group.windWeight?group.windAngleWeight/group.windWeight:null}));
}

export function conditionComparisonHTML(records,selection) {
  const dates=['2026-03-20','2026-06-21','2026-09-23','2026-12-21'];
  const groups=groupedConditions(records,selection);
  return `<section class="comparison-variable-card" aria-label="Street configuration results"><h3>Street configurations · sidewalk and hour</h3>
    <details class="method-note"><summary>How this is calculated</summary><p>Common H/W bands and undirected street axes. Shade is assessed on both sidewalks, using mapped footways where available and lines constructed 2 m outside the road edge elsewhere. Wind is weather-source speed and alignment only; local pedestrian airflow has not been simulated for these segments.</p></details>
    <div class="comparison-condition-controls"><label>Reference date<select data-condition-date>${dates.map(date=>`<option value="${date}" ${date===selection.date?'selected':''}>${date}</option>`).join('')}</select></label><label>Dubai time<select data-condition-hour>${[9,12,15].map(hour=>`<option value="${hour}" ${hour===selection.hour?'selected':''}>${hour}:00 GST</option>`).join('')}</select></label><button data-condition-csv>Download table CSV</button></div>
    ${groups.length?`<div class="comparison-variable-table-scroll"><table><thead><tr><th>Selected window</th><th>H/W [ratio]</th><th>Axis</th><th>Sidewalk</th><th>Segments [n]</th><th>Building pairs [n]</th><th>Mean shade [%]</th><th>SD [pp]</th><th>Route-weighted shade [%]</th><th>Longest exposure gap [m]</th><th>Regional wind [m/s · ° to axis]</th></tr></thead><tbody>${groups.map(group=>`<tr><th>${e(group.record.selectedSiteLabel||group.record.label||group.record.cityId)}</th><td>${e(bandName(group.band))}</td><td>${e(group.axis)}</td><td>${group.side}</td><td>${group.n}</td><td>${group.pairs||'Unrecorded'}${group.pairs&&group.n>group.pairs?' · repeated measurements':''}</td><td>${f(group.meanShade)}</td><td>${f(group.shadeSD)}</td><td>${f(group.shade)}</td><td>${f(group.gap)}</td><td>${group.stationSpeed==null?'Unavailable':`${f(group.stationSpeed)} · ${f(group.windAngle)}°`}</td></tr>`).join('')}</tbody></table></div>
    <details><summary>Inspect ${groups.reduce((sum,g)=>sum+g.n,0)} segment and sidewalk observations</summary><div class="comparison-variable-table-scroll"><table><thead><tr><th>Site</th><th>Street / segment</th><th>Side</th><th>Building IDs</th><th>Heights [m]</th><th>Gap [m]</th><th>H/W</th><th>Axis [°]</th><th>Coverage [%]</th><th>Shade [%]</th><th>Exposure gap [m]</th></tr></thead><tbody>${groups.flatMap(group=>group.items.map(({record,base,side,shade,exposureGap})=>`<tr><td>${e(record.selectedSiteLabel||record.label||record.cityId)}</td><th>${e(base.street||record.orientationSample?.streets?.[base.streetIndex]?.name||'Street')} / ${e(base.segment)}</th><td>${side}</td><td>${e((base.canyonBuildingIds||[]).join(', ')||'Unavailable')}</td><td>${f(base.leftHeight)} / ${f(base.rightHeight)}</td><td>${f(base.clearGap)}</td><td>${f(base.hw,2)}</td><td>${f(base.angle)}</td><td>${f(Number.isFinite(base.coverage)?base.coverage*100:null)}</td><td>${f(shade)}</td><td>${f(exposureGap)}</td></tr>`)).join('')}</tbody></table></div></details>`:'<p>No matching seasonal sidewalk observations are available for this date. Rebuild the saved site data to enable this comparison.</p>'}
    <details class="method-note"><summary>About the data</summary><p>Exact shade snapshots use Dubai clock time. Regional wind is context, not calculated pedestrian airflow. Missing pairs and heights remain unavailable.</p></details></section>`;
}
export function conditionComparisonCSV(records,selection) {
  const quote=value=>{const raw=String(value??'');return '"'+(/^[=+@\-\t\r]/.test(raw)&&!Number.isFinite(Number(raw))?'\''+raw:raw).replaceAll('"','""')+'"';};
  const header=['Selected site','Date','Dubai time [GST]','H/W band','Axis','Assessment side','Segments [n]','Distinct building pairs [n]','Mean shade [%]','Shade SD [percentage points]','Length-weighted shade [%]','Longest exposure gap [m]','Regional wind [m/s]','Wind angle to axis [°]'];
  return '\uFEFF'+[header,...groupedConditions(records,selection).map(g=>[g.record.selectedSiteLabel||g.record.label||g.record.cityId,selection.date,`${selection.hour}:00`,bandName(g.band),g.axis,g.side,g.n,g.pairs,g.meanShade,g.shadeSD,g.shade,g.gap,g.stationSpeed,g.windAngle])].map(row=>row.map(quote).join(',')).join('\r\n');
}
