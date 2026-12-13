import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleStreetByConfiguration } from '../web/orientation-geometry.js';
import { axisWindAngle, weatherAlignment } from '../web/wind-evidence.js';
import { conditionObservations, groupedConditions } from '../web/condition-comparison.js';

test('configuration segments change on a facing pair and flag repeated pairs',()=>{
  const street={id:'street',name:'Street',length:80,pieces:[{a:[0,0],b:[80,0],length:80,sourceId:'way/1'}]};
  const polygon=(id,x0,x1,y0,y1)=>({id,shadeKind:'building',baseHeight:0,height:12,method:'tagged',bounds:[x0,y0,x1,y1],rings:[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]]});
  const buildings=[polygon('L1',0,25,10,20),polygon('R1',0,25,-20,-10),polygon('L2',25,60,10,20),polygon('R2',25,60,-20,-10),polygon('L1',60,80,10,20),polygon('R1',60,80,-20,-10)];
  const rows=sampleStreetByConfiguration(street,0,buildings);
  assert.ok(rows.length>=3);
  assert.ok(rows.some(row=>row.repeatedBuildingPair));
  assert.ok(rows.every(row=>row.start&&row.end&&row.probeMetres===5));
});
test('regional wind alignment is axial and does not invent pedestrian speed',()=>{
  assert.equal(axisWindAngle(0,180),0);
  assert.equal(axisWindAngle(90,0),90);
  const result=weatherAlignment({source:'EPW',rows:[{month:6,day:21,hour:12,speed:4,direction:180}]},'2026-06-21',0);
  assert.equal(result.stationOrGridSpeed,4);
  assert.equal(result.angleToStreetAxis,0);
  assert.equal(result.localPedestrianSpeed,null);
});
test('condition comparison keeps side, date, hour and repeated pair counts separate',()=>{
  const base={streetIndex:0,segment:1,street:'A',hw:.6,angle:178,eligibleLength:20,canyonBuildingIds:['L','R']};
  const record={cityId:'dubai-marina',orientationSample:{rows:[base,{...base,segment:2,angle:2}]},conditionSeasons:[{
    period:{date:'2026-06-21',window:[8,16],interval:60},rows:[1,2].map(segment=>({streetIndex:0,segment,
      reporting:[{9:[80,3],12:[50,9]},{9:[20,15],12:[40,10]}],wind:[3,10,8]}))}]};
  const selection={date:'2026-06-21',hour:9};
  assert.equal(conditionObservations([record],selection).length,4);
  const groups=groupedConditions([record],selection);
  assert.equal(groups.length,2);
  assert.ok(groups.every(group=>group.n===2&&group.pairs===1));
  assert.equal(groups.find(group=>group.side==='A').shade,80);
  assert.equal(groups.find(group=>group.side==='B').shade,20);
});
