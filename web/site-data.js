import { bufferBBox } from './analysis-context.js';
import { assertSiteScope } from './site-policy.js';
import { convert } from './osm.js';
import { snapshots } from './cities.js';
export const SITE_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export function usableCache(raw, now = Date.now(), maxAge = SITE_CACHE_MAX_AGE) {
  const acquired = Date.parse(raw?.acquiredAt);
  return Number.isFinite(acquired) && acquired <= now && now - acquired < maxAge;
}
function readCache(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
function marked(raw, study, mode) {
  const data = convert(raw, study);
  return {
    ...data,
    metadata: {
      ...data.metadata,
      acquisitionMode: mode,
      sourceId: 'osm',
      contextBufferMetres: study.contextBufferMetres || 0,
      contextQueryBBox: study.contextQueryBBox || study.bbox,
      sourceURL: raw.sourceURL || null,
      queryBBox: raw.queryBBox || study.bbox,
      cachePolicy:
        'Live responses reused for at most 7 days. Bundled snapshots are explicitly dated; use live refresh for current mapping.',
    },
  };
}
export function parseOSMXML(
  text,
  { sourceURL = null, acquiredAt = new Date().toISOString(), queryBBox = null } = {},
) {
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  if (xml.querySelector('parsererror') || !xml.querySelector('osm'))
    throw Error('OSM response could not be parsed.');
  const nodes = new Map(),
    elements = [];
  const tags = (e) =>
    Object.fromEntries(
      [...e.querySelectorAll('tag')].map((t) => [t.getAttribute('k'), t.getAttribute('v')]),
    );
  const info = (e) => ({
    id: Number(e.getAttribute('id')),
    tags: tags(e),
    timestamp: e.getAttribute('timestamp') || null,
    version: Number(e.getAttribute('version')) || null,
  });
  for (const n of xml.querySelectorAll('osm > node')) {
    const id = n.getAttribute('id'),
      e = {
        type: 'node',
        ...info(n),
        lon: Number(n.getAttribute('lon')),
        lat: Number(n.getAttribute('lat')),
      };
    nodes.set(id, e);
    if (Object.keys(e.tags).length) elements.push(e);
  }
  for (const w of xml.querySelectorAll('osm > way')) {
    const ids = [...w.querySelectorAll('nd')].map((n) => n.getAttribute('ref'));
    if (ids.some((id) => !nodes.has(id))) continue;
    elements.push({
      type: 'way',
      ...info(w),
      nodes: ids.map(Number),
      geometry: ids.map((id) => ({ lat: nodes.get(id).lat, lon: nodes.get(id).lon })),
    });
  }
  for (const rel of xml.querySelectorAll('osm > relation'))
    elements.push({
      type: 'relation',
      ...info(rel),
      members: [...rel.querySelectorAll('member')].map((m) => ({
        type: m.getAttribute('type'),
        ref: Number(m.getAttribute('ref')),
        role: m.getAttribute('role') || '',
      })),
    });
  return {
    elements,
    sourceURL,
    acquiredAt,
    queryBBox,
    acquisitionMode: 'live-osm',
    osm3s: { timestamp_osm_base: xml.querySelector('meta')?.getAttribute('osm_base') || null },
  };
}
const OSM_MAP_API = 'https://api.openstreetmap.org/api/0.6/map?bbox=';
// The OSM map API refuses areas with more than 50,000 nodes (HTTP 400), which a 2 km site in a
// dense centre exceeds. A refused box is split into quadrants (up to `maxDepth` levels), fetched one
// at a time with a ~1 s pause as the OSM usage policy asks (the same method that built Project 1);
// /map returns every way complete with all its nodes, so tiles are merged by element type and id
// without losing or duplicating geometry. Other failures are not retried. A short 429 (rate limit)
// is retried up to `retries` times, waiting Retry-After or a backoff; a long block (Retry-After over
// 10 s) fails at once with the waiting time in the message.
export async function fetchOSMTiles(
  b,
  {
    signal,
    parse,
    maxDepth = 4,
    retries = 3,
    fetchImpl = (...a) => fetch(...a),
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = {},
) {
  const tiles = [];
  let tileRequests = 0;
  async function request(url) {
    for (let attempt = 0; ; attempt++) {
      tileRequests++;
      const response = await fetchImpl(url, {
        cache: 'no-store',
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(60000)])
          : AbortSignal.timeout(60000),
      });
      if (response.status !== 429) return response;
      const after = Number(response.headers?.get?.('Retry-After'));
      if (Number.isFinite(after) && after > 10)
        throw Error(
          `OpenStreetMap is limiting downloads from this computer. Try again in about ${Math.ceil(after / 60)} minute${after > 60 ? 's' : ''}, or import GeoJSON. Existing data has not been replaced.`,
        );
      if (attempt >= retries) return response;
      await wait(Number.isFinite(after) && after > 0 ? after * 1000 : 2000 * (attempt + 1));
      if (signal?.aborted) throw signal.reason || Error('Site loading cancelled.');
    }
  }
  async function load(box, depth) {
    const url = OSM_MAP_API + [box[1], box[0], box[3], box[2]].join(',');
    const response = await request(url);
    if (response.status === 400 && depth < maxDepth) {
      const [s, w, n, e] = box,
        mLat = (s + n) / 2,
        mLon = (w + e) / 2,
        quads = [
          [s, w, mLat, mLon],
          [s, mLon, mLat, e],
          [mLat, w, n, mLon],
          [mLat, mLon, n, e],
        ];
      for (const q of quads) {
        await wait(1100);
        if (signal?.aborted) throw signal.reason || Error('Site loading cancelled.');
        await load(q, depth + 1);
      }
      return;
    }
    if (!response.ok)
      throw Error(
        `OSM download failed (${response.status}). Reduce the boundary or import GeoJSON. Existing data has not been replaced.`,
      );
    tiles.push(parse(await response.text(), url));
  }
  await load(b, 0);
  if (tiles.length === 1) return tiles[0];
  const seen = new Set(),
    elements = [];
  for (const t of tiles)
    for (const e of t.elements) {
      const key = e.type + ':' + e.id;
      if (!seen.has(key)) {
        seen.add(key);
        elements.push(e);
      }
    }
  const acquired = tiles.map((t) => t.acquiredAt).sort()[0];
  return {
    ...tiles[0],
    elements,
    acquiredAt: acquired,
    sourceURL: OSM_MAP_API + [b[1], b[0], b[3], b[2]].join(','),
    tiles: tileRequests,
  };
}
export async function acquireSite(study, signal, { refresh = false, buffer = 0 } = {}) {
  const [s, w, n, e] = study.bbox;
  assertSiteScope(
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
    study.id,
  );
  const b = buffer ? bufferBBox(study.bbox, study, Math.min(250, buffer)) : study.bbox;
  study = { ...study, contextBufferMetres: buffer ? 250 : 0, contextQueryBBox: b };
  const key = 'site-v3-osm-' + b.map((x) => x.toFixed(6)).join(',');
  if (!refresh) {
    const cached = readCache(key);
    if (usableCache(cached)) return marked(cached, study, 'cache');
    for (const s of snapshots) {
      if (
        s.city === study.id &&
        b[0] >= s.bbox[0] &&
        b[1] >= s.bbox[1] &&
        b[2] <= s.bbox[2] &&
        b[3] <= s.bbox[3]
      ) {
        const r = await fetch('./' + s.file, { signal });
        if (r.ok) {
          const snapshot = await r.json();
          if (usableCache(snapshot)) return marked(snapshot, study, 'bundled-snapshot');
        }
      }
    }
  }
  const raw = await fetchOSMTiles(b, {
    signal,
    parse: (text, url) => parseOSMXML(text, { sourceURL: url, queryBBox: b }),
  });
  raw.queryBBox = b;
  try {
    localStorage.setItem(key, JSON.stringify(raw));
  } catch {}
  return marked(raw, study, 'live-osm');
}
