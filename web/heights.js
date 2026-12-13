import { parseMetres, median } from './geometry.js';
// Assumed floor-to-floor height used to turn a storey count into a building height.
export const STOREY_HEIGHT = 4;
// Rendering fallback only. Never promoted to height observations or solar occluders.
export function visualHeight(p) {
  const supported =
    !p.heightProxy &&
    (parseMetres(p.displayHeight) ??
      parseMetres(p.height) ??
      (Number(p['building:levels']) > 0 ? Number(p['building:levels']) * STOREY_HEIGHT : null));
  return (
    supported ||
    Math.max(
      (parseMetres(p.min_height) || p.displayBase || 0) + 3,
      parseMetres(p.visualHeight) || 9,
    )
  );
}
export function assignVisualHeights(features) {
  const groups = new Map(),
    all = [];
  for (const f of features) {
    const p = f.properties;
    if (p.kind !== 'building' || p.heightProxy || !(p.displayHeight > 0)) continue;
    all.push(p.displayHeight);
    const key = p.building || 'yes';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p.displayHeight);
  }
  const fallback = all.length >= 5 ? median(all) : 9;
  for (const f of features) {
    const p = f.properties;
    if (p.kind !== 'building') continue;
    const local = groups.get(p.building || 'yes') || [],
      estimate = local.length >= 5 ? median(local) : fallback;
    p.visualHeightEstimated = !!p.heightProxy;
    p.visualHeight = p.heightProxy ? Math.max((p.displayBase || 0) + 3, estimate) : p.displayHeight;
    p.visualHeightMethod = p.heightProxy
      ? local.length >= 5
        ? 'Median supported height of the same mapped building type'
        : all.length >= 5
          ? 'Median supported height in the selected site'
          : '9 m display-only default (three nominal storeys)'
      : 'Supported source height / floor-count derivation';
  }
}
export function assignHeights(
  features,
  { useDefaults = false, defaultHeight = null, storeyHeight = STOREY_HEIGHT } = {},
) {
  for (let f of features) {
    let p = f.properties;
    if (p.kind !== 'building') continue;
    let tagged = parseMetres(p.height),
      levels = Number(p['building:levels']),
      validLevels = Number.isFinite(levels) && levels > 0 && levels <= 250;
    let value = tagged ?? (validLevels ? levels * storeyHeight : null);
    p.displayHeight = value;
    p.heightStatus =
      tagged !== null
        ? p.sourceHeightEstimated
          ? 'Inferred'
          : 'Detected'
        : validLevels
          ? 'Inferred'
          : 'Missing';
    p.heightMethod =
      tagged !== null
        ? p.sourceHeightMethod || 'Tagged height, not site-surveyed'
        : validLevels
          ? 'Automatic building:levels × ' + storeyHeight + ' m'
          : 'Missing height; no invented extrusion or baseline occluder';
    p.heightProxy = tagged === null && !validLevels;
    p.displayBase = Math.max(0, parseMetres(p.min_height) || 0);
    p.metrics ??= {};
    p.metrics.modelHeight = { value, unit: 'm', status: p.heightStatus, method: p.heightMethod };
  }
  assignVisualHeights(features);
  if (useDefaults)
    for (const f of features) {
      const p = f.properties;
      if (p.kind === 'building' && p.heightProxy) {
        p.sourceHeightMissing = true;
        p.heightEstimated = true;
        p.calculationHeight =
          Number.isFinite(defaultHeight) && defaultHeight > 0 ? defaultHeight : visualHeight(p);
        p.displayHeight = p.calculationHeight;
        p.heightProxy = false;
        p.heightStatus = 'Estimated';
        p.heightMethod =
          'Default model input: ' +
          (Number.isFinite(defaultHeight)
            ? defaultHeight + ' m configured input setting'
            : p.visualHeightMethod);
        p.metrics.modelHeight = {
          value: p.displayHeight,
          unit: 'm',
          status: 'Estimated',
          method: p.heightMethod,
        };
      }
    }
}
export function supportedHeight(p) {
  return p.heightProxy ? null : p.displayHeight;
}
export function heightSummary(features) {
  let b = features.filter((f) => f.properties.kind === 'building'),
    values = b.map((f) => supportedHeight(f.properties)).filter(Number.isFinite);
  return {
    tagged: b.filter((f) => f.properties.heightStatus === 'Detected').length,
    levels: b.filter((f) => !f.properties.heightProxy && f.properties.heightStatus === 'Inferred')
      .length,
    proxy: b.filter((f) => f.properties.heightProxy).length,
    estimated: b.filter((f) => f.properties.heightEstimated).length,
    median: median(values),
    mean: values.length ? values.reduce((a, v) => a + v, 0) / values.length : null,
  };
}
