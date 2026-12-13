import { basemapColours as B } from './basemap-palette.js';
import { robustCoverageUnion } from './shade-coverage-union.js';
import { activeLegend } from './legends.js';
import { project, area, median } from './geometry.js';
import { contains, boundaryArea, clipSegment } from './boundary.js';
import {
  buildingUse,
  useColors,
  landColor,
  roadColor,
  isGreen,
  isTransit,
  ageYear,
} from './classification.js';
import { sun, occluders, shadeAt } from './solar.js';
const baseLandColor = (p) =>
  /golf/.test(p.leisure || '')
    ? B.golf
    : /wood|forest/.test(p.landuse || p.natural || '')
      ? B.wood
      : isGreen(p)
        ? B.park
        : B.ground;
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const plateDefinitions = [
  ['base', 'Base map'],
  ['buildings', 'Building footprints'],
  ['use', 'Building use'],
  ['age', 'Building age'],
  ['height', 'Building height'],
  ['area', 'Footprint sizes'],
  ['orientation', 'Building directions'],
  ['zoning', 'Planning / zoning'],
  ['green', 'Green spaces'],
  ['trees', 'Mapped trees'],
  ['facilities', 'Public facilities'],
  ['roads', 'Road hierarchy'],
  ['transit', 'Transit locations'],
  ['walk', 'Pedestrian network'],
  ['blocks', 'Block structure'],
  ['density', 'Building density'],
  ['terrain', 'Terrain'],
  ['slope', 'Slope'],
  ['plots', 'Plot size'],
  ['sun-hours', 'Solar availability'],
  ['sky-view', 'Sky-view estimate'],
  ['wind', 'Station wind rose'],
  ['temperature', 'Monthly temperature'],
  ['humidity', 'Monthly humidity'],
  ['radiation', 'Monthly solar radiation'],
];
export function computeEnvironmentalGrid(state) {
  let b = state.boundary,
    o = state.study.center;
  if (!b) return null;
  const ring = b.map((p) => project(p, o)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    step = Math.max(maxX - minX, maxY - minY) / 12,
    buildings = occluders(state.data.features, true),
    suns = Array.from({ length: 13 }, (_, i) => sun(state.date, i + 6, state.study)),
    cells = [];
  for (let x = minX + step / 2; x < maxX; x += step)
    for (let y = minY + step / 2; y < maxY; y += step) {
      if (
        !contains([x, y], ring) ||
        buildings.some(
          (b) => contains([x, y], b.ring) && !(b.holes || []).some((h) => contains([x, y], h)),
        )
      )
        continue;
      let hours = suns.filter((s) => s.altitude > 0 && !shadeAt([x, y], s, buildings)).length,
        svf = 0;
      for (let i = 0; i < 16; i++) {
        let d = [Math.sin((i * Math.PI) / 8), Math.cos((i * Math.PI) / 8)],
          horizon = 0;
        for (let bb of buildings) {
          if (!bb.height) continue;
          let span = clipSegment([x, y], [x + d[0] * 500, y + d[1] * 500], bb.ring);
          for (let seg of span) {
            let dist = Math.max(1, seg.lo * 500);
            horizon = Math.max(horizon, Math.atan2(bb.height, dist));
          }
        }
        svf += Math.cos(horizon) ** 2 / 16;
      }
      cells.push({ x, y, size: step, hours, svf });
    }
  return {
    cells,
    method:
      '12×12 sampling grid; hourly 06–18 solar rays; 16-direction geometric sky horizon; heights from tags/levels only',
    date: state.date,
    boundary: structuredClone(state.boundary),
  };
}
function frame(state) {
  let pts = state.boundary.map((p) => project(p, state.study.center)),
    xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    scale = 440 / Math.max(maxX - minX, maxY - minY),
    ox = 36 + (440 - (maxX - minX) * scale) / 2,
    oy = 36 + (440 - (maxY - minY) * scale) / 2;
  const xy = (p) => [ox + (p[0] - minX) * scale, oy + (maxY - p[1]) * scale],
    geo = (p) => xy(project(p, state.study.center));
  return { xy, geo, scale, pts, minX, maxX, minY, maxY };
}
function polygon(f, fr, color) {
  let path = f.geometry.coordinates
    .map(
      (r) =>
        r
          .map(
            (p, i) =>
              `${i ? 'L' : 'M'}${fr
                .geo(p)
                .map((v) => v.toFixed(2))
                .join(' ')}`,
          )
          .join(' ') + ' Z',
    )
    .join(' ');
  return `<path d="${path}" fill="${color}" fill-rule="evenodd" stroke="#fff" stroke-width=".65"></path>`;
}
function line(f, fr, color, width = 1.4) {
  return `<polyline points="${f.geometry.coordinates
    .map((p) =>
      fr
        .geo(p)
        .map((x) => x.toFixed(2))
        .join(','),
    )
    .join(' ')}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
}
export function createPlate(id, state) {
  let title = plateDefinitions.find((x) => x[0] === id)?.[1] || id,
    legend = [],
    status = 'Detected',
    note = 'Selected site geometry / OpenStreetMap',
    content = '',
    available = true;
  if (!state.boundary)
    return { title, status: 'No Data', note: 'Select a site', legend: [], svg: '' };
  let fr = frame(state),
    fs = state.data.features,
    bs = fs.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon'),
    roads = fs.filter((f) => f.properties.kind === 'road' && f.geometry.type === 'LineString'),
    boundary = state.boundary.map((p) => fr.geo(p).join(',')).join(' '),
    draw = (list, color) =>
      list
        .map((f) =>
          f.geometry.type === 'Polygon'
            ? polygon(f, fr, typeof color === 'function' ? color(f.properties) : color)
            : f.geometry.type === 'LineString'
              ? line(f, fr, typeof color === 'function' ? color(f.properties) : color)
              : `<circle cx="${fr.geo(f.geometry.coordinates)[0]}" cy="${fr.geo(f.geometry.coordinates)[1]}" r="3" fill="${typeof color === 'function' ? color(f.properties) : color}"/>`,
        )
        .join('');
  if (id === 'land-cover') {
    title = 'Biophysical land cover';
    const covers = fs.filter(
        (f) =>
          f.properties.kind === 'building' ||
          f.properties.kind === 'water' ||
          f.properties.natural ||
          f.properties.surface ||
          f.properties.landcover ||
          f.properties.category,
      ),
      category = (p) => {
        const value = String(
          p.category || p.landcover || p.natural || p.surface || '',
        ).toLowerCase();
        if (p.kind === 'water' || /water/.test(value)) return ['Water', '#80aebc'];
        if (/tree|wood|forest/.test(value)) return ['Mapped tree cover', '#739a7b'];
        if (/grass|shrub|vegetation|soil|sand|earth|gravel/.test(value))
          return ['Mapped pervious / bare ground', '#c7b987'];
        if (p.kind === 'building' || /built|asphalt|concrete|pav/.test(value))
          return ['Built-up / hard surface', '#8e9698'];
        return ['Unclassified surface', '#eceee9'];
      };
    content = draw(covers, (p) => category(p)[1]);
    legend = [
      ...new Map(
        covers
          .map((f) => category(f.properties))
          .map(([label, color]) => [label, { label, color }]),
      ).values(),
    ];
    note =
      'Biophysical mapped surface classes only; functional land use is not a surface-cover measurement. Unknown surfaces remain explicit. Source coverage/overlap is not a complete surface survey.';
  } else if (id === 'current') {
    let layer = state.activeLayer;
    content = draw(
      (state.visibleFeatures || fs).filter((f) => f.properties.kind === layer),
      (p) =>
        layer === 'road'
          ? p.roadColor
          : layer === 'landuse'
            ? p.landColor
            : layer === 'water'
              ? '#83b6cf'
              : layer === 'activity'
                ? '#bd8050'
                : p.color || '#547b96',
    );
    if (layer === 'road' && state.metric === 'exposure' && state.g)
      content = state.g.edges
        .map((e) =>
          line(
            { geometry: { coordinates: e.coords } },
            fr,
            e.exposure < 0.5 ? '#507c67' : '#cc874f',
            1.5,
          ),
        )
        .join('');
    if (layer === 'shade') content = draw(state.shadeFeatures || [], '#48655f');
    if (state.routes) {
      for (let k of ['a', 'b'])
        for (let e of state.routes[k]?.path || [])
          content += line(
            { geometry: { coordinates: e.coords } },
            fr,
            k === 'a' ? '#365d6f' : '#cf8347',
            3,
          );
    }
    legend = activeLegend(layer, state.metric, state.clusterResult);
    if (state.proposalFeatures?.length) {
      content += draw(state.proposalFeatures, (p) => p.color || '#4aab86');
      legend.push({ label: 'Proposed addition / removal', color: '#4aab86' });
    }
    title = (state.metricLabel || 'Current map') + ' / ' + (state.scenarioName || 'Existing site');
    note =
      'Active analytical geometry / ' +
      (state.scenarioName || 'existing site') +
      '; vector export.';
  } else if (id === 'base') {
    content =
      draw(
        fs.filter((f) => f.properties.kind === 'landuse'),
        baseLandColor,
      ) +
      draw(
        fs.filter((f) => f.properties.kind === 'water'),
        B.water,
      ) +
      draw(roads, B.road) +
      draw(bs, B.building);
    legend = [
      { label: 'Building', color: B.building },
      { label: 'Water', color: B.water },
      { label: 'Mapped land use', color: B.park },
    ];
    note = 'Vector context from site geometry; live OpenFreeMap basemap is in the map view.';
  } else if (id === 'buildings') {
    content = draw(bs, '#333d49');
    legend = [{ label: 'Inside footprint area', color: '#333d49' }];
    note = `${bs.length} clipped footprint / part units; boundary pieces included.`;
  } else if (id === 'area') {
    const colors = ['#d6dcc3', '#adbc93', '#7e9a75', '#476c59'];
    content = draw(
      bs,
      (p) =>
        colors[
          p.metrics.area.value > 2500
            ? 3
            : p.metrics.area.value > 800
              ? 2
              : p.metrics.area.value > 300
                ? 1
                : 0
        ],
    );
    legend = ['0-300 m²', '300-800 m²', '800-2500 m²', 'Over 2500 m²'].map((label, i) => ({
      label,
      color: colors[i],
    }));
    note = 'Inside-boundary footprint areas; partial building pieces are included.';
  } else if (id === 'orientation') {
    const colors = ['#527564', '#c69758', '#7989a3', '#a47370', '#8d9460'];
    content = draw(
      bs,
      (p) => colors[Math.min(4, Math.floor((p.metrics.orientation?.value || 0) / 36))],
    );
    legend = colors.map((color, i) => ({ label: i * 36 + '-' + (i + 1) * 36 + ' degrees', color }));
    note =
      'Axial bearing of the longest footprint edge. This does not establish entrance direction or street frontage.';
  } else if (id === 'use') {
    content = draw(bs, (p) => useColors[buildingUse(p)]);
    legend = Object.entries(useColors)
      .filter(([k]) => bs.some((f) => buildingUse(f.properties) === k))
      .map(([label, color]) => ({ label, color }));
    note = 'Mapped building use; unknown categories are retained.';
  } else if (id === 'age') {
    let values = bs.map((f) => ageYear(f.properties)).filter(Number.isFinite);
    content = draw(bs, (p) => {
      let y = ageYear(p);
      return y === null
        ? '#dbdee3'
        : y < 1980
          ? '#aa806d'
          : y < 2000
            ? '#c7a27e'
            : y < 2015
              ? '#dbc598'
              : '#92b3b0';
    });
    legend = [
      { label: '<1980', color: '#aa806d' },
      { label: '1980–1999', color: '#c7a27e' },
      { label: '2000–2014', color: '#dbc598' },
      { label: '2015+', color: '#92b3b0' },
      { label: 'Unknown', color: '#dbdee3' },
    ];
    if (!values.length) {
      status = 'No Data';
      note = 'No building-age tags or authoritative age records loaded.';
    } else note = values.length + ' units with mapped construction year.';
  } else if (id === 'height') {
    let list = bs;
    content = draw(list, (p) =>
      p.heightProxy
        ? '#dbdee3'
        : p.displayHeight < 12
          ? '#c3d1df'
          : p.displayHeight < 35
            ? '#87a8c5'
            : p.displayHeight < 75
              ? '#527da6'
              : '#244b75',
    );
    legend = [
      { label: '<12 m', color: '#c3d1df' },
      { label: '12–35 m', color: '#87a8c5' },
      { label: '35–75 m', color: '#527da6' },
      { label: '≥75 m', color: '#244b75' },
      { label: 'Unsupported height', color: '#dbdee3' },
    ];
    status = 'Inferred';
    note = 'Tags + automatic floors × 4 m. Visual proxies excluded from height classification.';
  } else if (id === 'zoning') {
    let list = fs.filter((f) => f.properties.kind === 'zoning');
    if (list.length) {
      content = draw(list, (p) => p.color || '#a7b8cd');
      legend = [{ label: 'Imported zoning', color: '#a7b8cd' }];
      note = 'User-supplied zoning; source and currency must be audited.';
    } else {
      available = false;
      status = 'No Data';
      note = 'Load legally accessible local planning polygons; OSM land use is not zoning.';
    }
  } else if (id === 'green') {
    content = draw(
      fs.filter((f) => isGreen(f.properties)),
      '#8faf83',
    );
    legend = [{ label: 'Mapped green space', color: '#8faf83' }];
    note = 'Mapped green land cover only; not detected canopy.';
  } else if (id === 'trees') {
    let list = fs.filter((f) => f.properties.kind === 'tree');
    content = draw(list, '#547f55');
    legend = [{ label: 'Mapped tree location', color: '#547f55' }];
    note = 'OSM tree points, not a complete canopy inventory.';
    if (!list.length) {
      available = false;
      status = 'No Data';
    }
  } else if (id === 'facilities') {
    content = draw(
      fs.filter((f) => f.properties.amenity),
      '#7c9fc3',
    );
    legend = [{ label: 'Mapped amenities', color: '#7c9fc3' }];
  } else if (id === 'roads') {
    content = draw(roads, roadColor);
    legend = [
      { label: 'Primary', color: '#c17867' },
      { label: 'Secondary', color: '#d7b665' },
      { label: 'Local', color: '#8b96a6' },
      { label: 'Footway/path', color: '#679887' },
    ];
    note = 'Highway tags; widths remain No Data where unavailable.';
  } else if (id === 'transit') {
    content = draw(
      fs.filter((f) => isTransit(f.properties)),
      '#a978a8',
    );
    legend = [{ label: 'Mapped transit stops', color: '#a978a8' }];
    note = 'Mapped station/stop locations; no live schedules.';
  } else if (id === 'walk') {
    content = state.g
      ? state.g.edges
          .map((e) => line({ geometry: { coordinates: e.coords } }, fr, '#679887', 1.5))
          .join('')
      : '';
    legend = [{ label: 'Provisional walking network', color: '#679887' }];
    note = 'Foot access tags and shared OSM nodes; crossings require audit.';
  } else if (id === 'blocks' || id === 'plots') {
    let list = fs.filter((f) => f.properties.kind === (id === 'blocks' ? 'block' : 'plot'));
    if (list.length) {
      content = draw(list, '#adc0d5');
      legend = [{ label: 'Imported boundary', color: '#adc0d5' }];
      note = 'Imported boundaries; review source and definition.';
    } else {
      status = 'No Data';
      available = false;
      note =
        id === 'plots'
          ? 'Cadastral plots are not openly loaded for this site.'
          : 'No audited block polygons loaded. Road-ring faces require the geometry service.';
    }
  } else if (id === 'density') {
    let cells = 8,
      dx = (fr.maxX - fr.minX) / cells,
      dy = (fr.maxY - fr.minY) / cells,
      counts = Array(cells * cells).fill(0);
    for (let f of bs) {
      let p = f.properties.ring.slice(0, -1),
        x = p.reduce((s, q) => s + q[0], 0) / p.length,
        y = p.reduce((s, q) => s + q[1], 0) / p.length,
        ix = Math.min(cells - 1, Math.max(0, Math.floor((x - fr.minX) / dx))),
        iy = Math.min(cells - 1, Math.max(0, Math.floor((y - fr.minY) / dy)));
      counts[iy * cells + ix]++;
    }
    let max = Math.max(1, ...counts);
    for (let y = 0; y < cells; y++)
      for (let x = 0; x < cells; x++) {
        let p = fr.xy([fr.minX + x * dx, fr.minY + (y + 1) * dy]),
          n = counts[y * cells + x];
        content += `<rect x="${p[0]}" y="${p[1]}" width="${dx * fr.scale}" height="${dy * fr.scale}" fill="${n ? '#416e9b' : '#f1f3f6'}" fill-opacity="${n ? 0.2 + (0.8 * n) / max : 1}"/>`;
      }
    legend = [
      { label: 'Higher unit density', color: '#416e9b' },
      { label: 'No footprint centre', color: '#f1f3f6' },
    ];
    note = `8×8 centroid-count grid; maximum ${max} units/cell. Not FAR or population density.`;
  } else if (id === 'terrain' || id === 'slope') {
    let grid = state.terrain;
    if (!grid) {
      available = false;
      status = 'No Data';
      note = 'Load free global terrain tiles for this site; no US-only lidar source is specified.';
    } else {
      let field = id === 'terrain' ? 'elevation' : 'slope',
        vals = grid.cells.map((c) => c[field]).filter(Number.isFinite),
        lo = Math.min(...vals),
        hi = Math.max(...vals);
      status = 'Inferred';
      for (let c of grid.cells) {
        if (!Number.isFinite(c[field])) continue;
        let p = fr.xy([c.x - c.size / 2, c.y + c.size / 2]),
          v = (c[field] - lo) / (hi - lo || 1);
        content +=
          '<rect x="' +
          p[0] +
          '" y="' +
          p[1] +
          '" width="' +
          c.size * fr.scale +
          '" height="' +
          c.size * fr.scale +
          '" fill="hsl(' +
          (210 - 180 * v) +
          ',35%,' +
          (78 - 30 * v) +
          '%)"/>';
      }
      legend = [
        { label: lo.toFixed(1) + (id === 'terrain' ? ' m' : '°'), color: 'hsl(210,35%,78%)' },
        { label: hi.toFixed(1) + (id === 'terrain' ? ' m' : '°'), color: 'hsl(30,35%,48%)' },
      ];
      note = grid.source + '; ' + grid.method;
    }
  } else if (id === 'sun-hours' || id === 'sky-view') {
    let grid = state.environment;
    if (!grid) {
      available = false;
      status = 'Not calculated';
      note = 'Use Calculate solar / sky-view after loading the site.';
    } else {
      status = 'Inferred';
      for (let c of grid.cells) {
        let p = fr.xy([c.x - c.size / 2, c.y + c.size / 2]),
          v = id === 'sun-hours' ? c.hours / 13 : c.svf;
        content += `<rect x="${p[0]}" y="${p[1]}" width="${c.size * fr.scale}" height="${c.size * fr.scale}" fill="hsl(${35 + 175 * (1 - v)},45%,${40 + 35 * v}%)"/>`;
      }
      legend =
        id === 'sun-hours'
          ? [
              { label: '0 h', color: 'hsl(210,45%,40%)' },
              { label: '6 h', color: 'hsl(129,45%,56%)' },
              { label: '13 h maximum sampled', color: 'hsl(35,45%,75%)' },
            ]
          : [
              { label: 'Lower visible sky', color: 'hsl(210,45%,40%)' },
              { label: 'Open sky', color: 'hsl(35,45%,75%)' },
            ];
      note = grid.method + '; unsupported-height proxies excluded.';
    }
  } else if (['temperature', 'humidity', 'radiation'].includes(id)) {
    let c = state.climate;
    if (!c?.rows) {
      available = false;
      status = 'No Data';
      note = 'Load an EPW to calculate monthly weather.';
    } else {
      let field = id === 'temperature' ? 'temperature' : id === 'humidity' ? 'humidity' : 'ghi',
        unit = id === 'temperature' ? '°C' : id === 'humidity' ? '% RH' : 'W/m²',
        values = Array.from({ length: 12 }, (_, i) => {
          let a = c.rows.filter((r) => r.month === i + 1 && r[field] !== null).map((r) => r[field]);
          return a.length ? a.reduce((a, b) => a + b, 0) / a.length : null;
        }),
        max = Math.max(1, ...values.filter(Number.isFinite));
      content = '<path d="M 45 70 L 45 425 L 480 425" stroke="#667684" fill="none"/>';
      for (let [i, v] of values.entries()) {
        if (v === null) continue;
        let x = 54 + i * 35,
          h = Math.max(0, (v / max) * 300);
        content += `<rect x="${x}" y="${420 - h}" width="25" height="${h}" fill="#547b96"/><text x="${x + 12}" y="${413 - h}" text-anchor="middle" font-family="Arial" font-size="10">${v.toFixed(1)}</text><text x="${x + 12}" y="445" text-anchor="middle" font-family="Arial" font-size="11">${i + 1}</text>`;
      }
      legend = [{ label: 'Monthly hourly mean / ' + unit, color: '#547b96' }];
      status = c.status;
      note = c.station + ' / ' + c.year + '; radiation includes nighttime zeros.';
    }
  } else if (id === 'wind') {
    let c = state.climate;
    if (!c) {
      available = false;
      status = 'No Data';
      note = 'Load free regional ERA5 climate. No site weather station is specified.';
    } else {
      status = 'Inferred';
      let max = Math.max(1, ...c.bins.map((b) => b.reduce((s, v) => s + v, 0))),
        cx = 256,
        cy = 256;
      for (let [i, b] of c.bins.entries()) {
        let start = 0;
        for (let [j, n] of b.entries()) {
          let r0 = 190 * Math.sqrt(start / max),
            r1 = 190 * Math.sqrt((start + n) / max),
            ang = (i * Math.PI) / 8 - Math.PI / 2,
            da = Math.PI / 20;
          content += `<path d="M ${cx + Math.cos(ang - da) * r0} ${cy + Math.sin(ang - da) * r0} L ${cx + Math.cos(ang - da) * r1} ${cy + Math.sin(ang - da) * r1} A ${r1} ${r1} 0 0 1 ${cx + Math.cos(ang + da) * r1} ${cy + Math.sin(ang + da) * r1} L ${cx + Math.cos(ang + da) * r0} ${cy + Math.sin(ang + da) * r0} Z" fill="${['#ccdce7', '#91b3cb', '#507d9f', '#284d70'][j]}"/>`;
          start += n;
        }
      }
      for (let [t, x, y] of [
        ['N', 256, 43],
        ['E', 477, 260],
        ['S', 256, 479],
        ['W', 28, 260],
      ])
        content += `<text x="${x}" y="${y}" text-anchor="middle" font-family="Arial" font-size="16">${t}</text>`;
      legend = ['<2 m/s', '2–4 m/s', '4–6 m/s', '≥6 m/s'].map((label, i) => ({
        label,
        color: ['#ccdce7', '#91b3cb', '#507d9f', '#284d70'][i],
      }));
      status = c.status;
      note = `${c.year} / ${c.n} hours / ${c.station || c.source}; ${c.spatialResolution}.`;
    }
  }
  if (!available)
    content = `<text x="256" y="245" text-anchor="middle" font-family="Arial" font-size="20" fill="#7a8795">${esc(status)}</text><text x="256" y="275" text-anchor="middle" font-family="Arial" font-size="12" fill="#8b98a4">See the source / method below</text>`;
  let context = '';
  const base = state.vectorBasemap || [];
  for (let f of base) {
    let color = f.baseColor || '#c5cbd0';
    if (f.geometry.type === 'Polygon') context += polygon(f, fr, color);
    else if (f.geometry.type === 'MultiPolygon')
      for (let p of f.geometry.coordinates)
        context += polygon({ geometry: { coordinates: p } }, fr, color);
    else if (f.geometry.type === 'LineString') context += line(f, fr, color, 1);
    else if (f.geometry.type === 'MultiLineString')
      for (let coords of f.geometry.coordinates)
        context += line({ geometry: { coordinates: coords } }, fr, color, 1);
  }
  if (!context)
    context =
      draw(
        fs.filter((f) => f.properties.kind === 'landuse'),
        baseLandColor,
      ) +
      draw(
        fs.filter((f) => f.properties.kind === 'water'),
        B.water,
      ) +
      draw(roads, B.road) +
      draw(bs, B.building);
  if (['land-cover', 'buildings', 'use'].includes(id))
    context = draw(roads, B.road) + draw(bs, B.building);
  let svg = `<svg role="img" aria-label="Site analysis plate" xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><clipPath id="site"><polygon points="${boundary}"/></clipPath><clipPath id="extent"><rect x="0" y="0" width="512" height="512"/></clipPath></defs><rect width="512" height="512" fill="#fff"/><g opacity="1" clip-path="url(#site)"><polygon points="${boundary}" fill="${B.ground}"/>${context}</g><g clip-path="url(#site)" opacity="1">${content}</g><polygon points="${boundary}" fill="none" stroke="#45586d" stroke-width="1.3"/></svg>`;
  let credit = ['wind', 'temperature', 'humidity', 'radiation'].includes(id)
    ? state.climate?.credit || 'Open-Meteo / ERA5 reanalysis, CC BY 4.0'
    : id === 'terrain' || id === 'slope'
      ? 'Mapzen / AWS terrain; global SRTM/GMTED courtesy USGS; ETOPO1 / NOAA'
      : id === 'zoning' && status === 'No Data'
        ? 'No source-confirmed local zoning dataset loaded'
        : 'OpenStreetMap contributors / ODbL';
  return { id, title, status, note, legend, svg, credit };
}
const overviewCache = new WeakMap();
export function siteOverview(state) {
  const cached = overviewCache.get(state.data);
  // Several callers pass {data, boundary, study} without a revision; treat a missing revision
  // as matching, so callers with and without one share the result instead of recomputing it.
  if (
    cached?.boundary === state.boundary &&
    cached?.study === state.study &&
    (cached.revision === state.revision ||
      cached.revision === undefined ||
      state.revision === undefined)
  )
    return cached.result;
  let bs = state.data.features.filter(
      (f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon',
    ),
    union,
    projected = false;
  try {
    union = globalThis.polygonClipping.union(...bs.map((f) => f.geometry.coordinates));
  } catch {
    // Coincident footprint edges can defeat the floating-point sweep. Retry
    // in local metric coordinates; never report a failed union as zero area.
    union = robustCoverageUnion(
      bs.map((f) => [
        f.geometry.coordinates.map((r) => r.map((p) => project(p, state.study.center))),
      ]),
    );
    projected = true;
  }
  let footprint = union.reduce(
      (sum, p) =>
        sum +
        area(projected ? p[0] : p[0].map((x) => project(x, state.study.center))) -
        p
          .slice(1)
          .reduce(
            (s, h) => s + area(projected ? h : h.map((x) => project(x, state.study.center))),
            0,
          ),
      0,
    ),
    site = state.boundary ? boundaryArea(state.boundary, state.study.center) : 0,
    roads = state.data.features
      .filter((f) => f.properties.kind === 'road')
      .reduce((s, f) => s + (f.properties.metrics.length?.value || 0), 0);
  const result = {
    units: bs.length,
    siteArea: site,
    footprintArea: footprint,
    coverage: site ? (footprint / site) * 100 : null,
    roadLength: roads,
    medianFootprint: median(
      bs.filter((f) => !f.properties.buildingPart).map((f) => f.properties.metrics.area.value),
    ),
  };
  overviewCache.set(state.data, {
    boundary: state.boundary,
    study: state.study,
    revision: state.revision,
    result,
  });
  return result;
}
// A saved project carries the overview it was analysed with; reuse it instead of re-merging
// every building footprint when the site opens.
export function primeSiteOverview(state, result) {
  overviewCache.set(state.data, {
    boundary: state.boundary,
    study: state.study,
    revision: state.revision,
    result,
  });
}
