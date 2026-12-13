import { portablePDFSVG } from './pdf-portable.js';
import { pngBlobDPI } from './png-resolution.js';
import { academicPlate, plateStages } from './academic-plate.js';
import { captureDrawing, drawingItems } from './map-export-drawing.js';
import { exportApparatus } from './export-apparatus.js';
import { layoutPrintPages } from './print-layout.js';
export function download(body, name, type = 'application/json') {
  const blob = body instanceof Blob ? body : new Blob([body], { type }),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const $ = (id) => document.getElementById(id),
  scripts = new Map();
async function script(src) {
  if (scripts.has(src)) return scripts.get(src);
  const task = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => {
      scripts.delete(src);
      s.remove();
      reject(Error('Export library could not load.'));
    };
    document.head.append(s);
  });
  scripts.set(src, task);
  return task;
}
async function pngFromSVG(drawing, edge, dpi = null) {
  const url = URL.createObjectURL(new Blob([drawing.svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = edge / Math.max(drawing.width, drawing.height),
      c = document.createElement('canvas');
    c.width =
      dpi && drawing.physical
        ? Math.round((drawing.physical.width / 25.4) * dpi)
        : Math.max(1, Math.round(drawing.width * scale));
    c.height =
      dpi && drawing.physical
        ? Math.round((drawing.physical.height / 25.4) * dpi)
        : Math.max(1, Math.round(drawing.height * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) throw Error('PNG generation failed.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function setupExportUI(getState, { project, viewport, captureCanvas, researchState } = {}) {
  let entries = [],
    format = 'png',
    scope = 'area',
    method = 'merged',
    quality = 3,
    custom = null,
    plateMode = 'current',
    plateStage = 1,
    paper = 'a3',
    orientation = 'landscape',
    pageIndex = 0,
    previewToken = 0,
    rasterCache = null;
  const slug = (s) =>
      String(s || 'diagram')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 60),
    edge = () =>
      quality === 4
        ? Math.ceil(
            (({ a4: 297, a3: 420, a2: 594, a1: 841, letter: 279.4, slide: 338.67, square: 254 }[
              paper
            ] || 420) /
              25.4) *
              300,
          )
        : [0, 2048, 4096, 8192][quality],
    options = () => ({ paper, orientation });
  const dialog = $('export-dialog'),
    oldPreview = dialog.querySelector('.export-inspect');
  if (oldPreview?.tagName === 'DETAILS') {
    const pane = document.createElement('div');
    pane.className = 'export-inspect';
    pane.append($('export-preview'));
    oldPreview.replaceWith(pane);
  }
  const layout = document.createElement('div');
  layout.className = 'plate-composer-layout';
  const preview = document.createElement('div');
  preview.className = 'plate-composer-preview';
  preview.append(dialog.querySelector('.export-inspect'));
  const ledger = document.createElement('div');
  ledger.className = 'plate-composer-controls';
  for (const node of Array.from(dialog.children))
    if (
      !node.classList.contains('dialog-title') &&
      !node.classList.contains('export-dialog-actions')
    )
      ledger.append(node);
  layout.append(preview, ledger);
  dialog.querySelector('.dialog-title').after(layout);
  const plateControls = document.createElement('div');
  plateControls.className = 'export-field';
  plateControls.innerHTML =
    '<label>01 / CONTENT</label><select id="plate-content"><option value="current">Current map / selected drawing</option><option value="plate">Current analysis sheet</option><option value="dossier">All five analysis sheets</option></select><label>Workspace section<select id="plate-stage">' +
    plateStages
      .map((n, i) => '<option value="' + (i + 1) + '">0' + (i + 1) + ' ' + n + '</option>')
      .join('') +
    '</select></label><label><input type="checkbox" id="plate-transparent"> Transparent ground / SVG and PNG</label>';
  ledger.prepend(plateControls);
  const bundleButton = document.createElement('button');
  bundleButton.textContent = 'Download analysis package (.zip)';
  bundleButton.onclick = async () => {
    bundleButton.disabled = true;
    try {
      const { exportResearchBundle } = await import('./research-bundle.js');
      await exportResearchBundle(
        researchState ? researchState() : getState(),
        getState(),
        (text) => ($('export-status').textContent = text),
      );
    } catch (e) {
      $('export-status').textContent = e.message;
    } finally {
      bundleButton.disabled = false;
    }
  };
  ledger.append(bundleButton);
  const formatLabel = dialog.querySelector('.export-format-grid').previousElementSibling;
  if (formatLabel) formatLabel.textContent = '02 / FORMAT';
  const svgButton = document.createElement('button');
  svgButton.dataset.exportFormat = 'svg';
  svgButton.textContent = 'SVG';
  dialog.querySelector('.export-format-grid').append(svgButton);
  const dpi = document.createElement('button');
  dpi.dataset.exportQuality = '4';
  dpi.textContent = '300 DPI';
  dialog.querySelector('[data-export-quality]').parentElement.append(dpi);
  const controls = document.createElement('div');
  controls.className = 'print-options';
  controls.innerHTML =
    '<label>03 / Page size<select id="print-paper"><option value="a3">A3</option><option value="slide">16:9 Presentation</option><option value="square">1:1 Journal figure</option><option value="a4">A4</option><option value="a2">A2</option><option value="a1">A1</option><option value="letter">US Letter</option><option value="content">Original content size</option></select></label><label>Orientation<select id="print-orientation"><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>';
  $('png-export-options').before(controls);
  const nav = document.createElement('div');
  nav.className = 'print-preview-nav';
  nav.innerHTML =
    '<button id="print-previous" aria-label="Previous page">‹</button><span id="print-page-count"></span><button id="print-next" aria-label="Next page">›</button>';
  $('export-preview').after(nav);
  const selectedEntries = () => entries.filter((e) => e.included !== false);
  const mapChoices = document.createElement('fieldset');
  mapChoices.className = 'export-map-choices';
  mapChoices.setAttribute('aria-label', 'Maps to export');
  ledger.prepend(mapChoices);
  function renderMapChoices() {
    mapChoices.hidden = entries.length < 2;
    mapChoices.innerHTML =
      '<legend>Maps to export</legend>' +
      entries
        .map(
          (e, i) =>
            '<label><input type="checkbox" data-export-entry="' +
            i +
            '" ' +
            (e.included !== false ? 'checked' : '') +
            '>' +
            e.name.replace(
              /[&<>"]/g,
              (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
            ) +
            '</label>',
        )
        .join('');
    mapChoices.querySelectorAll('input').forEach(
      (c) =>
        (c.onchange = () => {
          entries[Number(c.dataset.exportEntry)].included = c.checked;
          pageIndex = 0;
          rasterCache = null;
          refresh();
        }),
    );
  }
  function raw(entry, single = null) {
    return custom || captureDrawing(entry.scene, project, viewport(), scope, single);
  }
  function pages(entry, single = null) {
    if (plateMode !== 'current') {
      const s = researchState ? researchState() : getState();
      return (plateMode === 'dossier' ? [1, 2, 3, 4, 5] : [plateStage]).map((stage) =>
        academicPlate(s, {
          stage,
          format: ['slide', 'square'].includes(paper) ? paper : 'a3',
          orientation,
          transparent: document.querySelector('#plate-transparent')?.checked,
        }),
      );
    }
    return layoutPrintPages(
      { ...raw(entry, single), apparatus: exportApparatus(entry.scene) },
      options(),
    );
  }
  async function renderedDrawing(entry, resolution = 2048) {
    if (rasterCache?.resolution === resolution) return rasterCache;
    const drawing = raw(entry),
      full = await captureCanvas(resolution / Math.max(drawing.width, drawing.height)),
      v = viewport(),
      ratio = full.width / v.width,
      scale = resolution / Math.max(drawing.width, drawing.height),
      canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(drawing.width * scale));
    canvas.height = Math.max(1, Math.round(drawing.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = entry.scene.theme === 'light' ? '#f7f7f5' : '#171717';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      full,
      drawing.minX * ratio,
      drawing.minY * ratio,
      drawing.width * ratio,
      drawing.height * ratio,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    rasterCache = {
      ...drawing,
      resolution,
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        drawing.width +
        '" height="' +
        drawing.height +
        '" viewBox="0 0 ' +
        drawing.width +
        ' ' +
        drawing.height +
        '"><image width="' +
        drawing.width +
        '" height="' +
        drawing.height +
        '" href="' +
        canvas.toDataURL('image/png') +
        '"/><text x="8" y="' +
        (drawing.height - 8) +
        '" fill="' +
        (entry.scene.theme === 'light' ? '#333' : '#ddd') +
        '" font-size="9">© OpenStreetMap contributors / ODbL</text></svg>',
    };
    return rasterCache;
  }
  const usesCapture = (single) =>
    plateMode === 'current' && !custom && !single && entries.length === 1 && captureCanvas;
  async function refresh() {
    if (plateMode !== 'current' && !['a3', 'slide', 'square'].includes(paper)) {
      paper = 'a3';
      $('print-paper').value = paper;
    }
    for (const option of $('print-paper').options)
      option.disabled =
        plateMode !== 'current' && !['a3', 'slide', 'square'].includes(option.value);
    $('print-orientation').disabled = plateMode !== 'current' && paper !== 'a3';
    if ($('print-orientation').disabled) {
      orientation = 'landscape';
      $('print-orientation').value = orientation;
    }
    const token = ++previewToken;
    for (const selector of ['[data-export-scope]', '[data-export-method]']) {
      const control = document.querySelector(selector);
      if (control?.closest('.export-field'))
        control.closest('.export-field').hidden = !!custom || plateMode !== 'current';
    }
    for (const [attr, value] of [
      ['format', format],
      ['scope', scope],
      ['method', method],
      ['quality', String(quality)],
    ])
      document
        .querySelectorAll('[data-export-' + attr + ']')
        .forEach((b) =>
          b.classList.toggle('selected', b.getAttribute('data-export-' + attr) === value),
        );
    $('png-export-options').hidden = format !== 'png';
    const chosen = selectedEntries();
    $('download-export').disabled = !chosen.length;
    let sheets = chosen.length ? pages(chosen[0]) : [];
    const display = () => {
      pageIndex = Math.max(0, Math.min(pageIndex, sheets.length - 1));
      $('export-preview').innerHTML = sheets[pageIndex]?.svg || '';
      $('print-page-count').textContent = pageIndex + 1 + ' / ' + sheets.length;
      $('print-previous').disabled = pageIndex === 0;
      $('print-next').disabled = pageIndex >= sheets.length - 1;
    };
    display();
    $('export-status').textContent =
      format === 'pdf' && !custom && getState().is3d
        ? 'PDF preserves vector ground geometry; PNG captures the rendered 3D map.'
        : '';
    if (format === 'png' && usesCapture(null)) {
      try {
        const d = await renderedDrawing(chosen[0]);
        if (token !== previewToken) return;
        sheets = layoutPrintPages({ ...d, apparatus: exportApparatus(chosen[0].scene) }, options());
        display();
      } catch (e) {
        if (token === previewToken)
          $('export-status').textContent = 'Rendered preview unavailable: ' + e.message;
      }
    }
  }
  function open(customDrawing = null, scenes = null) {
    plateMode = 'current';
    $('plate-content').value = 'current';
    plateStage =
      ['setup', 'form', 'access', 'environment', 'comparison'].indexOf(getState().researchSection) +
      1;
    $('plate-stage').value = String(Math.max(1, plateStage));
    const current = getState();
    if (!current.boundary || !current.data.features.length)
      throw Error('Draw an area and load its data first.');
    custom = customDrawing;
    pageIndex = 0;
    rasterCache = null;
    entries = (scenes || [{ name: customDrawing?.title || 'Diagram', scene: current }]).map(
      (x) => ({ name: x.name, scene: structuredClone(x.scene), included: x.included !== false }),
    );
    renderMapChoices();
    $('export-dialog-title').textContent =
      custom?.title || (entries.length > 1 ? 'EXPORT SELECTED MAPS' : 'EXPORT PREVIEW');
    refresh();
    document.querySelector('.export-inspect').open = true;
    $('export-dialog').showModal();
  }
  async function pdfBlob(sheets) {
    await script('vendor/jspdf.umd.min.js');
    await script('vendor/svg2pdf.umd.min.js');
    const first = sheets[0],
      size = (d) =>
        d.physical
          ? [(d.physical.width * 72) / 25.4, (d.physical.height * 72) / 25.4]
          : [d.width, d.height],
      pdf = new window.jspdf.jsPDF({
        unit: 'pt',
        format: size(first),
        orientation: first.width > first.height ? 'landscape' : 'portrait',
      });
    for (let i = 0; i < sheets.length; i++) {
      const d = sheets[i];
      if (i) pdf.addPage(size(d), d.width > d.height ? 'landscape' : 'portrait');
      await pdf.svg(
        new DOMParser().parseFromString(portablePDFSVG(d.svg), 'image/svg+xml').documentElement,
        { x: 0, y: 0, width: size(d)[0], height: size(d)[1] },
      );
    }
    return pdf.output('blob');
  }
  $('close-export').onclick = $('cancel-export').onclick = () => {
    previewToken++;
    $('export-dialog').close();
  };
  for (const [attr, set] of [
    ['format', (v) => (format = v)],
    [
      'scope',
      (v) => {
        scope = v;
        rasterCache = null;
      },
    ],
    ['method', (v) => (method = v)],
    [
      'quality',
      (v) => {
        quality = Number(v);
        rasterCache = null;
      },
    ],
  ])
    document.querySelectorAll('[data-export-' + attr + ']').forEach(
      (b) =>
        (b.onclick = () => {
          set(b.getAttribute('data-export-' + attr));
          refresh();
        }),
    );
  $('plate-content').onchange = (e) => {
    plateMode = e.target.value;
    pageIndex = 0;
    rasterCache = null;
    refresh();
  };
  $('plate-stage').onchange = (e) => {
    plateStage = Number(e.target.value);
    pageIndex = 0;
    refresh();
  };
  $('plate-transparent').onchange = () => refresh();
  $('print-paper').value = paper;
  $('print-paper').onchange = (e) => {
    paper = e.target.value;
    pageIndex = 0;
    refresh();
  };
  $('print-orientation').onchange = (e) => {
    orientation = e.target.value;
    refresh();
  };
  $('print-previous').onclick = () => {
    pageIndex--;
    refresh();
  };
  $('print-next').onclick = () => {
    pageIndex++;
    refresh();
  };
  $('download-export').onclick = async () => {
    const button = $('download-export');
    button.disabled = true;
    $('export-status').textContent = 'Exporting selected sheets…';
    try {
      const outputs = [],
        split = format === 'png' && method === 'split';
      for (const entry of selectedEntries()) {
        const layers = split
          ? [...new Map(drawingItems(entry.scene).map((x) => [x.layer.id, x.layer])).values()]
          : [null];
        for (const layer of layers) {
          let sheets = pages(entry, layer);
          if (format === 'png' && usesCapture(layer))
            sheets = layoutPrintPages(
              {
                ...(await renderedDrawing(entry, edge())),
                apparatus: exportApparatus(entry.scene),
              },
              options(),
            );
          const name = slug(entry.name) + (layer ? '-' + slug(layer.name) : '');
          if (format === 'svg')
            sheets.forEach((d, i) =>
              outputs.push({
                name: name + '-plate-' + (d.stage || i + 1) + '.svg',
                blob: new Blob([d.svg], { type: 'image/svg+xml' }),
              }),
            );
          else if (format === 'pdf')
            outputs.push({ name: name + '.pdf', blob: await pdfBlob(sheets) });
          else
            for (let i = 0; i < sheets.length; i++)
              outputs.push({
                name: name + (sheets.length > 1 ? '-page-' + (i + 1) : '') + '.png',
                blob:
                  quality === 4
                    ? await pngBlobDPI(await pngFromSVG(sheets[i], edge(), 300))
                    : await pngFromSVG(sheets[i], edge()),
              });
        }
      }
      if (!outputs.length) throw Error('Select at least one visible geometry layer.');
      if (outputs.length === 1) download(outputs[0].blob, outputs[0].name);
      else {
        await script('vendor/jszip.min.js');
        const zip = new window.JSZip();
        for (const out of outputs) zip.file(out.name, await out.blob.arrayBuffer());
        download(await zip.generateAsync({ type: 'blob' }), 'urban-morphos-' + format + '.zip');
      }
      $('export-status').textContent =
        outputs.length + ' file' + (outputs.length === 1 ? '' : 's') + ' exported.';
    } catch (e) {
      $('export-status').textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
  return { open };
}

export { script as loadExportScript };
