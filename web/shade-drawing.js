import { basemapColours } from './basemap-palette.js';
import { scientificPalettes } from './academic-symbology.js';
import { analysisPalettes } from './analysis-palettes.js';
import { solarAt, solarAtDubaiTime } from './map-model.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const shadePalette = ['#ffe650', '#ffae38', '#ff4d62', '#dd36a6', '#22c4cc', '#323c9d'];
export const shadeColour = (f) =>
  f === null
    ? '#b8bec4'
    : shadePalette[
        Math.min(shadePalette.length - 1, Math.max(0, Math.floor(f * shadePalette.length)))
      ];
export const clockLabel = (hour) =>
  String(Math.floor(Math.round(hour * 60) / 60)).padStart(2, '0') +
  ':' +
  String(Math.round(hour * 60) % 60).padStart(2, '0');
const num = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const timeLabel = result => result.timeBasis === 'Asia/Dubai' ? 'Dubai time' : 'solar time';
export function sunPathDome(result, study, selectedHour, { bearing = 0, center = [450, 325], radii = [365, 182] } = {}) {
  const solarFor = result.timeBasis === 'Asia/Dubai' ? solarAtDubaiTime : solarAt;
  const [cx, cy] = center, [rx, ry] = radii;
  const point = (azimuth, altitude = 0) => {
    const az = (azimuth - bearing) * Math.PI / 180, alt = altitude * Math.PI / 180;
    return [cx + rx * Math.cos(alt) * Math.sin(az),
      cy - ry * Math.cos(alt) * Math.cos(az) - Math.min(225, Math.max(170, rx * 0.65)) * Math.sin(alt)];
  };
  const path = points => points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const samples = Array.from({ length: 97 }, (_, i) => solarFor(result.date, 4 + i / 6, study))
    .filter(sun => sun.altitude > 0);
  const current = solarFor(result.date, selectedHour, study);
  const rings = [0.25, 0.5, 0.75, 1].map(f =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${(rx * f).toFixed(1)}" ry="${(ry * f).toFixed(1)}" fill="none" stroke="${f === 1 ? '#54728c' : '#9bb5c9'}" stroke-width="${f === 1 ? 2.8 : 1.5}" vector-effect="non-scaling-stroke"/>`).join('');
  const spokes = Array.from({ length: 12 }, (_, i) => {
    const p = point(i * 30); return `<path d="M${cx} ${cy}L${p[0].toFixed(1)} ${p[1].toFixed(1)}" stroke="#a8c0d0" stroke-width="1.25" vector-effect="non-scaling-stroke"/>`;
  }).join('');
  const ribs = Array.from({ length: 5 }, (_, i) => {
    const az = i * 36;
    const points = Array.from({ length: 25 }, (_, j) => point(az, j * 7.5));
    return `<path d="${path(points)}" fill="none" stroke="#9bb5c9" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  }).join('');
  const sun = point(current.azimuth, Math.max(0, current.altitude));
  const trajectoryPath = path(samples.map(s => point(s.azimuth, s.altitude)));
  const trajectory = samples.length > 1 ? `<path d="${trajectoryPath}" fill="none" stroke="#fff" stroke-width="7" vector-effect="non-scaling-stroke"/><path d="${trajectoryPath}" fill="none" stroke="#ce7400" stroke-width="3.6" vector-effect="non-scaling-stroke"/>` : '';
  const marker = current.altitude > 0 ? `<path d="M${sun[0].toFixed(1)} ${sun[1].toFixed(1)}L${cx} ${cy}" fill="none" stroke="#fff" stroke-width="3.5" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/><path d="M${sun[0].toFixed(1)} ${sun[1].toFixed(1)}L${cx} ${cy}" fill="none" stroke="#ce7400" stroke-width="1.6" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/><circle cx="${sun[0].toFixed(1)}" cy="${sun[1].toFixed(1)}" r="12" fill="#ffb13c" fill-opacity=".27"/><circle cx="${sun[0].toFixed(1)}" cy="${sun[1].toFixed(1)}" r="7" fill="#ffad25" stroke="#fff" stroke-width="2"/>` : '';
  const labels = [[0,'N'],[90,'E'],[180,'S'],[270,'W']].map(([az,label]) => {
    const [x,y] = point(az);
    return `<text x="${x.toFixed(1)}" y="${(y + (y >= cy ? 17 : -7)).toFixed(1)}" text-anchor="middle">${label}</text>`;
  }).join('');
  return `<g data-sun-dome="site" aria-label="Sun path around the selected site model" pointer-events="none">${rings}${spokes}${ribs}${trajectory}${marker}<g font-size="17" font-weight="700" fill="#334b60" stroke="#fff" stroke-width="3" paint-order="stroke">${labels}</g></g>`;
}
export function shadeDrawing(
  p,
  r,
  {
    combined = false,
    coverageOutline = false,
    index = 0,
    colorMode = 'colour',
    projection = 'isometric',
    core = null,
    showCore = true,
    showNetwork = false,
    showDiagnostic = false,
    threshold = 90,
    durationHours = 6,
    bearing = 45, // axonometric: north top-left, east top-right
    theme = 'light',
    palette = 'shade-duration',
    zoom = 1,
    panX = 0,
    panY = 0,
    displayStride = 1,
    lowDetail = false,
    selectedRouteIds = [],
    abRoute = null,
    routeGapPieces = [],
    // compact: drawing is shown as an image (no hover), so drop per-building <title>s and use
    // 0.1 px coordinates. Large sites otherwise produce 7–25 MB of SVG.
    compact = false,
  } = {},
) {
  const fx = compact ? (v) => (Math.round(v * 10) / 10).toString() : (v) => v.toFixed(2);
  const colors = shadePalette,
    paletteColour = (f) =>
      f === null
        ? '#b8bec4'
        : colors[Math.min(colors.length - 1, Math.max(0, Math.floor(f * colors.length)))];
  const width = 900,
    height = 750,
    frame = r.frames[index] || { shadow: [], hour: 12, solar: { altitude: -90, azimuth: 0 } },
    iso = projection === 'isometric',
    rad = (bearing * Math.PI) / 180,
    tilt = (35.264 * Math.PI) / 180;
  const raw = (point, z = 0) =>
    iso
      ? [
          point[0] * Math.cos(rad) - point[1] * Math.sin(rad),
          -(point[0] * Math.sin(rad) + point[1] * Math.cos(rad)) * Math.sin(tilt) -
            z * Math.cos(tilt),
        ]
      : [
          point[0] * Math.cos(rad) - point[1] * Math.sin(rad),
          -(point[0] * Math.sin(rad) + point[1] * Math.cos(rad)),
        ];
  const ringBounds = p.ring.reduce(
    (b, v) => [
      Math.min(b[0], v[0]),
      Math.min(b[1], v[1]),
      Math.max(b[2], v[0]),
      Math.max(b[3], v[1]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const insideBounds = (point) =>
    point[0] >= ringBounds[0] &&
    point[0] <= ringBounds[2] &&
    point[1] >= ringBounds[1] &&
    point[1] <= ringBounds[3];
  const extent = p.ring.map((v) => raw(v));
  for (const b of p.displayBuildings || p.buildings)
    if (b.rings[0].some(insideBounds))
      for (const point of b.rings[0]) extent.push(raw(point, b.height));
  const xx = extent.map((v) => v[0]),
    yy = extent.map((v) => v[1]),
    loX = xx.reduce((a, b) => Math.min(a, b), Infinity),
    hiX = xx.reduce((a, b) => Math.max(a, b), -Infinity),
    loY = yy.reduce((a, b) => Math.min(a, b), Infinity),
    hiY = yy.reduce((a, b) => Math.max(a, b), -Infinity),
    scale = Math.min(810 / (hiX - loX || 1), 450 / (hiY - loY || 1)),
    xy = (point, z = 0) => {
      const q = raw(point, z);
      return [450 + (q[0] - (loX + hiX) / 2) * scale, 325 + (q[1] - (loY + hiY) / 2) * scale];
    };
  const path = (rings) =>
      rings
        .map(
          (ring) =>
            ring
              .map(
                (v, i) =>
                  (i ? 'L' : 'M') +
                  xy(v)
                    .map(fx)
                    .join(' '),
              )
              .join(' ') + 'Z',
        )
        .join(' '),
    multi = (shape) => shape.map((poly) => path(poly)).join(' '),
    id = combined ? 'combined' : 'instant';
  const sitePoints = p.ring.map(point => xy(point));
  const siteX = sitePoints.map(point => point[0]), siteY = sitePoints.map(point => point[1]);
  const siteCenter = [(Math.min(...siteX) + Math.max(...siteX)) / 2,
    (Math.min(...siteY) + Math.max(...siteY)) / 2];
  const siteHalfX = (Math.max(...siteX) - Math.min(...siteX)) / 2;
  const siteHalfY = (Math.max(...siteY) - Math.min(...siteY)) / 2;
  const domeFit = Math.min(1.08, 405 / (siteHalfX || 1), 225 / (siteHalfY || 1));
  const siteRadii = [siteHalfX * domeFit, siteHalfY * domeFit];
  let body =
    '<defs><pattern id="shade-unknown-hatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0M-2 2L2-2M6 10L10 6" stroke="#85929b" stroke-width="1.1"/></pattern><clipPath id="map-frame-' +
    id +
    '"><rect x="15" y="78" width="870" height="490"/></clipPath></defs><g clip-path="url(#map-frame-' +
    id +
    ')"><g data-shade-viewport="true" transform="translate(' +
    panX +
    ' ' +
    panY +
    ') translate(450 335) scale(' +
    zoom +
    ') translate(-450 -335)"><defs><clipPath id="shade-' +
    id +
    '"><path d="' +
    path([p.ring]) +
    '"/></clipPath></defs><g clip-path="url(#shade-' +
    id +
    ')"><path d="' +
    path([p.ring]) +
    '" fill="' +
    (combined && !coverageOutline ? colors[0] : basemapColours.ground) +
    '"/>';
  // The context uses the same surveyed/imported map geometry, never a screenshot substitute.
  if (compact) {
    // Image maps: one path per stroke width instead of one element per street segment.
    const byWidth = new Map();
    for (const route of p.routes) {
      const a = xy(route.a),
        b = xy(route.b),
        w = fx(Math.max(1, (route.width || 2) * scale));
      byWidth.set(w, (byWidth.get(w) || '') + 'M' + fx(a[0]) + ' ' + fx(a[1]) + 'L' + fx(b[0]) + ' ' + fx(b[1]));
    }
    for (const [w, d] of byWidth)
      body += '<path data-map-route-group="true" d="' + d + '" fill="none" stroke="#87938c" stroke-width="' + w + '"/>';
  } else
    for (const route of p.routes) {
      const a = xy(route.a),
        b = xy(route.b);
      body +=
        '<path data-map-route="' +
        esc(route.id) +
        '" d="M' +
        a.join(' ') +
        'L' +
        b.join(' ') +
        '" fill="none" stroke="#87938c" stroke-width="' +
        Math.max(1, (route.width || 2) * scale) +
        '" opacity="1"/>';
    }
  body += '<g data-shadow-coverage="entire-selected-site">';
  if (combined && coverageOutline)
    body += core?.length
      ? '<path data-shade-coverage-outline="2h" d="' +
        multi(core) +
        '" fill="#2982d4" fill-opacity=".22" stroke="#2168bf" stroke-width="2.5" vector-effect="non-scaling-stroke" fill-rule="evenodd" stroke-linejoin="round"><title>Ground receiving at least 2 cumulative hours of shade within the study window</title></path>'
      : '';
  else if (combined)
    body += (r.zones || [])
      .filter((z) => z.hours > 0)
      .map(
        (z) =>
          '<path data-shadow-zone="true" d="' +
          multi(z.shape) +
          '" fill="' +
          (colorMode === 'colour' ? colors[Math.min(5, 1 + Math.floor(z.hours / 2))] : '#454c54') +
          '" fill-opacity="' +
          '1' +
          '" fill-rule="evenodd"><title>' +
          num(z.hours) +
          ' h sampled shade</title></path>',
      )
      .join('');
  else
    body +=
      '<path data-building-shadow="full-area" d="' +
      multi(frame.shadow) +
      '" fill="' +
      (colorMode === 'colour' ? '#323c9d' : '#454c54') +
      '" fill-opacity="1" fill-rule="evenodd"/>';
  body += '</g>';
  if (combined && !coverageOutline && showCore && core?.length)
    body +=
      '<path data-consistent-shade="true" d="' +
      multi(core) +
      '" fill="#126954" fill-opacity="1" stroke="#137c65" stroke-width="1.9" fill-rule="evenodd" stroke-linejoin="round"/>';
  if (showNetwork && showDiagnostic)
    for (const route of p.routes) {
      const a = xy(route.a),
        b = xy(route.b);
      body +=
        '<path d="M' +
        a +
        'L' +
        b +
        '" fill="none" stroke="' +
        (route.diagnosticColor || '#8b9297') +
        '" stroke-width="3.2"><title>' +
        esc(route.name) +
        '</title></path>';
    }
  if (showNetwork && !showDiagnostic)
    for (let j = 0; j < p.points.length; j += displayStride) {
      const sample = p.points[j],
        route = p.routes[sample.route],
        len = Math.hypot(route.b[0] - route.a[0], route.b[1] - route.a[1]),
        dx = (((route.b[0] - route.a[0]) / len) * sample.weight) / 2,
        dy = (((route.b[1] - route.a[1]) / len) * sample.weight) / 2,
        a = xy([sample.point[0] - dx, sample.point[1] - dy]),
        b = xy([sample.point[0] + dx, sample.point[1] + dy]),
        colour =
          showDiagnostic && route.diagnosticColor
            ? route.diagnosticColor
            : combined
              ? paletteColour(r.pointValues[j].fraction)
              : r.pointValues[j].mask[index]
                ? '#087f75'
                : '#e79731';
      body +=
        '<path d="M' +
        a.join(' ') +
        'L' +
        b.join(' ') +
        '" stroke="' +
        colour +
        '" stroke-width="3.2" fill="none"><title>' +
        esc(route.name) +
        ' · ' +
        num(r.pointValues[j].hours) +
        ' h shade</title></path>';
    }
  if (showNetwork) {
    const gap = r.spatialGapByTime?.[index];
    for (const piece of gap?.pieces || []) {
      const a = xy(piece.a),
        b = xy(piece.b);
      body +=
        '<path data-spatial-sun-gap="true" d="M' +
        a.join(' ') +
        'L' +
        b.join(' ') +
        '" stroke="#d55e00" stroke-width="5" fill="none"><title>Longest connected sun-exposed run at this time: ' +
        num(gap.metres) +
        ' m</title></path>';
    }
  }
  if (combined && !coverageOutline)
    body +=
      '<path data-selected-shadow="' +
      index +
      '" d="' +
      multi(frame.shadow) +
      '" fill="none" fill-rule="evenodd" stroke="#ff5a5a" stroke-width="1.25" stroke-linejoin="round"/>';
  for (const piece of routeGapPieces) {
    const a = xy(piece.a),
      b = xy(piece.b);
    body +=
      '<path data-route-exposed-gap="true" d="M' +
      a +
      'L' +
      b +
      '" fill="none" stroke="#ad603e" stroke-width="6"><title>Longest connected exposed stretch on selected route</title></path>';
  }
  for (const route of p.routes.filter((r) => selectedRouteIds.includes(r.id))) {
    const a = xy(route.a),
      b = xy(route.b);
    body +=
      '<path data-selected-route="' +
      esc(route.id) +
      '" d="M' +
      a +
      'L' +
      b +
      '" fill="none" stroke="#ff5a5a" stroke-width="3"/>';
  }
  body +=
    '</g><path d="' +
    path([p.ring]) +
    '" fill="none" stroke="#ff5a5a" stroke-dasharray="5 5" stroke-width="1.2"/>';
  // Buildings use the supported height only; missing-height footprints stay flat and dashed.
  const order = (p.displayBuildings || p.buildings)
    .filter((b) => b.rings[0].some(insideBounds))
    .sort((a, b) => xy(a.rings[0][0])[1] - xy(b.rings[0][0])[1]);
  for (const b of order) {
    if (iso && b.height > 0 && !lowDetail) {
      const walls = [];
      b.rings.forEach((ring, ringIndex) => {
        // Walls facing away from the viewer are always hidden inside the closed solid; skip them.
        let area = 0;
        for (let j = 1; j < ring.length; j++) area += ring[j - 1][0] * ring[j][1] - ring[j][0] * ring[j - 1][1];
        const outward = (area >= 0 ? 1 : -1) * (ringIndex ? -1 : 1);
        for (let j = 1; j < ring.length; j++) {
          const a = ring[j - 1],
            c = ring[j],
            nx = (c[1] - a[1]) * outward,
            ny = -(c[0] - a[0]) * outward;
          // Viewer-facing walls have an outward normal pointing towards decreasing rotated y.
          if (nx * Math.sin(rad) + ny * Math.cos(rad) > 0) continue;
          const points = [
            xy(a, b.baseHeight || 0),
            xy(c, b.baseHeight || 0),
            xy(c, b.height),
            xy(a, b.height),
          ];
          walls.push({
            depth: (points[0][1] + points[1][1]) / 2,
            d: 'M' + points.map((v) => fx(v[0]) + ' ' + fx(v[1])).join('L') + 'Z',
            fill:
              (c[0] - a[0]) * 0.6 + (c[1] - a[1]) * 0.8 > 0 ? '#94a1ad' : basemapColours.buildingEdge,
          });
        }
      });
      walls.sort((a, b) => a.depth - b.depth);
      // Consecutive walls of the same colour become one path: identical paint order and result.
      for (let j = 0; j < walls.length; ) {
        let d = '',
          k = j;
        while (k < walls.length && walls[k].fill === walls[j].fill) d += walls[k++].d;
        body += '<path d="' + d + '" fill="' + walls[j].fill + '" stroke="none"/>';
        j = k;
      }
    }
    const roof = b.rings
      .map(
        (ring) =>
          ring
            .map(
              (v, i) =>
                (i ? 'L' : 'M') +
                xy(v, iso ? b.height : 0)
                  .map(fx)
                  .join(' '),
            )
            .join(' ') + 'Z',
      )
      .join(' ');
    body +=
      '<path d="' +
      roof +
      '" fill="' +
      basemapColours.building +
      '" fill-rule="evenodd" stroke="none"' +
      (compact
        ? '/>'
        : '><title>' +
          (b.height ? num(b.height) + ' m' : 'Unknown height / excluded occluder') +
          ' · ' +
          esc(b.method) +
          '</title></path>');
  }
  if(abRoute){if(abRoute.path?.length)body+='<path data-ab-walking-route="true" d="'+abRoute.path.map((v,i)=>(i?'L':'M')+xy(v).join(' ')).join(' ')+'" fill="none" stroke="#b13e48" stroke-width="'+3/zoom+'" vector-effect="non-scaling-stroke"/>';for(const endpoint of abRoute.points||[]){const pos=xy(endpoint.point);body+='<g data-ab-endpoint="'+endpoint.id+'" data-ab-x="'+endpoint.point[0]+'" data-ab-y="'+endpoint.point[1]+'" transform="translate('+pos.join(' ')+')" role="button" tabindex="0" aria-label="Drag walking point '+endpoint.id.toUpperCase()+'" style="cursor:grab;touch-action:none"><circle r="'+12/zoom+'" fill="#c54f53" stroke="white" stroke-width="'+2/zoom+'"/><text text-anchor="middle" y="'+4/zoom+'" font-size="'+13/zoom+'" font-weight="700" fill="white">'+endpoint.id.toUpperCase()+'</text></g>';}}
  const northA = xy([0, 0]),
    northB = xy([0, 100]),
    angle = Math.atan2(northB[1] - northA[1], northB[0] - northA[0]);
  body += (combined || !iso ? '' : sunPathDome(r, p.study, frame.hour, {bearing, center: siteCenter, radii: siteRadii})) +
    '</g></g>';
  const legendY = 606;
  body +=
    '<path d="M30 580H870" stroke="#e1e6e1"/><text x="30" y="' +
    legendY +
    '" font-size="17" font-weight="600">' +
    (combined
      ? coverageOutline
        ? 'Cumulative shade coverage · at least 2 hours'
        : colorMode === 'grey'
          ? 'Building shade across the selected site'
          : 'Accumulated building shade across the site'
      : 'Shade at ' + clockLabel(frame.hour) + ' ' + timeLabel(r)) +
    '</text>';
  if (combined && coverageOutline) {
    body +=
      '<rect x="30" y="626" width="30" height="18" fill="#2982d4" fill-opacity=".22" stroke="#2168bf" stroke-width="2"/><text x="74" y="640" font-size="16">≥2 h cumulative shade</text><text x="870" y="640" text-anchor="end" font-size="15">Study window · ' +
      clockLabel(r.window.start) +
      '–' +
      clockLabel(r.window.end) +
      ' ' + timeLabel(r) + '</text><text x="30" y="669" font-size="14">Merged boundary of qualifying open ground; building footprints and courtyard holes are preserved.</text>';
  } else if (combined) {
    body +=
      colors
        .map(
          (colour, i) =>
            '<rect x="' +
            (30 + (i * 468) / colors.length) +
            '" y="621" width="' +
            468 / colors.length +
            '" height="15" fill="' +
            (colorMode === 'grey' && !showNetwork ? '#454c54' : colour) +
            '"' +
            (colorMode === 'grey' && !showNetwork ? ' fill-opacity="1"' : '') +
            '/><text x="' +
            (30 + (i * 468) / colors.length) +
            '" y="649" font-size="15">' +
            ['0 h', '&gt;0–&lt;2 h', '2–&lt;4 h', '4–&lt;6 h', '6–&lt;8 h', '≥8 h'][i] +
            '</text>',
        )
        .join('') +
      '<text x="498" y="649" font-size="15">Duration</text><text x="30" y="670" font-size="15">' +
      (colorMode === 'grey'
        ? 'Grey intensity = shade duration on all open ground, not only pathways.'
        : 'Duration classes: no shade, &gt;0–&lt;2, 2–&lt;4, 4–&lt;6, 6–&lt;8 and ≥8 hours.') +
      '</text>';
    body +=
      '<path d="M560 627h27" stroke="#ff5a5a" stroke-width="1.25"/><text x="595" y="632" font-size="15">Selected ' +
      clockLabel(frame.hour) +
      '</text><g' +
      (!showCore ? ' display="none"' : '') +
      '><rect x="560" y="645" width="25" height="15" fill="#126954" fill-opacity="1" stroke="#137c65"/><text x="595" y="655" font-size="15">' +
      (threshold === -2
        ? '≥' + durationHours + ' h in this window'
        : threshold === -1
          ? 'Highest duration'
          : threshold === 100
            ? 'All study times'
            : '≥' + threshold + '% daylight') +
      '</text></g>';
  } else
    body +=
      '<rect x="590" y="622" width="25" height="15" fill="' +
      (colorMode === 'colour' ? '#323c9d' : '#454c54') +
      '" fill-opacity="1"/><text x="625" y="635" font-size="16">Building shadow</text><g' +
      (!showNetwork ? ' display="none"' : '') +
      '><path d="M30 630h28" stroke="#087f75" stroke-width="4"/><text x="68" y="635" font-size="16">Shaded route</text><path d="M260 630h28" stroke="#e79731" stroke-width="4"/><text x="298" y="635" font-size="16">Sun-exposed route</text></g><text x="30" y="663" font-size="15">Sun altitude ' +
      num(frame.solar.altitude) +
      '° · azimuth ' +
      num(frame.solar.azimuth) +
      '° · ' +
      (frame.solar.altitude > 0 ? 'daylight' : 'sun below horizon; excluded from duration') +
      '</text>';
  if (selectedRouteIds.length)
    body +=
      '<path d="M30 684h22" stroke="#ff5a5a" stroke-width="3"/><text x="60" y="688" font-size="10">Selected mapped path</text><path d="M260 684h22" stroke="#ad603e" stroke-width="5"/><text x="290" y="688" font-size="10">Longest connected exposed stretch at this time</text>';
  if (!iso) {
    const nominal = 100 / (scale * zoom),
      power = 10 ** Math.floor(Math.log10(nominal)),
      metres =
        [1, 2, 5, 10]
          .map((v) => v * power)
          .filter((v) => v <= nominal)
          .at(-1) || power,
      len = metres * scale * zoom;
    body +=
      '<path data-map-scale="true" d="M750 707h' +
      len +
      'm-' +
      len +
      ' -3v6m' +
      len +
      ' -6v6" stroke="#273d35" fill="none"/><text x="750" y="699" font-size="11">' +
      metres +
      ' m</text>';
  }
  const title = combined ? 'Full-site combined shadows' : 'Full-site building shadows',
    subtitle =
      p.study.name +
      ' · ' +
      r.date +
      ' · ' +
      (iso ? 'Axonometric' : 'Plan') +
      ' · ' +
      clockLabel(r.window?.start ?? 6) +
      '–' +
      clockLabel(r.window?.end ?? 18) +
      ' ' + timeLabel(r);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="750" viewBox="0 0 900 750" role="img" aria-label="' +
    title +
    '"><rect width="900" height="750" fill="#fff"/><g font-family="Geist,Arial,sans-serif" fill="#273d35"><text x="30" y="37" font-size="23" font-weight="600">' +
    title +
    '</text><text x="30" y="62" font-size="15" fill="#64766d">' +
    clockLabel(r.window.start) +
    '–' +
    clockLabel(r.window.end) +
    ' ' + timeLabel(r) + '</text><text x="870" y="35" text-anchor="end" font-size="15" fill="#64766d">' +
    esc(p.study.name + ' · ' + r.date) +
    '</text><text x="870" y="62" text-anchor="end" font-size="15" fill="#64766d">' +
    (iso ? 'Axonometric' : 'Plan') +
    '</text>' +
    body +
    '<desc>' +
    esc(p.source.source || 'Imported geometry') +
    '</desc></g></svg>';
  const dark = {
    '#fff': '#1e1e1e',
    [basemapColours.ground]: '#272727',
    '#273d35': '#e9e9e9',
    '#64766d': '#aaa',
    '#e3e7e3': '#929292',
    '#b5bcbc': '#666',
    '#c9cecc': '#777',
    '#f0f0ed': '#444',
    '#444a4c': '#c4ccd4',
    '#60676a': '#c4ccd4',
    '#454c54': '#c4ccd4',
    '#323c9d': '#74add1',
  };
  return {
    title,
    width,
    height,
    studyDate: r.date,
    studyWindow: [r.window.start, r.window.end],
    metricDenominator: combined
      ? 'Shade duration / selected daylight study window; Sp eligible line length (m), Sg open ground (m²)'
      : 'Instantaneous ground shadow; pedestrian overlay, when enabled, uses eligible line length (m)',
    groundMapping:{centerX:(loX+hiX)/2,centerY:(loY+hiY)/2,scale,bearing:rad,tilt:iso?Math.sin(tilt):1,zoom,panX,panY},
    cartography: {
      projection: iso ? 'isometric' : 'plan',
      metersPerUnit: 1 / (scale * zoom),
      northAngle: (angle * 180) / Math.PI + 90,
    },
    svg: theme === 'dark' ? svg.replace(/#[0-9a-f]{3,8}\b/gi, (c) => dark[c] || c) : svg,
  };
}
export function linkedShadeDrawing(left, right) {
  return {
    title: 'Building shade and pedestrian exposure',
    studyDate: left.studyDate,
    studyWindow: left.studyWindow,
    width: 1800,
    height: 750,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="750" viewBox="0 0 1800 750"><g>' +
      left.svg.replace('<svg ', '<svg x="0" y="0" ') +
      '</g><g>' +
      right.svg.replace('<svg ', '<svg x="900" y="0" ') +
      '</g></svg>',
  };
}
export function shadeChartDrawing(p, results) {
  let y = 85,
    body = '';
  for (const r of results) {
    body +=
      '<text x="35" y="' +
      y +
      '" font-size="18">' +
      r.date +
      ' · ' +
      num(r.meanFraction === null ? null : r.meanFraction * 100) +
      '% shaded pedestrian length-time</text>';
    y += 35;
    for (const g of r.streetGroups) {
      body +=
        '<text x="35" y="' +
        y +
        '" font-size="16">' +
        esc(g.orientation) +
        '</text><rect x="130" y="' +
        (y - 13) +
        '" width="' +
        400 * (g.fraction || 0) +
        '" height="16" fill="' +
        shadeColour(g.fraction) +
        '"/><text x="550" y="' +
        y +
        '" font-size="16">' +
        num(g.fraction === null ? null : g.fraction * 100) +
        '% · H/W ' +
        num(g.hwMin, 2) +
        '–' +
        num(g.hwMax, 2) +
        '</text>';
      y += 30;
    }
    y += 30;
  }
  return {
    title: 'Seasonal shade comparisons',
    studyDate: results.map((r) => r.date).join(', '),
    studyWindow: p.settings.studyWindow,
    width: 850,
    height: y + 70,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="850" height="' +
      (y + 70) +
      '" viewBox="0 0 850 ' +
      (y + 70) +
      '"><rect width="850" height="' +
      (y + 70) +
      '" fill="white"/><g font-family="Geist,Arial,sans-serif" fill="#273d35"><text x="35" y="35" font-size="23">' +
      esc(p.study.name) +
      ' · seasonal shade comparison</text>' +
      body +
      '<text x="35" y="' +
      (y + 30) +
      '" font-size="11">Length-weighted daylight samples; observed associations, not validated design recommendations.</text></g></svg>',
  };
}
