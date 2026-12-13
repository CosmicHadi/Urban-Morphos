import { buildingDataResponse } from './building-data.js';
import { dayWindResponse } from './day-wind.js';
const basemapTileCache = new Map();
let basemapCacheBytes = 0;
const terrainTileCache = new Map(),
  elevationGridCache = new Map();
// Bounded, authenticated callers only. Fixed provider origins; no arbitrary URL proxy.
const connectionHealthCache = new Map();
export async function publicDataResponse(request, { fetcher = fetch } = {}) {
  const url = new URL(request.url),
    path = url.pathname,
    json = (status, body) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]);
  if (path === '/api/basemap-status') {
    const group = url.searchParams.get('group') || 'maps';
    if (connectionHealthCache.get(group)?.expires > Date.now())
      return json(200, connectionHealthCache.get(group).result);
    const tile = (z, lon, lat) => [
      Math.floor(((lon + 180) / 360) * 2 ** z),
      Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z),
    ];
    const [tx, ty] = tile(14, 55.3, 25.2),
      [bx, by] = tile(13, 55.3, 25.2);
    const local = (p, headers) => new Request(url.origin + p, { headers });
    const adapter = (p, headers) => publicDataResponse(local(p, headers), { fetcher });
    const direct = (target, options = {}) =>
      fetcher(target, { signal, redirect: 'follow', ...options });
    const probes = {
      maps: [
        [
          'vector-style-adapter',
          () => adapter('/api/basemap?provider=openfree&path=/styles/positron'),
        ],
        ['vector-tilejson-adapter', () => adapter('/api/basemap?provider=openfree&path=/planet')],
        ['raster-tile-adapter', () => adapter('/api/basemap?provider=osm&path=/9/334/219.png')],
        [
          'vector-tile-adapter',
          async () => {
            const metadata = await adapter('/api/basemap?provider=openfree&path=/planet');
            if (!metadata.ok) return metadata;
            const tilejson = await metadata.json();
            const target = new URL(
              tilejson.tiles[0].replace('{z}', '9').replace('{x}', '334').replace('{y}', '219'),
            );
            return adapter(
              '/api/basemap?provider=openfree&path=' + encodeURIComponent(target.pathname),
            );
          },
        ],

        [
          'edge-redirect-compatibility',
          () => direct('https://tiles.openfreemap.org/styles/positron', { redirect: 'manual' }),
        ],
        [
          'direct-provider-comparison',
          () => direct('https://tiles.openfreemap.org/styles/positron'),
        ],
      ],
      terrain: [
        ['terrain-tile-adapter', () => adapter('/api/terrain-tile?z=14&x=' + tx + '&y=' + ty)],
        [
          'elevation-grid-adapter',
          () => adapter('/api/elevation-grid?bbox=55.299,25.199,55.301,25.201'),
        ],
        [
          'landcover-range-adapter',
          () => adapter('/api/landcover?tile=N24E054', { Range: 'bytes=0-63' }),
        ],
      ],
      weather: [
        [
          'day-wind-adapter',
          () =>
            dayWindResponse(local('/api/day-wind?city=dubai&lat=25.2&lon=55.3&date=2025-06-21'), {
              fetcher,
            }),
        ],
        [
          'climate-archive',
          () =>
            direct(
              'https://archive-api.open-meteo.com/v1/archive?latitude=25.2&longitude=55.3&start_date=2025-06-21&end_date=2025-06-21&hourly=temperature_2m,wind_speed_10m,shortwave_radiation',
            ),
        ],
        [
          'air-quality',
          () =>
            direct(
              'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=25.2&longitude=55.3&hourly=pm2_5',
            ),
        ],
      ],
      geometry: [
        [
          'building-tile-adapter',
          () =>
            buildingDataResponse(local('/api/building-tile?z=13&x=' + bx + '&y=' + by), {
              fetcher,
            }),
        ],
        [
          'osm-site-map',
          () =>
            direct(
              'https://api.openstreetmap.org/api/0.6/map?bbox=55.2998,25.1998,55.3002,25.2002',
            ),
        ],
        ['legacy-overpass-reference', () => direct('https://overpass-api.de/api/status')],
        [
          'geocoding',
          () =>
            direct('https://nominatim.openstreetmap.org/search?q=Dubai&format=json&limit=1', {
              headers: {
                'User-Agent': 'UrbanMorphos/1.0 (+https://github.com/CosmicHadi/Urban-Morphos)',
              },
            }),
        ],
      ],
      environment: [
        [
          'surface-temperature-adapter',
          () => adapter('/api/surface-temperature?lat=25.2&lon=55.3&date=2025-06-21&size=1'),
        ],
        ['population-api-route', () => direct('https://api.worldpop.org/v2/population')],
      ],
    };
    if (!probes[group]) return json(400, { error: 'Unknown service group.' });
    const checks = [];
    for (const [name, run] of probes[group]) {
      const started = Date.now();
      try {
        const response = await run();
        const contentType = response.headers.get('content-type');
        let detail;
        if (!response.ok && contentType?.includes('json')) {
          const body = await response.json();
          detail = String(body.error || body.detail || '').slice(0, 180);
        } else await response.body?.cancel();
        checks.push({
          name,
          status: response.status,
          contentType,
          milliseconds: Date.now() - started,
          ...(detail ? { detail } : {}),
        });
      } catch (error) {
        checks.push({
          name,
          error: String(error.message).slice(0, 180),
          milliseconds: Date.now() - started,
        });
      }
    }
    const result = { group, checkedAt: new Date().toISOString(), checks };
    connectionHealthCache.set(group, { expires: Date.now() + 60000, result });
    return json(200, result);
  }
  if (path === '/api/basemap') {
    const provider = url.searchParams.get('provider'),
      resource = url.searchParams.get('path') || '';
    const tile = resource.match(
      /^\/(?:planet\/[A-Za-z0-9_-]+\/|natural_earth\/ne2sr\/)?(\d+)\/(\d+)\/(\d+)\.(png|pbf)$/,
    );
    const metadata = provider === 'openfree' && ['/styles/positron', '/planet'].includes(resource);
    const allowed =
      provider === 'openfree'
        ? /^\/(?:planet\/[A-Za-z0-9_-]+\/\d+\/\d+\/\d+\.pbf|natural_earth\/ne2sr\/\d+\/\d+\/\d+\.png)$/.test(
            resource,
          )
        : provider === 'osm' && /^\/\d+\/\d+\/\d+\.png$/.test(resource);
    if (
      !metadata &&
      (!allowed || !tile || +tile[1] > 22 || +tile[2] >= 2 ** +tile[1] || +tile[3] >= 2 ** +tile[1])
    )
      return json(400, { error: 'Invalid basemap resource.' });
    const key = provider + resource,
      cached = fetcher === fetch && basemapTileCache.get(key);
    const headers = {
      'Content-Type': metadata
        ? 'application/json'
        : resource.endsWith('.pbf')
          ? 'application/x-protobuf'
          : 'image/png',
      'Cache-Control': 'private, max-age=3600',
    };
    if (cached && cached.expires > Date.now()) return new Response(cached.bytes, { headers });
    try {
      const upstream = await fetcher(
        (provider === 'openfree'
          ? 'https://tiles.openfreemap.org'
          : 'https://tile.openstreetmap.org') + resource,
        {
          signal,
          redirect: 'follow',
          headers: {
            'User-Agent': 'UrbanMorphos/1.0 (+https://github.com/CosmicHadi/Urban-Morphos)',
            Accept: metadata ? 'application/json' : '*/*',
          },
        },
      );
      if (!upstream.ok) {
        console.warn('basemap upstream', provider, upstream.status);
        await upstream.body?.cancel();
        return json(502, { error: 'Basemap tiles are temporarily unavailable.' });
      }
      if (+(upstream.headers.get('content-length') || 0) > 2 * 1024 * 1024) {
        await upstream.body?.cancel();
        return json(502, { error: 'Basemap resource exceeds size limit.' });
      }
      const bytes = await upstream.arrayBuffer();
      if (bytes.byteLength > 2 * 1024 * 1024)
        return json(502, { error: 'Basemap resource exceeds size limit.' });
      if (fetcher === fetch) {
        if (basemapTileCache.has(key))
          basemapCacheBytes -= basemapTileCache.get(key).bytes.byteLength;
        basemapTileCache.set(key, { bytes, expires: Date.now() + 3600000 });
        basemapCacheBytes += bytes.byteLength;
        while (basemapCacheBytes > 8 * 1024 * 1024 || basemapTileCache.size > 128) {
          const oldest = basemapTileCache.keys().next().value;
          basemapCacheBytes -= basemapTileCache.get(oldest).bytes.byteLength;
          basemapTileCache.delete(oldest);
        }
      }
      return new Response(bytes, { headers });
    } catch (error) {
      console.warn('basemap connection', provider, String(error.message).slice(0, 200));
      return json(502, { error: 'Basemap connection failed.' });
    }
  }
  if (path === '/api/terrain-tile') {
    const z = Number(url.searchParams.get('z')),
      x = Number(url.searchParams.get('x')),
      y = Number(url.searchParams.get('y'));
    if (z !== 14 || ![x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z)
      return json(400, { error: 'Invalid elevation tile.' });
    const key = z + '/' + x + '/' + y,
      cached = fetcher === fetch ? terrainTileCache.get(key) : null;
    if (cached && cached.expires > Date.now())
      return new Response(cached.bytes, {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' },
      });
    for (const origin of [
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/',
      'https://elevation-tiles-prod.s3.us-east-1.amazonaws.com/terrarium/',
      'https://elevation-tiles-prod-eu.s3.eu-central-1.amazonaws.com/terrarium/',
    ]) {
      try {
        const response = await fetcher(origin + key + '.png', {
          signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
          redirect: 'follow',
        });
        if (!response.ok) {
          await response.body?.cancel();
          continue;
        }
        const bytes = await response.arrayBuffer(),
          a = new Uint8Array(bytes);
        if (
          bytes.byteLength > 1024 * 1024 ||
          a.length < 8 ||
          a[0] !== 137 ||
          a[1] !== 80 ||
          a[2] !== 78 ||
          a[3] !== 71
        )
          continue;
        if (fetcher === fetch) {
          terrainTileCache.set(key, { bytes, expires: Date.now() + 86400000 });
          while (terrainTileCache.size > 32)
            terrainTileCache.delete(terrainTileCache.keys().next().value);
        }
        return new Response(bytes, {
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'private, max-age=86400',
            'X-Elevation-Provider': origin.includes('-eu.') ? 'Mapzen EU mirror' : 'Mapzen US',
          },
        });
      } catch (error) {
        if (request.signal.aborted) throw error;
      }
    }
    return json(502, {
      error:
        'Terrain tile mirrors could not be reached; the independent elevation fallback will be tried.',
    });
  }
  if (path === '/api/elevation-grid') {
    const box = (url.searchParams.get('bbox') || '').split(',').map(Number);
    if (box.length !== 4 || !box.every(Number.isFinite))
      return json(400, { error: 'Invalid elevation boundary.' });
    const [w, s, e, n] = box,
      cityBounds = [
        [54.9, 24.8, 55.65, 25.45],
        [51.35, 25.13, 51.65, 25.43],
        [46.35, 24.3, 47.05, 25.1],
        [58.0, 23.35, 58.75, 23.85],
        [50.48, 26.12, 50.65, 26.29],
      ];
    if (
      !(w < e && s < n) ||
      !cityBounds.some((b) => w >= b[0] && s >= b[1] && e <= b[2] && n <= b[3]) ||
      (e - w) * 111320 * Math.cos((((s + n) / 2) * Math.PI) / 180) > 2100 ||
      (n - s) * 111320 > 2100
    )
      return json(400, {
        error: 'Elevation is limited to selected sites in the five supported cities.',
      });
    const key = box.join(','),
      cached = fetcher === fetch ? elevationGridCache.get(key) : null;
    if (cached) return json(200, cached);
    const width = 9,
      height = 9,
      locations = Array.from(
        { length: 81 },
        (_, i) =>
          (s + (Math.floor(i / width) * (n - s)) / (height - 1)).toFixed(6) +
          ',' +
          (w + ((i % width) * (e - w)) / (width - 1)).toFixed(6),
      ).join('|');
    try {
      const response = await fetcher(
        'https://api.opentopodata.org/v1/srtm90m?' +
          new URLSearchParams({ locations, interpolation: 'bilinear' }),
        { signal },
      );
      if (!response.ok)
        return json(502, {
          error: 'The independent SRTM elevation service is temporarily unavailable.',
        });
      const data = await response.json();
      if (data.status !== 'OK' || data.results?.length !== 81)
        return json(502, { error: 'The elevation source returned incomplete grid data.' });
      const result = {
        width,
        height,
        values: data.results.map((r) => (Number.isFinite(r.elevation) ? r.elevation : null)),
        source: 'SRTM 90 m / Open Topo Data',
        method:
          'Independent SRTM 90 m elevation fallback, bilinear source sampling on a 9×9 site grid; coarser than terrain tiles, not surveyed ground.',
      };
      if (fetcher === fetch) {
        elevationGridCache.set(key, result);
        while (elevationGridCache.size > 12)
          elevationGridCache.delete(elevationGridCache.keys().next().value);
      }
      return json(200, result);
    } catch (error) {
      if (request.signal.aborted) throw error;
      return json(502, {
        error: 'Elevation sources could not be reached. Retry later; no terrain has been invented.',
      });
    }
  }
  if (path === '/api/landcover') {
    const tile = url.searchParams.get('tile'),
      range = request.headers.get('range'),
      match = /^bytes=(\d+)-(\d+)$/.exec(range || '');
    if (
      !/^[NS]\d{2}[EW]\d{3}$/.test(tile || '') ||
      !match ||
      Number(match[2]) < Number(match[1]) ||
      Number(match[2]) - Number(match[1]) > 4 * 1024 * 1024
    )
      return json(400, { error: 'A valid tile and bounded byte range are required.' });
    const response = await fetcher(
      'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_' +
        tile +
        '_Map.tif',
      { headers: { Range: range }, signal },
    );
    if (response.status !== 206) {
      await response.body?.cancel();
      return json(502, { error: 'The land-cover tile could not be read as a bounded range.' });
    }
    return new Response(response.body, {
      status: 206,
      headers: {
        'Content-Type': 'image/tiff',
        'Content-Range': response.headers.get('content-range'),
        'Accept-Ranges': 'bytes',
      },
    });
  }
  if (path === '/api/surface-temperature') {
    const lat = Number(url.searchParams.get('lat')),
      lon = Number(url.searchParams.get('lon')),
      date = url.searchParams.get('date'),
      size = Math.max(1, Math.min(4, Number(url.searchParams.get('size')) || 2));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180)
      return json(400, { error: 'Valid satellite coordinates are required.' });
    const base = 'https://modis.ornl.gov/rst/api/v1/MOD11A2/',
      params = new URLSearchParams({ latitude: lat, longitude: lon }),
      datesResponse = await fetcher(base + 'dates?' + params, {
        headers: { Accept: 'application/json' },
        signal,
      });
    if (!datesResponse.ok)
      return json(502, { error: 'Satellite date catalogue temporarily unavailable.' });
    const dates = await datesResponse.json(),
      available = (dates.dates || []).filter((d) => !date || d.calendar_date <= date).slice(-3);
    if (!available.length)
      return json(502, { error: 'No satellite composites precede this study date.' });
    params.set('startDate', available[0].modis_date);
    params.set('endDate', available.at(-1).modis_date);
    params.set('kmAboveBelow', size);
    params.set('kmLeftRight', size);
    const response = await fetcher(base + 'subset?' + params, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return json(502, { error: 'Satellite subset temporarily unavailable.' });
    return json(200, await response.json());
  }
  if (path === '/api/population') {
    let ring;
    try {
      ring = JSON.parse(url.searchParams.get('ring'));
    } catch {
      return json(400, { error: 'Invalid boundary.' });
    }
    if (
      !Array.isArray(ring) ||
      ring.length < 4 ||
      ring.length > 130 ||
      ring.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 2 ||
          !p.every(Number.isFinite) ||
          Math.abs(p[0]) > 180 ||
          Math.abs(p[1]) > 90,
      )
    )
      return json(400, { error: 'A bounded geographic polygon is required.' });
    const xs = ring.map((p) => p[0]),
      ys = ring.map((p) => p[1]);
    if ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) > 1)
      return json(400, { error: 'Use a site-scale population boundary.' });
    const year = Math.max(2015, Math.min(2030, Number(url.searchParams.get('year')) || 2025)),
      upstream = await fetcher('https://api.worldpop.org/v2/population', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geojson: { type: 'Polygon', coordinates: [ring] },
          year,
          resolution: '100m',
        }),
        signal,
      });
    if (!upstream.ok) return json(502, { error: 'Population service temporarily unavailable.' });
    const task = await upstream.json();
    if (!/^[\da-f-]{36}$/i.test(task.task_id || ''))
      return json(502, { error: 'Population service returned an invalid task.' });
    for (let attempt = 0; attempt < 20; attempt++) {
      signal.throwIfAborted();
      const response = await fetcher('https://api.worldpop.org/v2/tasks/' + task.task_id, {
        signal,
      });
      if (!response.ok) return json(502, { error: 'Population task could not be read.' });
      const data = await response.json();
      if (data.status === 'success') {
        const r = data.result;
        if (
          typeof r?.total_population !== 'number' ||
          !Number.isFinite(r.total_population) ||
          r.total_population < 0
        )
          return json(502, { error: 'Population estimate has no valid total.' });
        return json(200, {
          total: r.total_population,
          year: r.data_year,
          source: r.data_source,
          resolution: 100,
          sourceURL: 'https://www.worldpop.org/',
          kind: 'modelled gridded population',
          attribution: 'WorldPop, University of Southampton / CC BY 4.0',
        });
      }
      if (data.status === 'failure')
        return json(502, { error: 'The population provider could not calculate this boundary.' });
      await new Promise((resolve, reject) => {
        const abort = () => {
            clearTimeout(timer);
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          timer = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
          }, 750);
        signal.addEventListener('abort', abort, { once: true });
      });
    }
    return json(504, { error: 'Population calculation exceeded the request deadline.' });
  }
  return null;
}
