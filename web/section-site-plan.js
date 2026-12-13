import { basemapColours, basemapFeatureColour } from './basemap-palette.js';
import { project } from './geometry.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function selectedSiteSectionPlan({
  features = [],
  boundary,
  study,
  sections = [],
  selected = 0,
  dark = false,
  metadata = {},
  compact = false,
  portrait = false,
  canvasOnly = false,
}) {
  if (!boundary?.length) return '';
  const labels = [
    ['A', 'B'],
    ['C', 'D'],
    ['E', 'F'],
  ];
  const W = portrait ? 560 : compact ? 560 : 1200,
    H = portrait ? 700 : 360;
  const ring = boundary.map((p) => project(p, study.center)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    scale = Math.min((W - 80) / Math.max(1, maxX - minX), (H - 80) / Math.max(1, maxY - minY)),
    cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2,
    xy = (p) => {
      const q = project(p, study.center);
      return [W / 2 + (q[0] - cx) * scale, H / 2 - 10 - (q[1] - cy) * scale];
    },
    line = (points) => points.map((p, i) => (i ? 'L' : 'M') + xy(p).join(',')).join(' '),
    bg = dark ? '#1c2220' : basemapColours.outside,
    ink = dark ? '#edf0e9' : '#29332f',
    muted = dark ? '#8c9c90' : basemapColours.roadEdge;
  let out =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="Selected site with three measured street-section cuts" data-site-plan="true"><defs><clipPath id="survey-site-clip"><path d="' +
    line(boundary) +
    'Z"/></clipPath></defs><rect width="' +
    W +
    '" height="' +
    H +
    '" fill="' +
    bg +
    '"/><g clip-path="url(#survey-site-clip)"><path d="' +
    line(boundary) +
    'Z" fill="' +
    basemapColours.ground +
    '"/>';
  for (const f of features) {
    const g = f.geometry,
      p = f.properties || {},
      building = p.kind === 'building' || p.building;
    const polygons =
      g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    for (const polygon of polygons)
      out +=
        '<path d="' +
        polygon.map((r) => line(r) + 'Z').join('') +
        '" fill="' +
        basemapFeatureColour(p) +
        '" stroke="' +
        (building ? muted : 'none') +
        '" stroke-width=".5" fill-rule="evenodd"/>';
    if (g?.type === 'LineString' && p.highway)
      out +=
        '<path data-plan-road="' +
        esc(f.properties?.parentId || f.id) +
        '" role="button" tabindex="-1" aria-label="Study street: ' +
        esc(p.name || p.ref || p.highway || 'Unnamed street') +
        ' · ' +
        esc(p.parentId || f.id) +
        '" d="' +
        line(g.coordinates) +
        '" fill="none" stroke="' +
        muted +
        '" stroke-width="1.4"/>';
  }
  const route = sections[0]?.surveyPath;
  if (route)
    out +=
      '<path data-survey-street="true" d="' +
      line(route) +
      '" fill="none" stroke="#477c68" stroke-width="3.5"/>';
  for (const [i, s] of sections.entries()) {
    const a = xy(s.start),
      b = xy(s.end),
      c = xy(s.center),
      active = i === selected;
    out +=
      '<g data-street-case="' +
      i +
      '" tabindex="0" role="button" aria-label="Select section ' +
      labels[i].join('–') +
      '" style="cursor:pointer"><path data-survey-cut="' +
      i +
      '" d="M' +
      a.join(',') +
      'L' +
      b.join(',') +
      '" stroke="' +
      (active ? '#ff5a5a' : ink) +
      '" stroke-width="' +
      (active ? 3 : 1.7) +
      '"/><circle cx="' +
      c[0] +
      '" cy="' +
      c[1] +
      '" r="4" fill="' +
      (active ? '#ff5a5a' : bg) +
      '" stroke="' +
      ink +
      '"/><text x="' +
      (a[0] + 5) +
      '" y="' +
      (a[1] - 5) +
      '" font-size="11" fill="' +
      ink +
      '">' +
      labels[i][0] +
      '</text><text x="' +
      (b[0] + 5) +
      '" y="' +
      (b[1] - 5) +
      '" font-size="11" fill="' +
      ink +
      '">' +
      labels[i][1] +
      '</text></g>';
  }
  if (canvasOnly) {
    const ps = boundary.map(xy),
      xx = ps.map((p) => p[0]),
      yy = ps.map((p) => p[1]);
    return (
      out +
      '</g><path d="' +
      line(boundary) +
      'Z" fill="none" stroke="#ff5a5a"/></svg>'
    ).replace(
      'viewBox="0 0 ' + W + ' ' + H + '"',
      'viewBox="' +
        [
          Math.min(...xx) - 14,
          Math.min(...yy) - 14,
          Math.max(...xx) - Math.min(...xx) + 28,
          Math.max(...yy) - Math.min(...yy) + 28,
        ].join(' ') +
        '"',
    );
  }
  out +=
    '</g><path d="' +
    line(boundary) +
    'Z" fill="none" stroke="' +
    ink +
    '" stroke-width="1"/><text x="24" y="28" font-size="13" font-family="Geist,Arial,sans-serif" fill="' +
    ink +
    '">' +
    esc(study.name) +
    ' · selected site / plan</text><path d="M' +
    (W - 40) +
    ' 65V32m-5 7 5-7 5 7" fill="none" stroke="' +
    ink +
    '"/><text x="' +
    (W - 40) +
    '" y="24" text-anchor="middle" font-size="12" fill="' +
    ink +
    '">N</text><path d="M30 ' +
    (H - 50) +
    'h' +
    50 * scale +
    '" stroke="' +
    ink +
    '" stroke-width="2"/><text x="30" y="' +
    (H - 30) +
    '" font-size="11" fill="' +
    ink +
    '">50 m · cyan = study street · numbers = section cuts</text></svg>';
  const source = String(metadata.source || 'Loaded site geometry / source not documented'),
    credit = /OpenStreetMap|OSM|Overpass/.test(source)
      ? '© OpenStreetMap contributors / ODbL'
      : source;
  out = out.replace(
    '</svg>',
    '<text x="' +
      (W - 20) +
      '" y="' +
      (H - 15) +
      '" text-anchor="end" font-family="Geist,Arial,sans-serif" font-size="10" fill="' +
      ink +
      '">' +
      esc(credit.slice(0, 95)) +
      '</text></svg>',
  );
  return out;
}
