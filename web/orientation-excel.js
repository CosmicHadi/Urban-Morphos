import { variableSummary } from './variable-results.js';
import { orientationRange } from './orientation-results.js';

const xml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;' })[c]);
const col = n => { let out=''; for(let v=n+1;v;v=Math.floor((v-1)/26)) out=String.fromCharCode(65+(v-1)%26)+out; return out; };
const cell = (value, ref) => Number.isFinite(value) ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
const sheet = rows => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row,i)=>`<row r="${i+1}">${row.map((v,j)=>cell(v,col(j)+(i+1))).join('')}</row>`).join('')}</sheetData></worksheet>`;

function rowsFor(result,type) {
  const label=type==='orientation'?'Orientation':type==='hw'?'H/W ratio':'Building coverage';
  const summary=type==='orientation'?result.summary:variableSummary(result,type);
  const range=summary ? type==='orientation'?orientationRange(summary):`${summary.q1.toFixed(2)}–${summary.q3.toFixed(2)}${type==='coverage'?'%':''}` : 'Unavailable';
  const rows=[['Urban Morphos · '+label+' and pedestrian shade'],['Study date',result.date],['Solar window [LAST]',result.window.join('–')],['Interval [minutes]',result.interval],['Valid segments',summary?.n||0],['Result range',range],['Average shade in range [%]',summary?.shade==null?'Unavailable':summary.shade*100],[]];
  if(type==='orientation') {
    rows.push(['Street','Segment','Bearing [° clockwise from north]','Direction','Segment length [m]','Eligible length [m]','Shade [%]','Sidewalk A shade [%]','Sidewalk B shade [%]','Sidewalk A exposure gap [m]','Sidewalk B exposure gap [m]','Sidewalk geometry source','Repeated building pair','Street source IDs']);
    rows.push(...result.rows.map(r=>[r.street,r.segment,r.angle,r.direction,r.length,r.eligibleLength,r.shade==null?'':r.shade*100,
      r.sidewalks?.A?.shadePercent??'',r.sidewalks?.B?.shadePercent??'',r.sidewalks?.A?.maximumExposureGapMetres??'',r.sidewalks?.B?.maximumExposureGapMetres??'',
      r.sidewalks?.A?.geometrySource||'',r.repeatedBuildingPair?'yes':'no',r.sourceIds.join(';')]));
  } else if(type==='hw') {
    rows.push(['Street','Segment','Representative height [m]','Facade gap [m]','H/W [ratio]','Measured canyon length [m]','Height provenance','Building IDs','Shade [%]','Street source IDs','Left height [m]','Right height [m]','Repeated building pair']);
    rows.push(...result.rows.map(r=>[r.street,r.segment,r.canyonHeight,r.canyonWidth,r.hw,r.canyonLength,r.heightProvenance,(r.canyonBuildingIds||[]).join(';'),r.shade==null?'':r.shade*100,r.sourceIds.join(';'),r.leftHeight,r.rightHeight,r.repeatedBuildingPair?'yes':'no']));
  } else {
    rows.push(['Street','Segment','Corridor half-width [m]','Corridor area [m²]','Building footprint area [m²]','Building coverage [%]','Shade [%]','Street source IDs']);
    rows.push(...result.rows.map(r=>[r.street,r.segment,50,r.coverageArea,r.footprintArea,r.coverage==null?'':r.coverage*100,r.shade==null?'':r.shade*100,r.sourceIds.join(';')]));
  }
  return rows;
}
const legendColours={orientation:['#1d5a91','#4a9ad3','#a8d4f2'],hw:['#a84a1f','#e0844f','#f6c6a3'],coverage:['#1f6e56','#4fae8f','#b5e2d2']};
async function imageFromSVG(source, legend=[], type='orientation') {
  const clone=source.cloneNode(true);
  clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
  clone.querySelectorAll('text').forEach(node=>{node.setAttribute('fill','#425466');node.setAttribute('font-family','Arial');node.setAttribute('font-size','11');});
  clone.querySelectorAll('.orientation-grid').forEach(node=>{node.setAttribute('stroke','#dfe4ea');node.setAttribute('stroke-width','.7');});
  clone.querySelectorAll('.orientation-median').forEach(node=>{node.setAttribute('stroke','#26313d');node.setAttribute('stroke-width','2.6');});
  clone.querySelectorAll('.orientation-mean').forEach(node=>{node.setAttribute('stroke','#26313d');node.setAttribute('stroke-width','1.5');node.setAttribute('stroke-dasharray','4 3');});
  clone.querySelectorAll('.orientation-box').forEach(node=>node.setAttribute('fill-opacity','.16'));
  const blob=new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}),url=URL.createObjectURL(blob);
  try { const img=new Image(); img.src=url; await img.decode(); const canvas=document.createElement('canvas');canvas.width=1100;canvas.height=740;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1100,740);ctx.drawImage(img,0,0,1100,680);ctx.font='22px Arial';ctx.fillStyle='#26313d';let x=50; for(const [i,street] of legend.entries()){ctx.fillStyle=legendColours[type][i];ctx.beginPath();ctx.arc(x+8,708,7,0,Math.PI*2);ctx.fill();ctx.fillStyle='#26313d';const name=street.name||`Street ${i+1}`;ctx.fillText(name,x+24,716);x+=Math.min(330,ctx.measureText(name).width+65);}return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Chart image export failed.')),'image/png')); }
  finally { URL.revokeObjectURL(url); }
}
function drawing(count) {
  const anchors=Array.from({length:count},(_,i)=>`<xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${i*38}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>12</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${i*38+36}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i+1}" name="Graph ${i+1}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i+1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`;
}
let jszipPromise;
async function jszip() {
  if(window.JSZip) return window.JSZip;
  jszipPromise ||= new Promise((resolve,reject)=>{ const script=document.createElement('script');script.src='vendor/jszip.min.js';script.onload=()=>resolve(window.JSZip);script.onerror=()=>reject(Error('Excel export library could not load.'));document.head.append(script); });
  return jszipPromise;
}
export async function orientationWorkbook(result,type,svgs) {
  const JSZip=await jszip(), zip=new JSZip(), charts=await Promise.all([...svgs].map((svg,i)=>imageFromSVG(svg,i===0?result.streets:[],type)));
  zip.file('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
  zip.file('_rels/.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Segment data" sheetId="1" r:id="rId1"/><sheet name="Graphs" sheetId="2" r:id="rId2"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`);
  zip.file('xl/worksheets/sheet1.xml',sheet(rowsFor(result,type)));
  zip.file('xl/worksheets/sheet2.xml',`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData/><drawing r:id="rId1"/></worksheet>`);
  zip.file('xl/worksheets/_rels/sheet2.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
  zip.file('xl/drawings/drawing1.xml',drawing(charts.length));
  zip.file('xl/drawings/_rels/drawing1.xml.rels',`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${charts.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart${i+1}.png"/>`).join('')}</Relationships>`);
  charts.forEach((blob,i)=>zip.file(`xl/media/chart${i+1}.png`,blob));
  return zip.generateAsync({type:'blob',compression:'DEFLATE'});
}
