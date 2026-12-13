import { sectionSVG } from './section-profile.js';
import { SECTION_PALETTE as P, WIND_SPEED_COLOURS } from './section-palette.js';
import { createSectionSampler } from './section-flow-advection.js';
import { architecturalEnvelope } from './section-architecture.js';
// Independent analytical street-section graphics. Real GIS context and supplied
// model outputs only; drawing does not invent temperatures, floor counts or data.
import { project } from './geometry.js';
import { streetscapeSVG, streetReview } from './section-streetscape.js';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const finite = Number.isFinite,
  clamp = (n, a, b) => Math.max(a, Math.min(b, n)),
  fmt = (v, d = 1) =>
    finite(Number(v)) && v !== null
      ? Number(v).toLocaleString('en', { maximumFractionDigits: d })
      : '—';
const windColours = WIND_SPEED_COLOURS;
export function streetWindColour(value, max = 1) {
  if (!finite(value)) return '#afb4b8';
  const t = clamp(value / Math.max(max, 1e-9), 0, 1) * (windColours.length - 1),
    i = Math.min(windColours.length - 2, Math.floor(t)),
    f = t - i,
    a = windColours[i],
    b = windColours[i + 1];
  return (
    '#' +
    [1, 3, 5]
      .map((j) =>
        Math.round(parseInt(a.slice(j, j + 2), 16) * (1 - f) + parseInt(b.slice(j, j + 2), 16) * f)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
const profileOf = (s) => s.profile || {},
  lengthOf = (s) => Math.max(1, Number(profileOf(s).length) || Number(s.length) || 1),
  buildingsOf = (s) =>
    (profileOf(s).buildings || [])
      .map((b) => ({
        ...b,
        lo: Number(b.lo) * (profileOf(s).coordinateUnit === 'fraction' ? lengthOf(s) : 1),
        hi: Number(b.hi) * (profileOf(s).coordinateUnit === 'fraction' ? lengthOf(s) : 1),
        height:
          finite(Number(b.height)) && b.height !== null ? Math.max(0, Number(b.height)) : null,
      }))
      .filter((b) => finite(b.lo) && finite(b.hi) && b.hi > b.lo);
const cellsOf = (f) =>
  (f.wind?.cells || []).filter((c) => [c.x, c.z, c.vx, c.vz, c.value].every(finite));
const extentOf = (s, f) => ({
  xMin: 0,
  xMax: lengthOf(s),
  zMin: 0,
  zMax: Math.max(15, ...buildingsOf(s).map((b) => (b.height || 0) * 1.3)),
});
const blocked = (x, z, buildings) =>
  buildings.some(
    (b) =>
      b.height !== null &&
      x > b.lo &&
      x < b.hi &&
      z >= Math.max(0, b.baseHeight || 0) &&
      z < b.height,
  );
export function streetWindTraces(
  section,
  frame,
  { count = 260, steps = 100, world: override } = {},
) {
  const world = override || extentOf(section, frame),
    buildings = buildingsOf(section),
    cells = cellsOf(frame).filter(
      (c) => c.value > 0.015 && c.z <= world.zMax && c.x >= world.xMin && c.x <= world.xMax,
    );
  if (!cells.length) return [];
  const sampler = createSectionSampler(cellsOf(frame), buildings),
    stride = Math.max(1, Math.ceil(cells.length / count)),
    traces = [],
    distance = Math.max(0.15, sampler.cellSize * 0.35);
  const walk = (seed, sign) => {
    const points = [[seed.x, seed.z]];
    let x = seed.x,
      z = seed.z;
    for (let j = 0; j < steps; j++) {
      const v = sampler.sample(x, z),
        speed = v && Math.hypot(v.vx, v.vz);
      if (!v || speed < 0.015) break;
      const dt = (distance / speed) * sign,
        mid = sampler.sample(x + (v.vx * dt) / 2, z + (v.vz * dt) / 2);
      if (!mid) break;
      const nx = x + mid.vx * dt,
        nz = z + mid.vz * dt;
      if (
        nx < world.xMin ||
        nx > world.xMax ||
        nz < 0 ||
        nz > world.zMax ||
        sampler.blocked(nx, nz)
      )
        break;
      x = nx;
      z = nz;
      points.push([x, z]);
      if (j > 20 && Math.hypot(x - seed.x, z - seed.z) < distance * 0.7) break;
    }
    return points;
  };
  for (let i = 0; i < cells.length; i += stride) {
    const seed = cells[i];
    if (sampler.blocked(seed.x, seed.z)) continue;
    const forward = walk(seed, 1),
      backward = walk(seed, -1),
      points = [...backward.slice(1).reverse(), ...forward];
    if (points.length > 3) traces.push({ points, speed: seed.value });
  }
  return traces;
}

function sectionPlot(section, frame, rect, kind, theme, id, options) {
  const dark = theme === 'dark',
    text = dark ? P.darkInk : P.ink,
    muted = dark ? P.darkMuted : P.muted,
    ground = dark ? P.slab : P.opening,
    world = {
      ...extentOf(section, frame),
      xMax: options.widthExtent || extentOf(section, frame).xMax,
      zMax: options.heightLimit
        ? Math.min(options.heightLimit, options.heightExtent || extentOf(section, frame).zMax)
        : options.heightExtent || extentOf(section, frame).zMax,
    },
    metreScale = Math.min(
      rect.width / (world.xMax - world.xMin),
      rect.height / (world.zMax - world.zMin),
    ),
    initialRect = rect;
  rect = {
    x: initialRect.x + (initialRect.width - (world.xMax - world.xMin) * metreScale) / 2,
    y: initialRect.y,
    width: (world.xMax - world.xMin) * metreScale,
    height: (world.zMax - world.zMin) * metreScale,
  };
  const sx = metreScale,
    sz = metreScale,
    xy = (x, z) => [rect.x + (x - world.xMin) * sx, rect.y + rect.height - (z - world.zMin) * sz],
    buildings = buildingsOf(section),
    windMax =
      finite(options.windMax) && options.windMax > 0
        ? options.windMax
        : Math.max(
            1,
            ...(section.frames || []).map((f) => Number(f.wind?.maxSpeed) || 0),
            Number(frame.wind?.maxSpeed) || 0,
          ),
    clip = id + '-' + kind,
    blockedPaths = buildings
      .filter((b) => b.height > 0)
      .map((b) => {
        const a = xy(clamp(b.lo, 0, world.xMax), b.height),
          c = xy(clamp(b.hi, 0, world.xMax), Math.max(0, b.baseHeight || 0));
        return (
          '<rect x="' +
          a[0] +
          '" y="' +
          a[1] +
          '" width="' +
          Math.max(0, c[0] - a[0]) +
          '" height="' +
          Math.max(0, c[1] - a[1]) +
          '" fill="black"/>'
        );
      })
      .join('');
  let svg =
    '<defs><clipPath id="' +
    clip +
    '"><rect x="' +
    rect.x +
    '" y="' +
    rect.y +
    '" width="' +
    rect.width +
    '" height="' +
    rect.height +
    '"/></clipPath><mask id="' +
    clip +
    '-air" maskUnits="userSpaceOnUse"><rect x="' +
    rect.x +
    '" y="' +
    rect.y +
    '" width="' +
    rect.width +
    '" height="' +
    rect.height +
    '" fill="white"/>' +
    blockedPaths +
    '</mask></defs><rect x="' +
    rect.x +
    '" y="' +
    rect.y +
    '" width="' +
    rect.width +
    '" height="' +
    rect.height +
    '" rx="3" fill="' +
    (options.sectionIllustration
      ? dark
        ? P.carbon
        : '#ffffff'
      : kind === 'shade'
        ? dark
          ? P.shadeDark
          : P.shadeLight
        : P.windGround) +
    '"/>';
  const traces =
    kind === 'wind' || kind === 'simulation' ? streetWindTraces(section, frame, { world }) : [];
  if (
    (kind === 'wind' || kind === 'simulation') &&
    cellsOf(frame).length &&
    !options.sectionIllustration
  ) {
    const cells = cellsOf(frame),
      xs = [...new Set(cells.map((c) => c.x))].sort((a, b) => a - b),
      zs = [...new Set(cells.map((c) => c.z))].sort((a, b) => a - b),
      dx = (xs[1] - xs[0] || world.xMax / 25) * sx,
      dz = (zs[1] - zs[0] || world.zMax / 20) * sz,
      blur = Math.max(0.8, Math.min(dx, dz) * 0.55);
    svg +=
      '<defs><filter id="' +
      clip +
      '-smooth" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="' +
      blur +
      '"/></filter></defs><g clip-path="url(#' +
      clip +
      ')" mask="url(#' +
      clip +
      '-air)"><g opacity="1" filter="url(#' +
      clip +
      '-smooth)">';
    for (const c of cells) {
      const p = xy(c.x, c.z);
      svg +=
        '<rect x="' +
        (p[0] - dx * 0.6) +
        '" y="' +
        (p[1] - dz * 0.6) +
        '" width="' +
        dx * 1.2 +
        '" height="' +
        dz * 1.2 +
        '" fill="' +
        streetWindColour(c.value, windMax) +
        '"/>';
    }
    svg +=
      '</g><g data-section-wind-traces="true" fill="none" stroke-linecap="round" stroke-linejoin="round">';
    for (const trace of traces) {
      const points = trace.points.map((p) => xy(...p)),
        d = points.map((p, i) => (i ? 'L' : 'M') + p.map((n) => n.toFixed(2)).join(',')).join(' ');
      svg +=
        '<path d="' +
        d +
        '" stroke="#23303d" stroke-opacity="1" stroke-width="1.6"/><path d="' +
        d +
        '" stroke="#fff9df" stroke-width=".95"/>';
      if (options.flowArrows) {
        const a = points.at(-2),
          b = points.at(-1),
          angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
          arrow = [
            b,
            [b[0] - 5 * Math.cos(angle - 0.45), b[1] - 5 * Math.sin(angle - 0.45)],
            [b[0] - 5 * Math.cos(angle + 0.45), b[1] - 5 * Math.sin(angle + 0.45)],
          ];
        svg +=
          '<path d="M' +
          arrow[1].join(',') +
          'L' +
          b.join(',') +
          'L' +
          arrow[2].join(',') +
          '" stroke="#fff9df" stroke-width="1.4"/>';
      }
    }
    svg += '</g></g>';
  }
  if ((kind === 'wind' || kind === 'simulation') && options.sectionIllustration) {
    svg +=
      '<g data-section-wind-traces="true" clip-path="url(#' +
      clip +
      ')" mask="url(#' +
      clip +
      '-air)" fill="none" stroke="#bac6b7" stroke-width=".65" stroke-linecap="round">';
    for (const trace of streetWindTraces(section, frame, { world, count: 180 })) {
      const d = trace.points
        .map(
          (p, i) =>
            (i ? 'L' : 'M') +
            xy(...p)
              .map((v) => v.toFixed(2))
              .join(','),
        )
        .join(' ');
      svg += '<path d="' + d + '" vector-effect="non-scaling-stroke"/>';
    }
    svg += '</g>';
  }
  if (
    kind === 'shade' &&
    frame.sun?.altitude > 0 &&
    Number.isFinite(frame.sun.azimuth) &&
    section.axis?.length === 2 &&
    section.axis.every(Number.isFinite)
  ) {
    const altitude = (frame.sun.altitude * Math.PI) / 180,
      azimuth = (frame.sun.azimuth * Math.PI) / 180,
      cross = Math.sin(azimuth) * section.axis[0] + Math.cos(azimuth) * section.axis[1],
      slope = Math.tan(altitude) / Math.max(Math.abs(cross), 1e-6),
      profileAngle = (Math.atan(slope) * 180) / Math.PI;
    svg +=
      '<g data-projected-solar-rays="true" clip-path="url(#' +
      clip +
      ')" stroke="#bd821c" stroke-width=".8" stroke-opacity=".55" fill="none">';
    for (const b of buildings.filter((b) => b.height > 0)) {
      const roof = cross > 0 ? b.lo : b.hi,
        groundX = roof - (Math.sign(cross) * b.height) / slope,
        a = xy(roof, b.height),
        c = xy(groundX, 0);
      svg +=
        '<path d="M' +
        a.join(',') +
        'L' +
        c.join(',') +
        '"><title>Solar ray projected onto this section plane: ' +
        fmt(profileAngle) +
        '°; true solar altitude ' +
        fmt(frame.sun.altitude) +
        '°. Oblique 3D occlusion still sets the grey volume.</title></path>';
    }
    svg += '</g>';
  }
  if (
    (kind === 'shade' || kind === 'simulation') &&
    frame.sun?.altitude > 0 &&
    frame.shadowVolume?.length
  ) {
    const drawShadow = (shape, source, colour) => {
      if (!shape?.length) return '';
      const path = shape
        .map((poly) =>
          poly
            .map(
              (r) =>
                r
                  .map(
                    (p, i) =>
                      (i ? 'L' : 'M') +
                      xy(...p)
                        .map((v) => v.toFixed(3))
                        .join(' '),
                  )
                  .join(' ') + 'Z',
            )
            .join(' '),
        )
        .join(' ');
      return (
        '<g data-section-shadow-volume="true" data-shadow-source="' +
        source +
        '" clip-path="url(#' +
        clip +
        ')"><path d="' +
        path +
        '" fill="' +
        colour +
        '" fill-opacity="1" fill-rule="evenodd"><title>' +
        (source === 'cut'
          ? 'Shadow from buildings intersected by this cut'
          : 'Shadow from surrounding buildings') +
        '</title></path></g>'
      );
    };
    if (frame.shadowVolumes) {
      svg += drawShadow(
        frame.shadowVolumes.surrounding,
        'surrounding',
        dark ? '#737d78' : '#dce1dc',
      );
      svg += drawShadow(frame.shadowVolumes.cut, 'cut', dark ? '#c1c6cf' : '#666b73');
    } else svg += drawShadow(frame.shadowVolume, 'cut', dark ? '#c1c6cf' : '#666b73');
  }
  if (!options.sectionIllustration)
    svg += streetscapeSVG(
      { ...section, profile: { ...section.profile, coordinateUnit: 'm', buildings } },
      xy,
      world,
      { dark: true },
    );
  svg += '<g clip-path="url(#' + clip + ')">';
  if ((kind === 'shade' || kind === 'simulation') && frame.sun?.altitude > 0) {
    for (const interval of frame.shadeIntervals || []) {
      const lo = clamp(Number(interval.lo ?? interval[0]) || 0, 0, world.xMax),
        hi = clamp(Number(interval.hi ?? interval[1]) || 0, 0, world.xMax);
      if (hi <= lo) continue;
      const a = xy(lo, 0),
        b = xy(hi, 0);
      svg +=
        '<rect data-section-ground-shade="true" x="' +
        a[0] +
        '" y="' +
        (a[1] - 10) +
        '" width="' +
        (b[0] - a[0]) +
        '" height="12" fill="' +
        (dark ? '#111018' : '#303039') +
        '"/>';
    }
  }
  if (options.sectionIllustration) {
    const profile = section.profile,
      length = lengthOf(section),
      fraction = profile.coordinateUnit === 'fraction';
    const drawingProfile = {
      ...profile,
      flatGround: true,
      terrainAvailable: false,
      minimum: 0,
      samples: [
        { t: 0, elevation: 0 },
        { t: 1, elevation: 0 },
      ],
      backgroundBuildings: (section.backgroundBuildings || []).map((b) => ({
        ...b,
        lo: b.lo / length,
        hi: b.hi / length,
        ground: 0,
      })),
      buildings: buildings.map((b) => ({ ...b, lo: b.lo / length, hi: b.hi / length, ground: 0 })),
      surfaces: (profile.surfaces || []).map((v) => ({
        ...v,
        lo: fraction ? v.lo : v.lo / length,
        hi: fraction ? v.hi : v.hi / length,
      })),
      roads: profile.roads || [],
      vegetation: (profile.vegetation || []).map((v) => ({ ...v, ground: 0 })),
    };
    svg += sectionSVG(drawingProfile, {
      mapping: { xy, scale: metreScale },
      illustrationOnly: true,
    }).svg;
  }
  for (const b of options.sectionIllustration ? [] : buildings) {
    const lo = clamp(b.lo, 0, world.xMax),
      hi = clamp(b.hi, 0, world.xMax),
      base = xy(lo, Math.max(0, b.baseHeight || 0)),
      top = xy(lo, b.height || 0),
      right = xy(hi, Math.max(0, b.baseHeight || 0));
    if (b.height > 0) {
      svg +=
        '<rect x="' +
        top[0] +
        '" y="' +
        top[1] +
        '" width="' +
        Math.max(0, right[0] - top[0]) +
        '" height="' +
        Math.max(0, base[1] - top[1]) +
        '" fill="' +
        P.building +
        '" stroke="' +
        P.edge +
        '" stroke-width="1.1"><title>' +
        fmt(b.height) +
        ' m · ' +
        esc(b.method || b.heightMethod || 'supported GIS height') +
        '</title></rect>';
      if (right[0] - top[0] > 34)
        svg +=
          '<text x="' +
          (right[0] + top[0]) / 2 +
          '" y="' +
          (top[1] - 5) +
          '" text-anchor="middle" font-size="10" fill="' +
          text +
          '">' +
          fmt(b.height) +
          ' m</text>'; // Facade openings are architectural scale symbols, not surveyed window positions.
      const bw = right[0] - top[0],
        bh = base[1] - top[1],
        knownLevels = Number(b.levels ?? b['building:levels']);
      if (Number.isInteger(knownLevels) && knownLevels > 0 && knownLevels <= 30 && bw > 24) {
        const floorHeight = bh / knownLevels;
        for (let row = 0; row < knownLevels; row++) {
          const y = base[1] - (row + 1) * floorHeight;
          svg +=
            '<rect data-interior-symbol="true" x="' +
            (top[0] + 2) +
            '" y="' +
            (y + 2) +
            '" width="' +
            Math.max(0, bw - 4) +
            '" height="' +
            Math.max(0, floorHeight - 4) +
            '" fill="' +
            (row % 3 === 0 ? P.slab : P.opening) +
            '"/>';
          if (bw > 40 && floorHeight > 12) {
            const x = top[0] + bw * 0.35;
            svg +=
              '<path d="M' +
              x +
              ',' +
              (y + floorHeight * 0.72) +
              'h' +
              bw * 0.27 +
              'm-' +
              bw * 0.24 +
              ',0v' +
              floorHeight * 0.18 +
              'm' +
              bw * 0.21 +
              ',0v-' +
              floorHeight * 0.18 +
              '" fill="none" stroke="#f4f3e9" stroke-width=".8"/>';
          }
        }
      }
      svg += architecturalEnvelope(
        section,
        b,
        { x: top[0], y: top[1], width: bw, height: bh },
        b.hi <= (section.centerDistance ?? world.xMax / 2) ? 'right' : 'left',
      );
      for (const wall of (kind === 'shade' || kind === 'simulation' ? frame.facadeShadows : []) ||
        []) {
        if (wall.id !== b.id) continue;
        for (const band of wall.bands) {
          const v = xy(wall.x, band.hi),
            z = xy(wall.x, band.lo);
          svg +=
            '<path data-facade-shadow="true" d="M' +
            v.join(',') +
            'L' +
            z.join(',') +
            '" stroke="' +
            '#182839' +
            '" stroke-width="3"/>';
        }
      }
      const levels = Number(b.levels ?? b['building:levels']);
      if (Number.isInteger(levels) && levels > 0 && levels <= 25)
        for (let floor = 1; floor < levels; floor++) {
          const p = xy(lo, (b.height * floor) / levels);
          svg +=
            '<path d="M' +
            p.join(',') +
            'H' +
            right[0] +
            '" stroke="' +
            '#dce8f1' +
            '" stroke-width=".5"/>';
        }
    } else
      svg +=
        '<path d="M' +
        base.join(',') +
        'H' +
        right[0] +
        '" stroke="' +
        muted +
        '" stroke-width="4" stroke-dasharray="4 3"/>';
  }
  svg += '</g>';
  const baseY = rect.y + rect.height;
  svg +=
    '<path data-section-ground="true" d="M' +
    rect.x +
    ',' +
    baseY +
    'H' +
    (rect.x + rect.width) +
    '" stroke="' +
    ground +
    '" stroke-width="3"/>';
  for (let i = 0; i <= 4; i++) {
    const value = (world.xMax * i) / 4,
      x = rect.x + (rect.width * i) / 4;
    svg +=
      '<path d="M' +
      x +
      ',' +
      baseY +
      'v5" stroke="' +
      muted +
      '"/><text x="' +
      x +
      '" y="' +
      (baseY + 20) +
      '" text-anchor="middle" font-size="11" fill="' +
      muted +
      '">' +
      fmt(value, 0) +
      ' m</text>';
  }
  svg +=
    '<text x="' +
    rect.x +
    '" y="' +
    (rect.y + 14) +
    '" font-size="11" fill="' +
    text +
    '">' +
    String.fromCharCode(65 + ((section.cutNumber || 1) - 1) * 2) +
    '</text><text x="' +
    (rect.x + rect.width - 10) +
    '" y="' +
    (rect.y + 14) +
    '" font-size="11" fill="' +
    text +
    '">' +
    String.fromCharCode(66 + ((section.cutNumber || 1) - 1) * 2) +
    '</text>';
  if (!options.hideLegend) {
    if (kind === 'shade' || kind === 'simulation') {
      const caption =
        frame.sun?.altitude <= 0
          ? 'No daylight · shade percentage not applicable'
          : finite(frame.shadedFraction)
            ? 'Building-shaded ground · ' + fmt(frame.shadedFraction * 100) + '% of street span'
            : 'Exact ground shade shown · street-span percentage unavailable';
      svg +=
        '<rect x="' +
        rect.x +
        '" y="' +
        (baseY + 34) +
        '" width="18" height="8" fill="' +
        (dark ? '#111018' : '#303039') +
        '"/><text x="' +
        (rect.x + 26) +
        '" y="' +
        (baseY + 42) +
        '" font-size="12" fill="' +
        text +
        '">' +
        caption +
        '</text>';
    } else if (!cellsOf(frame).length) {
      svg +=
        '<text x="' +
        rect.x +
        '" y="' +
        (baseY + 45) +
        '" font-size="12" fill="' +
        muted +
        '">No supported wind field for this hour.</text>';
    } else if (cellsOf(frame).every((c) => Math.abs(c.value - cellsOf(frame)[0].value) < 1e-7)) {
      const value = cellsOf(frame)[0].value;
      svg +=
        '<rect x="' +
        rect.x +
        '" y="' +
        (baseY + 33) +
        '" width="20" height="10" fill="' +
        streetWindColour(value, windMax) +
        '"/><text x="' +
        (rect.x + 27) +
        '" y="' +
        (baseY + 43) +
        '" font-size="11" fill="' +
        text +
        '">Uniform cross-section field: ' +
        fmt(value) +
        ' m/s' +
        (value < 0.02 ? ' · no cross-street motion' : ' · light traces show direction') +
        '</text>';
    } else {
      const y = baseY + 33;
      for (let i = 0; i < windColours.length; i++)
        svg +=
          '<rect x="' +
          (rect.x + i * 30) +
          '" y="' +
          y +
          '" width="30" height="9" fill="' +
          windColours[i] +
          '"/>';
      svg +=
        '<text x="' +
        rect.x +
        '" y="' +
        (y + 25) +
        '" font-size="11" fill="' +
        text +
        '">0</text><text x="' +
        (rect.x + 180) +
        '" y="' +
        (y + 25) +
        '" text-anchor="end" font-size="11" fill="' +
        text +
        '">' +
        fmt(windMax) +
        ' m/s</text><path d="M' +
        (rect.x + 215) +
        ',' +
        (y + 5) +
        'h25" stroke="#23303d" stroke-width="4"/><path d="M' +
        (rect.x + 215) +
        ',' +
        (y + 5) +
        'h25" stroke="#fff9df" stroke-width="2"/><text x="' +
        (rect.x + 248) +
        '" y="' +
        (y + 10) +
        '" font-size="11" fill="' +
        text +
        '">Light traces: modelled flow direction</text>';
    }
  }
  if (kind === 'simulation') {
    const y = baseY + 88;
    if (!cellsOf(frame).length) {
      svg +=
        '<text x="' +
        rect.x +
        '" y="' +
        (y + 15) +
        '" font-size="12" fill="' +
        muted +
        '">No supported wind field for this hour.</text>';
    } else {
      for (let i = 0; i < windColours.length; i++)
        svg +=
          '<rect x="' +
          (rect.x + i * 30) +
          '" y="' +
          y +
          '" width="30" height="9" fill="' +
          windColours[i] +
          '"/>';
      svg +=
        '<text x="' +
        rect.x +
        '" y="' +
        (y + 25) +
        '" font-size="11" fill="' +
        text +
        '">0</text><text x="' +
        (rect.x + 180) +
        '" y="' +
        (y + 25) +
        '" text-anchor="end" font-size="11" fill="' +
        text +
        '">' +
        fmt(windMax) +
        ' m/s</text><text x="' +
        (rect.x + 210) +
        '" y="' +
        (y + 10) +
        '" font-size="11" fill="' +
        text +
        '">Light trails: modelled cross-street wind</text>';
    }
  }
  return {
    svg: '<g data-section-analysis="' + kind + '">' + svg + '</g>',
    plot: {
      ...rect,
      world,
      scaleX: sx,
      scaleZ: sz,
      origin: [rect.x, rect.y + rect.height],
      clipId: clip,
      aspect: 'equal',
      verticalExaggeration: 1,
      range: kind === 'wind' || kind === 'simulation' ? [0, windMax] : null,
      unit: kind === 'wind' ? 'm/s (2D cross-section estimate)' : 'm',
      traces: traces.map((t) => ({
        ...t,
        worldPoints: t.points,
        points: t.points.map((p) => xy(...p)),
      })),
    },
  };
}
function localPlan(section, frame, rect, theme, id) {
  const dark = theme === 'dark',
    origin = section.center || section.start || [0, 0],
    world = { xMin: -125, xMax: 125, yMin: -125, yMax: 125 },
    scale = Math.min(rect.width, rect.height) / 250,
    ox = rect.x + rect.width / 2,
    oy = rect.y + rect.height / 2,
    xy = (p) => {
      const q = project(p, origin);
      return [ox + q[0] * scale, oy - q[1] * scale];
    },
    path = (r) =>
      r
        .map(
          (p, i) =>
            (i ? 'L' : 'M') +
            xy(p)
              .map((v) => v.toFixed(2))
              .join(','),
        )
        .join(' '),
    clip = id + '-plan',
    features = section.localFeatures || section.nearbyFeatures || [],
    list = Array.isArray(features) ? features : features.features || [];
  let buildingShapes = '';
  const sitePath =
    section.boundary?.length >= 4
      ? '<path d="' + path(section.boundary) + 'Z"/>'
      : '<rect x="' +
        rect.x +
        '" y="' +
        rect.y +
        '" width="' +
        rect.width +
        '" height="' +
        rect.height +
        '"/>';
  let svg =
    '<defs><clipPath id="' +
    clip +
    '"><rect x="' +
    rect.x +
    '" y="' +
    rect.y +
    '" width="' +
    rect.width +
    '" height="' +
    rect.height +
    '"/></clipPath><clipPath id="' +
    clip +
    '-site">' +
    sitePath +
    '</clipPath></defs><rect x="' +
    rect.x +
    '" y="' +
    rect.y +
    '" width="' +
    rect.width +
    '" height="' +
    rect.height +
    '" fill="' +
    (dark ? '#182b3e' : '#f2f6fa') +
    '"/><g clip-path="url(#' +
    clip +
    ')"><g clip-path="url(#' +
    clip +
    '-site)">';
  const polygon = (g, fill, stroke, width = 0.6) => {
    const ps =
      g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    return ps
      .map(
        (poly) =>
          '<path d="' +
          poly.map((r) => path(r) + 'Z').join(' ') +
          '" fill="' +
          fill +
          '" fill-rule="evenodd" stroke="' +
          stroke +
          '" stroke-width="' +
          width +
          '"/>',
      )
      .join('');
  };
  for (const f of list) {
    if (!f.geometry) continue;
    const p = f.properties || {},
      building = p.kind === 'building' || p.building,
      water = p.kind === 'water' || p.water || p.waterway || p.natural === 'water';
    if (['Polygon', 'MultiPolygon'].includes(f.geometry.type)) {
      const shape = polygon(
        f.geometry,
        building
          ? dark
            ? '#677f98'
            : '#ccd8e4'
          : water
            ? '#84afb4'
            : dark
              ? '#36524d'
              : '#c6dfd1',
        building ? (dark ? '#a8bed1' : '#7b91a5') : 'none',
      );
      if (building) buildingShapes += shape;
      else svg += shape;
    } else if (['LineString', 'MultiLineString'].includes(f.geometry.type)) {
      const lines =
        f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const line of lines)
        svg +=
          '<path d="' +
          path(line) +
          '" fill="none" stroke="' +
          (String(p.parentId ?? f.id) === String(section.roadId)
            ? '#ff5a5a'
            : water
              ? '#84afb4'
              : dark
                ? '#afbdcb'
                : '#a0b1c2') +
          '" stroke-width="' +
          (String(p.parentId ?? f.id) === String(section.roadId) ? 4 : p.highway ? 2 : 1) +
          '"/>';
    }
  }
  svg += '<g opacity="' + (dark ? 0.5 : 0.32) + '">';
  for (const f of (frame.sun?.altitude > 0 ? frame.shadeShape?.features : []) || [])
    if (f.geometry) svg += polygon(f.geometry, dark ? '#162b40' : '#385776', 'none');
  svg += '</g>' + buildingShapes + '</g>';
  if (section.start && section.end) {
    const a = xy(section.start),
      b = xy(section.end);
    svg +=
      '<path data-section-cut="true" d="M' +
      a.join(',') +
      'L' +
      b.join(',') +
      '" stroke="#ff5a5a" stroke-width="2" stroke-dasharray="6 4"/><circle cx="' +
      a[0] +
      '" cy="' +
      a[1] +
      '" r="4" fill="#ff5a5a"/><circle cx="' +
      b[0] +
      '" cy="' +
      b[1] +
      '" r="4" fill="#ff5a5a"/><text x="' +
      (a[0] + 6) +
      '" y="' +
      (a[1] - 7) +
      '" font-size="13" fill="' +
      (dark ? '#edf4fa' : P.ink) +
      '">' +
      String.fromCharCode(65 + ((section.cutNumber || 1) - 1) * 2) +
      '</text><text x="' +
      (b[0] + 6) +
      '" y="' +
      (b[1] - 7) +
      '" font-size="13" fill="' +
      (dark ? '#edf4fa' : P.ink) +
      '">' +
      String.fromCharCode(66 + ((section.cutNumber || 1) - 1) * 2) +
      '</text>';
  }
  const tangent = section.tangent;
  if (tangent) {
    const c = xy(origin),
      v = [c[0] + tangent[0] * 30, c[1] - tangent[1] * 30];
    svg +=
      '<path data-section-view-direction="true" d="M' +
      c.join(',') +
      'L' +
      v.join(',') +
      '" stroke="#ff5a5a" stroke-width="2"/><circle cx="' +
      v[0] +
      '" cy="' +
      v[1] +
      '" r="3" fill="#ff5a5a"/><text x="' +
      (v[0] + 7) +
      '" y="' +
      v[1] +
      '" font-size="10" fill="#ff5a5a">View</text>';
  }
  svg +=
    '</g><path d="M' +
    (rect.x + rect.width - 25) +
    ',' +
    (rect.y + 40) +
    'v-22m-4 7 4-7 4 7" fill="none" stroke="' +
    (dark ? P.darkInk : P.ink) +
    '"/><text x="' +
    (rect.x + rect.width - 25) +
    '" y="' +
    (rect.y + 14) +
    '" text-anchor="middle" font-size="10" fill="' +
    (dark ? P.darkInk : P.ink) +
    '">N</text><text x="' +
    rect.x +
    '" y="' +
    (rect.y + rect.height + 22) +
    '" font-size="11" fill="' +
    (dark ? P.darkMuted : P.muted) +
    '">Local GIS context · 250 m across</text><path d="M' +
    rect.x +
    ',' +
    (rect.y + rect.height + 38) +
    'h' +
    50 * scale +
    '" stroke="' +
    (dark ? P.darkInk : P.ink) +
    '" stroke-width="2"/><text x="' +
    rect.x +
    '" y="' +
    (rect.y + rect.height + 55) +
    '" font-size="10" fill="' +
    (dark ? P.darkMuted : P.muted) +
    '">50 m · red dashed line = selected A–B section</text>';
  return { svg, plot: { ...rect, world, scale, origin: [ox, oy] } };
}
export function streetSectionDrawing(
  section,
  frame,
  { view = 'paired', theme = 'light', windMax, ...options } = {},
) {
  if (
    !section ||
    !finite(Number(section.profile?.length ?? section.length)) ||
    Number(section.profile?.length ?? section.length) <= 0
  )
    return {
      title: 'Street section unavailable',
      width: 700,
      height: 180,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="180" viewBox="0 0 700 180"><rect width="700" height="180" fill="#f7f9fc"/><text x="30" y="60" font-family="Geist,Arial,sans-serif" font-size="18">No supported street section length</text><text x="30" y="95" font-family="Geist,Arial,sans-serif" font-size="13">Choose a mapped street before rendering a section.</text></svg>',
      plots: {},
    };
  const simulation = view === 'simulation',
    paired = view === 'paired',
    plan = view === 'plan',
    width = plan ? 700 : 1200,
    height = simulation ? 650 : paired ? 900 : plan ? 800 : 630,
    dark = theme === 'dark',
    text = dark ? P.darkInk : P.ink,
    muted = dark ? P.darkMuted : P.muted,
    name = section.name || 'Selected street',
    id = 'section-' + String(section.id || 'study').replace(/[^a-zA-Z0-9_-]/g, '-') + '-' + view,
    plots = {};
  let body = '',
    plot = null;
  const heading = (x, y, label) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="12" font-weight="650" letter-spacing="1" fill="' +
    text +
    '">' +
    label +
    '</text>';
  if (paired || view === 'shade' || simulation) {
    const rect = simulation
        ? { x: 50, y: 140, width: 790, height: 300 }
        : paired
          ? { x: 50, y: 125, width: 720, height: 220 }
          : { x: 50, y: 125, width: 720, height: 310 },
      d = sectionPlot(section, frame, rect, simulation ? 'simulation' : 'shade', theme, id, {
        ...options,
        windMax,
      });
    body +=
      heading(
        rect.x,
        rect.y - 15,
        simulation ? 'STREET SECTION / SHADE + WIND' : '01 / SOLAR SHADING',
      ) + d.svg;
    plots.shade = d.plot;
    if (simulation) plots.wind = d.plot;
    plot = d.plot;
  }
  if (paired || view === 'wind') {
    const rect = paired
        ? { x: 50, y: 485, width: 720, height: 220 }
        : { x: 50, y: 125, width: 720, height: 310 },
      d = sectionPlot(section, frame, rect, 'wind', theme, id, { ...options, windMax });
    body += heading(rect.x, rect.y - 15, '02 / AIRFLOW — CROSS-STREET SECTION') + d.svg;
    plots.wind = d.plot;
    plot = d.plot;
  }
  if (paired || plan || view === 'shade' || view === 'wind' || simulation) {
    const rect = simulation
        ? { x: 900, y: 140, width: 250, height: 290 }
        : !plan
          ? { x: 835, y: 125, width: 320, height: 380 }
          : { x: 50, y: 125, width: 600, height: 525 },
      d = localPlan(section, frame, rect, theme, id);
    body += heading(rect.x, rect.y - 15, 'LOCAL PLAN / SAME TIME') + d.svg;
    plots.plan = d.plot;
    if (plan) plot = d.plot;
  }
  const time = frame.label || String(frame.hour ?? '').padStart(2, '0') + ':00',
    date = frame.date || '',
    title =
      name +
      ' · ' +
      (view === 'simulation'
        ? 'orthographic street simulation'
        : view === 'paired'
          ? 'linked street section'
          : view === 'plan'
            ? 'local street plan'
            : view === 'wind'
              ? 'wind section'
              : 'shade section'),
    summary = [
      section.city,
      section.typology,
      section.orientationLabel || 'Bearing ' + fmt(section.roadBearing) + '°',
      finite(section.width) ? 'Façade gap ' + fmt(section.width) + ' m' : null,
      finite(section.hw) ? 'H/W ' + fmt(section.hw, 2) : null,
    ]
      .filter(Boolean)
      .join(' · '),
    source = section.source || 'Selected-site GIS geometry',
    footerY = simulation ? 560 : paired ? 815 : plan ? 730 : 550;
  body +=
    '<text x="' +
    (simulation ? 900 : 50) +
    '" y="' +
    (simulation ? 520 : paired ? 442 : footerY) +
    '" font-size="12" fill="' +
    muted +
    '">Sun altitude ' +
    fmt(frame.sun?.altitude) +
    '° · azimuth ' +
    fmt(frame.sun?.azimuth) +
    '°</text>';
  if (paired)
    body +=
      '<text x="835" y="600" font-size="11" font-weight="650" fill="' +
      muted +
      '">AIRFLOW BOUNDARY CONDITIONS</text>';
  if (paired || simulation)
    body +=
      '<text x="' +
      (simulation ? 900 : 835) +
      '" y="' +
      (simulation ? 545 : 627) +
      '" font-size="12" fill="' +
      muted +
      '">Reference wind ' +
      fmt(frame.wind?.referenceSpeed) +
      ' m/s</text><text x="' +
      (simulation ? 900 : 835) +
      '" y="' +
      (simulation ? 570 : 650) +
      '" font-size="12" fill="' +
      muted +
      '">Across street ' +
      fmt(frame.wind?.crossSpeed) +
      ' m/s</text><text x="' +
      (simulation ? 900 : 835) +
      '" y="' +
      (simulation ? 595 : 673) +
      '" font-size="12" fill="' +
      muted +
      '">Along street ' +
      fmt(frame.wind?.alongSpeed) +
      ' m/s</text><text x="' +
      (simulation ? 900 : 835) +
      '" y="' +
      (simulation ? 620 : 710) +
      '" font-size="11" fill="' +
      muted +
      '">' +
      esc(frame.wind?.status || 'Wind data pending') +
      '</text>';
  body +=
    '<text x="50" y="' +
    (footerY + 5) +
    '" font-size="10" fill="' +
    muted +
    '">' +
    esc(
      streetReview(section)
        ? 'Street View reviewed · ' +
            (streetReview(section).captureDate || 'capture date not documented') +
            ' · objects approximate in scale and position'
        : 'Unreviewed streetscape · only map-tagged objects shown',
    ) +
    '</text><text x="50" y="' +
    (footerY + 22) +
    '" font-size="11" fill="' +
    muted +
    '">Flat ground · supported heights · equal metre scale · interior symbols / person schematic · street objects / surface split illustrative</text><text x="50" y="' +
    (footerY + 41) +
    '" font-size="11" fill="' +
    muted +
    '">Wind is a 2D cross-section screening estimate, not measured pedestrian speed. No temperature is inferred.</text>';
  if (Number(section.missingHeights) > 0)
    body +=
      '<text x="50" y="' +
      (footerY + 58) +
      '" font-size="11" fill="' +
      muted +
      '">Height unavailable for ' +
      fmt(section.missingHeights, 0) +
      ' local footprints; unsupported heights are not invented.</text>';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" data-projection="orthographic" role="img" aria-label="' +
    esc(title) +
    '" data-section-frame="' +
    esc(frame.timestamp || date + ' ' + time) +
    '"><rect width="' +
    width +
    '" height="' +
    height +
    '" fill="' +
    (dark ? P.carbon : P.paper) +
    '"/><g font-family="Geist,Arial,sans-serif" fill="' +
    text +
    '"><text x="50" y="33" font-size="11" letter-spacing="1.3" fill="#ff5a5a">URBAN MORPHOS / STREET SECTIONS</text><text x="50" y="65" font-size="23" font-weight="700">' +
    esc(name) +
    '</text><text x="50" y="90" font-size="12" fill="' +
    muted +
    '">' +
    esc(summary) +
    '</text><text x="' +
    (width - 50) +
    '" y="35" text-anchor="end" font-size="13" font-weight="650">' +
    esc(date + ' · ' + time + ' local') +
    '</text><text x="' +
    (width - 50) +
    '" y="59" text-anchor="end" font-size="10" fill="' +
    muted +
    '">' +
    esc(String(source).slice(0, 55)) +
    '</text>' +
    body +
    '</g></svg>';
  return {
    svg,
    width,
    height,
    title,
    plot,
    windPlot: plots.wind,
    plots,
    unit: 'm',
    view,
    frame: frame.timestamp || date + ' ' + time,
  };
}

// Large, separate analysis scene. Physical heights remain in the solver; a
// labelled 0–40 m street-level crop makes pedestrians and streetscape readable.
export function streetAnalysisDrawing(
  section,
  frame,
  {
    kind = 'shade',
    theme = 'light',
    windMax,
    fullHeight = false,
    physicalHeightLimit = null,
    physicalHeightExtent = null,
    physicalWidthExtent = null,
    compact = false,
    live = false,
    source = 'Loaded site geometry / source not documented',
  } = {},
) {
  const width = 1200,
    height = compact ? 460 : 660,
    dark = theme === 'dark',
    ink = dark ? P.darkInk : P.ink,
    muted = dark ? P.darkMuted : P.muted,
    id = 'street-detail-' + kind,
    rect = { x: 36, y: 52, width: 1128, height: compact ? 200 : 440 },
    d = sectionPlot(section, frame, rect, kind, theme, id, {
      sectionIllustration: true,
      hideLegend: live,
      windMax,
      widthExtent: physicalWidthExtent,
      heightExtent: physicalHeightExtent,
      heightLimit: Number.isFinite(physicalHeightLimit)
        ? physicalHeightLimit
        : fullHeight
          ? null
          : 40,
    });
  const title =
      kind === 'shade'
        ? 'Solar shading / moving grey shadows'
        : 'Airflow / selected-day regional forcing',
    note = fullHeight
      ? 'Full supported building height · equal metre scale'
      : 'Street-level window 0–' +
        fmt(d.plot.world.zMax) +
        ' m · upper building portions may be cropped · equal metre scale';
  let dimensions = '';
  const dim = section.streetInterval,
    centre = section.centerDistance || section.profile.length / 2,
    x = (v) => d.plot.origin[0] + (v - d.plot.world.xMin) * d.plot.scaleX;
  for (const [i, label, value, interval] of [
    [0, 'W façade', section.facadeWidth, dim],
    [
      1,
      'W road',
      section.roadWidth,
      section.roadWidth
        ? { lo: centre - section.roadWidth / 2, hi: centre + section.roadWidth / 2 }
        : null,
    ],
    [2, 'W pedestrian clear', section.pedestrianWidth, null],
  ]) {
    const yy = (compact ? 337 : 556) + i * 17;
    if (i === 2 && section.pedestrianIntervals?.length)
      for (const span of section.pedestrianIntervals)
        dimensions +=
          '<path data-width-dimension="pedestrian" d="M' +
          x(span.lo) +
          ' ' +
          yy +
          'H' +
          x(span.hi) +
          'M' +
          x(span.lo) +
          ' ' +
          (yy - 3) +
          'v6M' +
          x(span.hi) +
          ' ' +
          (yy - 3) +
          'v6" fill="none" stroke="' +
          ink +
          '"/>';
    if (value && interval)
      dimensions +=
        '<path d="M' +
        x(interval.lo) +
        ' ' +
        yy +
        'H' +
        x(interval.hi) +
        'M' +
        x(interval.lo) +
        ' ' +
        (yy - 3) +
        'v6M' +
        x(interval.hi) +
        ' ' +
        (yy - 3) +
        'v6" fill="none" stroke="' +
        ink +
        '"/>';
    dimensions +=
      '<text x="36" y="' +
      (yy - 4) +
      '" font-size="10" fill="' +
      muted +
      '">' +
      label +
      ': ' +
      (value ? fmt(value) + ' m' : 'not supplied / not inferred') +
      '</text>';
  }
  const credit = /OpenStreetMap|OSM|Overpass/.test(source)
      ? '© OpenStreetMap contributors / ODbL'
      : String(source),
    stamp =
      (section.name || 'Mapped street') +
      ' · section ' +
      ['A–B', 'C–D', 'E–F'][(section.cutNumber || 1) - 1] +
      ' · ' +
      (frame.date || '') +
      ' ' +
      (frame.label || '') +
      (frame.timeBasis === 'LAST' ? '' : ' local');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="' +
    height +
    '" viewBox="0 0 1200 ' +
    height +
    '" data-projection="orthographic" data-section-frame="' +
    frame.timestamp +
    '" data-analysis-kind="' +
    kind +
    '" role="img" aria-label="' +
    title +
    '"><rect width="1200" height="' +
    height +
    '" fill="' +
    (dark ? P.carbon : P.paper) +
    '"/><g font-family="Geist,Arial,sans-serif"><text x="36" y="27" font-size="16" font-weight="650" fill="' +
    ink +
    '">' +
    title +
    '</text><text data-section-timestamp="true" x="1164" y="27" text-anchor="end" font-size="11" fill="' +
    muted +
    '">' +
    esc(stamp.slice(0, 95)) +
    '</text>' +
    d.svg +
    dimensions +
    '<text x="36" y="' +
    (compact ? 410 : 603) +
    '" font-size="12" fill="' +
    muted +
    '">' +
    esc(
      (kind === 'shade'
        ? 'Grey fill: solar-occluded section volume · dark band: ground shadow. '
        : '') +
        note +
        (kind === 'wind'
          ? ' · ' +
            (frame.regime?.name || 'Unclassified') +
            ' / analytical flow regime, unvalidated CFD'
          : ''),
    ) +
    '</text><text x="36" y="' +
    (compact ? 438 : 630) +
    '" font-size="10" fill="' +
    muted +
    '">Geometry: ' +
    esc(credit.slice(0, 145)) +
    '</text></g></svg>';
  if (live) {
    const vx = d.plot.x - 22,
      vy = d.plot.y - 8,
      vw = d.plot.width + 44,
      vh = d.plot.height + 36,
      plot = {
        ...d.plot,
        x: d.plot.x - vx,
        y: d.plot.y - vy,
        origin: [d.plot.origin[0] - vx, d.plot.origin[1] - vy],
      };
    return {
      width: vw,
      height: vh,
      title,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        vw +
        '" height="' +
        vh +
        '" viewBox="0 0 ' +
        vw +
        ' ' +
        vh +
        '" data-analysis-kind="' +
        kind +
        '" data-section-frame="' +
        frame.timestamp +
        '" role="img" aria-label="' +
        title +
        '"><g font-family="Arial,sans-serif" transform="translate(' +
        -vx +
        ' ' +
        -vy +
        ')">' +
        d.svg +
        '</g></svg>',
      plot,
      plots: { [kind]: plot },
      windPlot: kind === 'wind' ? plot : null,
    };
  }
  return {
    studyDate: frame.date,
    studyTime: frame.label,
    metricDenominator:
      kind === 'wind'
        ? '2D screening velocity (m/s), regional inflow; not validated CFD'
        : 'Ground section span and separately source-supported pedestrian intervals (m)',
    cartography: { projection: 'section', metersPerUnit: 1 / d.plot.scaleX },
    svg,
    width,
    height,
    title,
    plot: d.plot,
    plots: { [kind]: d.plot },
    windPlot: kind === 'wind' ? d.plot : null,
  };
}
