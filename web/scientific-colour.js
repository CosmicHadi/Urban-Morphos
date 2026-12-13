// Standard sRGB/OKLab transforms. Scales retain their fixed scientific class boundaries.
export function hexToOKLCH(hex) {
  const rgb = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    [r, g, b] = rgb,
    l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b),
    L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    v = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(a, v), h: ((Math.atan2(v, a) * 180) / Math.PI + 360) % 360 };
}
export function oklchCSS({ l, c, h }) {
  return 'oklch(' + (l * 100).toFixed(4) + '% ' + c.toFixed(5) + ' ' + h.toFixed(3) + ')';
}
