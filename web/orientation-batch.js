import { prepareShadeStudy, shadeDaylight, shadeTimes, shadowFootprint, shadeBoolean } from './shade-engine.js';
import { solarAt, solarAtDubaiTime } from './map-model.js';
import { lineExposure, connectedSourceGap } from './line-exposure.js';
import { sampleStreet, orientationSummary } from './orientation-model.js';
import { sampleStreetByConfiguration } from './orientation-geometry.js';
import { sidewalkContext, sidewalkOffset } from './sidewalk-line.js';

export function prepareOrientation(input) {
  // Route sampling belongs to this batch, not the legacy per-edge route/canyon analysis.
  const prepared = prepareShadeStudy({ ...input, data: { ...input.data,
    features: input.data.features.filter(f => f.properties?.kind !== 'road') } });
  prepared.sidewalkContext = sidewalkContext(input.data, input.study);
  return prepared;
}
export function orientationFrames(prepared, date, window, interval, progress = () => {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
    new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) throw Error('Choose a valid date.');
  if (!Array.isArray(window) || window.length !== 2 || !window.every(Number.isFinite) || window[0] < 0 || window[1] > 24 || window[1] <= window[0]) throw Error('The study end time must be after its start time.');
  if (![60, 120, 180].includes(interval)) throw Error('Choose a 1, 2 or 3 hour interval.');
  const timeBasis = prepared.settings.timeBasis;
  const daylight = shadeDaylight(date, prepared.study, timeBasis);
  const start = Math.max(daylight.start, window[0]), end = Math.min(daylight.end, window[1]);
  const times = end > start ? shadeTimes(start, end, interval) : [];
  const frames = times.map((t, i) => {
    const solar = timeBasis === 'Asia/Dubai' ? solarAtDubaiTime(date, t.hour, prepared.study) : solarAt(date, t.hour, prepared.study);
    const shadow = solar.altitude > 0 ? shadowFootprint(prepared.buildings, solar, prepared.ring) : [];
    const frame = { ...t, solar, shadow: shadow.length ? shadeBoolean('intersection', shadow, prepared.open) : [] };
    progress(i + 1, times.length);
    return frame;
  });
  return { frames, start, end: Math.max(start, end), timeBasis, hours: frames.reduce((s, f) => s + (f.solar.altitude > 0 ? f.weight : 0), 0) };
}
export function orientationReportingFrames(prepared, date, hours = [9, 12, 15]) {
  const timeBasis = prepared.settings.timeBasis;
  const solarFor = timeBasis === 'Asia/Dubai' ? solarAtDubaiTime : solarAt;
  const frames = hours.map(hour => {
    const solar = solarFor(date, hour, prepared.study);
    const shadow = solar.altitude > 0 ? shadowFootprint(prepared.buildings, solar, prepared.ring) : [];
    return { hour, weight: 1, solar,
      shadow: shadow.length ? shadeBoolean('intersection', shadow, prepared.open) : [] };
  });
  return { frames, start: Math.min(...hours), end: Math.max(...hours),
    timeBasis, hours: frames.filter(frame => frame.solar.altitude > 0).length };
}
export function evaluateOrientation(prepared, streets, selected, batch) {
  if (!selected.length || selected.length > 3 || new Set(selected).size !== selected.length) throw Error('Choose one to three different streets.');
  const chosen = selected.map(id => streets.find(s => s.id === id));
  if (chosen.some(s => !s)) throw Error('A selected street is no longer inside this site.');
  const rows = chosen.flatMap((street,index) => sampleStreetByConfiguration(street,index,prepared.buildings)).map(row => {
    let eligibleLength = 0, exposure = 0;
    const pieces = row.pieces.map(p => {
      const eligible = lineExposure(p, [], prepared.open);
      eligibleLength += eligible.eligibleLength;
      return { ...p, eligibleIntervals: eligible.eligible };
    });
    for (const frame of batch.frames) if (frame.solar.altitude > 0)
      for (const p of pieces) exposure += lineExposure(p, frame.shadow, prepared.open).shadedLength * frame.weight;
    const { pieces: omitted, ...compact } = row;
    const axisShade = eligibleLength > 0 && batch.hours > 0 ? exposure / (eligibleLength * batch.hours) : null;
    const sidewalks = assessSidewalks(row.pieces, batch, prepared);
    // Pedestrian shade is the mean of the two sidewalks; the road axis is kept for comparison only.
    const sides = [sidewalks.A, sidewalks.B].map(s => s.shadePercent).filter(Number.isFinite);
    return { ...compact, eligibleLength, axisShade,
      shade: prepared.sidewalkContext && sides.length ? sides.reduce((s, v) => s + v, 0) / sides.length / 100 : axisShade, sidewalks };
  });
  const heights = {};
  for (const b of prepared.buildings.filter(b => b.shadeKind === 'building')) heights[b.method || 'unknown'] = (heights[b.method || 'unknown'] || 0) + 1;
  return { rows, summary: orientationSummary(rows), hours: batch.hours, start: batch.start, end: batch.end, timeBasis: batch.timeBasis,
    segmentation: prepared.buildings?.length ? 'opposing-building-pair-and-bearing' : 'distance-fallback',
    heights, sourceSupport: prepared.sourceSupport, streets: chosen.map(({ pieces, ...s }) => s) };
}

// Side A is left and side B right of the digitised street direction. Each side uses a mapped
// footway where one runs along the street, otherwise a line constructed outside the road edge.
export function assessSidewalks(pieces, batch, prepared) {
  const side = sign => {
    const line = prepared.sidewalkContext ? sidewalkOffset(pieces, prepared.sidewalkContext, prepared.buildings, sign) : null;
    const result = assessSidewalk(pieces, batch, prepared.open, line?.offset ?? 3, sign);
    return line ? { ...result, geometrySource: line.source, line } : result;
  };
  return { A: side(1), B: side(-1) };
}
export function assessSidewalk(pieces,batch,open,offsetMetres,sign) {
  const routes = pieces.filter(p=>p.length>0).map((p,i)=>{
    const dx=(p.b[0]-p.a[0])/p.length,dy=(p.b[1]-p.a[1])/p.length;
    const shift=[-dy*offsetMetres*sign,dx*offsetMetres*sign];
    return { ...p,id:`side-${i}`,parentId:'sidewalk',a:[p.a[0]+shift[0],p.a[1]+shift[1]],b:[p.b[0]+shift[0],p.b[1]+shift[1]] };
  }).map(p=>({ ...p, eligibleIntervals:lineExposure(p,[],open).eligible }));
  const eligibleLength=routes.reduce((sum,p)=>sum+lineExposure(p,[],open).eligibleLength,0);
  const frames=[];
  let accumulated=0, maximumGap=0;
  const durations=Array.from({length:10},()=>0);
  for (const frame of batch.frames) {
    if (!(frame.solar.altitude>0)) continue;
    const exposure=routes.map(p=>lineExposure(p,frame.shadow,open));
    const shadedLength=exposure.reduce((sum,item)=>sum+item.shadedLength,0);
    const gap=connectedSourceGap(routes,exposure);
    maximumGap=Math.max(maximumGap,gap);
    accumulated+=shadedLength*frame.weight;
    // Duration probes follow walking distance, not the number of OSM edges.
    let travelled=0;
    for (let i=0;i<routes.length;i++) {
      const p=routes[i], spans=exposure[i].shaded;
      const eligible=exposure[i].eligible;
      const pieceLength=exposure[i].eligibleLength;
      for (let j=0;j<10;j++) {
        const at=(j+.5)/10*eligibleLength;
        if (at>=travelled && at<travelled+pieceLength) {
          let remaining=at-travelled, t=null;
          for (const interval of eligible) {
            const length=(interval.hi-interval.lo)*p.length;
            if (remaining<length) { t=interval.lo+remaining/p.length; break; }
            remaining-=length;
          }
          if (t!==null&&spans.some(s=>t>=s.lo&&t<=s.hi)) durations[j]+=frame.weight;
        }
      }
      travelled+=pieceLength;
    }
    frames.push({ hour:frame.hour, weight:frame.weight, shadePercent:eligibleLength?shadedLength/eligibleLength*100:null,
      exposureGapMetres:gap });
  }
  return { geometrySource:'constructed from mapped road axis; not surveyed sidewalk geometry', offsetMetres,
    side:sign>0?'left of digitized street direction':'right of digitized street direction',
    eligibleLength, frames, shadePercent:eligibleLength&&batch.hours?accumulated/(eligibleLength*batch.hours)*100:null,
    maximumExposureGapMetres:maximumGap, durationHoursAtProbes:durations };
}
