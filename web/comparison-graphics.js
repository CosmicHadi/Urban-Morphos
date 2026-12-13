import { CITY_COLOURS, comparisonMetrics } from './comparison-engine.js';
import { spatialTiers } from './academic-protocol.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function comparisonDrawing(
  sites,
  { graph = 'bars', metric = 'building_coverage', dark = false } = {},
) {
  const ink = dark ? '#e0e9f2' : '#273b50',
    muted = dark ? '#a9bbcd' : '#60768a',
    bg = dark ? '#182634' : '#ffffff',
    grid = dark ? '#3d4f61' : '#dce4ec',
    width = 700,
    height = Math.max(
      graph === 'bars' || graph === 'heights' ? 170 : 300,
      graph === 'bars' || graph === 'heights' ? 100 + sites.length * 50 : 360,
    ),
    def = comparisonMetrics.find((d) => d.key === metric) || comparisonMetrics[0];
  let body = '',
    title = '';
  if (graph === 'bars') {
    title = def.label + ' · ' + def.unit;
    const values = sites.map((s) => s.values[def.key]).filter(Number.isFinite),
      min = Math.min(0, ...values),
      max = Math.max(0, ...values),
      span = max - min || 1,
      x = (v) => 205 + ((v - min) / span) * 350,
      zero = x(0);
    for (let n = 0; n <= 4; n++) {
      const value = min + (span * n) / 4,
        xx = x(value);
      body +=
        '<path d="M' +
        xx +
        ' 44V' +
        (height - 48) +
        '" stroke="' +
        grid +
        '"/><text x="' +
        xx +
        '" y="' +
        (height - 36) +
        '" text-anchor="middle" font-size="10" fill="' +
        muted +
        '">' +
        value.toLocaleString('en', { maximumFractionDigits: 2 }) +
        '</text>';
    }
    body += '<path d="M' + zero + ' 44V' + (height - 48) + '" stroke="' + muted + '"/>';
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i],
        value = s.values[def.key],
        y = 66 + i * 50;
      body +=
        '<text x="24" y="' +
        y +
        '" font-size="13" fill="' +
        ink +
        '">' +
        esc((s.label || s.city).slice(0, 24)) +
        '</text><rect x="' +
        (Number.isFinite(value) ? Math.min(zero, x(value)) : zero) +
        '" y="' +
        (y - 14) +
        '" width="' +
        (Number.isFinite(value) ? Math.abs(x(value) - zero) : 0) +
        '" height="21" fill="' +
        CITY_COLOURS[s.cityId] +
        '"/><text x="580" y="' +
        (y + 1) +
        '" font-size="13" fill="' +
        ink +
        '">' +
        (Number.isFinite(value)
          ? value.toLocaleString('en', { maximumFractionDigits: 2 })
          : 'unsupported') +
        '</text>';
    }
  } else if (graph === 'heights') {
    title = 'Supported height distribution · P25 / mean / P75 (m)';
    const max = Math.max(
      1,
      ...sites.flatMap((s) => [s.values.height_p75, s.values.height_mean]).filter(Number.isFinite),
    );
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i],
        y = 82 + i * 45,
        x = (v) => 210 + (v / max) * 360,
        a = s.values.height_p25,
        b = s.values.height_p75,
        m = s.values.height_mean;
      body +=
        '<text x="24" y="' +
        y +
        '" font-size="13" fill="' +
        ink +
        '">' +
        esc(s.label || s.city) +
        '</text>';
      if ([a, b, m].every(Number.isFinite))
        body +=
          '<path d="M' +
          x(a) +
          ',' +
          y +
          'H' +
          x(b) +
          'M' +
          x(a) +
          ',' +
          (y - 8) +
          'v16M' +
          x(b) +
          ',' +
          (y - 8) +
          'v16" stroke="' +
          CITY_COLOURS[s.cityId] +
          '" stroke-width="3"/><circle cx="' +
          x(m) +
          '" cy="' +
          y +
          '" r="5" fill="' +
          CITY_COLOURS[s.cityId] +
          '"/><text x="600" y="' +
          (y + 4) +
          '" fill="' +
          ink +
          '" font-size="12">' +
          a.toFixed(1) +
          '–' +
          b.toFixed(1) +
          '</text>';
      else body += '<text x="210" y="' + y + '" fill="' + muted + '">Unsupported heights</text>';
    }
  } else {
    const groups =
      graph === 'access'
        ? [5, 10, 15].map((n) => ({ key: 'reach_' + n, label: n + ' min' }))
        : graph === 'orientation'
          ? ['N–S', 'NE–SW', 'E–W', 'NW–SE'].map((label, i) => ({ key: 'orientation_' + i, label }))
          : [
              'Residential',
              'Commercial',
              'Industrial',
              'Institutional',
              'Green',
              'Water',
              'Other',
              'Unknown',
            ].map((label, i) => ({ key: 'landuse_' + i, label }));
    title =
      graph === 'access'
        ? 'Reachable walking network · km'
        : graph === 'orientation'
          ? 'Length-weighted street axes · %'
          : 'Land area by mapped category · %';
    const max =
        graph === 'access'
          ? Math.max(
              1,
              ...sites.flatMap((s) => groups.map((g) => s.values[g.key])).filter(Number.isFinite),
            )
          : 100,
      barGroup = 580 / groups.length,
      bw = Math.min(28, (barGroup - 10) / Math.max(1, sites.length));
    for (let n = 0; n <= 4; n++) {
      const y = 265 - n * 48;
      body +=
        '<path d="M70 ' +
        y +
        'H660" stroke="' +
        grid +
        '"/><text x="60" y="' +
        (y + 4) +
        '" text-anchor="end" fill="' +
        muted +
        '" font-size="11">' +
        ((max * n) / 4).toFixed(graph === 'access' ? 1 : 0) +
        '</text>';
    }
    for (let j = 0; j < groups.length; j++) {
      const g = groups[j],
        x = 80 + j * barGroup;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i],
          v = s.values[g.key];
        if (Number.isFinite(v))
          body +=
            '<rect x="' +
            (x + i * bw) +
            '" y="' +
            (265 - (v / max) * 192) +
            '" width="' +
            Math.max(2, bw - 2) +
            '" height="' +
            (v / max) * 192 +
            '" fill="' +
            CITY_COLOURS[s.cityId] +
            '"><title>' +
            esc(s.label) +
            ': ' +
            v.toFixed(2) +
            '</title></rect>';
      }
      body +=
        '<text x="' +
        (x + Math.min(barGroup / 2, (sites.length * bw) / 2)) +
        '" y="286" text-anchor="middle" fill="' +
        ink +
        '" font-size="11">' +
        g.label +
        '</text>';
    }
  }
  body +=
    '<text x="24" y="' +
    (height + 45) +
    '" font-size="9" fill="' +
    muted +
    '">' +
    esc(spatialTiers(sites).caption.slice(0, 118)) +
    '</text>';
  const legend = [...new Map(sites.map((s) => [s.cityId, s])).values()];
  body += legend
    .map(
      (s, i) =>
        '<rect x="' +
        (24 + i * 130) +
        '" y="' +
        (height - 28) +
        '" width="10" height="10" fill="' +
        CITY_COLOURS[s.cityId] +
        '"/><text x="' +
        (40 + i * 130) +
        '" y="' +
        (height - 19) +
        '" fill="' +
        ink +
        '" font-size="11">' +
        esc(s.city) +
        '</text>',
    )
    .join('');
  const source = [...new Set(sites.map((s) => s.source || 'Source not documented'))]
      .join('; ')
      .slice(0, 85),
    dates = sites
      .map((s) => s.city + ': ' + (s.sourceDate?.slice(0, 10) || 'date not documented'))
      .join(' · ')
      .slice(0, 82);
  body +=
    '<text x="24" y="' +
    (height + 13) +
    '" font-size="10" fill="' +
    muted +
    '">Sources: ' +
    esc(source) +
    (/OpenStreetMap|OSM|Overpass/.test(source) ? ' · © OpenStreetMap contributors' : '') +
    '</text><text x="24" y="' +
    (height + 30) +
    '" font-size="10" fill="' +
    muted +
    '">' +
    esc(dates) +
    ' · Full protocol/boundaries in CSV</text>';
  return {
    width,
    height: height + 64,
    title,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      (height + 64) +
      '" viewBox="0 0 ' +
      width +
      ' ' +
      (height + 64) +
      '" role="img" aria-label="' +
      esc(title) +
      '"><rect width="700" height="' +
      (height + 64) +
      '" fill="' +
      bg +
      '"/><g font-family="Geist,Arial,sans-serif"><text x="24" y="28" fill="' +
      ink +
      '" font-size="16" font-weight="650">' +
      esc(title) +
      '</text>' +
      body +
      '</g></svg>',
  };
}
