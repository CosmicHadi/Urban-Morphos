import { project, distance, measure, parseMetres, area } from './geometry.js';
import { contains } from './boundary.js';
const sourceURL = 'https://planetarycomputer.microsoft.com/api/stac/v1/collections/ms-buildings',
  attribution = 'Microsoft Building Footprints / ODbL-1.0',
  maxBytes = 3 * 1024 * 1024;
// Minimal independent decoder for public Mapbox Vector Tile protobuf geometry.
// No target-site code or external parser dependency is used.
class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  varint() {
    let n = 0,
      m = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.bytes.length) throw Error('Truncated building tile.');
      const b = this.bytes[this.pos++];
      n += (b & 127) * m;
      if (!(b & 128)) return n;
      m *= 128;
    }
    throw Error('Invalid building tile varint.');
  }
  block() {
    const n = this.varint(),
      end = this.pos + n;
    if (!Number.isSafeInteger(n) || end > this.bytes.length)
      throw Error('Invalid building tile length.');
    const b = this.bytes.subarray(this.pos, end);
    this.pos = end;
    return b;
  }
  skip(w) {
    if (w === 0) this.varint();
    else if (w === 1) this.pos += 8;
    else if (w === 2) this.block();
    else if (w === 5) this.pos += 4;
    else throw Error('Unsupported building tile field.');
    if (this.pos > this.bytes.length) throw Error('Truncated building tile field.');
  }
}
const text = (b) => new TextDecoder().decode(b),
  zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);
function value(bytes) {
  const r = new Reader(bytes);
  let v;
  while (r.pos < bytes.length) {
    const tag = r.varint(),
      f = Math.floor(tag / 8),
      w = tag % 8;
    if (f === 1 && w === 2) v = text(r.block());
    else if ((f === 2 && w === 5) || (f === 3 && w === 1)) {
      v = f === 2 ? r.view.getFloat32(r.pos, true) : r.view.getFloat64(r.pos, true);
      r.pos += f === 2 ? 4 : 8;
    } else if ([4, 5, 6, 7].includes(f) && w === 0) {
      const n = r.varint();
      v = f === 6 ? zig(n) : f === 7 ? !!n : n;
    } else r.skip(w);
  }
  return v;
}
function signedArea(ring) {
  let s = 0;
  for (let i = 1; i < ring.length; i++)
    s += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  return s / 2;
}
function polygonGeometry(bytes) {
  const r = new Reader(bytes),
    rings = [];
  let x = 0,
    y = 0,
    ring = [];
  while (r.pos < bytes.length) {
    const command = r.varint(),
      id = command % 8,
      count = Math.floor(command / 8);
    if (count > 100000) throw Error('Building tile geometry exceeded the vertex limit.');
    if (id === 1 || id === 2) {
      for (let i = 0; i < count; i++) {
        x += zig(r.varint());
        y += zig(r.varint());
        if (Math.abs(x) > 1e7 || Math.abs(y) > 1e7)
          throw Error('Invalid building tile coordinate.');
        if (id === 1 && ring.length) {
          if (ring.length >= 3) {
            ring.push([...ring[0]]);
            rings.push(ring);
          }
          ring = [];
        }
        ring.push([x, y]);
      }
    } else if (id === 7) {
      if (ring.length >= 3) {
        ring.push([...ring[0]]);
        rings.push(ring);
      }
      ring = [];
    } else throw Error('Invalid building tile geometry command.');
  }
  return rings;
}
function geographic(p, z, x, y, extent) {
  const n = 2 ** z,
    tx = (x + p[0] / extent) / n,
    ty = (y + p[1] / extent) / n;
  return [tx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * ty))) * 180) / Math.PI];
}
export function decodeBuildingTile(buffer, z, x, y) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length > maxBytes) throw Error('Building tile exceeded the size limit.');
  const top = new Reader(bytes),
    output = [];
  while (top.pos < bytes.length) {
    const tag = top.varint();
    if (Math.floor(tag / 8) !== 3 || tag % 8 !== 2) {
      top.skip(tag % 8);
      continue;
    }
    const raw = top.block(),
      layer = new Reader(raw),
      keys = [],
      values = [],
      encoded = [];
    let extent = 4096,
      name = '';
    while (layer.pos < raw.length) {
      const t = layer.varint(),
        f = Math.floor(t / 8),
        w = t % 8;
      if (f === 1 && w === 2) name = text(layer.block());
      else if (f === 2 && w === 2) encoded.push(layer.block());
      else if (f === 3 && w === 2) keys.push(text(layer.block()));
      else if (f === 4 && w === 2) values.push(value(layer.block()));
      else if (f === 5 && w === 0) extent = layer.varint();
      else layer.skip(w);
    }
    if (!(extent > 0 && extent <= 65536)) throw Error('Invalid building tile extent.');
    if (encoded.length > 30000) throw Error('Building tile exceeded the feature limit.');
    for (let index = 0; index < encoded.length && output.length < 30000; index++) {
      const fr = new Reader(encoded[index]),
        properties = {};
      let id, kind, geom;
      while (fr.pos < fr.bytes.length) {
        const t = fr.varint(),
          f = Math.floor(t / 8),
          w = t % 8;
        if (f === 1 && w === 0) id = fr.varint();
        else if (f === 2 && w === 2) {
          const tags = new Reader(fr.block());
          while (tags.pos < tags.bytes.length) {
            const k = tags.varint(),
              v = tags.varint();
            if (keys[k] !== undefined && values[v] !== undefined) properties[keys[k]] = values[v];
          }
        } else if (f === 3 && w === 0) kind = fr.varint();
        else if (f === 4 && w === 2) geom = fr.block();
        else fr.skip(w);
      }
      if (kind !== 3 || !geom) continue;
      const rings = polygonGeometry(geom);
      if (!rings.length) continue;
      const sign = Math.sign(signedArea(rings[0])),
        polygons = [];
      for (const ring of rings) {
        if (!signedArea(ring)) continue;
        if (Math.sign(signedArea(ring)) === sign) polygons.push([ring]);
        else if (polygons.length) polygons.at(-1).push(ring);
      }
      for (let part = 0; part < polygons.length; part++) {
        const height = parseMetres(properties.height),
          props = {
            ...properties,
            kind: 'building',
            building: 'yes',
            source: 'Microsoft Building Footprints',
            sourceURL,
            sourceLicense: 'ODbL-1.0',
            sourceDataset: 'ms-buildings / 2023-04-25 processing snapshot',
            sourceGeometryMethod: 'ML footprint, vector tile at zoom 13',
            sourceTile: `${z}/${x}/${y}`,
            sourceLayer: name,
            sourceFootprintId: id === undefined ? undefined : String(id),
            heightProxy: height === null,
          };
        if (height === null) delete props.height;
        else {
          props.height = height;
          props.sourceHeightEstimated = true;
          props.sourceHeightMethod = 'Provider-supplied height estimate; not a site survey';
        }
        output.push({
          type: 'Feature',
          id: `msbuildings/${z}/${x}/${y}/${id ?? index}/${part}`,
          properties: props,
          geometry: {
            type: 'Polygon',
            coordinates: polygons[part].map((r) => r.map((p) => geographic(p, z, x, y, extent))),
          },
        });
      }
    }
  }
  return output;
}
export function buildingTiles(study, boundary) {
  if (
    !Array.isArray(study?.center) ||
    study.center.length !== 2 ||
    !study.center.every(Number.isFinite) ||
    !Array.isArray(boundary) ||
    boundary.length < 4 ||
    boundary.length > 130 ||
    boundary.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        !p.every(Number.isFinite) ||
        Math.abs(p[0]) > 180 ||
        Math.abs(p[1]) > 85.05,
    )
  )
    throw Error('A valid site boundary is required for building enrichment.');
  if (boundary.some((p) => distance(study.center, p) > 2850))
    throw Error('Building enrichment is limited to a 2 km radius or 4 km square study.');
  const z = 13,
    n = 2 ** z,
    toTile = (p) => [
      Math.floor(((p[0] + 180) / 360) * n),
      Math.floor(((1 - Math.asinh(Math.tan((p[1] * Math.PI) / 180)) / Math.PI) / 2) * n),
    ],
    ts = boundary.map(toTile),
    xmin = Math.min(...ts.map((t) => t[0])),
    xmax = Math.max(...ts.map((t) => t[0])),
    ymin = Math.min(...ts.map((t) => t[1])),
    ymax = Math.max(...ts.map((t) => t[1]));
  if ((xmax - xmin + 1) * (ymax - ymin + 1) > 9)
    throw Error('Selected boundary requires too many building tiles.');
  const tiles = [];
  for (let x = xmin; x <= xmax; x++) for (let y = ymin; y <= ymax; y++) tiles.push({ z, x, y });
  return tiles;
}
function clipFeatures(features, boundary, study) {
  const out = [];
  for (const f of features) {
    const clipped = globalThis.polygonClipping.intersection(f.geometry.coordinates, [boundary]);
    for (let i = 0; i < clipped.length; i++)
      out.push(
        measure(
          {
            ...f,
            id: f.id + (i ? '/clip' + i : ''),
            properties: { ...f.properties },
            geometry: { type: 'Polygon', coordinates: clipped[i] },
          },
          study.center,
        ),
      );
  }
  return out;
}
export async function loadBuildingEnrichment(study, boundary, { signal, fetcher = fetch } = {}) {
  const tiles = buildingTiles(study, boundary),
    features = [],
    failures = [],
    requestSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000);
  let downloaded = 0;
  if (
    study.center[0] > -74.3 &&
    study.center[0] < -73.65 &&
    study.center[1] > 40.45 &&
    study.center[1] < 40.95
  ) {
    const bbox = [
      Math.min(...boundary.map((p) => p[0])),
      Math.min(...boundary.map((p) => p[1])),
      Math.max(...boundary.map((p) => p[0])),
      Math.max(...boundary.map((p) => p[1])),
    ];
    requestSignal.throwIfAborted();
    try {
      const response = await fetcher(
        '/api/nyc-buildings?bbox=' + encodeURIComponent(bbox.join(',')),
        { signal: requestSignal, credentials: 'same-origin' },
      );
      if (!response.ok) throw Error('NYC buildings HTTP ' + response.status);
      const raw = await response.text();
      if (new TextEncoder().encode(raw).length > maxBytes)
        throw Error('NYC building response exceeded size limit');
      const fc = JSON.parse(raw);
      if (!Array.isArray(fc.features)) throw Error('Invalid NYC building geometry');
      const normalized = normalizeNYCBuildings(fc),
        clipped = clipFeatures(normalized, boundary, study);
      return {
        type: 'FeatureCollection',
        features: clipped,
        metadata: {
          ...fc.metadata,
          acquiredAt: new Date().toISOString(),
          footprints: clipped.length,
          heights: clipped.filter((f) => parseMetres(f.properties.height) !== null).length,
          limitations: [
            'Official compiled roof heights are above local ground, not sea-level elevations. Zero/null heights and placeholder structures are not promoted to observations.',
            'API response capped at 4,000 records / 3 MB; partial status is retained. Source feature update dates vary.',
          ],
        },
      };
    } catch (error) {
      if (requestSignal.aborted) throw error;
      failures.push({ source: 'NYC OTI', reason: error.message });
    }
  }
  for (const { z, x, y } of tiles) {
    requestSignal.throwIfAborted();
    try {
      const response = await fetcher(`/api/building-tile?z=${z}&x=${x}&y=${y}`, {
        signal: requestSignal,
        credentials: 'same-origin',
      });
      if (!response.ok) throw Error('Building tile HTTP ' + response.status);
      if (Number(response.headers.get('content-length')) > maxBytes)
        throw Error('Oversize building tile');
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) throw Error('Oversize building tile');
      features.push(...decodeBuildingTile(buffer, z, x, y));
      downloaded++;
    } catch (error) {
      if (requestSignal.aborted) throw error;
      failures.push({ tile: `${z}/${x}/${y}`, reason: error.message });
    }
  }
  const clipped = clipFeatures(features, boundary, study);
  return {
    type: 'FeatureCollection',
    features: clipped,
    metadata: {
      source: 'Microsoft Building Footprints',
      sourceURL,
      license: 'ODbL-1.0',
      attribution,
      acquiredAt: new Date().toISOString(),
      sourceProcessingDate: '2023-04-25',
      imageryPeriod: '2014–2021; local imagery date unavailable',
      status: downloaded === tiles.length ? 'loaded' : downloaded ? 'partial' : 'unavailable',
      requestedTiles: tiles.length,
      downloadedTiles: downloaded,
      failures,
      footprints: clipped.length,
      limitations: [
        'ML footprint geometry from the public Planetary Computer snapshot, quantized/simplified as zoom-13 vector tiles; not cadastral geometry.',
        'Heights/storeys are unavailable unless explicitly supplied by a tile; no fixed height or coarse raster average is assigned.',
        'Overlapping OSM footprints should be reconciled before adding this source. Tile-edge fragments may remain separate where no stable source identifier is supplied.',
      ],
    },
  };
}
export function normalizeNYCBuildings(collection) {
  const out = [];
  for (const f of collection.features || []) {
    const p = f.properties || {},
      type = Number(p.FEATURE_CODE);
    if ([1001, 1002, 1003, 1005, 2110].includes(type)) continue;
    const height = Number(p.HEIGHT_ROOF),
      validHeight =
        p.HEIGHT_ROOF !== null &&
        p.HEIGHT_ROOF !== undefined &&
        height > 0 &&
        height * 0.3048 <= 2000,
      polygons =
        f.geometry?.type === 'Polygon'
          ? [f.geometry.coordinates]
          : f.geometry?.type === 'MultiPolygon'
            ? f.geometry.coordinates
            : [];
    for (let i = 0; i < polygons.length; i++) {
      const props = {
        kind: 'building',
        building: type === 5110 ? 'garage' : 'yes',
        name: p.NAME || undefined,
        nycBIN: p.BIN,
        nycDOITT: p.DOITT_ID,
        source: 'NYC OTI Building Footprints',
        sourceURL: 'https://data.cityofnewyork.us/City-Government/BUILDING/5zhs-2jue/about_data',
        sourceLicense: 'NYC Open Data terms of use',
        sourceGeometryMethod: p.GEOM_SOURCE || 'Compiled city footprint',
        sourceHeightMethod:
          'NYC OTI HEIGHT_ROOF above local ground, feet × 0.3048; compiled photogrammetric/record measurement',
        sourceHeightEstimated: false,
        sourceFeatureUpdatedAt: p.LAST_EDITED_DATE
          ? new Date(p.LAST_EDITED_DATE).toISOString()
          : undefined,
        heightProxy: !validHeight,
      };
      if (validHeight) props.height = height * 0.3048;
      out.push({
        type: 'Feature',
        id: `nyc-building/${p.DOITT_ID ?? p.OBJECTID ?? f.id}/${i}`,
        properties: props,
        geometry: { type: 'Polygon', coordinates: polygons[i] },
      });
    }
  }
  return out;
}
function localArea(coords, origin) {
  const rings = coords.map((r) => r.map((p) => project(p, origin)));
  return Math.max(0, area(rings[0]) - rings.slice(1).reduce((s, r) => s + area(r), 0));
}
export function mergeBuildingEnrichment(existing, enrichment, study, boundary) {
  const original = Array.isArray(existing) ? existing : existing.features,
    features = original.map((f) => ({ ...f, properties: { ...f.properties } })),
    buildings = features.filter(
      (f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon',
    ),
    bins = new Map(),
    areas = new Map();
  let added = 0,
    duplicates = 0,
    heightFilled = 0;
  const keys = (f) => {
    const ring = f.geometry.coordinates[0].map((p) => project(p, study.center)),
      xs = ring.map((p) => p[0]),
      ys = ring.map((p) => p[1]),
      out = [];
    for (let x = Math.floor(Math.min(...xs) / 100); x <= Math.floor(Math.max(...xs) / 100); x++)
      for (let y = Math.floor(Math.min(...ys) / 100); y <= Math.floor(Math.max(...ys) / 100); y++)
        out.push(x + ',' + y);
    return out;
  };
  const index = (f) => {
    areas.set(f, localArea(f.geometry.coordinates, study.center));
    for (const k of keys(f)) {
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k).push(f);
    }
  };
  for (const f of buildings) index(f);
  for (const f of clipFeatures(enrichment.features, boundary, study)) {
    if (f.geometry.type !== 'Polygon') continue;
    const fa = localArea(f.geometry.coordinates, study.center);
    if (fa < 1) continue;
    let match = null,
      best = 0;
    const candidates = new Set(keys(f).flatMap((k) => bins.get(k) || []));
    for (const b of candidates) {
      const intersections = globalThis.polygonClipping.intersection(
          f.geometry.coordinates,
          b.geometry.coordinates,
        ),
        ia = intersections.reduce((s, p) => s + localArea(p, study.center), 0);
      if (!ia) continue;
      const ba = areas.get(b),
        overlap = ia / Math.min(fa, ba),
        iou = ia / (fa + ba - ia);
      if (overlap > 0.15 && iou > best) {
        best = iou;
        match = { building: b, iou };
      }
    }
    if (match) {
      duplicates++;
      const p = match.building.properties,
        height = parseMetres(f.properties.height);
      if (match.iou >= 0.6 && height !== null && parseMetres(p.height) === null) {
        p.height = height;
        p.heightProxy = false;
        p.sourceHeightEstimated = f.properties.sourceHeightEstimated === true;
        p.sourceHeightMethod = f.properties.sourceHeightMethod;
        p.sourceHeightURL = f.properties.sourceURL;
        p.heightSource = f.properties.source;
        heightFilled++;
      }
      continue;
    }
    const addition = { ...f, properties: { ...f.properties } };
    features.push(addition);
    buildings.push(addition);
    index(addition);
    added++;
  }
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      ...(Array.isArray(existing) ? {} : existing.metadata),
      buildingEnrichment: {
        ...enrichment.metadata,
        added,
        duplicates,
        heightFilled,
        reconciliation:
          'Preserve existing morphology; discard alternate footprints with >15% overlap of either smaller footprint. Fill a missing height only for ≥60% IoU match and a real provider value; preserve observed heights/storeys.',
      },
    },
  };
}
