// Authentication belongs to the caller. This adapter cannot proxy arbitrary URLs.
const provider =
  'https://planetarycomputer.microsoft.com/api/data/v1/vector/collections/ms-buildings/tilesets/global-footprints/tiles/';
const nycProvider =
  'https://services6.arcgis.com/yG5s3afENB5iO9fj/arcgis/rest/services/BUILDING_view/FeatureServer/0/query';
async function boundedBytes(response, maxBytes) {
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw Error('Size limit');
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error('Missing body');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error('Size limit');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return bytes;
}
export async function buildingDataResponse(
  request,
  { fetcher = fetch, maxBytes = 3 * 1024 * 1024 } = {},
) {
  const url = new URL(request.url);
  if (url.pathname === '/api/nyc-buildings')
    return nycResponse(request, url, { fetcher, maxBytes });
  if (url.pathname !== '/api/building-tile') return null;
  const json = (status, error) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  if (request.method !== 'GET') return json(405, 'Building tiles support GET only.');
  const z = url.searchParams.get('z'),
    x = url.searchParams.get('x'),
    y = url.searchParams.get('y');
  if (
    z !== '13' ||
    !/^\d{1,4}$/.test(x || '') ||
    !/^\d{1,4}$/.test(y || '') ||
    Number(x) >= 8192 ||
    Number(y) >= 8192
  )
    return json(400, 'Valid zoom-13 building tile coordinates are required.');
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
      response = await fetcher(provider + z + '/' + Number(x) + '/' + Number(y), {
        signal,
        redirect: 'manual',
        headers: { Accept: 'application/x-protobuf' },
      });
    if (!response.ok) {
      await response.body?.cancel();
      return json(502, 'Public building tile temporarily unavailable.');
    }
    if (Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      return json(502, 'Building tile exceeded the size limit.');
    }
    const reader = response.body?.getReader();
    if (!reader) return json(502, 'Building tile had no response body.');
    const chunks = [];
    let size = 0;
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return json(502, 'Building tile exceeded the size limit.');
      }
      chunks.push(value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.length;
    }
    return new Response(body, {
      headers: {
        'Content-Type': 'application/x-protobuf',
        'Cache-Control': 'private, max-age=86400',
        'X-Building-Source': 'Microsoft Planetary Computer / ODbL-1.0',
      },
    });
  } catch (error) {
    if (request.signal.aborted) throw error;
    return json(502, 'Public building tile could not be fetched within the deadline.');
  }
}
async function nycResponse(request, url, { fetcher, maxBytes }) {
  const json = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=86400' },
    });
  if (request.method !== 'GET') return json(405, { error: 'NYC buildings support GET only.' });
  const bbox = (url.searchParams.get('bbox') || '').split(',').map(Number);
  if (
    bbox.length !== 4 ||
    !bbox.every(Number.isFinite) ||
    bbox[0] < -74.3 ||
    bbox[2] > -73.65 ||
    bbox[1] < 40.45 ||
    bbox[3] > 40.95 ||
    bbox[0] >= bbox[2] ||
    bbox[1] >= bbox[3] ||
    bbox[2] - bbox[0] > 0.07 ||
    bbox[3] - bbox[1] > 0.055
  )
    return json(400, { error: 'A NYC site-scale bounding box is required.' });
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
      features = [];
    let received = 0,
      truncated = false;
    for (let offset = 0; offset < 4000; offset += 1000) {
      const params = new URLSearchParams({
          f: 'geojson',
          where: '1=1',
          geometry: bbox.join(','),
          geometryType: 'esriGeometryEnvelope',
          inSR: '4326',
          outSR: '4326',
          spatialRel: 'esriSpatialRelIntersects',
          outFields:
            'OBJECTID,DOITT_ID,NAME,HEIGHT_ROOF,GROUND_ELEVATION,GEOM_SOURCE,FEATURE_CODE,LAST_EDITED_DATE,BIN',
          orderByFields: 'OBJECTID',
          resultOffset: String(offset),
          resultRecordCount: '1000',
        }),
        r = await fetcher(nycProvider + '?' + params, { signal, redirect: 'manual' });
      if (!r.ok) throw Error('NYC upstream unavailable');
      const bytes = await boundedBytes(r, maxBytes - received);
      received += bytes.length;
      const fc = JSON.parse(new TextDecoder().decode(bytes));
      if (fc.error || !Array.isArray(fc.features)) throw Error('NYC data invalid');
      features.push(...fc.features);
      if (fc.features.length < 1000) {
        truncated = false;
        break;
      }
      truncated = true;
    }
    return json(200, {
      type: 'FeatureCollection',
      features,
      metadata: {
        source: 'NYC OTI Building Footprints',
        sourceURL: 'https://data.cityofnewyork.us/City-Government/BUILDING/5zhs-2jue/about_data',
        license: 'NYC Open Data terms of use',
        attribution: 'NYC Office of Technology and Innovation / NYC Open Data',
        status: truncated ? 'partial' : 'loaded',
        truncated,
        receivedBytes: received,
        maximumRecords: 4000,
      },
    });
  } catch (error) {
    if (request.signal.aborted) throw error;
    return json(502, {
      error: 'NYC building data unavailable or exceeded its bounded request limit.',
    });
  }
}
