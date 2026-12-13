import { useColors } from './classification.js';
export function activeLegend(layer, metric, clusters) {
  if (layer === 'building') {
    if (metric === 'height')
      return [
        { label: '<12 m', color: '#c3d1df' },
        { label: '12–35 m', color: '#87a8c5' },
        { label: '35–75 m', color: '#527da6' },
        { label: '≥75 m', color: '#244b75' },
        { label: 'Unsupported height', color: '#dbdee3' },
      ];
    if (metric === 'use')
      return Object.entries(useColors).map(([label, color]) => ({ label, color }));
    if (metric === 'area')
      return [
        { label: '≤300 m²', color: '#d6dcc3' },
        { label: '300–800 m²', color: '#adbc93' },
        { label: '800–2,500 m²', color: '#7e9a75' },
        { label: '>2,500 m²', color: '#476c59' },
      ];
    if (metric === 'orientation')
      return ['0–36°', '36–72°', '72–108°', '108–144°', '144–180°'].map((label, i) => ({
        label,
        color: ['#527564', '#c69758', '#7989a3', '#a47370', '#8d9460'][i],
      }));
    if (metric === 'cluster' && clusters)
      return clusters.counts.map((n, i) => ({
        label: `Group ${i + 1} / ${n} units`,
        color: ['#527564', '#c69758', '#7989a3', '#a47370', '#8d9460'][i],
      }));
    return [{ label: 'Buildings', color: '#bfc3c1' }];
  }
  if (layer === 'road')
    return metric === 'exposure'
      ? [
          { label: 'Modelled shade', color: '#507c67' },
          { label: 'Solar exposed', color: '#cc874f' },
        ]
      : [
          { label: 'Primary roads', color: '#c17867' },
          { label: 'Secondary roads', color: '#d7b665' },
          { label: 'Local streets', color: '#8b96a6' },
          { label: 'Pedestrian paths', color: '#679887' },
        ];
  if (layer === 'landuse')
    return [
      { label: 'Residential / mapped use', color: '#e4c970' },
      { label: 'Commercial / retail', color: '#dc7376' },
      { label: 'Industrial', color: '#aa8eac' },
      { label: 'Green / open space', color: '#add398' },
      { label: 'Other / unknown', color: '#dbdee3' },
    ];
  if (layer === 'water') return [{ label: 'Mapped water', color: '#83b6cf' }];
  if (layer === 'activity') return [{ label: 'Mapped activity destinations', color: '#bd8050' }];
  if (layer === 'shade') return [{ label: 'Modelled building shadows', color: '#355650' }];
  return [];
}
