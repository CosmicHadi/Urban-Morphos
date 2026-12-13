import { assessmentHeatmap as heatmap } from './assessment-results.js';
import { recordResearchArtifact } from './research-artifacts.js';
import { researchSections } from './research-navigation.js';
import {
  workflow,
  calculationKey,
  invalidateWorkflow,
  applyAssumptions,
  correctFeature,
  periodHours,
  compareRuns,
  observedGuidance,
  runStatus,
  WORKFLOW_VERSION,
} from './workflow-model.js';
import { listStudies, saveStudy, readStudy, studyCodec } from './local-studies.js';
import { projectCache, loadSavedShadeMap, hydrateSavedShade } from './saved-project-data.js';
import { installLazySavedProject } from './saved-project-codec.js';
import { siteOverview } from './plates.js';
import { heightAudit } from './academic-protocol.js';
import { studyCities } from './site-policy.js';
import { fromGeoJSON } from './osm.js';
import { ResearchWorker } from './research-worker-pool.js';
import { download } from './map-export-ui.js';
import { csv } from './protocol-io.js';
const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  n = (v, d = 1) =>
    Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: d }) : '—';
const field = (label, name, value, type = 'text', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const table = (heads, rows) =>
  `<div class="workflow-table"><table><thead><tr>${heads.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const empty = (text, section = 'environment', tool = 'shade') =>
  `<div class="workflow-empty"><h2>No completed result yet</h2><p>${esc(text)}</p><button data-go="${section}:${tool}">Open ${tool === 'shade' ? 'Solar & Shade' : tool}</button></div>`;
const choices = (items, value) =>
  items
    .map(
      ([id, label]) =>
        `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('');
const titles = {
  assumptions: 'Data & Input settings',
  projects: 'Projects',
  primary: 'Street measures',
  'routes-spaces': 'Routes & Spaces',
  periods: 'Activity Periods',
  reference: 'Reference Location',
  cases: 'Cases',
  settings: 'Settings',
  guidance: 'Design Guidance',
  alternatives: 'Alternatives',
  reports: 'Reports',
};
export function setupWorkflowWorkspace(api) {
  const { state, map, tell, renderMap, renderTree } = api;
  const root = document.createElement('section');
  root.id = 'workflow-workspace';
  root.hidden = true;
  root.setAttribute('aria-label', 'Connected study workflow');
  document.getElementById('workspace').append(root);
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = 'workflow-workspace.css';
  document.head.append(sheet);
  let active = false,
    tool = 'projects',
    navigate = () => {},
    message = '',
    busy = false,
    drawType = null,
    drawPoints = [],
    localRecords = [],
    selectedRun = null,
    job = null;
  const w = () => workflow(state),
    q = (s) => root.querySelector(s),
    action = (selector, fn) =>
      root.querySelectorAll(selector).forEach(
        (b) =>
          (b.onclick = async () => {
            try {
              await fn(b);
            } catch (e) {
              message = e.message;
              render();
              tell(e.message);
            }
          }),
      );
  const runList = () => w().runs.filter((r) => r.status !== 'In progress');
  const cachedShade = () => {
    const cache = projectCache(state)?.shade;
    if (cache)
      return {
        prepared: cache.prepared,
        result: cache.results.find((r) => r.date === state.date) || cache.results[0],
      };
    const run = runList()
      .filter((r) => r.kind === 'baseline' && runStatus(state, r) === 'Complete')
      .at(-1);
    return run
      ? {
          prepared: run.prepared,
          result: run.days.find((d) => d.result.date === state.date)?.result || run.days[0]?.result,
        }
      : null;
  };
  const snapshot = () => ({
    application: 'UrbanMorphos',
    version: 2,
    study: state.study,
    shape: state.shape,
    radius: state.radius,
    boundary: state.boundary,
    boundaryId: state.boundaryId,
    data: state.raw || state.data,
    preparedData: state.data,
    date: state.date,
    hour: state.hour,
    units: state.units,
    groups: state.groups,
    diagrams: state.diagrams,
    view: map.getCenter
      ? {
          center: map.getCenter().toArray(),
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        }
      : null,
    projectName: state.projectName,
    studyProtocol: state.studyProtocol,
    precomputed: projectCache(state),
    researchArtifacts: state.researchArtifacts,
    climate: state.climate,
    workflow: w(),
    workflowInputRevision: state.revision,
    savedShadeMaps: state.savedShadeMaps,
    latestShadeStudy: state.latestShadeStudy,
  });
  async function saveCurrent(duplicate = false) {
    if (!state.loaded) throw Error('Load geometry before saving a study.');
    const enteredName = q('[name=projectName]')?.value || state.projectName;
    busy = true;
    message = 'Saving geometry, settings and completed results locally…';
    render();
    try {
      const id = duplicate || !state.localStudyId ? crypto.randomUUID() : state.localStudyId,
        name = (enteredName || 'Untitled study') + (duplicate ? ' copy' : '');
      state.projectName = name;
      const value = snapshot(),
        blob = await studyCodec('encode', value);
      await saveStudy({
        id,
        name,
        updatedAt: new Date().toISOString(),
        city: state.study.name,
        bytes: blob.size,
        snapshot: blob,
      });
      state.localStudyId = id;
      localRecords = await listStudies();
      message = 'Saved locally. Geometry and completed results can reopen offline.';
    } finally {
      busy = false;
      render();
    }
  }
  async function restore(id) {
    const record = await readStudy(id);
    if (!record) throw Error('Saved study is unavailable.');
    busy = true;
    message = 'Opening saved geometry and results…';
    render();
    try {
      const value = installLazySavedProject(await studyCodec('decode', record.snapshot));
      await api.loadStudy(value);
      state.localStudyId = id;
      state.savedShadeMaps = value.savedShadeMaps || [];
      message = 'Saved study reopened.';
    } finally {
      busy = false;
      render();
    }
  }
  function mapDraw() {
    const features = [
      ...w().assessments.map((a) => ({
        type: 'Feature',
        id: a.id,
        properties: { name: a.name },
        geometry: a.geometry,
      })),
      ...(drawPoints.length
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry:
                drawPoints.length > 1
                  ? { type: 'LineString', coordinates: drawPoints }
                  : { type: 'Point', coordinates: drawPoints[0] },
            },
          ]
        : []),
    ];
    if (!map.getSource('study-assessments')) {
      map.addSource('study-assessments', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'study-assessment-fill',
        type: 'fill',
        source: 'study-assessments',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#ecbd59', 'fill-opacity': 0.3 },
      });
      map.addLayer({
        id: 'study-assessment-line',
        type: 'line',
        source: 'study-assessments',
        filter: ['!=', ['geometry-type'], 'Point'],
        paint: { 'line-color': '#c54f53', 'line-width': 3 },
      });
      map.addLayer({
        id: 'study-assessment-point',
        type: 'circle',
        source: 'study-assessments',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-color': '#c54f53',
          'circle-radius': 6,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2,
        },
      });
    }
    map.getSource('study-assessments').setData({ type: 'FeatureCollection', features });
    for (const id of ['study-assessment-fill', 'study-assessment-line', 'study-assessment-point'])
      map.setLayoutProperty(
        id,
        'visibility',
        active && ['routes-spaces', 'periods'].includes(tool) ? 'visible' : 'none',
      );
  }
  function finishDrawing() {
    const need = drawType === 'Polygon' ? 3 : drawType === 'Point' ? 1 : 2;
    if (drawPoints.length < need) throw Error('Add at least ' + need + ' map points.');
    const name =
        q('[name=assessmentName]').value.trim() || 'Assessment ' + (w().assessments.length + 1),
      coords =
        drawType === 'Polygon'
          ? [[...drawPoints, drawPoints[0]]]
          : drawType === 'Point'
            ? drawPoints[0]
            : [...drawPoints];
    w().assessments.push({
      id: crypto.randomUUID(),
      name,
      kind: q('[name=assessmentKind]').value,
      evidence: q('[name=assessmentEvidence]').value,
      geometry: { type: drawType, coordinates: coords },
    });
    drawType = null;
    drawPoints = [];
    invalidateWorkflow(state, 'Assessment locations changed');
    map.getCanvas().style.cursor = '';
    mapDraw();
    render();
  }
  function mapClick(e) {
    if (!active || !drawType) return;
    drawPoints.push([e.lngLat.lng, e.lngLat.lat]);
    mapDraw();
    if (drawType === 'Point') {
      try {
        finishDrawing();
      } catch (e) {
        message = e.message;
        render();
      }
    } else {
      const status = q('[data-draw-status]');
      if (status) status.textContent = drawPoints.length + ' points · finish when ready';
    }
  }
  map.on('click', mapClick);
  async function run(kind = 'baseline', alt = null) {
    if (!state.loaded) throw Error('Load study geometry first.');
    if (busy) throw Error('A workflow calculation is already in progress.');
    const assumptions = w().assumptions,
      reference =
        kind === 'reference'
          ? studyCities.find((c) => c.id === q('[name=referenceCity]').value)
          : null,
      date = q('[name=runDate]')?.value || state.date,
      dates = q('[name=allSeasons]')?.checked
        ? [
            `${date.slice(0, 4)}-03-20`,
            `${date.slice(0, 4)}-06-21`,
            `${date.slice(0, 4)}-09-23`,
            `${date.slice(0, 4)}-12-21`,
          ]
        : [date];
    const options = {
        date,
        dates,
        location: reference?.center || state.study.center,
        alternative: alt?.id || null,
      },
      key = calculationKey(state, options),
      existing = w().runs.find((r) => r.kind === kind && r.key === key && r.status === 'Complete');
    if (existing) {
      selectedRun = existing.id;
      message = 'Reused the matching completed run.';
      render();
      return;
    }
    busy = true;
    message = 'Preparing a shared-geometry analysis…';
    render();
    const id = crypto.randomUUID(),
      entry = {
        id,
        key,
        kind,
        label:
          (alt?.name || reference?.name || state.projectName || state.study.name) + ' · ' + date,
        status: 'In progress',
        options,
        location: options.location,
        extentKey: state.boundaryId,
        settings: {
          date,
          dates,
          interval: assumptions.interval,
          timeBasis: state.study?.tz === 4 ? 'Asia/Dubai' : 'LAST',
          solarWindow: assumptions.solarWindow,
          method: WORKFLOW_VERSION,
          outputScope: 'route-exposure (ground-duration zones not requested)',
          assessmentDefinition: JSON.stringify(w().assessments),
          assumptions: structuredClone(assumptions),
        },
      };
    w().runs.push(entry);
    const assessments = structuredClone(w().assessments),
      periods = structuredClone(w().periods);
    try {
      let cached = null;
      if (
        !reference &&
        !alt &&
        dates.length === 1 &&
        projectCache(state)?.shade &&
        assumptions.interval === projectCache(state).shade.prepared.settings.interval &&
        (assumptions.network || 'all') === projectCache(state).shade.prepared.settings.network &&
        JSON.stringify(projectCache(state).shade.prepared.settings.studyWindow) ===
          JSON.stringify(assumptions.solarWindow)
      ) {
        const cache = projectCache(state).shade;
        if (state.savedShadeMaps?.some((d) => d.date === date))
          cached = hydrateSavedShade(cache, await loadSavedShadeMap(state, date));
      }
      const worker = (job = new ResearchWorker(
        new URL('./workflow-run-worker.js', import.meta.url),
        { priority: 2 },
      ));
      const output = await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.type === 'progress') {
            message = `${data.date} · ${data.done}/${data.total} daylight frames`;
            const s = q('[data-workflow-status]');
            if (s) s.textContent = message;
            document.dispatchEvent(
              new CustomEvent('urban-computation-progress', {
                detail: { active: true, done: data.done, total: data.total },
              }),
            );
          } else if (data.type === 'done') resolve(data);
          else if (data.type === 'error') reject(Error(data.message));
        };
        worker.onerror = (e) => reject(Error(e.message));
        worker.postMessage({
          input: {
            data: alt?.data || state.data,
            sourceData: alt?.data || state.raw || state.data,
            study: state.study,
            boundary: state.boundary,
            interval: assumptions.interval,
            studyWindow: assumptions.solarWindow,
            network: assumptions.network || 'all',
            ...(w().heightPolicyConfigured
              ? { defaultHeight: assumptions.defaultHeight, storeyHeight: assumptions.storeyHeight }
              : {}),
            protocol: state.studyProtocol,
          },
          dates,
          location: reference,
          assessments,
          periods,
          cached,
        });
      });
      worker.terminate();
      job = null;
      Object.assign(entry, {
        prepared: output.prepared,
        days: output.results,
        completedAt: new Date().toISOString(),
        status: key === calculationKey(state, options) ? 'Complete' : 'Recalculate',
      });
      const r = output.results[0].result,
        hw = r.routes.map((r) => r.hw).filter(Number.isFinite),
        o = siteOverview({
          data: alt?.data || state.data,
          boundary: state.boundary,
          study: state.study,
          revision: state.revision,
        });
      entry.metrics = {
        shadePercent: r.meanFraction * 100,
        coveragePercent: o.coverage,
        hwRange: hw.length ? [Math.min(...hw), Math.max(...hw)] : null,
        sampleCount: r.routes.length,
      };

      if (kind === 'baseline' && entry.status === 'Complete') {
        const previous = state.latestShadeStudy;
        for (const day of output.results)
          recordResearchArtifact(state, 'shade', day.result, output.prepared);
        state.latestShadeStudy = previous;
      }
      selectedRun = id;
      message = 'Completed with recorded settings and input provenance.';
    } catch (e) {
      entry.status = 'Recalculate';
      entry.error = e.message;
      throw e;
    } finally {
      job?.terminate();
      job = null;
      busy = false;
      document.dispatchEvent(
        new CustomEvent('urban-computation-progress', { detail: { active: false } }),
      );
      render();
    }
  }
  function runControls() {
    return `<form data-run-form>${field('Study date', 'runDate', state.date, 'date')}<label class="workflow-review"><input type="checkbox" name="allSeasons"> All four reference dates</label><button type="button" data-run="baseline" ${busy || !state.loaded ? 'disabled' : ''}>Analyse current geometry</button><button type="button" data-cancel ${!busy ? 'disabled' : ''}>Cancel analysis</button></form>`;
  }
  function output() {
    const run = w().runs.find((r) => r.id === selectedRun) || runList().at(-1);
    if (!run)
      return empty(
        'Run the shared geometry at the selected date to produce assessment and comparison records.',
      );
    return `<h2>${esc(run.label)}</h2><p class="workflow-state">${runStatus(state, run)}</p>${table(
      ['Date', 'Pedestrian shade %', 'Assessment locations n'],
      (run.days || []).map((d) => [
        d.result.date,
        n(d.result.meanFraction * 100),
        d.assessments.length,
      ]),
    )}${(run.days || [])
      .flatMap((d) =>
        d.assessments.map(
          (a) =>
            `<section class="workflow-result"><h3>${esc(a.name)} · ${esc(d.result.date)}</h3><p>${esc(a.periodBasis)} · ${n(a.activeHours)} h · ${n(a.shadePercent)}% shaded · ${n(a.shadeHours)} h shade${a.longestExposed !== null ? ' · ' + n(a.longestExposed) + ' m longest continuous exposed stretch' : ''}</p>${heatmap(a)}${table(
              ['Solar hour', 'Shade %', 'Eligible ' + a.unit, 'Continuous exposed m'],
              a.rows
                .filter((r) => r.weight > 0)
                .map((r) => [
                  n(r.hour, 2),
                  n(r.shadePercent),
                  n(r.eligible),
                  a.type === 'LineString' ? n(r.longestExposed) : 'Not applicable',
                ]),
            )}</section>`,
        ),
      )
      .join('')}`;
  }
  function primaryCharts(groups) {
    const valid = (groups || []).filter((g) => Number.isFinite(g.hwMedian) && g.hwCount > 0);
    if (!valid.length) return '';
    const maxHW = Math.max(...valid.map((g) => g.hwMax), 1),
      maxCount = Math.max(...valid.map((g) => g.count), 1);
    const chart = (type) =>
      '<figure><figcaption>' +
      (type === 'hw'
        ? 'H/W range and median · supported facade sections'
        : 'Street-axis samples · mapped route segments') +
      '</figcaption><svg viewBox="0 0 440 190" role="img" aria-label="' +
      (type === 'hw' ? 'H/W ranges by street axis' : 'Orientation sample counts') +
      '">' +
      valid
        .map((g, i) => {
          const y = 30 + i * 34;
          return (
            '<text x="5" y="' +
            (y + 4) +
            '">' +
            esc(g.orientation) +
            '</text>' +
            (type === 'hw'
              ? '<path d="M' +
                (90 + (300 * g.hwMin) / maxHW) +
                ' ' +
                y +
                'H' +
                (90 + (300 * g.hwMax) / maxHW) +
                '" stroke="#8bada7" stroke-width="6"/><circle cx="' +
                (90 + (300 * g.hwMedian) / maxHW) +
                '" cy="' +
                y +
                '" r="4" fill="#255d63"/>'
              : '<rect x="90" y="' +
                (y - 8) +
                '" height="16" width="' +
                (300 * g.count) / maxCount +
                '" fill="#507c86"/>') +
            '<text x="405" y="' +
            (y + 4) +
            '">' +
            n(type === 'hw' ? g.hwMedian : g.count, type === 'hw' ? 2 : 0) +
            '</text>'
          );
        })
        .join('') +
      '<path d="M90 160H390" stroke="currentColor"/><text x="90" y="180">0</text><text x="390" y="180" text-anchor="end">' +
      n(type === 'hw' ? maxHW : maxCount, type === 'hw' ? 2 : 0) +
      (type === 'hw' ? ' H/W' : ' n') +
      '</text></svg></figure>';
    return '<div class="workflow-chart-pair">' + chart('hw') + chart('orientation') + '</div>';
  }
  function body() {
    if (tool === 'projects')
      return {
        left: `<form data-project-form>${field('Study name', 'projectName', state.projectName || 'Untitled study')}<button type="button" data-save ${busy ? 'disabled' : ''}>Save study locally</button><button type="button" data-duplicate ${busy ? 'disabled' : ''}>Duplicate study</button><button type="button" data-backup ${!state.loaded ? 'disabled' : ''}>Back up study & results</button><label>Restore backup<input type="file" data-restore accept=".gz"></label></form><p>Local geometry, settings and completed results reopen offline. OSM, weather, geocoding and uncached basemap tiles require internet.</p>`,
        main: `<article class="workflow-result"><h3>Project 1</h3><p>Five saved city sites (Dubai, Doha, Riyadh, Muscat, Manama) with calculated results.</p><button type="button" data-open-project-one>Open Project 1</button></article><h2>Saved studies</h2>${localRecords.length ? localRecords.map((r) => `<article class="workflow-result"><h3>${esc(r.name)}</h3><p>${esc(r.city)} · ${esc(new Date(r.updatedAt).toLocaleString())} · ${n(r.bytes / 1048576)} MB</p><button data-open-study="${esc(r.id)}">Reopen study</button><button data-export-study="${esc(r.id)}">Download backup</button></article>`).join('') : '<p>No studies saved yet. Use Save study locally to keep the current study here.</p>'}`,
      };
    if (tool === 'assumptions') {
      const a = w().assumptions,
        h = heightAudit(state.data?.features || []),
        derived = (state.data?.features || []).filter(
          (f) =>
            f.properties?.kind === 'building' &&
            !f.properties.height &&
            Number(f.properties['building:levels']) > 0,
        ).length;
      return {
        left: `<form data-input settings>${field('Default height · m', 'defaultHeight', a.defaultHeight, 'number', 'min="0.1" max="500" step="0.1"')}${field('Derived storey height · m', 'storeyHeight', a.storeyHeight, 'number', 'min="1.8" max="8" step="0.1"')}${field('Walking speed · m/min', 'walkingSpeed', a.walkingSpeed, 'number', 'min="10" max="200"')}${field('Shade interval · minutes', 'interval', a.interval, 'number', 'min="10" max="180" step="10"')}${field('Solar window start · h', 'start', a.solarWindow[0], 'number', 'min="0" max="23" step="0.5"')}${field('Solar window end · h', 'end', a.solarWindow[1], 'number', 'min="1" max="24" step="0.5"')}<label>Input coordinates<select name="coordinateSystem"><option>EPSG:4326</option></select></label><button>Apply calculation input settings</button></form>`,
        main: `<h2>Sources and input provenance</h2>${table(
          ['Input', 'Source / definition'],
          [
            ['Geometry', state.data?.metadata?.source || 'Import/source metadata not supplied'],
            ['Coordinates', 'EPSG:4326 input; local metric working dimensions'],
            ['Heights', 'Source height tags, derived storeys and configured defaults are distinct'],
            [
              'Boundary',
              'All selected-study metrics use the retained boundary; source buffers are identified in the analysis method',
            ],
          ],
        )}<h3>Height support</h3>${table(['Sourced', 'Derived from storeys', 'Default / estimated', 'Missing'], [[h.reported, derived, Math.max(0, h.estimated - derived), h.missing]])}<details><summary>Correct an existing feature</summary><form data-correction>${field('Mapped feature ID', 'featureId', '', 'text', 'required')}<label>Attribute<select name="attribute">${choices(
          [
            ['height', 'Height · m'],
            ['width', 'Width · m'],
            ['building:levels', 'Building levels'],
            ['building:use', 'Building use'],
          ],
          'height',
        )}</select></label>${field('Corrected value', 'value', '', 'text', 'required')}<label>Evidence<select name="evidence">${choices(
          [
            ['observed', 'Observed'],
            ['scheduled', 'Scheduled'],
            ['assumed', 'Specified'],
          ],
          'observed',
        )}</select></label><button>Record correction</button></form></details><h3>Correction history</h3>${
          w().corrections.length
            ? table(
                ['Date', 'Feature / scope', 'Field', 'Evidence'],
                w().corrections.map((c) => [
                  c.at,
                  c.featureId || 'Study input settings',
                  c.field || c.kind,
                  c.evidence,
                ]),
              )
            : '<p>No corrections. Original inputs are retained separately when a correction is made.</p>'
        }`,
      };
    }
    if (tool === 'primary') {
      const shade = cachedShade(),
        r = shade?.result,
        p = shade?.prepared,
        o = state.loaded ? siteOverview(state) : null;
      return {
        left: `<h2>Street direction, H/W and coverage</h2><p>The three street measures for the selected area, from the same boundary and recorded building dimensions.</p>${runControls()}<button data-go="form:profile">Locate sections</button><button data-go="form:explode">Exploded layers</button>`,
        main: o
          ? `<div class="workflow-metrics"><div><span>Footprint coverage</span><strong>${n(o.coverage)}%</strong><small>${n(o.footprintArea)} / ${n(o.siteArea)} m²</small></div><div><span>Building units</span><strong>${n(o.units, 0)}</strong><small>Mapped footprint union; overlaps removed</small></div><div><span>H/W support</span><strong>${n((r?.routes || []).filter((x) => Number.isFinite(x.hw)).length, 0)}</strong><small>Paired facade sections</small></div></div>${primaryCharts(r?.streetGroups)}${
              r?.streetGroups?.length
                ? table(
                    [
                      'Street axis',
                      'H/W minimum',
                      'H/W maximum',
                      'Median H/W',
                      'Supported / total n',
                    ],
                    r.streetGroups.map((g) => [
                      g.orientation,
                      n(g.hwMin, 2),
                      n(g.hwMax, 2),
                      n(g.hwMedian, 2),
                      g.hwCount + ' / ' + g.count,
                    ]),
                  )
                : empty(
                    'Calculate a shade day or open a prepared study to obtain the existing H/W and orientation measurements.',
                  )
            }<h3>Component dimensions</h3>${
              p?.routes?.length
                ? table(
                    ['Street', 'Axis °', 'Facade gap m', 'Mean flanking height m', 'H/W'],
                    p.routes
                      .filter((x) => Number.isFinite(x.hw))
                      .slice(0, 80)
                      .map((x) => [
                        x.name,
                        n(x.orientation),
                        n(x.canyonWidth),
                        n(x.height),
                        n(x.hw, 2),
                      ]),
                  )
                : '<p>No supported component measurements yet.</p>'
            }<p>Display limited to 80 records; reports retain the full numerical run. Density: ${n(o.units / (o.siteArea / 1e6))} mapped building units/km². Coverage alone does not describe footprint arrangement.</p>`
          : empty('Load geometry first.', 'setup', 'setup'),
      };
    }
    if (tool === 'routes-spaces')
      return {
        map: true,
        left: `<form>${field('Assessment name', 'assessmentName', 'Walking route')}<label>Type<select name="assessmentKind">${choices(
          [
            ['route', 'Walking route'],
            ['entrance', 'Entrance'],
            ['plaza', 'Plaza'],
            ['stop', 'Stopping place'],
          ],
          'route',
        )}</select></label><label>Evidence<select name="assessmentEvidence">${choices(
          [
            ['observed', 'Observed'],
            ['scheduled', 'Scheduled'],
            ['assumed', 'Specified'],
          ],
          'assumed',
        )}</select></label><button type="button" data-draw="LineString">Draw walking route</button><button type="button" data-draw="Point">Place entrance / stop</button><button type="button" data-draw="Polygon">Draw assessment space</button><button type="button" data-finish-draw>Finish drawing</button><button type="button" data-cancel-draw>Cancel drawing</button><p data-draw-status>${drawType ? 'Click map locations in order.' : 'Map navigation remains available.'}</p></form><details><summary>Select a mapped street instead</summary><select data-mapped-route>${(
          state.data?.features || []
        )
          .filter((f) => f.geometry?.type === 'LineString' && f.properties?.highway)
          .slice(0, 1000)
          .map(
            (f) =>
              `<option value="${esc(f.id)}">${esc(f.properties.name || f.properties.highway)} · ${esc(f.id)}</option>`,
          )
          .join('')}</select><button data-add-mapped>Add mapped geometry</button></details>`,
        main: '',
        right: `<h2>Assessment locations</h2>${
          w()
            .assessments.map(
              (a) =>
                `<article><h3>${esc(a.name)}</h3><p>${esc(a.kind)} · ${esc(a.evidence)} · ${esc(a.geometry.type)}</p><button data-remove-assessment="${a.id}">Remove assessment</button></article>`,
            )
            .join('') || '<p>No assessment locations selected.</p>'
        }<button data-go="access:periods">Next: Activity Periods</button>`,
      };
    if (tool === 'periods')
      return {
        left: `<form data-period><label>Location<select name="assessmentId">${choices(
          w().assessments.map((a) => [a.id, a.name]),
          '',
        )}</select></label>${field(state.study?.tz === 4 ? 'Start · Dubai time' : 'Start · local solar time', 'start', '08:00', 'time')}${field(state.study?.tz === 4 ? 'End · Dubai time' : 'End · local solar time', 'end', '16:00', 'time')}<label>Evidence<select name="evidence">${choices(
          [
            ['observed', 'Observed'],
            ['scheduled', 'Scheduled'],
            ['assumed', 'Specified'],
          ],
          'assumed',
        )}</select></label>${field('Evidence note / source', 'source', '')}<button ${!w().assessments.length ? 'disabled' : ''}>Assign use period</button></form>${runControls()}`,
        main: `<h2>Activity periods</h2><p>Activity hours use ${state.study?.tz === 4 ? 'Dubai clock time' : 'local solar time'}, matching shade frames. Daily totals remain separate. Overlapping assigned periods are unioned, not counted twice.</p>${table(
          ['Location', 'Start', 'End', 'Evidence', 'Source'],
          w().periods.map((p) => [
            w().assessments.find((a) => a.id === p.assessmentId)?.name,
            p.start,
            p.end,
            p.evidence,
            p.source,
          ]),
        )}${output()}`,
      };
    if (tool === 'reference')
      return {
        left: `<label>Reference location<select name="referenceCity">${choices(
          studyCities.map((c) => [c.id, c.name]),
          state.study.id,
        )}</select></label>${runControls()}<button data-run="reference" ${busy || !state.loaded ? 'disabled' : ''}>Recalculate at reference location</button>`,
        main: `<h2>Common geometry, different location</h2><p>Local metric dimensions and arrangement are preserved. Solar positions are recalculated at the reference coordinates under the same solar-time dates and hours. Original-location runs remain separate. Regional climate is contextual; this solar comparison does not transfer local measured weather.</p>${output()}`,
      };
    if (tool === 'cases')
      return {
        left: `<form data-case>${field('Case label', 'label', w().caseMeta?.label || state.projectName || state.study.name)}${field('Urban character', 'character', w().caseMeta?.character || '')}${field('Selection reason', 'reason', w().caseMeta?.reason || '')}${field('Source / observation period', 'sources', w().caseMeta?.sources || state.data?.metadata?.source || '')}<button>Record current case</button></form>`,
        main: `<h2>Case register</h2>${table(
          ['Case', 'Character', 'Selection reason', 'Source', 'Boundary'],
          w().cases.map((c) => [c.label, c.character, c.reason, c.sources, c.boundaryId]),
        )}<h3>Existing saved case set</h3>${table(
          ['Case', 'Source sample', 'Boundary'],
          (state.projectComparisons || []).map((c) => [
            c.name || c.caseId || c.city,
            c.neighbourhood || c.label || 'Saved case',
            c.boundaryId || 'Retained saved site',
          ]),
        )}<p>Cases are selected samples; no whole-city ranking is implied.</p>`,
      };
    if (tool === 'settings')
      return {
        left: `${runControls()}<button data-go="setup:input settings">Edit shared input settings</button>`,
        main: `<h2>Comparison compatibility</h2>${
          runList().length > 1
            ? table(
                ['Run A', 'Run B', 'Status', 'Differences'],
                runList()
                  .slice(1)
                  .map((b) => {
                    const a = runList()[0],
                      c = compareRuns(a, b);
                    return [
                      a.label,
                      b.label,
                      c.compatible ? 'Compatible' : 'Separate comparison context',
                      c.differences.join(', ') || 'None',
                    ];
                  }),
              )
            : '<p>Complete two runs to review matching settings.</p>'
        }${table(
          ['Definition', 'Current value'],
          [
            ['Input coordinates', w().assumptions.coordinateSystem],
            ['Working units', 'Metres / m²'],
            ['Study time window', w().assumptions.solarWindow.join('–') + (state.study?.tz === 4 ? ' GST' : ' LAST')],
            ['Interval', w().assumptions.interval + ' minutes'],
            ['Activity evidence', w().periods.length + ' assigned periods'],
            ['Method', WORKFLOW_VERSION],
          ],
        )}`,
      };
    if (tool === 'guidance') {
      const rows = observedGuidance(runList());
      return {
        left: `${runControls()}<button data-go="comparison:settings">Review comparability</button>`,
        main: `<h2>Evidence-linked design guidance</h2><p>Report tested numerical configurations and their conditions. Retain valid extremes; no universal optimum, causal claim or unexplained combined score is generated.</p>${rows.length ? rows.map((g) => `<article class="workflow-result"><h3>${esc(g.label)}</h3><p>Pedestrian shade ${n(g.shade)}%; footprint coverage ${n(g.coverage)}%; supported H/W ${g.hw ? g.hw.map((v) => n(v, 2)).join('–') : 'not available'}.</p><p>${esc(g.claim)}</p><button data-inspect-run="${esc(g.runId)}">Inspect numerical evidence</button><small>Evidence run ${esc(g.runId)} · ${esc(g.date)} · ${esc(g.conditions.solarWindow.join('–'))} ${state.study?.tz === 4 ? 'GST' : 'LAST'} · ${g.conditions.interval} min</small></article>`).join('') : empty('Complete matched baseline and alternative runs to generate evidence-linked configuration records.')}<h3>Paired alternatives</h3><p>Tested operation: replace the baseline building geometry with the imported alternative while retaining common context and calculation settings. Shade and coverage changes below describe the whole tested configuration; they do not isolate the causal effect of an individual variable.</p>${pairedAlternatives()}`,
      };
    }
    if (tool === 'alternatives')
      return {
        left: `<label>Import alternative GeoJSON<input type="file" data-alternative accept=".geojson,.json"></label><p>Import EPSG:4326 geometry inside the retained study boundary. Baseline source data are never overwritten.</p>${runControls()}`,
        main: `<h2>Alternative geometry</h2>${
          w()
            .alternatives.map(
              (a) =>
                `<article class="workflow-result"><h3>${esc(a.name)}</h3><p>${a.data.features.length} mapped features · ${esc(a.importedAt)}</p><button data-run-alternative="${a.id}" ${busy ? 'disabled' : ''}>Analyse with the common settings</button></article>`,
            )
            .join('') || '<p>No alternatives imported.</p>'
        }${pairedAlternatives()}`,
      };
    return {
      left: `<button data-report-records>Export run settings</button><button data-report-measurements>Export all route & assessment records</button><button data-backup ${!state.loaded ? 'disabled' : ''}>Back up complete study</button><button data-go="comparison:compare">Open map / chart export workspace</button><button data-go="comparison:report">Compose report</button>`,
      main: `<h2>Reports and provenance</h2><p>Consolidate numerical records, source metadata, settings, maps and charts. An export records its analysis extent, location, date, time basis and input revision. Empty analyses are excluded.</p>${table(
        ['Run', 'Status', 'Completed', 'Method'],
        runList().map((r) => [r.label, runStatus(state, r), r.completedAt, r.settings.method]),
      )}`,
    };
  }
  function pairedAlternatives() {
    const base = runList()
        .filter((r) => r.kind === 'baseline')
        .at(-1),
      alts = runList().filter((r) => r.kind === 'alternative');
    if (!base || !alts.length)
      return '<p>Complete a baseline and imported alternative to see paired trade-offs.</p>';
    return table(
      [
        'Alternative',
        'Settings',
        'Shade change · percentage points',
        'Coverage change · percentage points',
        'Evidence',
      ],
      alts.map((a) => {
        const c = compareRuns(base, a);
        return [
          a.label,
          c.compatible ? 'Matched' : 'Incompatible: ' + c.differences.join(', '),
          c.compatible ? n(a.metrics.shadePercent - base.metrics.shadePercent) : 'Not compared',
          c.compatible
            ? n(a.metrics.coveragePercent - base.metrics.coveragePercent)
            : 'Not compared',
          base.id + ' / ' + a.id,
        ];
      }),
    );
  }
  function adjacent(delta) {
    const sequence = researchSections.flatMap((s) =>
        s.tools
          .filter((t) => !t[4]?.parentTool)
          .map((t) => ({ section: s.id, id: t[0], label: t[1] })),
      ),
      index = sequence.findIndex(
        (t) => t.section === state.researchSection && t.id === state.researchTool,
      );
    return sequence[Math.max(0, Math.min(sequence.length - 1, index + delta))];
  }
  function render() {
    if (!active) return;
    const content = body(),
      run = w().runs.at(-1);
    root.classList.toggle('workflow-map-mode', !!content.map);
    root.setAttribute('aria-busy', String(busy));
    root.innerHTML = `<aside class="workflow-controls"><h1>${titles[tool] || 'Study workflow'}</h1>${content.left || ''}</aside><main class="workflow-main">${content.main || ''}</main><aside class="workflow-results">${
      content.right ||
      `<h2>Study context</h2><label>Evidence run<select data-select-run>${choices(
        runList().map((r) => [r.id, r.label]),
        selectedRun || runList().at(-1)?.id,
      )}</select></label><dl><dt>Active project</dt><dd>${esc(state.projectName || 'Unsaved study')}</dd><dt>Location</dt><dd>${esc(state.study?.name || 'Not selected')}</dd><dt>Geometry</dt><dd>${state.loaded ? 'Shared dataset · revision ' + state.revision : 'Not started'}</dd><dt>Latest run</dt><dd>${runStatus(state, run)}</dd></dl><p>Changes to colours, layout or 2D/3D views preserve calculations. Geometry, assessment or calculation-setting changes require recalculation.</p>${w().invalidatedBecause ? `<p>${esc(w().invalidatedBecause)}</p>` : ''}`
    }</aside><footer><p data-workflow-status role="status">${esc(message || 'Ready')}</p><button data-back>← ${esc(adjacent(-1).label)}</button><button data-next>Next: ${esc(adjacent(1).label)} →</button></footer>`;
    bind();
    if (state.loaded) mapDraw();
  }
  function bind() {
    const evidence = q('[data-select-run]');
    if (evidence)
      evidence.onchange = () => {
        selectedRun = evidence.value;
        render();
      };
    action('[data-go]', (b) => {
      const [s, t] = b.dataset.go.split(':');
      navigate(s, t);
    });
    action('[data-back]', () => {
      const t = adjacent(-1);
      navigate(t.section, t.id);
    });
    action('[data-next]', () => {
      const t = adjacent(1);
      navigate(t.section, t.id);
    });
    action('[data-save]', () => saveCurrent());
    action('[data-duplicate]', () => saveCurrent(true));
    action('[data-open-study]', (b) => restore(b.dataset.openStudy));
    action('[data-backup]', async () =>
      download(
        await studyCodec('encode', snapshot()),
        'urban-morphos-study.morphos.gz',
        'application/gzip',
      ),
    );
    action('[data-export-study]', async (b) => {
      const r = await readStudy(b.dataset.exportStudy);
      download(r.snapshot, r.name + '.morphos.gz', 'application/gzip');
    });
    const restoreInput = q('[data-restore]');
    if (restoreInput)
      restoreInput.onchange = async (e) => {
        try {
          const value = installLazySavedProject(await studyCodec('decode', e.target.files[0]));
          await api.loadStudy(value);
          message = 'Backup restored.';
          render();
        } catch (e) {
          message = e.message;
          render();
        }
      };
    const assumptions = q('[data-assumptions]');
    if (assumptions)
      assumptions.onsubmit = (e) => {
        e.preventDefault();
        try {
          const f = new FormData(assumptions),
            value = { ...w().assumptions };
          for (const k of ['defaultHeight', 'storeyHeight', 'walkingSpeed', 'interval'])
            value[k] = Number(f.get(k));
          value.solarWindow = [Number(f.get('start')), Number(f.get('end'))];
          value.coordinateSystem = f.get('coordinateSystem');
          applyAssumptions(state, value);
          renderMap();
          renderTree();
          message = 'Input settings recorded; affected runs marked Recalculate.';
          render();
        } catch (e) {
          message = e.message;
          render();
        }
      };
    const correction = q('[data-correction]');
    if (correction)
      correction.onsubmit = (e) => {
        e.preventDefault();
        try {
          const f = new FormData(correction);
          correctFeature(
            state,
            f.get('featureId'),
            f.get('attribute'),
            f.get('value'),
            f.get('evidence'),
          );
          renderMap();
          renderTree();
          message = 'Correction recorded; original inputs retained.';
          render();
        } catch (e) {
          message = e.message;
          render();
        }
      };
    action('[data-draw]', (b) => {
      drawType = b.dataset.draw;
      drawPoints = [];
      map.getCanvas().style.cursor = 'crosshair';
      message = 'Click the map to define the assessment.';
      render();
    });
    action('[data-finish-draw]', finishDrawing);
    action('[data-cancel-draw]', () => {
      drawType = null;
      drawPoints = [];
      map.getCanvas().style.cursor = '';
      mapDraw();
      render();
    });
    action('[data-add-mapped]', () => {
      const id = q('[data-mapped-route]').value,
        f = state.data.features.find((f) => String(f.id) === id);
      if (!f) throw Error('Choose a mapped street.');
      w().assessments.push({
        id: crypto.randomUUID(),
        name: f.properties.name || f.properties.highway,
        kind: 'route',
        evidence: 'observed',
        source: 'Mapped geometry; not an observed movement count',
        geometry: structuredClone(f.geometry),
      });
      invalidateWorkflow(state, 'Assessment route selected');
      render();
    });
    action('[data-remove-assessment]', (b) => {
      w().assessments = w().assessments.filter((a) => a.id !== b.dataset.removeAssessment);
      w().periods = w().periods.filter((p) => p.assessmentId !== b.dataset.removeAssessment);
      invalidateWorkflow(state, 'Assessment removed');
      render();
    });
    const period = q('[data-period]');
    if (period)
      period.onsubmit = (e) => {
        e.preventDefault();
        try {
          const p = Object.fromEntries(new FormData(period));
          periodHours(p);
          if (!w().assessments.some((a) => a.id === p.assessmentId))
            throw Error('Choose an assessment location.');
          w().periods.push({ ...p, id: crypto.randomUUID() });
          invalidateWorkflow(state, 'Activity periods changed');
          render();
        } catch (e) {
          message = e.message;
          render();
        }
      };
    action('[data-run]', (b) => run(b.dataset.run));
    action('[data-cancel]', () => {
      job?.terminate();
      job = null;
      busy = false;
      const r = w().runs.at(-1);
      if (r?.status === 'In progress') {
        r.status = 'Recalculate';
        r.error = 'Cancelled by user';
      }
      message = 'Calculation cancelled; previous completed results retained.';
      render();
    });
    const c = q('[data-case]');
    if (c)
      c.onsubmit = (e) => {
        e.preventDefault();
        const value = Object.fromEntries(new FormData(c));
        w().caseMeta = value;
        w().cases.push({
          ...value,
          id: crypto.randomUUID(),
          boundaryId: state.boundaryId,
          boundary: structuredClone(state.boundary),
          study: structuredClone(state.study),
          recordedAt: new Date().toISOString(),
        });
        render();
      };
    const alt = q('[data-alternative]');
    if (alt)
      alt.onchange = async (e) => {
        try {
          const file = e.target.files[0];
          if (file.size > 40 * 1048576) throw Error('Choose alternative geometry below 40 MB.');
          const data = fromGeoJSON(JSON.parse(await file.text()), state.study);
          if (!data.features.length) throw Error('No supported geometry in this alternative.');
          if (!data.features.some((f) => f.properties?.highway)) {
            data.features.push(
              ...structuredClone(
                (state.data?.features || []).filter((f) => f.properties?.kind !== 'building'),
              ),
            );
            data.metadata = {
              ...data.metadata,
              context: 'Baseline non-building context retained for building-only alternative',
            };
          }
          w().alternatives.push({
            id: crypto.randomUUID(),
            name: file.name,
            data,
            importedAt: new Date().toISOString(),
          });
          message = 'Alternative imported separately from the baseline.';
          render();
        } catch (e) {
          message = e.message;
          render();
        }
      };
    // The header Project 1 button is hidden once a city is selected; this is its in-app entry.
    action('[data-open-project-one]', () => document.querySelector('.top-right .saved-project-open')?.click());
    action('[data-inspect-run]', (b) => {
      selectedRun = b.dataset.inspectRun;
      navigate('access', 'periods'); // run evidence (output()) is shown there; Reference Location was removed
    });
    action('[data-run-alternative]', (b) =>
      run(
        'alternative',
        w().alternatives.find((a) => a.id === b.dataset.runAlternative),
      ),
    );
    action('[data-report-measurements]', () => {
      const rows = [
        [
          'run_id',
          'record_type',
          'date',
          'name',
          state.study?.tz === 4 ? 'hour_GST' : 'hour_LAST',
          'shade_percent',
          'shade_hours',
          'eligible_quantity',
          'unit',
          'longest_exposed_m',
          'orientation_degrees',
          'H_W',
          'source_settings',
        ],
      ];
      for (const r of runList())
        for (const d of r.days || []) {
          for (const route of d.result.routes || [])
            rows.push([
              r.id,
              'mapped_route',
              d.result.date,
              route.name,
              '',
              route.fraction == null ? '' : route.fraction * 100,
              route.hours,
              route.sampledLength,
              'm',
              route.longestGapMetres,
              route.orientation,
              route.hw,
              JSON.stringify(r.settings),
            ]);
          for (const a of d.assessments || [])
            for (const frame of a.rows)
              rows.push([
                r.id,
                'assessment',
                d.result.date,
                a.name,
                frame.hour,
                frame.shadePercent,
                '',
                frame.eligible,
                a.unit,
                frame.longestExposed,
                '',
                '',
                JSON.stringify(r.settings),
              ]);
        }
      download(csv(rows), 'urban-morphos-measurements.csv', 'text/csv;charset=utf-8');
    });
    action('[data-report-records]', () => {
      const rows = [
        [
          'run_id',
          'label',
          'status',
          'date',
          'location',
          'extent',
          'settings_json',
          'shade_percent',
          'coverage_percent',
          'samples_n',
        ],
        ...runList().map((r) => [
          r.id,
          r.label,
          runStatus(state, r),
          r.settings.date,
          JSON.stringify(r.location),
          r.extentKey,
          JSON.stringify(r.settings),
          r.metrics?.shadePercent,
          r.metrics?.coveragePercent,
          r.metrics?.sampleCount,
        ]),
      ];
      download(csv(rows), 'urban-morphos-runs.csv', 'text/csv;charset=utf-8');
    });
  }
  return {
    async open(next, nav) {
      tool = next;
      navigate = nav;
      active = true;
      root.hidden = false;
      document.body.classList.add('workflow-mode');
      message = '';
      if (tool === 'projects') {
        localRecords = await listStudies().catch((e) => {
          message = e.message;
          return [];
        });
      }
      render();
    },
    close() {
      active = false;
      root.hidden = true;
      drawType = null;
      drawPoints = [];
      document.body.classList.remove('workflow-mode');
      if (state.loaded) mapDraw();
    },
    refresh: render,
  };
}
