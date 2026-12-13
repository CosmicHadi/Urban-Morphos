import { createPlate } from './plates.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
// Parallel projections of the same geographical plane; no invented building volumes.
export function projection(view = 'plan') {
  if (view === 'isometric')
    return { matrix: [0.8660254, 0.5, -0.8660254, 0.5, 443.405, 0], width: 886.81, height: 512 };
  if (view === 'axonometric')
    return { matrix: [1, 0.35, -1, 0.35, 512, 0], width: 1024, height: 358.4 };
  return { matrix: [1, 0, 0, 1, 0, 0], width: 512, height: 512 };
}
export function composeStack(state, ids, view = 'plan') {
  const width = 1000,
    mapWidth = 650,
    left = 35,
    proj = projection(view),
    scale = mapWidth / proj.width,
    mapHeight = proj.height * scale;
  const text = (s, x, y, size = 20, color = '#304e43') =>
    `<text x="${x}" y="${y}" font-family="Arial" font-size="${size}" fill="${color}">${esc(s)}</text>`;
  let parts = [
    text(state.siteName, left, 40, 28),
    text(`${view} / ${ids.length} selected diagrams`, left, 73, 20),
    text('Aligned analytical planes / same site boundary / no 3D height inference', left, 100, 15),
  ];
  let y = 130,
    previous = null,
    guides = [];
  ids.forEach((id, index) => {
    let p = createPlate(id, state),
      prefix = 'plate' + index + '-',
      inner = p.svg.replace(/^.*?<svg[^>]*>/s, '').replace(/<\/svg>\s*$/, '');
    inner = inner
      .replace(/\bid="([^"]+)"/g, (_, s) => `id="${prefix + s}"`)
      .replace(/url\(#([^)]+)\)/g, (_, s) => `url(#${prefix + s})`)
      .replace(/href="#([^"]+)"/g, (_, s) => `href="#${prefix + s}"`);
    const [a, b, c, d, e, f] = proj.matrix;
    const corners = [
      [0, 0],
      [512, 0],
      [512, 512],
      [0, 512],
    ].map(([x, z]) => [left + scale * (a * x + c * z + e), y + scale * (b * x + d * z + f)]);
    if (previous)
      corners.forEach(([x, z], i) =>
        guides.push(
          `<line class="alignment-guide" x1="${previous[i][0]}" y1="${previous[i][1]}" x2="${x}" y2="${z}" stroke="#8ca39b" stroke-width="1.5" stroke-dasharray="7 7"/>`,
        ),
      );
    parts.push(
      `<g data-plate="${esc(id)}" transform="translate(${left} ${y}) scale(${scale})"><g transform="matrix(${proj.matrix.join(' ')})">${inner}</g></g>`,
    );
    let labelY = y + mapHeight / 2;
    parts.push(
      `<line x1="700" y1="${labelY}" x2="728" y2="${labelY}" stroke="#8ca39b" stroke-dasharray="5 5"/>`,
    );
    const words = p.title.split(' ');
    let line = '',
      lines = [];
    for (const word of words) {
      if ((line + ' ' + word).length > 22) {
        lines.push(line);
        line = word;
      } else line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
    lines.forEach((line, i) => parts.push(text(line, 740, labelY + i * 25, 21)));
    parts.push(text(p.status, 740, labelY + lines.length * 25 + 8, 15, '#687b73'));
    y += mapHeight + 30;
    let x = left;
    for (const item of p.legend) {
      let itemWidth = 32 + item.label.length * 10;
      if (x + itemWidth > 710) {
        x = left;
        y += 30;
      }
      parts.push(
        `<rect x="${x}" y="${y - 15}" width="17" height="17" fill="${esc(item.color)}"/>` +
          text(item.label, x + 25, y, 18),
      );
      x += itemWidth + 15;
    }
    y += 28;
    // Wrap method notes below the legend rather than shrinking the type.
    let note = (p.note || '').split(' '),
      row = '';
    for (const word of note) {
      if ((row + ' ' + word).length > 88) {
        parts.push(text(row, left, y, 14, '#687b73'));
        y += 20;
        row = word;
      } else row += (row ? ' ' : '') + word;
    }
    if (row) {
      parts.push(text(row, left, y, 14, '#687b73'));
      y += 20;
    }
    previous = corners;
    y += 65;
  });
  parts.push(
    text(
      'Faint vector context: OpenFreeMap / OpenMapTiles / OpenStreetMap contributors',
      left,
      y,
      14,
      '#687b73',
    ),
  );
  y += 24;
  parts.push(
    text(
      'OSM / ODbL. OSM Street raster tiles are replaced with vector context in exports.',
      left,
      y,
      14,
      '#687b73',
    ),
  );
  y += 35;
  return {
    width,
    height: y,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${Math.ceil(y)}" viewBox="0 0 1000 ${Math.ceil(y)}"><rect width="1000" height="${Math.ceil(y)}" fill="white"/>${guides.join('')}${parts.join('')}</svg>`
      .replaceAll('≥', '&gt;=')
      .replaceAll('≤', '&lt;=')
      .replaceAll('©', '(c)'),
  };
}
