import { rectangle } from './design-engine.js';
import { project, unproject } from './geometry.js';
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const streetElements = {
  walk: ['Clear walking zone', 2.4, '#d6d1c6'],
  frontage: ['Frontage / arcade', 1, '#b3a9a1'],
  furniture: ['Furniture & lighting', 1.2, '#b9bdba'],
  trees: ['Street trees', 1.8, '#9dbb99'],
  garden: ['Rain garden', 2, '#7caa95'],
  cycle: ['Protected cycleway', 2, '#a3c7b3'],
  buffer: ['Cycle buffer', 0.6, '#ddd9cf'],
  parking: ['Parking', 2.4, '#adb6c0'],
  lane: ['Traffic lane', 3, '#7b8798'],
  bus: ['Bus lane', 3.5, '#a7afce'],
  tram: ['Tram track', 3.2, '#a299b6'],
  platform: ['Boarding island', 2.5, '#c9c0aa'],
  median: ['Planted median', 2, '#a5bc8e'],
  shared: ['Shared surface', 5, '#d9c8a8'],
  utility: ['Utility strip', 0.6, '#b7aca1'],
  canopy: ['Shaded walking zone', 2.4, '#6fae9b'],
};
const E = (type, width) => ({ type, width: width ?? streetElements[type][1] });
export function streetTemplate(name = 'balanced') {
  return name === 'walking'
    ? [
        E('frontage', 1),
        E('canopy', 3),
        E('trees', 2),
        E('cycle', 2),
        E('buffer', 0.5),
        E('lane', 3),
        E('lane', 3),
        E('trees', 2),
        E('canopy', 3),
        E('frontage', 1),
      ]
    : name === 'transit'
      ? [
          E('walk', 2.5),
          E('trees', 1.5),
          E('bus', 3.5),
          E('lane', 3),
          E('lane', 3),
          E('bus', 3.5),
          E('trees', 1.5),
          E('walk', 2.5),
        ]
      : [
          E('frontage', 0.9),
          E('walk', 2.4),
          E('trees', 1.5),
          E('parking', 2.4),
          E('cycle', 1.8),
          E('lane', 3),
          E('lane', 3),
          E('cycle', 1.8),
          E('parking', 2.4),
          E('trees', 1.5),
          E('walk', 2.4),
          E('frontage', 0.9),
        ];
}
export function streetStats(elements, row = 24) {
  let total = elements.reduce((n, e) => n + e.width, 0),
    walking = elements
      .filter((e) => ['walk', 'canopy'].includes(e.type))
      .reduce((n, e) => n + e.width, 0),
    planting = elements
      .filter((e) => ['trees', 'garden', 'median'].includes(e.type))
      .reduce((n, e) => n + e.width, 0),
    cycle = elements.filter((e) => e.type === 'cycle').reduce((n, e) => n + e.width, 0);
  return { total, walking, planting, cycle, remaining: row - total, fits: total <= row + 0.01 };
}
export function streetGeometry(state, elements, length = 40) {
  if (!state.boundary) return [];
  let road = state.selected?.properties.kind === 'road' ? state.selected : null,
    c = road?.geometry.coordinates,
    center = c ? c[0].map((v, i) => (v + c[c.length - 1][i]) / 2) : state.study.center,
    vec = c ? project(c[c.length - 1], c[0]) : [0, 1],
    bearing = (Math.atan2(vec[0], vec[1]) * 180) / Math.PI,
    total = streetStats(elements).total,
    offset = -total / 2,
    features = [];
  for (let [i, e] of elements.entries()) {
    let a = (bearing * Math.PI) / 180,
      mid = offset + e.width / 2,
      local = project(center, state.study.center),
      cc = unproject(
        [local[0] + Math.cos(a) * mid, local[1] - Math.sin(a) * mid],
        state.study.center,
      ),
      height = e.type === 'canopy' ? 3.7 : e.type === 'trees' ? 5 : 0.12;
    features.push({
      type: 'Feature',
      id: 'street-' + i,
      properties: {
        kind: 'street-proposal',
        color: streetElements[e.type][2],
        displayHeight: height,
        displayBase: e.type === 'canopy' ? 3.5 : e.type === 'trees' ? 3 : 0,
        label: streetElements[e.type][0],
      },
      geometry: {
        type: 'Polygon',
        coordinates: [rectangle(cc, e.width, length, bearing, state.study.center)],
      },
    });
    offset += e.width;
  }
  return features.flatMap((f) => {
    let polygons = globalThis.polygonClipping.intersection(f.geometry.coordinates, [
      state.boundary,
    ]);
    return polygons.map((coordinates, i) => ({
      ...f,
      id: f.id + '-' + i,
      geometry: { type: 'Polygon', coordinates },
    }));
  });
}
export function streetSVG(
  elements,
  { view = 'section', leftFloors = 6, rightFloors = 5, length = 40, title = 'Street section' } = {},
) {
  let total = streetStats(elements).total,
    scale = 720 / Math.max(12, total),
    x = 140,
    ground = 330,
    parts = [],
    legend = [];
  const text = (t, x, y, size = 14) =>
    `<text x="${x}" y="${y}" font-family="Arial" font-size="${size}" fill="#344457" text-anchor="middle">${esc(t)}</text>`;
  parts.push(`<rect width="1000" height="460" fill="#fff"/>${text(title, 500, 32, 22)}`);
  if (view === 'section') {
    parts.push(
      `<rect x="45" y="${ground - leftFloors * 17}" width="80" height="${leftFloors * 17}" fill="#d9dee4" stroke="#7f8c9a"/><rect x="875" y="${ground - rightFloors * 17}" width="80" height="${rightFloors * 17}" fill="#d9dee4" stroke="#7f8c9a"/>`,
    );
    for (let [index, e] of elements.entries()) {
      let w = e.width * scale,
        col = streetElements[e.type][2],
        cx = x + w / 2;
      parts.push(
        `<rect x="${x}" y="${ground}" width="${w}" height="16" fill="${col}"/><line x1="${x}" y1="${ground + 20}" x2="${x}" y2="${ground + 45}" stroke="#aab3bb"/>${text(e.width.toFixed(1), cx, ground + 40, 12)}`,
      );
      if (['trees', 'garden', 'median'].includes(e.type))
        parts.push(
          `<path d="M ${cx} ${ground} v -55" stroke="#877868" stroke-width="4"/><circle cx="${cx}" cy="${ground - 75}" r="${Math.min(w * 0.7, 26)}" fill="#b6cda9" stroke="#849f7a"/>`,
        );
      if (e.type === 'canopy')
        parts.push(
          `<path d="M ${x + 4} ${ground} V ${ground - 62} H ${x + w - 4} V ${ground}" stroke="#4f9181" stroke-width="4" fill="none"/>`,
        );
      if (['lane', 'parking', 'bus'].includes(e.type))
        parts.push(
          `<rect x="${cx - 15}" y="${ground - 20}" width="30" height="18" rx="4" fill="#fff" stroke="#67798a"/><path d="M ${cx - 10} ${ground - 21} l 5 -10 h 12 l 5 10" fill="#c5d1da" stroke="#67798a"/>`,
        );
      if (['walk', 'canopy', 'cycle'].includes(e.type))
        parts.push(
          `<circle cx="${cx}" cy="${ground - 35}" r="5" fill="#647686"/><path d="M ${cx} ${ground - 30} v 17 m 0 -10 l -7 6 m 7 -6 l 7 6 m -7 4 l -6 12 m 6 -12 l 6 12" stroke="#647686" fill="none"/>`,
        );
      parts.push(text(index + 1, cx, ground + 65, 12));
      x += w;
    }
    parts.push(
      `<path d="M 140 405 H ${140 + total * scale}" stroke="#647686"/>${text(total.toFixed(1) + ' m total street width', 500, 432, 16)}`,
    );
  } else {
    let y = 100,
      depth = view === 'plan' ? 220 : 150,
      offset = 0;
    for (let [i, e] of elements.entries()) {
      let w = e.width * scale,
        col = streetElements[e.type][2],
        xx = 140 + offset;
      parts.push(
        view === 'plan'
          ? `<rect x="${xx}" y="${y}" width="${w}" height="${depth}" fill="${col}" stroke="white"/>`
          : `<polygon points="${xx},${y + 100} ${xx + w},${y + 100} ${xx + w + 80},${y + 100 + depth} ${xx + 80},${y + 100 + depth}" fill="${col}" stroke="white"/>`,
      );
      parts.push(
        text(
          i + 1 + ': ' + e.width.toFixed(1) + 'm',
          xx + w / 2 + (view === 'plan' ? 0 : 80),
          view === 'plan' ? 350 : 390,
          11,
        ),
      );
      offset += w;
    }
    if (view !== 'plan') {
      const block = (bx, bw, floors) => {
        let h = Math.min(170, floors * 17),
          front = 200,
          back = 350;
        return (
          `<polygon points="${bx},${front - h} ${bx + bw},${front - h} ${bx + bw + 80},${back - h} ${bx + 80},${back - h}" fill="#edf0f3" stroke="#8c98a4"/><polygon points="${bx},${front - h} ${bx + bw},${front - h} ${bx + bw},${front} ${bx},${front}" fill="#d2d9e0" stroke="#8c98a4"/><polygon points="${bx + bw},${front - h} ${bx + bw + 80},${back - h} ${bx + bw + 80},${back} ${bx + bw},${front}" fill="#e0e5ea" stroke="#8c98a4"/>` +
          Array.from(
            { length: Math.min(10, floors) },
            (_, i) =>
              `<path d="M ${bx + bw + 5} ${front - 9 - i * 17} l 70 132" stroke="#b5bec7" stroke-width="1"/>`,
          ).join('')
        );
      };
      if (leftFloors > 0) parts.push(block(65, 65, leftFloors));
      if (rightFloors > 0) parts.push(block(870, 65, rightFloors));
      let offset = 0;
      for (const e of elements) {
        let xx = 140 + offset + (e.width * scale) / 2;
        if (['trees', 'garden', 'median'].includes(e.type))
          for (const depth of [35, 110]) {
            let cx = xx + (depth * 80) / 150,
              cy = 200 + depth;
            parts.push(
              `<path d="M ${cx} ${cy} v -38" stroke="#8f8371" stroke-width="3"/><ellipse cx="${cx}" cy="${cy - 45}" rx="15" ry="21" fill="#b6cda9" stroke="#8ca481"/>`,
            );
          }
        if (e.type === 'canopy') {
          let w = e.width * scale;
          parts.push(
            `<polygon points="${xx - w / 2},145 ${xx + w / 2},145 ${xx + w / 2 + 80},295 ${xx - w / 2 + 80},295" fill="#99c6b4" stroke="#5f9f88"/><path d="M ${xx - w / 2} 145 v 55 M ${xx - w / 2 + 80} 295 v 55" stroke="#5f9f88" stroke-width="3"/>`,
          );
        }
        offset += e.width * scale;
      }
    }
    parts.push(text('Conceptual ' + view + ' view / length ' + length + ' m', 500, 435, 16));
  }
  for (let e of elements)
    if (!legend.some((l) => l.label === streetElements[e.type][0]))
      legend.push({ label: streetElements[e.type][0], color: streetElements[e.type][2] });
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="460" viewBox="0 0 1000 460">${parts.join('')}</svg>`,
    legend,
  };
}
export function streetPlate(elements, options) {
  let p = streetSVG(elements, options);
  return {
    id: 'street-section',
    title: 'Proposed street section',
    status: 'Proposed',
    note: 'Editable scenario dimensions; local standards are not source-confirmed. Starting template is illustrative, not a surveyed existing street.',
    credit: 'User-designed profile / local scenario',
    legend: p.legend,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><g transform="translate(0 100) scale(.512)">${p.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</g></svg>`,
  };
}
