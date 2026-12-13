import { studyCity } from '../web/site-policy.js';
const PREFIX = 'saved-projects/project-1/',
  MAX = 48 * 1024 * 1024;
const json = (status, value) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  });
export function validateProjectManifest(m) {
  if (
    m?.schema !== 'urban-morphos-saved-project-1' ||
    m.id !== 'project-1' ||
    m.name !== 'Project 1' ||
    !Array.isArray(m.sites) ||
    (m.sites.length < 1 || m.sites.length > 12)
  )
    throw Error('Project 1 must contain between one and twelve uniquely identified sites.');
  const ids = new Set();
  for (const s of m.sites) {
    const city = studyCity(s.cityId);
    if (
      !city ||
      ids.has(city.id) ||
      !(s.radius >= 100 && s.radius <= 2000) ||
      !s.center?.every(Number.isFinite) ||
      s.center.length !== 2 ||
      s.center[0] < city.bounds[0] ||
      s.center[0] > city.bounds[2] ||
      s.center[1] < city.bounds[1] ||
      s.center[1] > city.bounds[3] ||
      !/^\w[\w -]{0,99}$/.test(s.label) ||
      !/^[a-f0-9]{64}$/.test(s.sha256) ||
      !(s.bytes > 0 && s.bytes <= MAX)
    )
      throw Error('Invalid project site.');
    if (s.shadeMaps) {
      if (
        !Array.isArray(s.shadeMaps) ||
        s.shadeMaps.length > 4 ||
        new Set(s.shadeMaps.map((x) => x.date)).size !== s.shadeMaps.length
      )
        throw Error('Invalid shade cache index.');
      for (const x of s.shadeMaps)
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(x.date) ||
          !/^[a-f0-9]{64}$/.test(x.sha256) ||
          !(x.bytes > 0 && x.bytes <= MAX)
        )
          throw Error('Invalid saved shade map.');
    }
    ids.add(city.id);
  }
  return m;
}
export async function projectsResponse(req, store) {
  if (!store) return json(503, { error: 'Saved project storage is unavailable.' });
  const u = new URL(req.url),
    city = u.searchParams.get('case'),
    sha = u.searchParams.get('sha');
  try {
    if (req.method === 'GET') {
      const manifest = await store.get(PREFIX + 'manifest.json');
      if (!manifest) return json(404, { error: 'Project 1 has not been saved yet.' });
      const m = await manifest.json();
      if (!city) return json(200, m);
      const s = m.sites.find((s) => s.cityId === city);
      if (!s) return json(404, { error: 'Saved city not found.' });
      const shadeDate = u.searchParams.get('shadeDate'),
        record = shadeDate ? s.shadeMaps?.find((x) => x.date === shadeDate) : s;
      if (!record) return json(404, { error: 'Saved shade maps are not available for this date.' });
      const item = await store.get(PREFIX + record.sha256 + '.gz');
      if (!item) return json(404, { error: 'Saved case not found.' });
      return new Response(item.body || (await item.arrayBuffer()), {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'private, max-age=3600',
          ETag: '"' + record.sha256 + '"',
          'X-Content-SHA256': record.sha256,
        },
      });
    }
    if (req.method !== 'POST') return json(405, { error: 'Use GET or POST.' });
    if (Number(req.headers.get('content-length')) > MAX)
      return json(413, { error: 'Saved case exceeds 48 MB compressed.' });
    const reader = req.body?.getReader();
    if (!reader) return json(400, { error: 'A project file is required.' });
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX) {
        await reader.cancel();
        return json(413, { error: 'Saved file exceeds 48 MB.' });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    if (city) {
      if (
        !studyCity(city) ||
        !/^[a-f0-9]{64}$/.test(sha || '') ||
        bytes[0] !== 31 ||
        bytes[1] !== 139
      )
        return json(400, { error: 'Invalid compressed case.' });
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
      if (hash !== sha) return json(400, { error: 'Saved case checksum mismatch.' });
      await store.put(PREFIX + sha + '.gz', bytes, { customMetadata: { city, sha256: sha } });
      return json(201, { saved: true, city, sha256: sha });
    }
    if (size > 2 * 1024 * 1024) return json(413, { error: 'Project index exceeds 2 MB.' });
    const m = validateProjectManifest(JSON.parse(new TextDecoder().decode(bytes)));
    for (const s of m.sites)
      for (const record of [s, ...(s.shadeMaps || [])])
        if (!(await store.head(PREFIX + record.sha256 + '.gz')))
          return json(409, {
            error: 'Upload all referenced case and shade files before saving the project index.',
          });
    const text = JSON.stringify(m),
      hash = [
        ...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
      ]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
    await store.put(PREFIX + 'manifest-' + hash + '.json', text);
    await store.put(PREFIX + 'manifest.json', text);
    return json(201, { saved: true, name: m.name, sites: m.sites.length });
  } catch (e) {
    return json(400, { error: e.message || 'Saved project could not be processed.' });
  }
}
