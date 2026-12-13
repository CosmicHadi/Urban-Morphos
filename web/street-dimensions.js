import { parseMetres } from './geometry.js';
export function streetDimensions(section) {
  const p = section.streetTags || {},
    positive = (v) => {
      const x = parseMetres(v);
      return x > 0 ? x : null;
    },
    road = positive(
      p['width:carriageway'] ?? p.carriageway_width ?? p.width ?? section.taggedWidth,
    ),
    left = positive(p['sidewalk:left:width'] ?? p['sidewalk:both:width']),
    right = positive(p['sidewalk:right:width'] ?? p['sidewalk:both:width']),
    pedStreet = ['footway', 'path', 'pedestrian', 'steps'].includes(p.highway),
    ped = pedStreet
      ? positive(p.width)
      : p.sidewalk === 'left'
        ? left
        : p.sidewalk === 'right'
          ? right
          : left !== null && right !== null
            ? left + right
            : null,
    centre = section.centerDistance || section.profile.length / 2,
    intervals = [];
  if (pedStreet && ped)
    intervals.push({
      lo: Math.max(0, centre - ped / 2),
      hi: Math.min(section.profile.length, centre + ped / 2),
    });
  else if (road) {
    if (left) intervals.push({ lo: centre + road / 2, hi: centre + road / 2 + left });
    if (right) intervals.push({ lo: centre - road / 2 - right, hi: centre - road / 2 });
  }
  const safeIntervals = intervals
    .map((p) => ({ lo: Math.max(0, p.lo), hi: Math.min(section.profile.length, p.hi) }))
    .filter((p) => p.hi > p.lo);
  return {
    facadeWidth:
      section.width > 0 && (/façade/.test(section.widthMethod || '') || section.hw > 0)
        ? section.width
        : null,
    roadWidth: pedStreet ? null : road,
    pedestrianWidth: ped,
    pedestrianIntervals: safeIntervals,
    pedestrianWidthMethod: ped
      ? 'Source-reported clear-width tag; not an independent survey'
      : 'Unknown; centre-line presence does not establish clear width',
    roadWidthMethod: road
      ? 'Source width tag; carriageway interpretation must be source-confirmed'
      : 'Not supplied',
  };
}
