import { parseMetres } from './geometry.js';
export function shadeSourceAudit(features = []) {
  const roofs = features.filter(
      (f) =>
        f.properties?.building === 'roof' ||
        f.properties?.man_made === 'canopy' ||
        f.properties?.shadeKind === 'overhead',
    ),
    trees = features.filter(
      (f) =>
        f.geometry?.type === 'Point' &&
        (f.properties?.natural === 'tree' || f.properties?.kind === 'tree'),
    );
  return {
    overheadCandidates: roofs.length,
    overheadSupported: roofs.filter((f) => {
      const p = f.properties,
        top = parseMetres(p.height),
        base = parseMetres(p.min_height);
      return f.geometry?.type === 'Polygon' && top > 0 && base !== null && base >= 0 && base < top;
    }).length,
    treeCandidates: trees.length,
    treeSupported: trees.filter((f) => {
      const p = f.properties,
        top = parseMetres(p.height),
        width = parseMetres(p.diameter_crown) ?? parseMetres(p.crown_diameter),
        base = parseMetres(p.crown_base_height);
      return top > 0 && width > 0 && width <= 60 && base !== null && base >= 0 && base < top;
    }).length,
  };
}
// Only explicitly dimensioned mapped crowns enter the optional opaque-envelope scenario.
export function shadeSourceFeatures(features, mode = 'buildings') {
  if (!['buildings', 'overhead', 'combined'].includes(mode))
    throw Error('Choose a supported shade-source mode.');
  return features.flatMap((f) => {
    const p = f.properties || {},
      overhead = p.building === 'roof' || p.man_made === 'canopy' || p.shadeKind === 'overhead';
    if (overhead) {
      const top = parseMetres(p.height),
        base = parseMetres(p.min_height);
      if (
        mode === 'buildings' ||
        f.geometry?.type !== 'Polygon' ||
        !(top > 0 && base !== null && base >= 0 && base < top)
      )
        return [];
      return [{ ...f, properties: { ...p, kind: 'building', shadeKind: 'overhead' } }];
    }
    if (f.geometry?.type === 'Point' && (p.natural === 'tree' || p.kind === 'tree')) {
      if (mode !== 'combined') return [f];
      const top = parseMetres(p.height),
        diameter = parseMetres(p['diameter_crown']) ?? parseMetres(p['crown_diameter']),
        base = parseMetres(p['crown_base_height']);
      if (!(top > 0 && diameter > 0 && diameter <= 60 && base !== null && base >= 0 && base < top))
        return [f];
      const [lon, lat] = f.geometry.coordinates,
        radius = diameter / 2,
        ring = Array.from({ length: 25 }, (_, i) => {
          const a = (i / 24) * Math.PI * 2;
          return [
            lon + (radius * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)),
            lat + (radius * Math.sin(a)) / 111320,
          ];
        });
      return [
        {
          ...f,
          id: String(f.id) + '/crown',
          geometry: { type: 'Polygon', coordinates: [ring] },
          properties: {
            ...p,
            kind: 'building',
            shadeKind: 'tree',
            building: 'roof',
            height: top,
            min_height: base,
            sourceHeightEstimated: true,
            shadeAssumption:
              'Opaque vertical crown envelope from mapped height, crown diameter and crown-base height. Not measured leaf transmission or evaporative cooling.',
          },
        },
      ];
    }
    return [f];
  });
}
