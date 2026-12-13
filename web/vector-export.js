import { createPlate } from './plates.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function composeVector(state, plate, ids) {
  const width = 1000,
    margin = 40,
    body = 920;
  let y = 42,
    parts = [];
  const text = (t, x, yy, size = 20, color = '#334550') =>
    `<text x="${x}" y="${yy}" font-family="Arial" font-size="${size}" fill="${color}">${esc(t)}</text>`;
  parts.push(text(state.siteName, margin, y, 28));
  y += 34;
  parts.push(text(plate?.title || state.metricLabel, margin, y, 20));
  y += 25;
  parts.push(text(`${state.study.name} / ${state.date} / ${state.time}`, margin, y, 16, '#6b7783'));
  y += 22;
  for (let id of ids) {
    if (id === 'map') {
      let p = plate || createPlate('current', state),
        inner = p.svg.replace(/^.*?<svg[^>]*>/s, '').replace(/<\/svg>\s*$/, '');
      parts.push(`<g transform="translate(${margin},${y}) scale(${body / 512})">${inner}</g>`);
      y += body + 30;
      // Directly below the map; measured wrapping prevents overlap.
      let x = margin;
      for (let item of p.legend) {
        let w = 34 + item.label.length * 11;
        if (x + w > width - margin) {
          x = margin;
          y += 32;
        }
        parts.push(
          `<rect x="${x}" y="${y - 17}" width="18" height="18" fill="${esc(item.color)}"/>` +
            text(item.label, x + 27, y, 20),
        );
        x += w + 20;
      }
      y += 35;
      if (!state.vectorBasemap?.length) {
        parts.push(
          text('Live raster basemap replaced with site vector context.', margin, y, 15, '#6b7783'),
        );
        y += 25;
      }
      if (state.proposalSummary?.length && (!plate || plate.id === 'current')) {
        for (let [label, value, unit] of state.proposalSummary) {
          parts.push(text(`${label}: ${value} ${unit}`, margin, y, 19));
          y += 28;
        }
      }
      if (p.credit) {
        parts.push(text(p.credit, margin, y, 14, '#6b7783'));
        y += 25;
      }
      parts.push(
        text('Faint vector context: OpenFreeMap / OpenMapTiles / OSM', margin, y, 15, '#6b7783'),
      );
      y += 30;
    } else if (id === 'chart') {
      parts.push(text('Footprint distribution / m²', margin, y, 24));
      y += 35;
      let values = state.data.features
          .filter((f) => f.properties.kind === 'building')
          .map((f) => f.properties.metrics.area.value),
        max = Math.max(1, ...values),
        counts = Array(6).fill(0);
      values.forEach((v) => counts[Math.min(5, Math.floor((v / max) * 6))]++);
      let top = Math.max(1, ...counts);
      counts.forEach((n, i) => {
        let x = margin + (i * body) / 6,
          h = (220 * n) / top;
        parts.push(
          `<rect x="${x}" y="${y + 220 - h}" width="${body / 6 - 16}" height="${h}" fill="#547b96"/>` +
            text(n, x, y + 210 - h, 18) +
            text(Math.round((i * max) / 6), x, y + 250, 18),
        );
      });
      y += 290;
    } else {
      let lines =
        id === 'route'
          ? state.routes?.a
            ? [
                'Route comparison',
                ...['a', 'b'].map(
                  (k) =>
                    `${k.toUpperCase()}: ${Math.round(state.routes[k]?.length || 0)} m / ${Math.round(state.routes[k]?.minutes || 0)} min`,
                ),
                'Exposure weighting is modelled; not observed route choice.',
              ]
            : ['No route calculated.']
          : id === 'feature'
            ? state.selected
              ? [
                  state.selected.properties.name || state.selected.id,
                  ...Object.entries(state.selected.properties.metrics).map(
                    ([k, v]) => `${k}: ${v.value ?? 'No Data'} ${v.unit} / ${v.status}`,
                  ),
                ]
              : ['No feature selected.']
            : state.clusterResult
              ? [
                  'Building size & orientation groups',
                  JSON.stringify(state.clusterResult.counts),
                  'Frequency is not performance.',
                ]
              : ['No clustering calculated.'];
      for (let line of lines) {
        parts.push(text(line, margin, y, 20));
        y += 30;
      }
      y += 30;
    }
  }
  parts.push(
    text(
      '© OpenFreeMap / OpenMapTiles / OpenStreetMap contributors, ODbL',
      margin,
      y,
      15,
      '#6b7783',
    ),
  );
  y += 30;
  return {
    width,
    height: y,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}" viewBox="0 0 ${width} ${y}"><rect width="1000" height="${y}" fill="white"/>${parts.join('')}</svg>`
      .replaceAll('≥', '&gt;=')
      .replaceAll('≤', '&lt;=')
      .replaceAll('–', '-')
      .replaceAll('—', '-')
      .replaceAll('·', '/')
      .replaceAll('©', '(c)'),
  };
}
export function sizeVector(composition, pixels) {
  let scale = pixels / Math.max(composition.width, composition.height),
    width = Math.round(composition.width * scale),
    height = Math.round(composition.height * scale);
  return {
    width,
    height,
    svg: composition.svg.replace(
      /width="1000" height="\d+" viewBox=/,
      `width="${width}" height="${height}" viewBox=`,
    ),
  };
}
