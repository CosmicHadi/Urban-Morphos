import { coverageShadePlot } from './coverage-shade-plot.js';
import { orientationPlot, relationshipRows } from './orientation-graphics.js';
import { orientationStatistics } from './research-statistics.js';
import { spatialTiers } from './academic-protocol.js';
import { escapeHTML as esc } from './research-contract.js';
export function mountRelationships(container, records, safeExport) {
  const root = document.createElement('section');
  root.className = 'academic-relationships';
  const all = relationshipRows(records);
  let season = 'all';
  function paint() {
    const rows = all.filter((r) => season === 'all' || r.date?.slice(5, 7) === season),
      stats = orientationStatistics(rows),
      drawing = orientationPlot(rows, {
        title:
          'H/W × pedestrian shade · ' + (season === 'all' ? 'all completed study dates' : season),
      });
    root.innerHTML =
      '<h2>Orientation-specific relationships</h2><p>' +
      esc(spatialTiers(records).caption) +
      '</p><label>Completed reference dates<select data-relationship-season><option value="all">All dates · inspect temporal clustering</option>' +
      [
        ['03', 'March / equinox'],
        ['06', 'June / solstice'],
        ['09', 'September / equinox'],
        ['12', 'December / solstice'],
      ]
        .map(
          ([v, l]) =>
            '<option value="' + v + '" ' + (season === v ? 'selected' : '') + '>' + l + '</option>',
        )
        .join('') +
      '</select></label>' +
      (!rows.length
        ? '<p>No completed shade/H/W pairs yet. Run seasonal shade studies, then add this case to comparison. Missing H/W or shade is not zero.</p>'
        : '') +
      coverageShadePlot(records) +
      (rows.length ? '<div class="comparison-chart">' + drawing.svg + '</div>' : '') +
      '<table><thead><tr><th>Axis</th><th>Supported links n</th><th>Site N</th><th>Spearman ρ</th><th>Shade IQR</th></tr></thead><tbody>' +
      stats
        .map(
          (g) =>
            '<tr><td>' +
            g.id +
            '<small>' +
            g.range +
            '</small></td><td>' +
            g.n +
            '</td><td>' +
            g.siteN +
            '</td><td>' +
            (g.rho === null ? 'Undefined' : g.rho.toFixed(3)) +
            '</td><td>' +
            (g.q1 === null ? 'Not run' : g.q1.toFixed(1) + '–' + g.q3.toFixed(1) + '%') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table><p>These are descriptive associations in nested spatial observations. Different seasons/windows remain separate study conditions; pooling is exploratory. Site replication and a clustered statistical model are required for inferential degrees of freedom. No overall H/W average or automatic optimum is produced.</p><button data-export-relationships>Preview orientation plots</button>';
    root.querySelector('select').onchange = (e) => {
      season = e.target.value;
      paint();
    };
    root.querySelector('button').onclick = () => safeExport(drawing);
  }
  container.append(root);
  paint();
  return root;
}
