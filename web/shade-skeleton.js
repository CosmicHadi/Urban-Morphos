const skeletonCache=new WeakMap();
export function shadeSkeleton(prepared) {
  if (!prepared) return '<div class="shade-placeholder">Preparing source geometry…</div>';
  if(skeletonCache.has(prepared))return skeletonCache.get(prepared);
  const ring = prepared.ring,
    x = ring.map((p) => p[0]),
    y = ring.map((p) => p[1]),
    minX = Math.min(...x),
    minY = Math.min(...y),
    size = Math.max(Math.max(...x) - minX, Math.max(...y) - minY),
    path = (r) =>
      r
        .map(
          (p, i) =>
            (i ? 'L' : 'M') +
            (25 + ((p[0] - minX) / size) * 450) +
            ',' +
            (475 - ((p[1] - minY) / size) * 450),
        )
        .join(' ') + 'Z';
  const svg = (
    '<svg viewBox="0 0 500 500" role="img" aria-label="Source geometry wireframe while analysis computes"><g fill="none" stroke="#a8ada5" stroke-width=".7">' +
    (prepared.displayBuildings || prepared.buildings)
      .map((b) => '<path d="' + b.rings.map(path).join(' ') + '"/>')
      .join('') +
    '<path d="' +
    path(ring) +
    '" stroke-dasharray="4 4"/></g><text x="25" y="20" fill="currentColor" font-size="11">INPUT GEOMETRY / CALCULATING OUTCOME</text></svg>'
  );
  skeletonCache.set(prepared,svg);return svg;
}
