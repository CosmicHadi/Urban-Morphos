import Clipper from './vendor/clipper.js';
// Display geometry only: millimetre integer coordinates remove sweep slivers.
// Keep each outer ring with its holes through every spatial merge.
export function robustCoverageUnion(shapes) {
  const scale = 1000,
    groups = [];
  for (const shape of shapes)
    for (const polygon of shape) {
      const paths = [];
      for (const [i, ring] of polygon.entries()) {
        const path = Clipper.Clipper.CleanPolygon(
          ring.map((p) => ({ X: Math.round(p[0] * scale), Y: Math.round(p[1] * scale) })),
          1,
        );
        if (path.length < 3 || Math.abs(Clipper.Clipper.Area(path)) < 1) {
          if (i === 0) break;
          continue;
        }
        if (Clipper.Clipper.Orientation(path) !== (i === 0)) path.reverse();
        paths.push(path);
      }
      if (paths.length) groups.push(paths);
    }
  if (!groups.length) return [];
  const union = (paths) => {
    const clip = new Clipper.Clipper(),
      result = [];
    clip.AddPaths(paths, Clipper.PolyType.ptSubject, true);
    if (
      !clip.Execute(
        Clipper.ClipType.ctUnion,
        result,
        Clipper.PolyFillType.pftNonZero,
        Clipper.PolyFillType.pftNonZero,
      )
    )
      throw Error('Shade coverage boundary could not be merged.');
    return result;
  };
  // Bounded, balanced merges avoid the pathological coincident-edge sweep of
  // thousands of duration-zone fragments in a single operation.
  const merge = (items, depth = 0) => {
    if (items.length < 60) return union(items.flat());
    const axis = depth % 2 ? 'Y' : 'X';
    items.sort((a, b) => a[0][0][axis] - b[0][0][axis]);
    const mid = items.length >> 1;
    return union([...merge(items.slice(0, mid), depth + 1), ...merge(items.slice(mid), depth + 1)]);
  };
  const clip = new Clipper.Clipper(),
    tree = new Clipper.PolyTree();
  clip.AddPaths(merge(groups), Clipper.PolyType.ptSubject, true);
  clip.Execute(
    Clipper.ClipType.ctUnion,
    tree,
    Clipper.PolyFillType.pftNonZero,
    Clipper.PolyFillType.pftNonZero,
  );
  const decode = (ring) => {
    const r = ring.map((p) => [p.X / scale, p.Y / scale]);
    return [...r, [...r[0]]];
  };
  return Clipper.JS.PolyTreeToExPolygons(tree).map((p) => [
    decode(p.outer),
    ...p.holes.map(decode),
  ]);
}
