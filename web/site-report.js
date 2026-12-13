import { diagramSVG } from './map-output.js';
import { siteOverview } from './plates.js';
import { climateSeries, ratioSections } from './site-insights.js';
import { monthlyGraphic, windGraphic, sunGraphic } from './analysis-graphics.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const n = (x) =>
  Number.isFinite(x) ? x.toLocaleString('en', { maximumFractionDigits: 1 }) : 'Not available';
const text = (rows, width = 650) => ({
  width,
  height: rows.length * 26 + 30,
  svg:
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    (rows.length * 26 + 30) +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    (rows.length * 26 + 30) +
    '"><g font-family="Arial" fill="#333" font-size="14">' +
    rows.map((r, i) => '<text x="15" y="' + (25 + i * 26) + '">' + esc(r) + '</text>').join('') +
    '</g></svg>',
});
export function reportSections(scene, sectionDrawing = null) {
  const overview = siteOverview(scene),
    buildings = scene.data.features.filter((f) => f.properties.kind === 'building'),
    known = buildings.filter(
      (f) => !f.properties.heightProxy && Number.isFinite(f.properties.displayHeight),
    ),
    use = ratioSections(scene).find((s) => s.name === 'Building use'),
    currentMap = diagramSVG({
      ...scene,
      is3d: false,
      projection: 'plan',
      theme: 'light',
      title: 'Site location',
    }),
    source = scene.data.metadata || {};
  const result = [
    {
      id: 'location',
      name: 'Site location',
      note: 'Selected boundary and mapped geometry.',
      drawing: currentMap,
    },
    {
      id: 'climate',
      name: 'Climate',
      note: scene.climate
        ? 'Typical-year station weather; not current site observations.'
        : 'Weather for this location is being loaded.',
      drawing: null,
    },
    {
      id: 'overview',
      name: 'Site overview',
      note: 'Measurements within the selected boundary.',
      drawing: text([
        scene.study.name + ' · ' + scene.study.center.map((v) => v.toFixed(5)).join(', '),
        'Site area: ' + n(overview.siteArea) + ' m²',
        'Building footprint coverage: ' + n(overview.coverage) + '%',
        'Mapped building units: ' + buildings.length,
        'Mapped street length: ' + n(overview.roadLength) + ' m',
        'Supported building height records: ' + known.length + ' / ' + buildings.length,
        ...(use?.rows || []).map((r) => r.label + ': ' + r.value + ' building units'),
      ]),
    },
    {
      id: 'elevation',
      name: 'Site elevation',
      note: sectionDrawing
        ? sectionDrawing.terrainAvailable
          ? 'Approximate public DEM terrain and supported building heights. Not surveyed lidar.'
          : 'Building heights relative to a datum; terrain elevations are unavailable.'
        : 'Open Section to calculate an elevation profile for this boundary.',
      drawing:
        sectionDrawing ||
        text([
          'Terrain elevation: not available',
          'Supported building heights: ' + known.length + ' records',
          'Building height is distinct from ground elevation.',
        ]),
    },
    {
      id: 'view',
      name: 'View',
      note:
        'Selected map layers in ' +
        (scene.is3d ? 'axonometric' : 'plan') +
        ' view. This is not a visibility simulation.',
      drawing: diagramSVG({ ...scene, theme: 'light', title: 'Selected map layers' }),
    },
  ];
  if (scene.climate) {
    let c = climateSeries(scene.climate),
      charts = [
        monthlyGraphic(c.months, 'temperature'),
        windGraphic(c),
        monthlyGraphic(c.months, 'humidity'),
        monthlyGraphic(c.months, 'ghi'),
        sunGraphic(scene.study, scene.date.slice(0, 4)),
      ],
      y = 30,
      body = '';
    for (let i = 0; i < charts.length; i++) {
      let svg = charts[i].match(/<svg[\s\S]*?<\/svg>/)?.[0] || '',
        height = i === 1 || i === 4 ? 235 : 165;
      body +=
        '<text x="10" y="' +
        y +
        '" font-family="Arial" font-size="14" fill="#333">' +
        [
          'Temperature · °C',
          'Wind direction and speed · m/s',
          'Relative humidity · %',
          'Solar radiation · kWh/m²',
          'Sun paths',
        ][i] +
        '</text>' +
        svg.replace(
          '<svg ',
          '<svg x="10" y="' + (y + 8) + '" width="620" height="' + height + '" ',
        );
      y += height + 42;
    }
    result[1].drawing = {
      width: 650,
      height: y,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="650" height="' +
        y +
        '" viewBox="0 0 650 ' +
        y +
        '">' +
        body +
        '</svg>',
    };
    result[1].note =
      scene.climate.station + ' · ' + scene.climate.year + ' · ' + scene.climate.source;
  }
  return result.map((s) => ({
    ...s,
    source:
      s.id === 'climate' && scene.climate
        ? scene.climate.source
        : source.source || 'Imported geometry',
    acquired:
      s.id === 'climate' && scene.climate
        ? scene.climate.acquiredAt || 'Data period ' + scene.climate.year
        : source.acquiredAt || 'Not supplied',
  }));
}
export function composeReport(sections, scene) {
  if (!sections.length) throw Error('Select at least one report section.');
  let y = 100,
    body =
      '<text x="35" y="38" font-size="24">Urban Morphos</text><text x="35" y="66" font-size="13">' +
      esc(scene.study.name + ' · Site report · ' + scene.date) +
      '</text>';
  for (let i = 0; i < sections.length; i++) {
    let s = sections[i],
      d = s.drawing || text(['Weather not available yet.']),
      h = Math.min((d.height * 600) / d.width, 1200);
    body +=
      '<path d="M35 ' +
      y +
      'H665" stroke="#dddddd"/><text x="35" y="' +
      (y + 28) +
      '" font-size="19">' +
      String(i + 1).padStart(2, '0') +
      ' / ' +
      esc(s.name) +
      '</text><svg x="35" y="' +
      (y + 42) +
      '" width="630" height="' +
      h +
      '" viewBox="0 0 ' +
      d.width +
      ' ' +
      d.height +
      '">' +
      d.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') +
      '</svg>';
    y += h + 100;
    for (let line of (s.note + ' Source: ' + s.source + ' Acquired: ' + s.acquired).match(
      /.{1,88}(?:\s|$)/g,
    ) || []) {
      body += '<text x="35" y="' + y + '" font-size="10" fill="#777">' + esc(line) + '</text>';
      y += 16;
    }
    y += 35;
  }
  // Namespace clipping identifiers when repeated map drawings are combined.
  let serial = 0;
  body = body.replace(/<svg[\s\S]*?<\/svg>/g, (svg) => {
    let id = 'report-clip-' + serial++;
    return svg
      .replaceAll('id="site"', 'id="' + id + '"')
      .replaceAll('url(#site)', 'url(#' + id + ')');
  });
  return {
    title: 'Urban Morphos Site Report',
    width: 700,
    height: y + 30,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="' +
      (y + 30) +
      '" viewBox="0 0 700 ' +
      (y + 30) +
      '"><rect width="700" height="' +
      (y + 30) +
      '" fill="white"/><g font-family="Arial" fill="#222">' +
      body +
      '</g></svg>',
  };
}
