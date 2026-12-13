// Screen-space extrusion offsets preserve vertical height while the ground rotates.
export function stackLift(p, height) {
  const det = p.a * p.d - p.b * p.c,
    dz = -height;
  return [(-p.c * dz) / det, (p.a * dz) / det];
}
export function stackWallPath(edges, bottom, top, p) {
  const lo = stackLift(p, bottom),
    hi = stackLift(p, top),
    point = (x, y) => x.toFixed(3) + ',' + y.toFixed(3);
  let d = '';
  for (let i = 0; i < edges.length; i += 4) {
    const ax = edges[i],
      ay = edges[i + 1],
      bx = edges[i + 2],
      by = edges[i + 3];
    d +=
      'M' +
      point(ax + lo[0], ay + lo[1]) +
      'L' +
      point(bx + lo[0], by + lo[1]) +
      'L' +
      point(bx + hi[0], by + hi[1]) +
      'L' +
      point(ax + hi[0], ay + hi[1]) +
      'Z';
  }
  return d;
}
