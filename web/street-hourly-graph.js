export function streetHourlyShadeSVG(section) {
  const frames = (section?.frames || []).filter(
    (f) => f.isHourly !== false && Number.isFinite(f.shadedFraction),
  );
  if (!frames.length) return '';
  return `<figure class="street-hourly-shade"><figcaption>Section ground shade · hourly · ${frames.length} supported samples</figcaption><svg viewBox="0 0 480 130" role="img" aria-label="Hourly ground shade for the selected section"><path d="M40 12V100H470" fill="none" stroke="currentColor" opacity=".3"/><text x="4" y="18">100%</text><text x="18" y="104">0%</text>${frames
    .map((f, i) => {
      const x = 44 + (i * 420) / frames.length,
        w = Math.max(3, 420 / frames.length - 4),
        h = f.shadedFraction * 84;
      return `<rect x="${x}" y="${100 - h}" width="${w}" height="${h}" fill="#477d85"><title>${f.label || f.hour}: ${(f.shadedFraction * 100).toFixed(1)}% shaded</title></rect>${i % 2 === 0 ? `<text x="${x}" y="119">${String(f.label || f.hour).slice(0, 5)}</text>` : ''}`;
    })
    .join('')}</svg></figure>`;
}
