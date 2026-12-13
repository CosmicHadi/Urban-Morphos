import { portablePDFSVG } from './pdf-portable.js';
import { pngBlobDPI } from './png-resolution.js';
import { academicPlate } from './academic-plate.js';
import { plateDatasets } from './plate-datasets.js';
import { researchProtocol, networkDataset, sectionDataset, snapshotHash } from './protocol-io.js';
import { loadExportScript, download } from './map-export-ui.js';
import { diagramSVG } from './map-output.js';
import { orientationPlot, relationshipRows } from './orientation-graphics.js';
import { streetAnalysisDrawing } from './section-sim-drawing.js';
import { exportApparatus } from './export-apparatus.js';
import { layoutPrintPages } from './print-layout.js';
async function protocolPDF(protocol) {
  await loadExportScript('vendor/jspdf.umd.min.js');
  const pdf = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' }),
    p = protocol.protocol,
    lines = [
      'URBAN MORPHOS / ANALYSIS SETTINGS',
      p.caseId,
      'Input snapshot SHA-256: ' + p.sourceSnapshotHash,
      'Record SHA-256: ' + protocol.recordHash,
      p.syntheticBenchmark
        ? 'Synthetic benchmark; empirical Site N=0. Cuts and time steps are nested software observations.'
        : 'Site N=1. Street cuts and time steps are nested observations; not independent neighbourhoods.',
      'Time basis: LAST; window ' + p.solarWindow.join('–') + ' clipped to daylight.',
      'Height evidence: ' + JSON.stringify(p.heightAudit),
      'Height sensitivity input settings: ' + JSON.stringify(p.sensitivity),
      'Selected boundary and full source/context geometry are embedded in01_Protocol_Manifest.json.',
      'Source metadata: ' + JSON.stringify(protocol.input.data.metadata || {}),
      'Analysis objective: ' + p.question,
      'Notes: ' + (p.annotations || 'Not supplied'),
      'Method: ' + p.version,
      'Network reach is mapped/scenario evidence. Wind regime/2D flow is unvalidated screening, not certified CFD. Missing values are null, not zero. No global orientation-averaged H/W optimum.',
    ];
  let y = 40;
  pdf.setFontSize(10);
  for (const text of lines) {
    for (const line of pdf.splitTextToSize(text, 510)) {
      if (y > 790) {
        pdf.addPage();
        y = 40;
      }
      pdf.text(line, 40, y);
      y += 14;
    }
    y += 8;
  }
  return pdf.output('arraybuffer');
}
async function vectorPDF(drawings, apparatus) {
  await loadExportScript('vendor/jspdf.umd.min.js');
  await loadExportScript('vendor/svg2pdf.umd.min.js');
  const sheets = drawings.flatMap((d) =>
      layoutPrintPages({ ...d, apparatus }, { paper: 'a3', orientation: 'landscape' }),
    ),
    first = sheets[0],
    pdf = new window.jspdf.jsPDF({
      unit: 'pt',
      format: [first.width, first.height],
      orientation: 'landscape',
    });
  for (let i = 0; i < sheets.length; i++) {
    const d = sheets[i];
    if (i) pdf.addPage([d.width, d.height], 'landscape');
    await pdf.svg(
      new DOMParser().parseFromString(portablePDFSVG(d.svg), 'image/svg+xml').documentElement,
      { x: 0, y: 0, width: d.width, height: d.height },
    );
  }
  return pdf.output('arraybuffer');
}
export async function exportResearchBundle(state, scene, onProgress = () => {}) {
  onProgress('Preparing analysis settings…');
  const protocol = await researchProtocol(state),
    files = new Map(),
    prefix = protocol.protocol.caseId;
  files.set('01_Protocol_Manifest.json', JSON.stringify(protocol, null, 2));
  files.set(prefix + '.morphos.json', JSON.stringify(protocol, null, 2));
  files.set('02_Street_Network_Dataset.csv', networkDataset(state));
  files.set('03_Street_Section_Cuts.csv', sectionDataset(state));
  const apparatus = exportApparatus(scene),
    drawings = [diagramSVG({ ...scene, title: prefix + ' / current mapped evidence' })],
    records = state.academicShadeRecords || [],
    relationships = orientationPlot(
      relationshipRows([
        {
          caseId: prefix,
          caseUID: protocol.protocol.caseUID,
          protocol: protocol.protocol,
          cityId: state.study.id,
          relationshipRecords: records,
        },
      ]),
    );
  drawings.push(relationships);
  if (!records.length)
    files.set(
      '02_Study_Not_Run.txt',
      'No pedestrian shade study has run for this snapshot. CSV values are not invented; calculate the study and export again.',
    );
  for (const [name, d] of Object.entries(state.researchDrawings || {}))
    if (d?.svg) {
      const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_');
      files.set(
        '04_' + safe + '.svg',
        layoutPrintPages({ ...d, apparatus }, { paper: 'a3', orientation: 'landscape' })[0].svg,
      );
      if (!name.startsWith('designTest')) drawings.push(d);
    }
  for (const cut of state.researchStreet?.sections || []) {
    const frame = cut.frames.reduce(
      (best, f) => (Math.abs(f.hour - 12) < Math.abs((best?.hour ?? Infinity) - 12) ? f : best),
      null,
    );
    if (!frame) continue;
    for (const kind of ['shade', 'wind']) {
      const d = streetAnalysisDrawing(cut, frame, {
        kind,
        theme: 'light',
        fullHeight: true,
        source: state.data.metadata?.source,
      });
      files.set(
        '03_Cut_' + cut.cutNumber + '_' + kind + '.svg',
        layoutPrintPages({ ...d, apparatus }, { paper: 'a3', orientation: 'landscape' })[0].svg,
      );
    }
  }
  files.set(
    '04_Plan_Maps_and_Plots.svg',
    layoutPrintPages({ ...drawings[0], apparatus }, { paper: 'a3', orientation: 'landscape' })[0]
      .svg,
  );
  files.set(
    '04_Orientation_Stratified_Relationships.svg',
    layoutPrintPages({ ...relationships, apparatus }, { paper: 'a3', orientation: 'landscape' })[0]
      .svg,
  );
  if (state.designTestResult) {
    const { frames, ...result } = state.designTestResult;
    files.set('05_Conditional_Design_Test.json', JSON.stringify(result, null, 2));
  }
  files.set(
    'README.txt',
    'Urban Morphos analysis package. Geometry and protocol hashes reproduce the supplied snapshot, not real-world accuracy. Source-reported heights are not necessarily surveyed; estimates and missing values remain explicit. Route shade uses exact polygon/line intersections at sampled LAST instants. Nested cuts and dates are not independent sites. SVG/PDF drawings are vector. DXF contains 2D local-metre plan geometry only; GeoJSON is EPSG:4326. No 3D model is exported. Source attribution remains in the protocol and map apparatus. ' +
      (records.length
        ? 'Completed shade records are present.'
        : 'Shade study not run: no invented output values.'),
  );
  onProgress('Writing protocol PDF and vector map/plot pages…');
  files.set('01_Protocol_Manifest.pdf', await protocolPDF(protocol));
  files.set('04_Plan_Maps_and_Plots.pdf', await vectorPDF(drawings, apparatus));
  for (const [name, content] of plateDatasets(state)) files.set(name, content);
  onProgress('Composing all five publication plates…');
  const plates = [1, 2, 3, 4, 5].map((stage) => academicPlate(state, { stage, format: 'a3' }));
  for (const plate of plates) {
    files.set('Plate_0' + plate.stage + '.svg', plate.svg);
    files.set('Plate_0' + plate.stage + '_300dpi.png', await platePNG(plate));
  }
  files.set('All_Five_Analysis_Sheets.pdf', await platePDF(plates));
  const hashes = {};
  for (const [name, content] of files) hashes[name] = await payloadHash(content);
  files.set(
    '00_Bundle_Integrity.json',
    JSON.stringify(
      {
        caseId: prefix,
        sourceSnapshotHash: protocol.protocol.sourceSnapshotHash,
        method: pMethod(protocol),
        files: hashes,
        hashMeaning:
          'SHA-256 of each uncompressed file payload in its actual UTF-8/binary encoding; integrity, not scientific validation',
      },
      null,
      2,
    ),
  );
  onProgress('Packaging analysis files…');
  await loadExportScript('vendor/jszip.min.js');
  const zip = new window.JSZip();
  for (const [name, content] of files) zip.file(name, content);
  download(await zip.generateAsync({ type: 'blob' }), prefix + '-analysis-package.zip');
  onProgress('Analysis package exported.');
  return { fileCount: files.size, caseId: prefix };
}
const pMethod = (protocol) => protocol.protocol.version;

async function payloadHash(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value),
    digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

async function platePNG(d) {
  const url = URL.createObjectURL(new Blob([d.svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((d.physical.width / 25.4) * 300);
    canvas.height = Math.round((d.physical.height / 25.4) * 300);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const b = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!b) throw Error('Plate PNG failed.');
    return (await pngBlobDPI(b)).arrayBuffer();
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function platePDF(plates) {
  await loadExportScript('vendor/jspdf.umd.min.js');
  await loadExportScript('vendor/svg2pdf.umd.min.js');
  const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a3', orientation: 'landscape' });
  for (const [i, d] of plates.entries()) {
    if (i) pdf.addPage('a3', 'landscape');
    await pdf.svg(
      new DOMParser().parseFromString(portablePDFSVG(d.svg), 'image/svg+xml').documentElement,
      { x: 0, y: 0, width: 420, height: 297 },
    );
  }
  return pdf.output('arraybuffer');
}
