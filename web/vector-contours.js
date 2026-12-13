/** Piecewise-linear filled display contours. Source measurements are unchanged. */
export function vectorContourPaths(field, { steps = 6, resolution = 48 } = {}) {
  const n = Math.min(resolution, field.width - 1, field.height - 1),
    value = (x, y) =>
      field.values[
        Math.min(field.height - 1, Math.round((y * (field.height - 1)) / n)) * field.width +
          Math.min(field.width - 1, Math.round((x * (field.width - 1)) / n))
      ],
    point = (x, y) => ({ x: (x * field.width) / n, y: (y * field.height) / n, v: value(x, y) }),
    out = [];
  for (let k = 0; k < steps; k++) {
    const threshold = field.legend.min + ((field.legend.max - field.legend.min) * k) / steps;
    let path = '';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = point(x, y),
          b = point(x + 1, y),
          c = point(x + 1, y + 1),
          d = point(x, y + 1);
        for (const tri of [
          [a, b, c],
          [a, c, d],
        ]) {
          if (tri.some((p) => !Number.isFinite(p.v))) continue;
          const poly = [];
          for (let i = 0; i < 3; i++) {
            const p = tri[i],
              q = tri[(i + 1) % 3],
              inside = p.v >= threshold,
              next = q.v >= threshold;
            if (inside) poly.push(p);
            if (inside !== next) {
              const t = (threshold - p.v) / (q.v - p.v);
              poly.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
            }
          }
          if (poly.length > 2)
            path +=
              poly.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)).join('') +
              'Z';
        }
      }
    out.push({ threshold, path });
  }
  return out;
}
