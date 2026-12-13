import { streetReview } from './section-streetscape.js';
const materials = {
  brick: '#8d9f8e',
  stone: '#d9ded2',
  concrete: '#d3d8cf',
  glass: '#9cbdb1',
  plaster: '#d9ded2',
  render: '#d9ded2',
  wood: '#93a48e',
  metal: '#b8c3b7',
};
export function sectionArchitecture(section, building) {
  const p = building.architectureTags || {},
    material = p['building:material'] || p.material,
    review = streetReview(section),
    city = String(section.city || '').toLowerCase(),
    type = p.building || '',
    terrace = /terrace|house|residential/.test(type) && building.height < 22;
  if (materials[material])
    return {
      material,
      colour: materials[material],
      kind: material === 'brick' ? 'masonry' : 'framed',
      source: 'Mapped building material; openings illustrative',
    };
  if (review)
    return {
      material: 'render',
      colour: '#d9ded2',
      kind: review.balconies ? 'recessed-balcony' : review.shops ? 'shopfront' : 'framed',
      source: 'Street View area character; detail illustrative',
    };
  if (city.includes('london') && terrace)
    return {
      material: 'brick',
      colour: materials.brick,
      kind: 'masonry',
      source: 'City-informed illustration; material not source-confirmed',
    };
  if (city.includes('new york') && terrace)
    return {
      material: 'stone',
      colour: '#b7c2b2',
      kind: 'masonry',
      source: 'City-informed illustration; material not source-confirmed',
    };
  if (city.includes('riyadh'))
    return {
      material: 'render',
      colour: '#cbd4c5',
      kind: 'recessed',
      source: 'City-informed illustration; material not source-confirmed',
    };
  if (city.includes('dubai') || city.includes('doha'))
    return {
      material: 'render',
      colour: '#d9ded2',
      kind: building.height > 24 ? 'framed' : 'recessed',
      source: 'City-informed illustration; material not source-confirmed',
    };
  return {
    material: 'unknown',
    colour: '#c4cfc0',
    kind: 'framed',
    source: 'Neutral architectural illustration; material unknown',
  };
}
export function architecturalEnvelope(section, b, { x, y, width, height }, streetSide) {
  const style = sectionArchitecture(section, b),
    c = style.colour,
    levels = Number(b.levels ?? b['building:levels']),
    known = Number.isInteger(levels) && levels > 0 && levels <= 40,
    pier = Math.min(4, width * 0.12),
    side = streetSide === 'left' ? x : x + width - pier;
  let out =
    '<g data-architectural-character="' +
    style.kind +
    '"><title>' +
    style.source +
    '</title><path d="M' +
    x +
    ',' +
    (y + height) +
    'V' +
    y +
    'H' +
    (x + width) +
    'V' +
    (y + height) +
    '" fill="none" stroke="' +
    c +
    '" stroke-width="2.2"/><rect x="' +
    side +
    '" y="' +
    y +
    '" width="' +
    pier +
    '" height="' +
    height +
    '" fill="' +
    c +
    '"/>';
  // Detail stays inside the supported prism: it never changes the physical height.
  if (width > 18) {
    out +=
      '<path d="M' +
      x +
      ',' +
      (y + 3) +
      'H' +
      (x + width) +
      'M' +
      x +
      ',' +
      (y + 6) +
      'H' +
      (x + width) +
      '" stroke="' +
      c +
      '" stroke-width=".8"/>';
  }
  if (known) {
    for (let i = 0; i < levels; i++) {
      const fy = y + (height * i) / levels,
        h = height / levels,
        fx = streetSide === 'left' ? x + pier : x + width - pier - 5;
      if (style.kind === 'recessed-balcony' && h > 9) {
        out +=
          '<rect x="' +
          fx +
          '" y="' +
          (fy + 3) +
          '" width="5" height="' +
          Math.max(2, h - 7) +
          '" fill="#272c32"/><path d="M' +
          fx +
          ',' +
          (fy + h - 5) +
          'h5m-4 0v3m1.5-3v3m1.5-3v3" stroke="' +
          c +
          '" stroke-width=".55"/>';
      }
      if (style.kind === 'masonry' && h > 12)
        for (let j = 1; j < 4; j++)
          out +=
            '<path d="M' +
            x +
            ',' +
            (fy + (h * j) / 4) +
            'h' +
            pier +
            '" stroke="#657b6d" stroke-width=".5"/>';
      out +=
        '<path d="M' +
        x +
        ',' +
        (fy + h) +
        'H' +
        (x + width) +
        '" stroke="' +
        c +
        '" stroke-width="1.3"/>';
    }
  }
  if (style.kind === 'shopfront' && known) {
    const h = height / levels;
    out +=
      '<rect x="' +
      (x + pier) +
      '" y="' +
      (y + height - h + 2) +
      '" width="' +
      Math.max(0, width - pier * 2) +
      '" height="' +
      Math.max(0, h - 4) +
      '" fill="#8ba89b" stroke="' +
      c +
      '" stroke-width="1"/>';
  }
  return out + '</g>';
}
