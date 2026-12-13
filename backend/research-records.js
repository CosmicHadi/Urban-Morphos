import { assertSiteScope } from '../web/site-policy.js';
const MAX_BYTES = 8 * 1024 * 1024,
  MAX_FEATURES = 50000,
  PREFIX = 'research-v3/';
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  });
const digest = async (text) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('');
export function validateResearchRecord(record) {
  if (!record || record.schema !== 'urban-morphos-evidence-3')
    throw Error('Unsupported evidence format.');
  const city = record.input?.study?.id;
  if (!['dubai', 'doha', 'riyadh', 'london', 'nyc'].includes(city))
    throw Error('Choose a supported study city.');
  assertSiteScope(record.input.boundary, city);
  const features = record.input.features;
  if (!Array.isArray(features) || features.length > MAX_FEATURES)
    throw Error('The study geometry exceeds the supported record size.');
  for (const f of features) {
    if (
      f?.type !== 'Feature' ||
      !['Point', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(
        f.geometry?.type,
      )
    )
      throw Error('A feature has invalid geometry.');
    let count = 0;
    const walk = (x) => {
      if (!Array.isArray(x)) throw Error('Invalid coordinates.');
      if (typeof x[0] === 'number') {
        if (
          x.length < 2 ||
          !Number.isFinite(x[0]) ||
          !Number.isFinite(x[1]) ||
          Math.abs(x[0]) > 180 ||
          Math.abs(x[1]) > 90
        )
          throw Error('Coordinates must use longitude/latitude.');
        if (++count > 100000) throw Error('A geometry is too complex.');
      } else for (const c of x) walk(c);
    };
    walk(f.geometry.coordinates);
  }
  if (!record.result?.values || typeof record.result.values !== 'object')
    throw Error('Calculate a result before archiving evidence.');
  if (
    typeof record.protocol?.question !== 'string' ||
    record.protocol.question.length > 2000 ||
    String(record.protocol.label || '').length > 160
  )
    throw Error('Research labels are too long.');
  return record;
}
export async function researchRecordsResponse(req, store) {
  if (!store)
    return json(503, {
      error: 'Private evidence storage is unavailable. Download the evidence bundle instead.',
    });
  const url = new URL(req.url),
    id = url.searchParams.get('id');
  try {
    if (req.method === 'GET') {
      if (id) {
        if (!/^[a-f0-9]{64}$/.test(id)) return json(400, { error: 'Invalid record identifier.' });
        const object = await store.get(PREFIX + id + '.json');
        return object
          ? json(200, await object.json())
          : json(404, { error: 'Evidence record not found.' });
      }
      const result = await store.list({ prefix: PREFIX, limit: 100, include: ['customMetadata'] });
      return json(200, {
        records: result.objects.map((o) => ({
          id: o.key.slice(PREFIX.length, -5),
          ...o.customMetadata,
        })),
        truncated: !!result.truncated,
      });
    }
    if (req.method !== 'POST') return json(405, { error: 'Use GET or POST.' });
    if (Number(req.headers.get('content-length')) > MAX_BYTES)
      return json(413, { error: 'Evidence exceeds8MB. Download the bundle instead.' });
    const reader = req.body?.getReader();
    if (!reader) return json(400, { error: 'An evidence bundle is required.' });
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return json(413, { error: 'Evidence exceeds8MB. Download the bundle instead.' });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    let record;
    try {
      record = validateResearchRecord(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (e) {
      return json(400, { error: e.message });
    }
    const canonical = JSON.stringify(record),
      hash = await digest(canonical),
      key = PREFIX + hash + '.json';
    if (!(await store.get(key))) {
      const stored = {
        ...record,
        audit: { sha256: hash, receivedAt: new Date().toISOString(), bytes: size, immutable: true },
      };
      await store.put(key, JSON.stringify(stored), {
        customMetadata: {
          label: String(record.protocol.label || record.input.study.name).slice(0, 160),
          city: record.input.study.id,
          date: stored.audit.receivedAt,
          version: '3.0.0',
        },
      });
    }
    return json(201, { id: hash, sha256: hash, immutable: true });
  } catch {
    return json(503, {
      error:
        'Evidence storage could not complete. Your current result remains available for download.',
    });
  }
}
