// Descriptive statistics for matched date-hour comparisons. No pooled single average is used:
// each share is calculated inside one date and hour, and the conditions are then summarised.
export const HW_LABELS = ['<0.25', '0.25–<0.50', '0.50–<1.00', '1.00–<2.00', '≥2.00'];
export const AXES = ['N–S', 'NE–SW', 'E–W', 'NW–SE'];
export const hwBand = hw => [.25, .5, 1, 2].filter(b => hw >= b).length;
export const average = v => v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
export function sampleSD(v) {
  if (v.length < 2) return null;
  const m = average(v);
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1));
}
// Adjusted share of variation between segments explained by group membership (epsilon squared).
export function explainedShare(values, groups) {
  const n = values.length, m = average(values), total = values.reduce((s, x) => s + (x - m) ** 2, 0), sets = new Map();
  groups.forEach((g, i) => { if (!sets.has(g)) sets.set(g, []); sets.get(g).push(values[i]); });
  if (!(total > 0) || n <= sets.size) return null;
  let within = 0;
  for (const set of sets.values()) { const a = average(set); within += set.reduce((s, x) => s + (x - a) ** 2, 0); }
  return 1 - (within / (n - sets.size)) / (total / (n - 1));
}
// Seeded resampling of whole streets: segments on one street are not independent observations.
export function streetBootstrap(rows, statistic, { draws = 1000, seed = 2026 } = {}) {
  const streets = new Map();
  for (const r of rows) { const k = `${r.site}|${r.street}`; if (!streets.has(k)) streets.set(k, []); streets.get(k).push(r); }
  const keys = [...streets.keys()], out = [];
  let state = seed;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
  for (let i = 0; i < draws; i++) {
    const value = statistic(keys.flatMap(() => streets.get(keys[Math.floor(random() * keys.length)])));
    if (Number.isFinite(value)) out.push(value);
  }
  out.sort((a, b) => a - b);
  const q = p => out[Math.min(out.length - 1, Math.max(0, Math.round(p * (out.length - 1))))];
  return out.length ? { low: q(.025), high: q(.975), draws: out.length } : null;
}