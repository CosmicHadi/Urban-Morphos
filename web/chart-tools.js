// Adds "Download SVG" and "Download PNG" buttons above every chart in the result panels,
// so any figure can be saved without the export dialog. Charts are SVG elements with role="img".
import { toast } from './motion.js';
const done = new WeakSet();

function fileName(svg) {
  const title =
    svg.querySelector('title')?.textContent ||
    svg.getAttribute('aria-label') ||
    'urban-morphos-chart';
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'urban-morphos-chart'
  );
}

function serialise(svg) {
  const copy = svg.cloneNode(true);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const box = svg.viewBox?.baseVal;
  const width = box?.width || svg.clientWidth || 1000,
    height = box?.height || svg.clientHeight || 600;
  if (!copy.getAttribute('width')) copy.setAttribute('width', width);
  if (!copy.getAttribute('height')) copy.setAttribute('height', height);
  return { text: new XMLSerializer().serializeToString(copy), width, height };
}

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function downloadSVG(svg) {
  save(new Blob([serialise(svg).text], { type: 'image/svg+xml' }), fileName(svg) + '.svg');
}

export function downloadPNG(svg, scale = 2) {
  const { text, width, height } = serialise(svg),
    image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => blob && save(blob, fileName(svg) + '.png'), 'image/png');
  };
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
}

function attach(svg) {
  if (done.has(svg)) return;
  done.add(svg);
  const box = svg.getBoundingClientRect();
  if (box.width && box.width < 160) return; // icons and small glyphs are not charts
  const tools = document.createElement('div');
  tools.className = 'chart-tools';
  tools.innerHTML =
    '<button type="button" data-chart-svg>Download SVG</button><button type="button" data-chart-png>Download PNG</button>';
  tools.querySelector('[data-chart-svg]').onclick = () => {
    downloadSVG(svg);
    toast('SVG saved ✓');
  };
  tools.querySelector('[data-chart-png]').onclick = () => {
    downloadPNG(svg);
    toast('PNG saved ✓');
  };
  svg.before(tools);
}

export function setupChartTools(root = document.body) {
  const scan = () =>
    root
      .querySelectorAll('svg[role="img"]:not(button svg):not(.chart-tools svg)')
      .forEach((svg) => {
        if (svg.closest('#map-stage, header, nav, .map-topbar, [class*="map"], [class*="locator"]'))
          return;
        if (svg.querySelector('image')) return; // map tiles and pictures, not charts
        if (
          svg.closest('.maplibregl-map') ||
          svg.parentElement?.querySelector(':scope > canvas, .maplibregl-canvas')
        )
          return; // map overlays
        if (
          /locat|map/i.test(
            svg.closest('section, article, figure, div')?.querySelector('h2, h3, h4, strong')
              ?.textContent || '',
          )
        )
          return; // locator maps
        attach(svg);
      });
  scan();
  new MutationObserver(scan).observe(root, { childList: true, subtree: true });
}
