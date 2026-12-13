import { unpackSavedCase } from './saved-project-data.js';
import { referenceSelection, streetSelectionReasons } from './sample-selection.js';
const e = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const digest = async (bytes) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
export function setupSavedProjects({ onLoad }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'saved-project-dialog';
  dialog.setAttribute('aria-label', 'Saved Project 1');
  document.body.append(dialog);
  let manifest = null;
  async function request(url, options) {
    const r = await fetch(url, { credentials: 'same-origin', ...options });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw Error(d.error || 'Saved project unavailable.');
    }
    return r;
  }
  const status = (t) => {
    const n = dialog.querySelector('[data-project-status]');
    if (n) n.textContent = t;
  };
  function draw() {
    dialog.innerHTML =
      '<header><div><span class="research-kicker">DUBAI EXAMPLE PROJECT</span><h2>Project 1</h2><p>Five Dubai neighbourhoods and the Al Jaddaf site, with saved map data and calculated results. Open any of them to explore.</p></div><button data-project-close aria-label="Close saved project">×</button></header><p data-project-status role="status"></p><div class="saved-project-sites">' +
      (manifest?.sites || [])
        .map(
          (s) =>
            '<article><div><h3>' +
            e(s.label || s.cityName) +
            '</h3><p>' +
            e(s.cityName) +
            '</p><p>' + (s.role === 'application' ? 'Site context' : 'Comparison sample') + '</p></div><dl><div><dt>Radius</dt><dd>' + Number(s.radius).toLocaleString('en') + ' m</dd></div><div><dt>Buildings</dt><dd>' +
            Number(s.summary.buildings).toLocaleString('en') +
            '</dd></div><div><dt>Street / path length</dt><dd>' +
            (s.summary.roadLength / 1000).toFixed(1) +
            ' km</dd></div><div><dt>Analysis checks</dt><dd>' +
            s.analyses.filter((a) => a.status === 'calculated').length +
            ' / ' +
            s.analyses.length +
            ' calculated</dd></div></dl><button data-project-open="' +
            e(s.cityId) +
            '">Open ' +
            e(s.label || s.cityName) +
            '</button><details><summary>Analysis availability</summary><ul>' +
            s.analyses
              .map(
                (a) =>
                  '<li><strong>' +
                  e(a.name) +
                  '</strong> · ' +
                  e(a.status) +
                  (a.reason ? ' · ' + e(a.reason) : '') +
                  '</li>',
              )
              .join('') +
            '</ul></details>' +
            (s.role === 'application' ? '<details><summary>Al Jaddaf surrounding facilities (' + (s.facilityInventory?.length||0) + ' mapped)</summary><p>Nearby does not mean accessible. Restricted tags and not documented connections are shown separately; an unmapped facility is not evidence that it is absent.</p><ul>' +
              (s.facilityInventory||[]).map(f => '<li><strong>' + e(f.name) + '</strong> · ' + e(f.category) + ' · ' + e(f.window) + ' · ' + e(f.access) + ' · connection ' + e(f.routeConnection) + (f.openingHours ? ' · source hours ' + e(f.openingHours) : ' · opening hours unavailable') + '</li>').join('') + '</ul><p>Source: © OpenStreetMap contributors, selected acquisition window. Entrance and crossing links require source review.</p></details>' :
              '<details><summary>Why this window and these streets?</summary>' +
              '<p><strong>Selection condition:</strong> ' + e(referenceSelection[s.cityId]?.condition || 'Not recorded') +
              '. <strong>Relevance to Al Jaddaf:</strong> ' + e(referenceSelection[s.cityId]?.relevance || 'Not recorded') +
              ' These are selection hypotheses; confirm them against the mapped 500 m window and source records.</p>' +
              (Array.isArray(s.center) ? '<p><a href="https://www.openstreetmap.org/?mlat=' + encodeURIComponent(s.center[1]) +
                '&mlon=' + encodeURIComponent(s.center[0]) + '#map=16/' + encodeURIComponent(s.center[1]) + '/' + encodeURIComponent(s.center[0]) +
                '" target="_blank" rel="noopener noreferrer">Inspect the selected window in OpenStreetMap</a> · © OpenStreetMap contributors</p>' : '') +
              '<ul>' + streetSelectionReasons(s.orientationSample?.streets).map(street =>
                '<li><strong>' + e(street.name) + '</strong> · ' + e(street.bearing) + ' · ' + e(street.alignment) +
                ' · ' + e(street.enclosure) + ' · ' + e(street.source) + '</li>').join('') + '</ul></details>') + '</article>',
        )
        .join('') +
      '</div><details class="saved-project-restore"><summary>Load prepared Project 1 files</summary><p>Internal saved-state import. No maps or layers are exported.</p><input type="file" multiple accept=".json,.gz" aria-label="Prepared project files"><button data-project-import>Save prepared files</button></details>';
    dialog.querySelector('[data-project-close]').onclick = () => dialog.close();
    dialog.querySelectorAll('[data-project-open]').forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            const s = manifest.sites.find((s) => s.cityId === b.dataset.projectOpen);
            status('Opening saved ' + s.cityName + ' analyses…');
            let value;
            if (!value) {
              const bytes = await (
                // The response is cached for an hour; keying the URL by checksum means an
                // updated package is never answered with a stale cached copy.
                await request('/api/projects/project-1?case=' + s.cityId + '&v=' + s.sha256)
              ).arrayBuffer();
              if ((await digest(bytes)) !== s.sha256) throw Error('Saved case checksum mismatch.');
              value = await unpackSavedCase(bytes);
            }
            await onLoad(value, manifest);
            dialog.close();
          } catch (err) {
            status(err.message);
          } finally {
            b.disabled = false;
          }
        }),
    );
    dialog.querySelector('[data-project-import]').onclick = async () => {
      const files = [...dialog.querySelector('input[type=file]').files],
        index = files.find((f) => f.name.endsWith('.json'));
      if (!index) return status('Choose the project index and any new prepared files.');
      try {
        const m = JSON.parse(await index.text());
        for (const s of m.sites) {
          const main = files.find((f) => f.name === s.cityId + '.morphos.gz');
          if (main) {
            status('Saving internal ' + s.cityName + ' results…');
            await request('/api/projects/project-1?case=' + s.cityId + '&sha=' + s.sha256, {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: main,
            });
          }
          for (const day of s.shadeMaps || []) {
            const file = files.find((f) => f.name === s.cityId + '-shade-' + day.date + '.gz');
            if (!file) continue; // The server verifies existing objects before committing the index.
            status('Updating ' + s.cityName + ' pedestrian shade · ' + day.date + '…');
            await request('/api/projects/project-1?case=' + s.cityId + '&sha=' + day.sha256, {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: file,
            });
          }
        }
        await request('/api/projects/project-1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(m),
        });
        manifest = m;
        draw();
        probe = null;
        status('Project 1 saved. The neighbourhoods and site context are available.');
      } catch (err) {
        status(err.message);
      }
    };
  }
  let probe = null;
  const loadManifest = async () => (await request('/api/projects/project-1')).json();
  async function open() {
    draw();
    dialog.showModal();
    status('Reading Project 1…');
    try {
      manifest = await (probe || (probe = loadManifest()));
      draw();
      status('Choose a saved neighbourhood or open Al Jaddaf site context.');
    } catch (err) {
      status(err.message);
    }
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'saved-project-open';
  button.textContent = 'Project 1';
  button.onclick = open;
  document.querySelector('.top-right').prepend(button);
  const start = button.cloneNode(true);
  start.textContent = 'Or try the Dubai example (Project 1)';
  start.onclick = open;
  document.querySelector('.city-start-card').insertBefore(start, document.getElementById('city-start-status'));
  // Hosted copies may run without the example project; hide its buttons there.
  probe = loadManifest();
  probe.catch(() => {
    probe = null;
    button.hidden = start.hidden = true;
  });
  return { open };
}
