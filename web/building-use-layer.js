import { visualHeight } from './heights.js';
import { semanticCategoryColour } from './analysis-semantics.js';
import { useColors } from './classification.js';
export function buildingUseLayer(result, boundaryId) {
  const rows = (result.rows || []).map((r) => ({
    name: r.label,
    color: semanticCategoryColour(r.label, useColors[r.label]),
    count: r.value,
  }));
  return {
    boundaryId,
    title: 'Building-use details',
    rows,
    method: result.method,
    limitations: result.limitations,
    stats: result.stats,
    features: (result.features || []).map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        statLabel: f.properties.category || 'Unknown',
        statColor: semanticCategoryColour(
          f.properties.category || 'Unknown',
          useColors[f.properties.category],
        ),
        statHeight: visualHeight(f.properties),
      },
    })),
  };
}
