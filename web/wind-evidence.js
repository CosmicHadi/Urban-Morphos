// Meteorological direction is where wind comes from; a street axis is undirected.
// This is regional forcing and alignment evidence, not local pedestrian speed.
export function axisWindAngle(streetAxis, fromDirection) {
  if (!Number.isFinite(streetAxis) || !Number.isFinite(fromDirection)) return null;
  const axis=((streetAxis%180)+180)%180, direction=((fromDirection%180)+180)%180;
  const difference=Math.abs(axis-direction);
  return Math.min(difference,180-difference);
}

export function weatherAlignment(climate,date,streetAxis,{ start=8,end=16 }={}) {
  // EPW/TMY weather hours are not keyed to the specific selected year. The
  // returned value is a reference-period seasonal profile, not a 2026 forecast.
  const month=Number(String(date).slice(5,7)), day=Number(String(date).slice(8,10));
  const rows=(climate?.rows||[]).filter(row=>row.month===month&&row.day===day&&
    row.hour>=start&&row.hour<end&&Number.isFinite(row.speed)&&Number.isFinite(row.direction));
  if (!rows.length) return { status:'unavailable', source:climate?.source||null, n:0 };
  const mean=key=>rows.reduce((sum,row)=>sum+key(row),0)/rows.length;
  return { status:'regional-weather-alignment', source:climate.source||climate.kind||'weather source unspecified',
    n:rows.length, timeBasis:'weather record civil hour; not local solar time',
    referencePeriod:climate.period||climate.year||'typical meteorological year',
    stationOrGridSpeed:mean(row=>row.speed),
    angleToStreetAxis:mean(row=>axisWindAngle(streetAxis,row.direction)),
    crossAxisFraction:mean(row=>Math.sin(axisWindAngle(streetAxis,row.direction)*Math.PI/180)),
    localPedestrianSpeed:null, assessmentHeightMetres:null };
}
