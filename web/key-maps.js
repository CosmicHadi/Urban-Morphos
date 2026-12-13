const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
let countries;
export async function loadKeyMapData(signal) {
  if (countries) return countries;
  const r = await fetch('countries.geojson', { signal });
  if (!r.ok) throw Error('Regional key map could not load.');
  countries = await r.json();
  return countries;
}
// Key maps are tiny (≈100 px panels). Each layer is drawn as ONE <path> with coordinates
// rounded to 0.1 px and repeated points dropped: a 2 km site used to emit ~15,000 separate
// <path> elements (4 MB of markup) that made every restyle of the page take ~1 s.
const keyMapCache = new WeakMap();
export function keyMapsSVG(state, world) {
  const owner = state.data || state;
  const key = [state.study?.name, state.study?.center?.join(','), state.boundary?.length, world?.features?.length].join('|');
  const hit = keyMapCache.get(owner);
  if (hit?.key === key) return hit.svg;
  const svg = buildKeyMapsSVG(state, world);
  if (owner && typeof owner === 'object') keyMapCache.set(owner, { key, svg });
  return svg;
}
function buildKeyMapsSVG(state, world) {
  const c = state.study.center,
    panels = [
      { name: 'World', bounds: [-180, -65, 180, 85] },
      { name: 'Region', bounds: [c[0] - 8, c[1] - 6, c[0] + 8, c[1] + 6] },
      {
        name: 'Selected site',
        bounds: [
          Math.min(...state.boundary.map((p) => p[0])),
          Math.min(...state.boundary.map((p) => p[1])),
          Math.max(...state.boundary.map((p) => p[0])),
          Math.max(...state.boundary.map((p) => p[1])),
        ],
      },
    ];
  let body = '';
  for (let i = 0; i < 3; i++) {
    const { bounds: b, name } = panels[i],
      x = 6 + i * 106,
      xy = (p) => [
        x + 5 + ((p[0] - b[0]) / (b[2] - b[0])) * 90,
        20 + 70 - ((p[1] - b[1]) / (b[3] - b[1])) * 70,
      ],
      r1 = (v) => Math.round(v * 10) / 10,
      line = (pts) => {
        let out = '',
          last = '';
        for (const p of pts) {
          const q = xy(p),
            s = r1(q[0]) + ' ' + r1(q[1]);
          if (s === last) continue;
          out += (out ? 'L' : 'M') + s;
          last = s;
        }
        return out.includes('L') ? out : '';
      },
      path = (ring) => {
        const d = line(ring);
        return d ? d + 'Z' : '';
      };
    body +=
      '<defs><clipPath id="key-' +
      i +
      '"><rect x="' +
      x +
      '" y="18" width="100" height="78"/></clipPath></defs><text x="' +
      (x + 50) +
      '" y="12" text-anchor="middle" font-size="9" fill="currentColor">' +
      name +
      '</text><rect x="' +
      x +
      '" y="18" width="100" height="78" fill="#edf2f4" class="key-map-sea"/><g clip-path="url(#key-' +
      i +
      ')">';
    // Only geometry that can fall inside this panel is drawn.
    const inside = (ring) => {
      let a = Infinity, bb = Infinity, cc = -Infinity, d = -Infinity;
      for (const p of ring) { if (p[0] < a) a = p[0]; if (p[0] > cc) cc = p[0]; if (p[1] < bb) bb = p[1]; if (p[1] > d) d = p[1]; }
      return cc >= b[0] && a <= b[2] && d >= b[1] && bb <= b[3];
    };
    if (i < 2) {
      const land = [];
      for (const f of world.features || []) {
        const polys =
          f.geometry.type === 'Polygon'
            ? [f.geometry.coordinates]
            : f.geometry.type === 'MultiPolygon'
              ? f.geometry.coordinates
              : [];
        for (const poly of polys) if (poly[0] && inside(poly[0])) land.push(poly.map(path).join(''));
      }
      if (land.length)
        body += '<path d="' + land.join('') + '" fill="#bccbd1" stroke="#fff" stroke-width=".35" fill-rule="evenodd" class="key-map-land"/>';
      const p = xy(c);
      body += '<circle cx="' + r1(p[0]) + '" cy="' + r1(p[1]) + '" r="2.5" fill="#ff5a5a"/>';
    } else {
      const sites = [],
        roads = [];
      for (const f of state.data?.features || []) {
        if (f.geometry?.type === 'Polygon') sites.push(f.geometry.coordinates.map(path).join(''));
        else if (f.geometry?.type === 'LineString') roads.push(line(f.geometry.coordinates));
      }
      if (sites.length) body += '<path d="' + sites.join('') + '" fill="#667f8e" class="key-map-site"/>';
      if (roads.length)
        body += '<path d="' + roads.join('') + '" fill="none" stroke="#a9b7bf" stroke-width=".6" class="key-map-road"/>';
    }
    body += '</g>';
  }
  return (
    '<svg viewBox="0 0 324 112" role="img" aria-label="' +
    esc(state.study.name) +
    ' world, regional and selected-site key maps"><g font-family="Arial,sans-serif">' +
    body +
    '</g><text x="6" y="109" font-size="8" fill="currentColor">Natural Earth context · mapped selected-site geometry</text></svg>'
  );
}
