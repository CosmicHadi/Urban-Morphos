import { project, unproject } from './geometry.js';
import { clipSegment } from './boundary.js';
import { decodeTerrarium } from './terrain.js';
const tiles = new Map();
function pixel([lon, lat], z) {
  const n = 2 ** z,
    x = ((lon + 180) / 360) * n,
    y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  return {
    tx: Math.floor(x),
    ty: Math.floor(y),
    px: Math.min(255, Math.floor((x % 1) * 256)),
    py: Math.min(255, Math.floor((y % 1) * 256)),
  };
}
export function contourGrid(
  values,
  { width, height, minX, minY, stepX, stepY, origin, boundary, interval } = {},
) {
  const ring = boundary.map((p) => project(p, origin)),
    valid = values.filter(Number.isFinite),
    lo = Math.min(...valid),
    hi = Math.max(...valid);
  if (!valid.length) throw Error('Elevation tiles contain no supported values.');
  interval = interval || [1, 2, 5, 10, 20, 50, 100].find((v) => v >= (hi - lo) / 12) || 100;
  const features = [];
  for (let level = Math.ceil(lo / interval) * interval; level <= hi; level += interval) {
    for (let y = 0; y < height - 1; y++)
      for (let x = 0; x < width - 1; x++) {
        const v = [
            values[y * width + x],
            values[y * width + x + 1],
            values[(y + 1) * width + x + 1],
            values[(y + 1) * width + x],
          ],
          p = [
            [minX + x * stepX, minY + y * stepY],
            [minX + (x + 1) * stepX, minY + y * stepY],
            [minX + (x + 1) * stepX, minY + (y + 1) * stepY],
            [minX + x * stepX, minY + (y + 1) * stepY],
          ];
        if (!v.every(Number.isFinite)) continue;
        const hits = [];
        for (let e = 0; e < 4; e++) {
          const k = (e + 1) % 4;
          if (v[e] >= level === v[k] >= level) continue;
          const t = (level - v[e]) / (v[k] - v[e]);
          hits.push({
            e,
            p: [p[e][0] + (p[k][0] - p[e][0]) * t, p[e][1] + (p[k][1] - p[e][1]) * t],
          });
        }
        let pairs = [];
        if (hits.length === 2) pairs = [[hits[0].p, hits[1].p]];
        else if (hits.length === 4) {
          const centreHigh = v.reduce((s, n) => s + n, 0) / 4 >= level,
            ids =
              centreHigh === v[0] >= level
                ? [
                    [0, 1],
                    [2, 3],
                  ]
                : [
                    [0, 3],
                    [1, 2],
                  ];
          pairs = ids.map(([a, b]) => [hits[a].p, hits[b].p]);
        }
        for (const [a, b] of pairs)
          for (const span of clipSegment(a, b, ring)) {
            if (Math.hypot(span.a[0] - span.b[0], span.a[1] - span.b[1]) < 0.01) continue;
            features.push({
              type: 'Feature',
              id: 'dem-contour-' + features.length,
              properties: {
                kind: 'contour',
                ele: level,
                elevation: level,
                value: level,
                unit: 'm',
                source: 'Mapzen Terrain Tiles / AWS Open Data',
                interval_m: interval,
              },
              geometry: {
                type: 'LineString',
                coordinates: [unproject(span.a, origin), unproject(span.b, origin)],
              },
            });
          }
      }
  }
  return {
    features,
    min: lo,
    max: hi,
    interval,
    source: 'Mapzen Terrain Tiles / AWS Open Data',
    sourceURL: 'https://registry.opendata.aws/terrain-tiles/',
    attribution:
      'Mapzen Terrain Tiles; SRTM/GMTED2010 courtesy USGS; ETOPO1 courtesy NOAA; UK data © Environment Agency 2015; Europe Copernicus EU-DEM',
    method:
      'Marching-squares contours from sampled Terrarium bare-earth elevations, clipped to the selected boundary. Mixed global DEM sources; not survey-grade or kerb-scale detail.',
  };
}
async function loadTileContours(study, boundary, { signal, fetcher = fetch } = {}) {
  const z = 14,
    size = 65,
    ring = boundary.map((p) => project(p, study.center)),
    xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]),
    minX = Math.min(...xs),
    minY = Math.min(...ys),
    stepX = (Math.max(...xs) - minX) / (size - 1),
    stepY = (Math.max(...ys) - minY) / (size - 1),
    samples = Array.from({ length: size * size }, (_, i) =>
      pixel(
        unproject([minX + (i % size) * stepX, minY + Math.floor(i / size) * stepY], study.center),
        z,
      ),
    ),
    keys = [...new Set(samples.map((p) => p.tx + '/' + p.ty))];
  if (keys.length > 25) throw Error('Contour request exceeds the selected-site tile limit.');
  const data = new Map();
  await Promise.all(
    keys.map(async (key) => {
      signal?.throwIfAborted();
      if (tiles.has(key)) {
        data.set(key, tiles.get(key));
        return;
      }
      const response = await fetcher(
        '/api/terrain-tile?' +
          new URLSearchParams({ z, x: key.split('/')[0], y: key.split('/')[1] }),
        { signal },
      );
      if (!response.ok)
        throw Error('Elevation tiles could not be loaded (' + response.status + ').');
      const bitmap = await createImageBitmap(await response.blob());
      try {
        signal?.throwIfAborted();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0, 0, 256, 256).data;
        tiles.set(key, pixels);
        data.set(key, pixels);
        while (tiles.size > 32) tiles.delete(tiles.keys().next().value);
      } finally {
        bitmap.close();
      }
    }),
  );
  signal?.throwIfAborted();
  const values = samples.map((p) => {
    const a = data.get(p.tx + '/' + p.ty),
      i = (p.py * 256 + p.px) * 4,
      h = decodeTerrarium(a[i], a[i + 1], a[i + 2]);
    return h >= -500 && h <= 9000 ? h : null;
  });
  return {
    ...contourGrid(values, {
      width: size,
      height: size,
      minX,
      minY,
      stepX,
      stepY,
      origin: study.center,
      boundary,
    }),
    cells: values.map((elevation, i) => ({
      x: minX + (i % size) * stepX,
      y: minY + Math.floor(i / size) * stepY,
      elevation,
      size: Math.max(stepX, stepY),
    })),
    sampleSpacingMetres: Math.max(stepX, stepY),
    tileZoom: z,
    acquiredAt: new Date().toISOString(),
  };
}

export async function loadSiteContours(study, boundary, { signal, fetcher = fetch } = {}) {
  try {
    return await loadTileContours(study, boundary, { signal, fetcher });
  } catch (error) {
    if (signal?.aborted) throw error;
    const ring = boundary.map((p) => project(p, study.center)),
      xs = ring.map((p) => p[0]),
      ys = ring.map((p) => p[1]),
      minX = Math.min(...xs),
      minY = Math.min(...ys),
      maxX = Math.max(...xs),
      maxY = Math.max(...ys),
      lo = unproject([minX, minY], study.center),
      hi = unproject([maxX, maxY], study.center),
      response = await fetcher(
        '/api/elevation-grid?' +
          new URLSearchParams({ bbox: [lo[0], lo[1], hi[0], hi[1]].join(',') }),
        { signal },
      );
    if (!response.ok)
      throw Error('Both tile and independent elevation services are unavailable. Retry later.');
    const data = await response.json(),
      stepX = (maxX - minX) / (data.width - 1),
      stepY = (maxY - minY) / (data.height - 1),
      result = contourGrid(data.values, {
        width: data.width,
        height: data.height,
        minX,
        minY,
        stepX,
        stepY,
        origin: study.center,
        boundary,
      });
    for (const f of result.features) f.properties.source = data.source;
    return {
      ...result,
      source: data.source,
      method: data.method,
      attribution: 'SRTM data courtesy USGS / Open Topo Data',
      sourceURL: 'https://www.opentopodata.org/datasets/srtm/',
      cells: data.values.map((elevation, i) => ({
        x: minX + (i % data.width) * stepX,
        y: minY + Math.floor(i / data.width) * stepY,
        elevation,
        size: Math.max(stepX, stepY),
      })),
      sampleSpacingMetres: Math.max(stepX, stepY),
      fallback: true,
      acquiredAt: new Date().toISOString(),
    };
  }
}
