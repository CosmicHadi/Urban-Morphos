// Portable mathematical labels for PDF's standard fonts; SVG retains full Unicode.
export function portablePDFSVG(svg) {
  const replacements = {
    '→': ' to ',
    '←': ' from ',
    Σ: 'SUM',
    '∑': 'SUM',
    Δ: 'Delta',
    θ: 'theta',
    ρ: 'rho',
    ε: 'epsilon',
    '±': '+/-',
    '×': ' x ',
    '≤': '&lt;=',
    '≥': '&gt;=',
    '∪': 'union',
    '∈': 'in',
    '∞': 'infinity',
    '°': ' deg ',
    '²': '2',
    '³': '3',
    '–': '-',
    '—': '-',
  };
  return svg
    .replace(/font-family="[^"]*"/g, 'font-family="Arial,sans-serif"')
    .replace(/[→←Σ∑Δθρε±×≤≥∪∈∞°²³–—]/g, (c) => replacements[c]);
}
