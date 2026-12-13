export const paperSizes = {
  slide: [540, 960],
  square: [720, 720],
  a4: [595.28, 841.89],
  a3: [841.89, 1190.55],
  a2: [1190.55, 1683.78],
  a1: [1683.78, 2383.94],
  letter: [612, 792],
};
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function layoutPrintPages(drawing, { paper = 'a4', orientation = 'landscape' } = {}) {
  const blocks = drawing.pages?.length ? drawing.pages : [drawing];
  return blocks.map((block, i) => {
    const base =
        paper === 'content'
          ? [block.width + 56, block.height + 190]
          : paperSizes[paper] || paperSizes.a4,
      [width, height] =
        paper === 'content' || orientation === 'portrait' ? base : [base[1], base[0]],
      a = block.apparatus || drawing.apparatus,
      margin = 28,
      top = 65,
      bottom = a ? 124 : 43,
      availableW = width - margin * 2,
      availableH = height - top - bottom,
      scale = Math.min(availableW / block.width, availableH / block.height),
      w = block.width * scale,
      h = block.height * scale,
      x = (width - w) / 2,
      y = top + (availableH - h) / 2;
    let apparatus = '';
    if (a) {
      const rows = [
        a.caseId + ' · centroid ' + a.centroid,
        (block.studyDate || a.date) +
          ' · ' +
          (block.studyTime ||
            (block.studyWindow
              ? 'LAST ' + block.studyWindow.join('–') + '; sampled daylight only'
              : a.time)),
        a.support,
        block.metricDenominator || a.denominator,
        a.nested,
        a.method,
      ];
      apparatus = rows
        .map(
          (line, j) =>
            '<text x="28" y="' +
            (height - 108 + j * 13) +
            '" font-size="8">' +
            esc(String(line).slice(0, Math.floor((width - 170) / 4.2))) +
            '</text>',
        )
        .join('');
      const c = block.cartography;
      if (c?.metersPerUnit > 0 && c.projection !== 'isometric') {
        const nominal = (70 * c.metersPerUnit) / scale,
          pow = 10 ** Math.floor(Math.log10(nominal)),
          metres =
            [1, 2, 5, 10]
              .map((v) => v * pow)
              .filter((v) => v <= nominal)
              .at(-1) || pow,
          len = (metres / c.metersPerUnit) * scale;
        apparatus +=
          '<path d="M' +
          (width - 120) +
          ' ' +
          (height - 113) +
          'h' +
          len +
          'm-' +
          len +
          ' -3v6m' +
          len +
          ' -6v6" stroke="#243746" fill="none"/><text x="' +
          (width - 120) +
          '" y="' +
          (height - 120) +
          '" font-size="8">' +
          metres +
          ' m · local ground scale</text>';
      }
      if (Number.isFinite(c?.northAngle))
        apparatus +=
          '<g transform="translate(' +
          (width - 38) +
          ' ' +
          (height - 85) +
          ') rotate(' +
          c.northAngle +
          ')"><path d="M0 14V-8m-4 7 4-7 4 7" fill="none" stroke="#243746"/><text x="0" y="-12" text-anchor="middle" font-size="8">N</text></g>';
    }
    return {
      width,
      height,
      title: block.title || drawing.title,
      apparatus: a,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        width +
        '" height="' +
        height +
        '" viewBox="0 0 ' +
        width +
        ' ' +
        height +
        '"><rect width="' +
        width +
        '" height="' +
        height +
        '" fill="white"/><g font-family="Arial,sans-serif" fill="#243746"><text x="28" y="28" font-size="10" font-weight="bold">URBAN MORPHOS / ANALYSIS</text><text x="28" y="48" font-size="13">' +
        esc(block.title || drawing.title || 'Selected-site analysis') +
        '</text><path d="M28 57H' +
        (width - 28) +
        '" stroke="#cdd4d9"/><svg x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        w +
        '" height="' +
        h +
        '" viewBox="0 0 ' +
        block.width +
        ' ' +
        block.height +
        '">' +
        block.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '') +
        '</svg>' +
        apparatus +
        '<path d="M28 ' +
        (height - 31) +
        'H' +
        (width - 28) +
        '" stroke="#cdd4d9"/><text x="28" y="' +
        (height - 16) +
        '" font-size="9">' +
        esc(paper.toUpperCase() + ' · ' + orientation) +
        '</text><text x="' +
        (width - 28) +
        '" y="' +
        (height - 16) +
        '" text-anchor="end" font-size="9">' +
        (i + 1) +
        ' / ' +
        blocks.length +
        '</text></g></svg>',
    };
  });
}
