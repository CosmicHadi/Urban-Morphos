import { orientationBins, orientationBin } from './academic-protocol.js';
export function quantile(values, p) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = (v.length - 1) * p,
    a = Math.floor(i);
  return v[a] + (v[Math.min(v.length - 1, a + 1)] - v[a]) * (i - a);
}
export function ranks(values) {
  const sorted = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v),
    out = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].v === sorted[i].v) j++;
    for (let k = i; k < j; k++) out[sorted[k].i] = (i + j + 1) / 2;
    i = j;
  }
  return out;
}
export function spearman(rows) {
  const valid = rows.filter((r) => Number.isFinite(r.x) && Number.isFinite(r.y));
  if (valid.length < 3) return null;
  const x = ranks(valid.map((r) => r.x)),
    y = ranks(valid.map((r) => r.y)),
    mean = (valid.length + 1) / 2;
  let a = 0,
    b = 0,
    c = 0;
  for (let i = 0; i < x.length; i++) {
    a += (x[i] - mean) * (y[i] - mean);
    b += (x[i] - mean) ** 2;
    c += (y[i] - mean) ** 2;
  }
  return b && c ? a / Math.sqrt(b * c) : null;
}
export function linearFit(rows) {
  if (rows.length < 3 || new Set(rows.map((r) => r.x)).size < 2) return null;
  const mx = rows.reduce((s, r) => s + r.x, 0) / rows.length,
    my = rows.reduce((s, r) => s + r.y, 0) / rows.length,
    den = rows.reduce((s, r) => s + (r.x - mx) ** 2, 0);
  if (!den) return null;
  const slope = rows.reduce((s, r) => s + (r.x - mx) * (r.y - my), 0) / den,
    intercept = my - slope * mx;
  return {
    slope,
    intercept,
    min: Math.min(...rows.map((r) => r.x)),
    max: Math.max(...rows.map((r) => r.x)),
  };
}
export function orientationStatistics(rows = []) {
  return orientationBins.map((bin) => {
    const data = rows.filter(
        (r) =>
          orientationBin(r.orientation) === bin.id &&
          Number.isFinite(r.hw) &&
          Number.isFinite(r.shadePercent),
      ),
      pairs = data.map((r) => ({ x: r.hw, y: r.shadePercent })),
      split = quantile(
        pairs.map((r) => r.x),
        0.5,
      ),
      piecewise =
        pairs.length >= 12
          ? [
              linearFit(pairs.filter((r) => r.x <= split)),
              linearFit(pairs.filter((r) => r.x > split)),
            ].filter(Boolean)
          : [];
    return {
      ...bin,
      n: data.length,
      siteN: new Set(data.filter((r) => !r.syntheticBenchmark).map((r) => r.caseUID || r.caseId))
        .size,
      streetN: new Set(
        data
          .filter((r) => !r.syntheticBenchmark)
          .map((r) => (r.caseUID || r.caseId) + ':' + r.streetId),
      ).size,
      rho: spearman(pairs),
      q1: quantile(
        pairs.map((r) => r.y),
        0.25,
      ),
      q3: quantile(
        pairs.map((r) => r.y),
        0.75,
      ),
      fit: pairs.length >= 6 ? linearFit(pairs) : null,
      piecewise,
      data,
      notice:
        'Descriptive within-orientation relationship; repeated segments/cuts are clustered. No naive p-value, causal optimum, global H/W average or extrapolated curve.',
    };
  });
}
