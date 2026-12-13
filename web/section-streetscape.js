// Independently drawn streetscape symbols. Imagery is inspected, never embedded.
import { project } from './geometry.js';
const reviews = [
  {
    roadId: 'way/201595412',
    center: [55.33589135306803, 25.228489837250745],
    captureDate: null,
    observations: [
      'paved footpaths',
      'raised kerbs',
      'hatched centre strip',
      'streetlights',
      'bollards',
      'trees',
      'hedges',
      'balconies',
    ],
    trees: true,
    lamps: true,
    bollards: true,
    hedges: true,
    balconies: true,
  },
  {
    roadId: 'way/1432596032',
    center: [55.33364686894509, 25.22303021651009],
    captureDate: 'December 2025',
    observations: [
      'paved shop frontage',
      'raised kerb',
      'red-and-white bollards',
      'planters',
      'shopfront glazing',
    ],
    bollards: true,
    planters: true,
    shops: true,
  },
  {
    roadId: 'way/1188630105',
    center: [55.34108074668846, 25.22692885315021],
    captureDate: 'December 2025',
    observations: [
      'paved frontage',
      'boundary wall',
      'landscaped planting',
      'balconies',
      'entrance gate',
    ],
    trees: true,
    hedges: true,
    wall: true,
    balconies: true,
  },
];
export function streetReview(section) {
  return (
    reviews.find(
      (r) =>
        r.roadId === section.roadId &&
        section.center &&
        Math.hypot(...project(section.center, r.center)) < 40,
    ) || null
  );
}
export function streetViewURL(section) {
  const p = section.center;
  return p
    ? 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + p[1] + ',' + p[0]
    : null;
}
export function streetscapeSVG(section, xy, world, { dark = false } = {}) {
  const review = streetReview(section),
    tags = section.streetTags || {},
    buildings = section.profile?.buildings || [],
    middle = section.centerDistance ?? world.xMax / 2,
    left = Math.max(0, ...buildings.filter((b) => b.hi <= middle).map((b) => b.hi)),
    right = Math.min(world.xMax, ...buildings.filter((b) => b.lo >= middle).map((b) => b.lo)),
    span = right - left;
  if (span < 3) return '';
  const ink = dark ? '#c3cfdd' : '#52585e',
    paving = dark ? '#707d8d' : '#a5b6c9',
    road = dark ? '#514c4c' : '#81878e',
    point = (x, z) => xy(x, z).join(','),
    line = (a, b, c, d, stroke = ink, width = 1) =>
      '<path d="M' +
      point(a, b) +
      'L' +
      point(c, d) +
      '" fill="none" stroke="' +
      stroke +
      '" stroke-width="' +
      width +
      '"/>';
  // Surface subdivision is illustrative unless OSM supplies a carriageway width.
  const tagged = Number.parseFloat(tags.width),
    width = Number.isFinite(tagged) && tagged > 0 ? Math.min(span, tagged) : span * 0.72,
    lo = (left + right - width) / 2,
    hi = lo + width,
    y = xy(0, 0)[1];
  let out =
    '<g data-streetscape="true"><path d="M' +
    point(left, 0) +
    'L' +
    point(right, 0) +
    '" stroke="' +
    paving +
    '" stroke-width="9"/>' +
    line(lo, 0, hi, 0, road, 7);
  for (const x of [lo, hi]) out += line(x, 0, x, 0.18, ink, 2);
  for (let x = left + 0.8; x < right; x += 1.5) {
    if (x > lo && x < hi) continue;
    out += line(x, 0, x, -0.35, ink, 0.45);
  }
  if (!['footway', 'pedestrian', 'path', 'steps'].includes(section.typology))
    out += line((lo + hi) / 2 - 0.3, 0, (lo + hi) / 2 + 0.3, 0, '#aaccf3', 2);
  const symbol = (x, type) => {
    const p = xy(x, 0),
      s = Math.max(0.5, Math.abs(xy(1, 0)[0] - xy(0, 0)[0]));
    let shape = '';
    if (type === 'lamp')
      shape =
        '<path d="M0 0V-6.5Q0 -7.4 1.2 -7.4H2" fill="none" stroke="' +
        ink +
        '" stroke-width=".12"/><path d="M1.7 -7.4h.8" stroke="#a9caf1" stroke-width=".3"/>';
    if (type === 'tree')
      shape =
        '<path d="M0 0V-3.7" stroke="#55667a" stroke-width=".2"/><path d="M0 -2.5L-1 -4M0 -3L1.3 -4.4" stroke="#55667a" stroke-width=".1"/><ellipse cy="-4.5" rx="2" ry="1.5" fill="#738294" stroke="#536c54" stroke-width=".12"/>';
    if (type === 'bollard')
      shape =
        '<path d="M0 0V-.9" stroke="' +
        ink +
        '" stroke-width=".18"/><path d="M0 -.65v-.18" stroke="#849ebd" stroke-width=".2"/>';
    if (type === 'planter')
      shape =
        '<path d="M-.4 0L-.5 -.55H.5L.4 0Z" fill="#7890ac"/><path d="M0 -.5v.0M0 -.55v-.7m0 .3-.4-.35m.4 .2.4-.5" stroke="#607389" stroke-width=".15"/>';
    if (type === 'hedge')
      shape = '<rect x="-1.4" y="-.8" width="2.8" height=".8" rx=".2" fill="#637385"/>';
    return (
      '<g data-street-object="' +
      type +
      '" transform="translate(' +
      p.join(' ') +
      ') scale(' +
      s +
      ')">' +
      shape +
      '</g>'
    );
  };
  // Only reviewed elements or explicit map tags appear as existing objects.
  if (review?.lamps || tags.lit === 'yes') out += symbol(left + Math.min(2, span * 0.08), 'lamp');
  if (review?.trees) out += symbol(right - Math.min(2, span * 0.08), 'tree');
  if (review?.bollards)
    out +=
      symbol(left + Math.min(1, span * 0.04), 'bollard') +
      symbol(right - Math.min(1, span * 0.04), 'bollard');
  if (review?.planters) out += symbol(left + 0.6, 'planter');
  if (review?.hedges) out += symbol(right - 0.8, 'hedge');
  if (review?.wall)
    out +=
      '<path data-street-object="wall" d="M' +
      point(right - 1, 0) +
      'L' +
      point(right - 1, 1.7) +
      '" stroke="' +
      paving +
      '" stroke-width="4"/>';
  // Human is a labelled scale reference, never an inferred pedestrian count.
  const p = xy(left + span * 0.12, 0),
    scale = Math.abs(xy(1, 0)[0] - xy(0, 0)[0]);
  out +=
    '<g data-scale-person="true" transform="translate(' +
    p.join(' ') +
    ') scale(' +
    scale +
    ')" fill="' +
    ink +
    '"><circle cy="-1.56" r=".12"/><path d="M-.12 -1.4H.12L.18 -.65H.08L.13 0H.02L-.03 -.65H-.08L-.14 0H-.25L-.18 -.7Z"/></g></g>';
  return out;
}
