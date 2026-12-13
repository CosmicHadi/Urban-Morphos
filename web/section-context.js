// Orthographic context from one background half-space, not extra cut solids.
export function sectionBackgroundBuildings(section, buildings, depth = 60) {
  const ids = new Set((section.profile.buildings || []).map((b) => b.id));
  return buildings
    .filter((b) => b.height > 0 && !ids.has(b.id))
    .flatMap((b) => {
      const ps = b.rings[0].map((p) => {
        const dx = p[0] - section.localStart[0],
          dy = p[1] - section.localStart[1];
        return [
          dx * section.axis[0] + dy * section.axis[1],
          dx * section.tangent[0] + dy * section.tangent[1],
        ];
      });
      const ys = ps.map((p) => p[1]),
        nearest = Math.min(...ys);
      if (nearest <= 0.05 || nearest > depth) return [];
      const lo = Math.max(0, Math.min(...ps.map((p) => p[0]))),
        hi = Math.min(section.profile.length, Math.max(...ps.map((p) => p[0])));
      return hi > lo
        ? [
            {
              id: b.id,
              lo,
              hi,
              height: b.height,
              baseHeight: b.baseHeight || 0,
              levels: b.levels,
              depth: nearest,
            },
          ]
        : [];
    })
    .sort((a, b) => b.depth - a.depth);
}
