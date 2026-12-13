import { restoreSavedProject, installLazySavedProject } from './saved-project-codec.js';
import { studyCodec } from './local-studies.js';
export function stableSettings(value) {
  return JSON.stringify(
    Object.fromEntries(Object.entries(value || {}).sort(([a], [b]) => a.localeCompare(b))),
  );
}
export function projectCache(state) {
  return state.savedAnalyses?.siteKey === state.boundaryId + ':' + state.revision
    ? state.savedAnalyses
    : null;
}
export function savedContextResult(state, tool, settings) {
  const entry = projectCache(state)?.context?.[tool];
  return entry && stableSettings(entry.options) === stableSettings(settings) ? entry.result : null;
}
export async function unpackSavedCase(bytes, maxBytes = 512 * 1024 * 1024) {
  if (typeof Worker !== 'undefined' && maxBytes === 512 * 1024 * 1024)
    return installLazySavedProject(await studyCodec('decode', bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
    reader = stream.getReader(),
    parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error('Saved case is too large to open.');
    }
    parts.push(value);
  }
  return installLazySavedProject(restoreSavedProject(JSON.parse(await new Blob(parts).text())));
}

const shadeMaps = new WeakMap();
export async function loadSavedShadeMap(state, date) {
  const cache = projectCache(state),
    record = state.savedShadeMaps?.find((x) => x.date === date);
  if (!cache || !record) throw Error('No saved shade map for this date.');
  let saved = shadeMaps.get(cache);
  if (!saved) {
    saved = new Map();
    shadeMaps.set(cache, saved);
  }
  if (saved.has(record.sha256)) return saved.get(record.sha256);
  const response = await fetch(
    '/api/projects/project-1?' +
      new URLSearchParams({ case: state.study.id, shadeDate: date, v: record.sha256 }),
    { credentials: 'same-origin' },
  );
  if (!response.ok) throw Error('Saved shadow maps could not be loaded.');
  const bytes = await response.arrayBuffer(),
    hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  if (hash !== record.sha256) throw Error('Saved shade map checksum mismatch.');
  const patch = await unpackSavedCase(bytes);
  if (
    patch.schema !== 'urban-morphos-shade-map-1' ||
    patch.cityId !== state.study.id ||
    patch.date !== date
  )
    throw Error('Saved shade map does not match this site/date.');
  saved.set(record.sha256, patch);
  return patch;
}

export function hydrateSavedShade(cache, patch) {
  const original = cache?.results?.find((r) => r.date === patch.date);
  if (!original || patch.shadows.length !== original.frames.length)
    throw Error('Saved shadow time frames do not match this study.');
  const prepared = { ...cache.prepared, ...patch.geometry },
    result = {
      ...original,
      frames: original.frames.map((f, i) => ({
        ...f,
        shadow: patch.shadows[i],
        area: patch.frameAreas?.[i] ?? f.area,
      })),
      zones: patch.zones,
      common: patch.common,
      commonArea: patch.commonArea,
      maxFraction: patch.maxFraction,
      savedCoverage2h: patch.coverage2h,
      _savedMapPending: false,
    };
  return { prepared, result };
}
