import { contextGrid, featureArea } from './context-core.js';
export const coverClasses = {
  10: ['Tree cover', '#006400'],
  20: ['Shrubland', '#ffbb22'],
  30: ['Grassland', '#ffff4c'],
  40: ['Cropland', '#f096ff'],
  50: ['Built-up', '#fa0000'],
  60: ['Bare / sparse vegetation', '#b4b4b4'],
  70: ['Snow / ice', '#f0f0f0'],
  80: ['Permanent water', '#0064c8'],
  90: ['Herbaceous wetland', '#0096a0'],
  95: ['Mangroves', '#00cf75'],
  100: ['Moss / lichen', '#fae6a0'],
};
export function worldCoverTile([lon, lat]) {
  const y = Math.floor(lat / 3) * 3,
    x = Math.floor(lon / 3) * 3;
  return (
    (y < 0 ? 'S' : 'N') +
    String(Math.abs(y)).padStart(2, '0') +
    (x < 0 ? 'W' : 'E') +
    String(Math.abs(x)).padStart(3, '0')
  );
}
export async function loadWorldCover(context, { signal } = {}) {
  signal?.throwIfAborted();
  await import('./vendor/geotiff.js');
  signal?.throwIfAborted();
  const cells = contextGrid(context, 0, 625),
    groups = new Map();
  for (const cell of cells) {
    const tile = worldCoverTile(cell.point);
    if (!groups.has(tile)) groups.set(tile, []);
    groups.get(tile).push(cell);
  }
  const features = [];
  for (const [tile, list] of groups) {
    signal?.throwIfAborted();
    const xs = list.map((c) => c.point[0]),
      ys = list.map((c) => c.point[1]),
      pad = 0.0001,
      minX = Math.min(...xs) - pad,
      maxX = Math.max(...xs) + pad,
      minY = Math.min(...ys) - pad,
      maxY = Math.max(...ys) + pad;
    const tiff = await globalThis.GeoTIFF.fromUrl(
      '/api/landcover?tile=' + tile,
      { allowFullFile: false, blockSize: 65536, cacheSize: 32 },
      signal,
    );
    try {
      const raster = await tiff.readRasters({
        bbox: [minX, minY, maxX, maxY],
        width: 48,
        height: 48,
        samples: [0],
        interleave: true,
        resampleMethod: 'nearest',
        signal,
      });
      signal?.throwIfAborted();
      for (const cell of list) {
        const x = Math.min(
            47,
            Math.max(0, Math.floor(((cell.point[0] - minX) / (maxX - minX)) * 48)),
          ),
          y = Math.min(47, Math.max(0, Math.floor(((maxY - cell.point[1]) / (maxY - minY)) * 48))),
          code = raster[y * 48 + x],
          item = coverClasses[code];
        if (!item) continue;
        features.push({
          type: 'Feature',
          geometry: cell.geometry,
          properties: {
            kind: 'satellite-land-cover',
            value: code,
            category: item[0],
            color: item[1],
            classCode: code,
            area: featureArea({ geometry: cell.geometry }, context),
            source: 'ESA WorldCover 2021 v200',
            sourceURL: 'https://esa-worldcover.org/en/data-access',
            year: 2021,
            nativeResolution: 10,
            analysisCellMetres: cell.size,
          },
        });
      }
    } finally {
      await tiff.close?.();
    }
  }
  return {
    features,
    source: 'ESA WorldCover 2021 v200 · CC BY 4.0',
    year: 2021,
    method:
      '2021 satellite land-cover classes (native 10 m), nearest-neighbour samples on a bounded clipped analysis grid. This is surface cover, not functional zoning or a current canopy survey.',
    credit:
      '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',
  };
}
export async function loadPopulation(boundary, { signal, year = 2025 } = {}) {
  const ring = boundary.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6));
  if (ring.length > 130)
    throw Error('Population service needs a boundary with at most 130 vertices.');
  const response = await fetch(
    '/api/population?' + new URLSearchParams({ ring: JSON.stringify(ring), year }),
    { signal },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Population provider did not return an estimate.');
  return result;
}

export function decodeSurfaceTemperature(data, boundary) {
  const features = [],
    dates = [...new Set((data.subset || []).map((r) => r.calendar_date))].sort().reverse(),
    radius = 6371007.181,
    rad = Math.PI / 180,
    geographic = (x, y) => {
      const lat = y / radius;
      return [x / (radius * Math.cos(lat)) / rad, lat / rad];
    };
  for (const date of dates) {
    const rows = data.subset.filter((r) => r.calendar_date === date),
      temperature = rows.find((r) => r.band === 'LST_Day_1km'),
      quality = rows.find((r) => r.band === 'QC_Day');
    if (!temperature || !quality) continue;
    for (let j = 0; j < data.nrows; j++)
      for (let i = 0; i < data.ncols; i++) {
        const k = j * data.ncols + i,
          dn = temperature.data[k],
          qc = quality.data[k];
        if (!(dn > 0) || !Number.isInteger(qc) || (qc & 3) !== 0 || ((qc >> 6) & 3) > 1) continue;
        const value = dn * 0.02 - 273.15;
        if (value < -90 || value > 90) continue;
        const x = Number(data.xllcorner) + i * data.cellsize,
          y = Number(data.yllcorner) + (data.nrows - j - 1) * data.cellsize,
          ring = [
            [x, y],
            [x + data.cellsize, y],
            [x + data.cellsize, y + data.cellsize],
            [x, y + data.cellsize],
            [x, y],
          ].map((p) => geographic(...p)),
          clip = globalThis.polygonClipping.intersection([ring], [boundary]);
        for (const coordinates of clip)
          features.push({
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates },
            properties: {
              value,
              surface_temperature_c: value,
              source: 'NASA Terra MOD11A2 / ORNL DAAC',
              sourceDate: date,
              nativeResolution: data.cellsize,
              quality: qc,
            },
          });
      }
    if (features.length)
      return {
        features,
        date,
        source: 'NASA Terra MOD11A2 / ORNL DAAC',
        resolution: data.cellsize,
        method:
          'Daytime land-surface temperature from an eight-day MODIS composite, approximately 1 km native grid. DN × 0.02 K − 273.15. Mandatory QA=good; reported LST error ≤2 K; fill/cloud/poor-quality pixels excluded. Most recent supported composite at or before the study date.',
      };
  }
  throw Error(
    'The latest three satellite composites contain no supported clear pixels in this boundary.',
  );
}
export async function loadSurfaceTemperature(context, { signal } = {}) {
  const response = await fetch(
      '/api/surface-temperature?' +
        new URLSearchParams({
          lat: context.study.center[1],
          lon: context.study.center[0],
          date: context.date,
          size: 3,
        }),
      { signal },
    ),
    data = await response.json();
  if (!response.ok) throw Error(data.error || 'Satellite subset could not be acquired.');
  signal?.throwIfAborted();
  return decodeSurfaceTemperature(data, context.boundary);
}
