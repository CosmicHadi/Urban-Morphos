export const roadLineWeight = (p) =>
  /motorway|trunk/.test(p?.highway || '')
    ? 2.4
    : /primary|secondary/.test(p?.highway || '')
      ? 1.8
      : /tertiary|unclassified/.test(p?.highway || '')
        ? 1.3
        : p?.highway === 'cycleway'
          ? 0.65
          : /footway|path|pedestrian|steps/.test(p?.highway || '')
            ? 0.55
            : 0.9;
export const roadWidthExpression = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10,
  ['*', 0.55, ['get', 'drawWeight']],
  14,
  ['get', 'drawWeight'],
  18,
  ['*', 1.45, ['get', 'drawWeight']],
];
