const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function streetStudyShell({
  city,
  date,
  sections = [],
  sectionCount = 3,
  selected = 0,
  street,
  frame,
  busy,
  empty,
  error,
  warning,
  methods,
  evidenceURL,
  evidenceText,
  metrics,
  hourCount,
  index,
  surveyOptions = [],
  surveyId,
  spacing = 30,
  analysis = 'shade',
  fullHeight = false,
  sitePlan = '',
}) {
  const available = !!frame,
    labels = ['A–B', 'C–D', 'E–F'];
  return `<header class="street-study-header"><div class="street-study-identity"><button data-street="back" class="street-back" aria-label="Return to Site Analysis">←</button><div><span class="street-eyebrow">STREET STUDY / 04</span><h1>Street-section study</h1></div></div><span class="street-study-location">${esc(city)}<span>One street · sections: ${sectionCount}</span></span></header>
 <div class="street-study-toolbar"><label class="street-field">Street<select aria-label="Study street" data-street-route ${busy ? 'disabled' : ''}>${surveyOptions.map((s) => `<option value="${esc(s.id)}" ${s.id === surveyId ? 'selected' : ''}>${esc(s.name)} · ${Math.round(s.length)} m</option>`).join('') || '<option>Selecting eligible street…</option>'}</select></label><label class="street-field">Sections<select data-street-count aria-label="Number of valid sections"><option value="1" ${sectionCount === 1 ? 'selected' : ''}>1</option><option value="2" ${sectionCount === 2 ? 'selected' : ''}>2</option><option value="3" ${sectionCount === 3 ? 'selected' : ''}>3</option></select></label><label class="street-field">Section spacing<select data-street-spacing><option value="30" ${spacing === 30 ? 'selected' : ''}>30 m</option><option value="50" ${spacing === 50 ? 'selected' : ''}>50 m</option></select></label><label class="street-field">First section · m<input data-street-chainage type="number" min="0" step="1" max="${Math.max(0, (surveyOptions.find((s) => s.id === surveyId)?.length || 0) - spacing * (sectionCount - 1))}" value="${Math.round(sections[0]?.chainage || 0)}" ${!available || busy ? 'disabled' : ''}></label><label class="street-field">Study day<input type="date" data-street-date required value="${esc(date)}" min="1940-01-01"></label><button data-street="recalculate" class="primary" ${busy || empty ? 'disabled' : ''}>Recalculate</button><details class="street-output-menu"><summary>Outputs</summary><div><button data-street="export" ${!available ? 'disabled' : ''}>Preview & export</button><button data-street="csv" ${!available ? 'disabled' : ''}>Download CSV</button></div></details></div>
 <nav class="street-case-strip" aria-label="Valid sections along the selected street"><span class="street-case-caption">${esc(street?.name || 'STUDY STREET')}</span><div class="street-case-list">${sections.map((s, i) => `<button data-street-case="${i}" class="${selected === i ? 'on' : ''}" aria-pressed="${selected === i}"><b>${labels[i]}</b><span>Section ${labels[i]}<small>+${i * spacing} m · chainage ${Math.round(s.chainage || 0)} m</small></span></button>`).join('')}</div></nav>
 <main class="street-content"><p class="street-status" role="status" aria-live="polite">${esc(busy ? 'Calculating measured sections on this street…' : error || warning)}</p>
 <div class="street-studio-grid"><aside class="street-plan-panel"><header><h3>Section locations</h3><p>Select a street or section on the map.</p></header>${empty ? '<div class="street-empty"><h2>Select your site first.</h2><p>Load your area to choose a pedestrian-supported street.</p><button data-street="site">Open Site Setup</button></div>' : `<div class="street-site-plan">${sitePlan}</div>`} <header class="street-heading"><div><h2>${esc(street?.name || 'Select a mapped street')} · Section ${labels[selected]}</h2><p>Valid section count: ${sectionCount} · ${spacing} m intervals</p></div>${evidenceURL ? `<a href="${esc(evidenceURL)}" target="_blank" rel="noopener noreferrer" class="street-imagery-link">Street evidence ↗</a>` : ''}</header>

 <div class="street-analysis-bar"><p>One section · solar shade</p><label><input type="checkbox" data-street-full-height ${fullHeight ? 'checked' : ''}> Full building height</label></div>
</aside>
 <div class="street-studio-main"> <section class="street-geometry-row" data-result-group="geometry"><h3>Street characteristics</h3><dl class="street-metrics">${metrics
   .slice(0, 4)
   .map(
     ([label, value]) => `<div><dt>${esc(label)}</dt><dd><strong>${esc(value)}</strong></dd></div>`,
   )
   .join('')}</dl></section>
 <div class="street-simulation-stack"><section class="street-analysis-card" data-result-group="shade" ><header><h3>Solar shade</h3><dl class="street-metrics">${metrics
   .slice(4, 5)
   .map(
     ([label, value]) => `<div><dt>${esc(label)}</dt><dd><strong>${esc(value)}</strong></dd></div>`,
   )
   .join(
     '',
   )}</dl></header><div class="street-figure-viewport"><div class="street-figure" data-street-figure></div></div><div class="street-panel-key"><span><i class="shadow-cut-key"></i> Cut buildings</span><span><i class="shadow-context-key"></i> Surrounding buildings</span></div><p data-shade-conditions></p></section>
 <section class="street-analysis-card" data-result-group="airflow" hidden><header><h3>Airflow</h3><dl class="street-metrics">${metrics
   .slice(5, 6)
   .map(
     ([label, value]) => `<div><dt>${esc(label)}</dt><dd><strong>${esc(value)}</strong></dd></div>`,
   )
   .join(
     '',
   )}</dl></header><div class="street-figure-viewport"><div class="street-figure" data-street-wind-figure></div><p data-wind-empty class="wind-empty-state" hidden></p></div><p data-wind-direction class="street-direction-key"></p><p data-flow-status role="status" aria-live="polite"></p><p data-wind-conditions></p></section></div></div></div>
<div class="street-evidence-row"><p class="street-reading" data-street-reading></p>${methods}</div><p class="street-evidence-caption">${esc(evidenceText || '')}</p></main>
 <footer class="street-timeline" ${!available ? 'hidden' : ''}><button data-street="play">▶ Play day</button><span class="street-time-label">DAYLIGHT · 1 HOUR</span><output data-street-time>${esc(frame?.label || '')}</output><input type="range" data-street-hour aria-label="Selected local hour" min="0" max="${Math.max(0, hourCount - 1)}" value="${index}" step="1"><span class="street-timeline-note">Sunrise to sunset</span></footer>`;
}
