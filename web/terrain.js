import { project, unproject } from './geometry.js';
import { contains } from './boundary.js';
export function decodeTerrarium(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}
function pixel(p, z) {
  let n = 2 ** z,
    x = ((p[0] + 180) / 360) * n,
    y = ((1 - Math.asinh(Math.tan((p[1] * Math.PI) / 180)) / Math.PI) / 2) * n;
  return {
    tx: Math.floor(x),
    ty: Math.floor(y),
    px: Math.floor((x - Math.floor(x)) * 256),
    py: Math.floor((y - Math.floor(y)) * 256),
  };
}
export async function loadTerrain(study, boundary, { signal } = {}) {
  signal?.throwIfAborted();
  let z = 13,
    ring = boundary.map((p) => project(p, study.center)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    step = Math.max(maxX - minX, maxY - minY) / 12,
    points = [];
  for (let x = minX + step / 2; x < maxX; x += step)
    for (let y = minY + step / 2; y < maxY; y += step)
      if (contains([x, y], ring))
        points.push({ x, y, geographic: unproject([x, y], study.center) });
  let tiles = new Map();
  for (let p of points) {
    let v = pixel(p.geographic, z),
      key = v.tx + '/' + v.ty;
    if (!tiles.has(key)) tiles.set(key, null);
  }
  await Promise.all(
    [...tiles.keys()].map(async (key) => {
      const response = await fetch(
        'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + z + '/' + key + '.png',
        { signal },
      );
      if (!response.ok) throw Error('Elevation service unavailable (' + response.status + ').');
      const blob = await response.blob();
      signal?.throwIfAborted();
      const img = await createImageBitmap(blob);
      try {
        signal?.throwIfAborted();
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        tiles.set(key, ctx.getImageData(0, 0, 256, 256).data);
      } finally {
        img.close();
      }
    }),
  );
  let cells = points.map((p) => {
    let v = pixel(p.geographic, z),
      rgb = tiles.get(v.tx + '/' + v.ty),
      i = (v.py * 256 + v.px) * 4,
      elevation = decodeTerrarium(rgb[i], rgb[i + 1], rgb[i + 2]);
    return {
      ...p,
      size: step,
      elevation: elevation < -500 || elevation > 10000 ? null : elevation,
    };
  });
  for (let c of cells) {
    let neighbours = cells.filter(
      (p) =>
        p !== c && Number.isFinite(p.elevation) && Math.hypot(p.x - c.x, p.y - c.y) <= step * 1.01,
    );
    let slopes = neighbours.map(
      (p) =>
        (Math.atan2(Math.abs(p.elevation - c.elevation), Math.hypot(p.x - c.x, p.y - c.y)) * 180) /
        Math.PI,
    );
    c.slope = Number.isFinite(c.elevation) && slopes.length ? Math.max(...slopes) : null;
  }
  return {
    cells,
    z,
    source: 'AWS / Mapzen Terrain Tiles',
    sourceURL: 'https://registry.opendata.aws/terrain-tiles/',
    status: 'Inferred',
    method:
      'Terrarium RGB elevation decoding; 12×12 site grid; maximum finite-difference neighbour slope. Global mixed DEM sources, not local lidar; pixel survey date unavailable.',
  };
}
