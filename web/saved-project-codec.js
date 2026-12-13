// Internal storage encoding; calculation values are preserved, repeated geometry is referenced.
export function packSavedProject(s) {
  const cache = s.precomputed,
    shade = cache.shade;
  for (const entry of Object.values(cache.context || {}))
    for (const f of entry.result.features || []) {
      delete f.properties.nodes;
      delete f.properties.metrics;
    }
  if (shade) {
    const p = shade.prepared;
    p.buildingCount = p.buildingCount || p.supported + p.missing;
    p.pointColumns = p.points.map((v) => [...v.point, v.weight, v.route]);
    delete p.points;
    for (const r of shade.results) {
      r.pointColumns = r.pointValues.map((v) => [
        v.hours,
        v.longestSun,
        v.mask.reduce((n, b, i) => n + (b ? 2 ** i : 0), 0),
      ]);
      delete r.pointValues;
      r.routeColumns = r.routes.map((v) => {
        const out = {};
        for (const k of [
          'sampledLength',
          'hours',
          'fraction',
          'longestSun',
          'longestGapMetres',
          'atTime',
          'sunIntervals',
        ])
          out[k] = v[k];
        return out;
      });
      delete r.routes;
    }
  }
  for (const record of s.researchArtifacts?.records || []) delete record.routes;
  if (cache.comparison) delete cache.comparison.relationshipRecords;
  s.storageEncoding = 'references-1';
  return s;
}

// references-2: a references-1 project whose large, section-specific results (each context
// tool's result and the seasonal shade study) are stored as JSON text. Opening a site then
// only parses the core site data; each result is parsed the first time its section reads it.
export function lazyEncodeSavedProject(s) {
  if (s.storageEncoding !== 'references-1') throw Error('Pack the project before lazy encoding.');
  const cache = s.precomputed;
  for (const entry of Object.values(cache.context || {})) {
    entry.resultJSON = JSON.stringify(entry.result);
    delete entry.result;
  }
  if (cache.shade) {
    cache.shadeJSON = JSON.stringify(cache.shade);
    delete cache.shade;
  }
  s.storageEncoding = 'references-2';
  return s;
}

function restoreShade(shade, records) {
  const p = shade.prepared;
  p.points = p.pointColumns.map((v) => ({ point: v.slice(0, 2), weight: v[2], route: v[3] }));
  delete p.pointColumns;
  for (const r of shade.results) {
    r.routes = r.routeColumns.map((v, i) => ({ ...p.routes[i], ...v }));
    delete r.routeColumns;
    r.pointValues = r.pointColumns.map((v) => ({
      hours: v[0],
      longestSun: v[1],
      fraction: r.daylightHours ? v[0] / r.daylightHours : null,
      daylightHours: r.daylightHours,
      mask: r.times.map((_, i) => !!(v[2] & (2 ** i))),
    }));
    delete r.pointColumns;
  }
  for (const record of records)
    Object.defineProperty(record, 'routes', {
      value: shade.results.find((r) => r.date === record.date)?.routes || [],
      writable: true,
      configurable: true,
      enumerable: true,
    });
  return shade;
}

// Runs in the decoding worker. references-2 text stays text here so that it crosses to the
// page as cheap strings; installLazySavedProject (page side) parses it on first use.
export function restoreSavedProject(s) {
  if (s.storageEncoding === 'references-2') {
    if (s.precomputed.comparison)
      s.precomputed.comparison.relationshipRecords = s.researchArtifacts?.records || [];
    return s;
  }
  if (s.storageEncoding !== 'references-1') return s;
  const shade = s.precomputed.shade;
  if (shade) restoreShade(shade, s.researchArtifacts?.records || []);
  if (s.precomputed.comparison)
    s.precomputed.comparison.relationshipRecords = s.researchArtifacts?.records || [];
  delete s.storageEncoding;
  return s;
}

function lazy(target, key, compute) {
  const settle = (value) =>
    Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: true });
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    get() {
      const value = compute();
      settle(value);
      return value;
    },
    set: settle,
  });
}

// Page side: turn references-2 text into properties that parse on first read. Reading them
// (including JSON.stringify or structuredClone when a project is saved) gives the same values
// a fully restored references-1 project would.
export function installLazySavedProject(s) {
  if (s?.storageEncoding !== 'references-2') return s;
  const cache = s.precomputed;
  for (const entry of Object.values(cache.context || {})) {
    if (typeof entry.resultJSON !== 'string') continue;
    const text = entry.resultJSON;
    delete entry.resultJSON;
    lazy(entry, 'result', () => JSON.parse(text));
  }
  const records = s.researchArtifacts?.records || [];
  if (typeof cache.shadeJSON === 'string') {
    const text = cache.shadeJSON;
    delete cache.shadeJSON;
    lazy(cache, 'shade', () => restoreShade(JSON.parse(text), records));
    for (const record of records) lazy(record, 'routes', () => (cache.shade, record.routes));
  }
  delete s.storageEncoding;
  return s;
}
