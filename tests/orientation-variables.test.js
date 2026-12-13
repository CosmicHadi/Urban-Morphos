import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentCanyon, segmentCoverage, enrichGeometry } from '../web/orientation-geometry.js';
import { shadeBoolean } from '../web/shade-engine.js';
import { variableSummary, variableBins, variableResults } from '../web/variable-results.js';
import { orientationWorkbook } from '../web/orientation-excel.js';

const ring=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
const left=ring(-30,-20,-10,20),right=ring(10,-20,30,20);
const buildings=[{id:'L',rings:[left],bounds:[-30,-20,-10,20],height:10,baseHeight:0,shadeKind:'building',method:'tagged'},
  {id:'R',rings:[right],bounds:[10,-20,30,20],height:20,baseHeight:0,shadeKind:'building',method:'estimate'}];
const prepared={buildings,ring:ring(-100,-100,100,100),footprints:shadeBoolean('union',[left],[right])};
const row={id:'a',street:'A',streetIndex:0,segment:1,length:60,eligibleLength:60,shade:.4,sourceIds:['road/1'],pieces:[{a:[0,-30],b:[0,30],length:60}]};

test('opposite building heights and clear facade gap produce a measured H/W ratio',()=>{
  const measure=segmentCanyon(row,buildings);
  assert.ok(Math.abs(measure.hw-.75)<1e-8);
  assert.ok(Math.abs(measure.canyonHeight-15)<1e-8);
  assert.ok(Math.abs(measure.canyonWidth-20)<1e-8);
  assert.match(measure.heightProvenance,/tagged/);
  assert.match(measure.heightProvenance,/estimate/);
  assert.equal(segmentCanyon(row,[buildings[0]]).hw,null);
});
test('coverage uses clipped fixed-width corridor and footprint union, not site-wide area',()=>{
  const v=segmentCoverage(row,prepared);
  assert.equal(v.coverageArea,6000);
  assert.equal(v.footprintArea,1600);
  assert.ok(Math.abs(v.coverage-1600/6000)<1e-8);
  const a=enrichGeometry([row],prepared);
  assert.equal(a[0].id,'a'); assert.ok(a[0].hw>0); assert.ok(a[0].coverage>0);
});
test('H/W and coverage results pair only measured values with shade and retain zero coverage',()=>{
  const rows=[{...row,...segmentCanyon(row,buildings),...segmentCoverage(row,prepared)},
    {...row,id:'b',street:'B',streetIndex:1,segment:2,hw:null,coverage:0,shade:.6,sourceIds:['road/2']}];
  const result={rows,streets:[{name:'A'},{name:'B'}],date:'2026-03-20',start:8,end:16,window:[8,16],interval:60};
  assert.equal(variableSummary(result,'hw').n,1);
  assert.equal(variableSummary(result,'coverage').n,2);
  assert.equal(variableBins(rows.filter(r=>Number.isFinite(r.coverage)),'coverage').flat().length,2);
  const hw=variableResults(result,'hw'),coverage=variableResults(result,'coverage');
  assert.match(hw,/H\/W \[ratio\]/); assert.match(coverage,/Building coverage \[%\]/);
  assert.match(hw,/Height provenance/); assert.match(coverage,/Corridor \[m²\]/);
  assert.match(hw,/Export Excel/); assert.match(coverage,/Export Excel/);
});
test('Excel export packages typed segment values into a real spreadsheet workbook',async()=>{
  await import('../web/vendor/jszip.min.js');
  const previous=globalThis.window; globalThis.window={JSZip:globalThis.JSZip};
  try {
    const result={rows:[{...row,hw:.75,canyonHeight:15,canyonWidth:20,canyonLength:60,heightProvenance:'tagged, estimate',canyonBuildingIds:['L','R']}],streets:[{name:'A'}],date:'2026-03-20',start:8,end:16,window:[8,16],interval:60};
    const blob=await orientationWorkbook(result,'hw',[]);
    const archive=await globalThis.JSZip.loadAsync(await blob.arrayBuffer());
    assert.ok(archive.file('xl/workbook.xml'));
    assert.ok(archive.file('xl/worksheets/sheet1.xml'));
    assert.ok(archive.file('xl/worksheets/sheet2.xml'));
    const data=await archive.file('xl/worksheets/sheet1.xml').async('string');
    assert.match(data,/Facade gap \[m\]/); assert.match(data,/<v>0.75<\/v>/);
  } finally { globalThis.window=previous; }
});
