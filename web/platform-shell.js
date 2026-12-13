import { researchSections, researchSection, researchRoute } from './research-navigation.js';
import { boundedPaneWidth, workspaceReadiness } from './platform-state.js';
const $ = (s) => document.querySelector(s),
  escape = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
/** Shared shell owns presentation only. Analytical controllers and data remain unchanged. */
export function setupPlatformShell({ state, map, navigate }) {
  const workspace = $('#workspace');
  document.body.classList.add('platform-ui');
  const sheets = ['platform-system.css', 'platform-layout.css', 'designer-workspace.css', 'motion.css'].map(
    (name) => {
      // A sheet already linked in index.html is moved last (keeps cascade order) instead of
      // being loaded a second time.
      const existing = document.head.querySelector('link[rel="stylesheet"][href="' + name + '"]');
      if (existing) {
        existing.dataset.platformSheet = name;
        existing.dataset.platformPreloaded = 'true';
        document.head.append(existing);
        return existing;
      }
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = name;
      l.dataset.platformSheet = name;
      document.head.append(l);
      return l;
    },
  );
  const context = document.createElement('section');
  context.className = 'platform-context';
  context.setAttribute('aria-label', 'Current workspace context');
  context.innerHTML =
    '<div class="platform-breadcrumb"></div><div class="platform-site"></div><span class="platform-status" role="status" aria-live="polite"></span><button class="platform-next" type="button"></button>';
  $('#research-tool-nav').after(context);
  const prerequisite = document.createElement('section');
  prerequisite.className = 'platform-prerequisite';
  prerequisite.setAttribute('aria-label', 'Analysis prerequisites');
  prerequisite.innerHTML = '<h2></h2><p></p><button type="button"></button>';
  prerequisite.hidden = true;
  workspace.append(prerequisite);
  prerequisite.querySelector('button').onclick = () => navigate('setup');
  const skip = document.createElement('a');
  skip.className = 'platform-skip';
  skip.href = '#map';
  skip.textContent = 'Skip to map canvas';
  skip.onclick = (e) => {
    e.preventDefault();
    map.getCanvas().focus();
  };
  workspace.prepend(skip);
  const live = document.createElement('div');
  live.className = 'platform-announcement';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  workspace.append(live);
  const mobile = document.createElement('nav');
  mobile.className = 'platform-mobile-views';
  mobile.setAttribute('aria-label', 'Active analysis views');
  mobile.innerHTML =
    '<button data-mobile-view="controls">Controls</button><button data-mobile-view="map">Map / section</button><button data-mobile-view="results">Results</button>';
  workspace.append(mobile);
  mobile.onclick = (e) => {
    const button = e.target.closest('[data-mobile-view]');
    if (!button) return;
    const kind = button.dataset.mobileView,
      shade = state.program === 'shade',
      target = $(
        shade
          ? kind === 'controls'
            ? '.shade-settings'
            : kind === 'map'
              ? '.shade-views'
              : '.shade-result-tabs'
          : kind === 'controls'
            ? '.street-study-toolbar'
            : kind === 'map'
              ? '.street-analysis-card:not([hidden])'
              : '.street-cut-tray',
      );
    if (target)
      target.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    mobile
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
  };
  let queued = false,
    layoutQueued = false,
    lastResize = '',
    job = null,
    lastRoute = '',
    drag = null,
    savedWidths = {};
  try {
    savedWidths = JSON.parse(localStorage.getItem('urban-morphos-layout-v1') || '{}');
  } catch {}
  if (!savedWidths || typeof savedWidths !== 'object' || Array.isArray(savedWidths))
    savedWidths = {};
  const currentKey = () => state.researchSection + ':' + state.researchTool;
  function centerMap() {
    if (
      !state.loaded ||
      !state.boundary ||
      ['shade', 'street'].includes(state.program) ||
      state.info === 'explode'
    )
      return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const ring = state.boundary,
          x = ring.map((p) => p[0]),
          y = ring.map((p) => p[1]),
          s = sizes(),
          mobile = innerWidth <= 820,
          section = document.body.classList.contains('terrain-section-mode'),
          bounds = [
            [Math.min(...x), Math.min(...y)],
            [Math.max(...x), Math.max(...y)],
          ],
          padding = {
            left: section || mobile ? 24 : s.left + 24,
            right: section || mobile ? 24 : s.right + 24,
            top: state.program === 'context' ? 110 : 86,
            bottom: mobile ? 160 : 40,
          },
          bearing = section ? 0 : state.is3d ? 45 : 0; // plan north-up; 3D north top-left, east top-right
        map.stop?.();
        map.resize();
        map.setPadding?.({ left: 0, right: 0, top: 0, bottom: 0 });
        map.jumpTo({ pitch: 0, bearing });
        // Keep the geographic site centre fixed; padding places it in the
        // visible canvas. Reusing the padded camera centre applies that offset twice.
        const camera = map.cameraForBounds?.(bounds, {
          padding,
          bearing: state.shape === 'circle' && !section ? 0 : bearing,
        });
        if (camera)
          map.jumpTo({
            ...camera,
            center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
            padding,
            pitch: state.is3d ? 35.264 : 0,
            bearing,
          });
        else
          map.fitBounds(bounds, { padding, pitch: state.is3d ? 35.264 : 0, bearing, duration: 0 });
      }),
    );
  }
  const shown = (e) =>
    !!e &&
    !e.hidden &&
    getComputedStyle(e).display !== 'none' &&
    getComputedStyle(e).visibility !== 'hidden';
  function panes() {
    if (!state.cityChosen) return { left: null, right: null };
    if (state.program === 'site' && state.info === 'diagram' && state.loaded && innerWidth > 1100)
      return { left: $('#info-panel'), right: $('#designer-inspector') };
    if (state.program === 'workflow')
      return {
        left: $('.workflow-controls'),
        right: innerWidth > 1200 ? $('.workflow-results') : null,
      };
    if (state.program === 'shade') return { left: $('.shade-settings'), right: null };
    if (state.program === 'street') return { left: null, right: null };
    if (state.program === 'context')
      return {
        left: $('#context-workspace.context-single-tool') ? null : $('.context-tools'),
        right: $('.context-result'),
      };
    if (state.researchSection === 'setup')
      return { left: $('.site-console'), right: $('.setup-layers') };
    return { left: null, right: shown($('#info-panel')) ? $('#info-panel') : null };
  }
  function sizes() {
    const p = panes(),
      key = currentKey(),
      value = savedWidths[key] || {},
      comparison = state.researchSection === 'comparison';
    const left = p.left
        ? boundedPaneWidth(value.left ?? (state.info === 'diagram' ? 260 : 280), {
            edge: 'left',
            viewport: innerWidth,
          })
        : 0,
      right = p.right
        ? boundedPaneWidth(
            value.right ??
              (comparison
                ? Math.min(760, innerWidth * 0.55)
                : state.info === 'analysis' && innerWidth > 1100
                  ? Math.min(innerWidth * 0.66, 1100)
                  : state.info === 'diagram'
                    ? 300
                    : 340),
            {
              viewport: innerWidth,
              other: left,
              comparison: comparison || (state.info === 'analysis' && innerWidth > 1100),
            },
          )
        : 0;
    return { left, right };
  }
  const handles = Object.fromEntries(
    ['left', 'right'].map((edge) => {
      const h = document.createElement('div');
      h.className = 'platform-resize-handle';
      h.dataset.edge = edge;
      h.tabIndex = 0;
      h.setAttribute('role', 'separator');
      h.setAttribute('aria-orientation', 'vertical');
      h.setAttribute(
        'aria-label',
        'Resize ' + (edge === 'left' ? 'controls' : 'results') + ' panel',
      );
      workspace.append(h);
      return [edge, h];
    }),
  );
  function setWidth(edge, value, persist = true) {
    const key = currentKey(),
      s = sizes(),
      width = boundedPaneWidth(value, {
        edge,
        viewport: innerWidth,
        other: s[edge === 'left' ? 'right' : 'left'],
        comparison: state.researchSection === 'comparison',
      });
    savedWidths[key] = { ...savedWidths[key], [edge]: width };
    if (persist)
      try {
        localStorage.setItem('urban-morphos-layout-v1', JSON.stringify(savedWidths));
      } catch {}
    layout();
  }
  function resizeMap() {
    const size = sizes(),
      key = [
        innerWidth,
        innerHeight,
        size.left,
        size.right,
        getComputedStyle(workspace).getPropertyValue('--header'),
        currentKey(),
      ].join(':');
    if (layoutQueued || lastResize === key) return;
    lastResize = key;
    layoutQueued = true;
    requestAnimationFrame(() => {
      layoutQueued = false;
      map.resize();
      if (
        innerWidth > 820 &&
        state.loaded &&
        !['shade', 'street'].includes(state.program) &&
        !document.body.classList.contains('terrain-section-mode')
      ) {
        const desired = { left: size.left + 24, right: size.right + 24, top: 86, bottom: 40 },
          old = map.getPadding?.();
        if (!old || Object.keys(desired).some((k) => Math.abs(old[k] - desired[k]) > 1))
          map.setPadding?.(desired);
      }
    });
  }
  function layout() {
    const p = panes(),
      s = sizes();
    mobile.hidden = innerWidth > 820 || !['shade', 'street'].includes(state.program);
    workspace.style.setProperty('--ui-left-width', s.left + 'px');
    workspace.style.setProperty('--ui-right-width', s.right + 'px');
    workspace.dataset.platformLeft = String(!!p.left);
    workspace.dataset.platformRight = String(!!p.right);
    for (const edge of ['left', 'right']) {
      const h = handles[edge],
        pane = p[edge];
      h.hidden = innerWidth <= 820 || !shown(pane);
      if (h.hidden) continue;
      const r = pane.getBoundingClientRect();
      h.style.left = (edge === 'left' ? r.right - 4 : r.left - 4) + 'px';
      h.style.top = getComputedStyle(workspace).getPropertyValue('--header');
      h.setAttribute('aria-controls', pane.id || (pane.id = 'platform-' + edge + '-pane'));
      h.setAttribute('aria-valuemin', edge === 'left' ? '220' : '280');
      h.setAttribute(
        'aria-valuemax',
        String(
          boundedPaneWidth(10000, {
            edge,
            viewport: innerWidth,
            other: s[edge === 'left' ? 'right' : 'left'],
            comparison: state.researchSection === 'comparison',
          }),
        ),
      );
      h.setAttribute('aria-valuenow', String(s[edge]));
    }
    resizeMap();
  }
  for (const [edge, h] of Object.entries(handles)) {
    h.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      drag = { edge, x: e.clientX, width: sizes()[edge] };
      h.setPointerCapture(e.pointerId);
      document.body.dataset.resizing = 'true';
    };
    h.onpointermove = (e) => {
      if (drag?.edge !== edge) return;
      e.preventDefault();
      setWidth(edge, drag.width + (e.clientX - drag.x) * (edge === 'left' ? 1 : -1), false);
    };
    h.onpointerup = h.onpointercancel = () => {
      if (!drag) return;
      drag = null;
      delete document.body.dataset.resizing;
      try {
        localStorage.setItem('urban-morphos-layout-v1', JSON.stringify(savedWidths));
      } catch {}
      layout();
    };
    h.onkeydown = (e) => {
      let width = sizes()[edge];
      if (e.key === 'Home') width = 0;
      else if (e.key === 'End') width = 10000;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        width +=
          (e.key === 'ArrowRight' ? 1 : -1) * (edge === 'left' ? 1 : -1) * (e.shiftKey ? 48 : 16);
      else return;
      e.preventDefault();
      setWidth(edge, width);
    };
    h.ondblclick = () => setWidth(edge, edge === 'left' ? 280 : 360);
  }
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const shade = document.querySelector('#shade-workspace:not([hidden])');
      if (shade) {
        const walker = document.createTreeWalker(shade, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const text = node.nodeValue
            .replace(/\bsampled segments?\b/gi, 'streets')
            .replace(/\bsampled\b/gi, 'calculated')
            .replace(/\broute sample\b/gi, 'route');
          if (text !== node.nodeValue) node.nodeValue = text;
        }
      }
      const section = researchSection(state.researchSection),
        route = researchRoute(section.id, state.researchTool),
        key = currentKey(),
        readiness = workspaceReadiness(state);
      context.querySelector('.platform-breadcrumb').innerHTML =
        '<strong>' +
        escape(section.name) +
        '</strong><span aria-hidden="true">/</span><span>' +
        escape(route.label) +
        '</span>';
      context.querySelector('.platform-site').textContent = readiness.site;
      const moduleBusy =
        (state.researchSection === 'comparison' &&
          !!document.querySelector('.comparison-panel[aria-busy=true]')) ||
        !!document.querySelector(
          '#street-section-workspace:not([hidden])[aria-busy=true],#shade-workspace:not([hidden])[aria-busy=true]',
        ) ||
        (!document.querySelector('#context-workspace')?.hidden &&
          document.querySelector('.context-badge')?.textContent.includes('Calculating'));
      context.querySelector('.platform-status').textContent =
        state.siteLoading || state.siteLoadError
          ? readiness.label
          : job?.active
            ? 'Calculating · ' +
              (Number.isFinite(job.done) && Number.isFinite(job.total)
                ? job.done + '/' + job.total
                : 'in progress')
            : moduleBusy
              ? 'Calculating'
              : readiness.label;
      context.querySelector('.platform-status').dataset.state =
        state.siteLoading || state.siteLoadError
          ? readiness.kind
          : job?.active || moduleBusy
            ? 'loading'
            : readiness.kind;
      const topTools = section.tools.filter((t) => !t[4]?.parentTool),
        index = topTools.findIndex((t) => t[0] === (route.options?.parentTool || route.tool)),
        next = topTools[index + 1],
        nextStage = researchSections[researchSections.indexOf(section) + 1],
        button = context.querySelector('.platform-next');
      button.textContent =
        readiness.action ||
        (next ? 'Next: ' + next[1] + ' →' : nextStage ? nextStage.name + ' →' : 'Return to site');
      button.onclick = () =>
        readiness.action
          ? navigate('setup')
          : navigate(next ? section.id : nextStage?.id || 'setup', next?.[0]);
      button.hidden = !state.cityChosen || (!state.loaded && section.id === 'setup');
      prerequisite.hidden =
        !state.cityChosen ||
        state.loaded ||
        state.program !== 'site' ||
        ['setup', 'comparison'].includes(section.id);
      if (!prerequisite.hidden) {
        prerequisite.querySelector('h2').textContent = state.siteLoading
          ? 'Loading your study area…'
          : state.siteLoadError
            ? 'Site data could not be loaded'
            : state.boundary
              ? 'Your boundary is ready'
              : 'Choose a study area';
        prerequisite.querySelector('p').textContent = state.siteLoading
          ? 'You can keep exploring while the data loads. Step 1 shows the progress.'
          : state.siteLoadError
            ? 'Your boundary is kept. Go back to step 1 to retry or choose another area.'
            : state.boundary
              ? 'Load the data in step 1 to use ' +
                route.label.toLowerCase() +
                '. Your boundary stays selected.'
              : 'Draw a study area in step 1 and load its data to use this view.';
        prerequisite.querySelector('button').textContent = readiness.action;
      }
      const cameraKey =
        key +
        ':' +
        state.boundaryId +
        ':' +
        (state.program === 'context' ? $('.context-map-header h2')?.textContent : '');
      if (lastRoute !== cameraKey) {
        lastRoute = cameraKey;
        centerMap();
        live.textContent = section.name + ' — ' + route.label;
        document.title = route.label + ' · Urban Morphos';
      }
      layout();
    });
  }
  // Keep the contract after lazily loaded module sheets; never inspect canvas internals.
  const headObserver = new MutationObserver(() => {
    if (
      sheets.some(
        (l, i) => document.head.children[document.head.children.length - sheets.length + i] !== l,
      )
    )
      for (const l of sheets) document.head.append(l);
  });
  headObserver.observe(document.head, { childList: true });
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (r) =>
          !r.target.closest?.(
            '.platform-context,.platform-prerequisite,.platform-resize-handle,.platform-announcement,.platform-mobile-views,.shade-map,.shade-results,.street-figure,.street-time-chips,svg,canvas,#workflow-workspace',
          ),
      )
    )
      refresh();
  });
  observer.observe(workspace, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'class', 'aria-busy'],
  });
  const update = () => refresh(),
    progress = (e) => {
      job = e.detail;
      refresh();
    };
  document.addEventListener('urban-research-update', update);
  document.addEventListener('urban-computation-progress', progress);
  window.addEventListener('resize', update);
  sheets.forEach((l) => (l.onload = refresh));
  const navKey = (e) => {
    const nav = e.target.closest('.research-section-nav,#research-tool-nav>div');
    if (
      !nav ||
      !e.target.matches('button') ||
      !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)
    )
      return;
    const buttons = [...nav.querySelectorAll('button')],
      at = buttons.indexOf(e.target),
      index =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : (at + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    e.preventDefault();
    const target = buttons[index],
      selector = target.dataset.researchSection
        ? '[data-research-section="' + target.dataset.researchSection + '"]'
        : '[data-research-tool="' + target.dataset.researchTool + '"]';
    target.click();
    requestAnimationFrame(() => $(selector)?.focus({ preventScroll: true }));
  };
  workspace.addEventListener('keydown', navKey);
  refresh();
  return {
    refresh,
    announce(message) {
      live.textContent = message;
    },
    restoreScroll(snapshot) {
      if (!snapshot) return;
      requestAnimationFrame(() => {
        for (const [selector, top] of Object.entries(snapshot)) {
          const e = $(selector);
          if (e) e.scrollTop = top;
        }
      });
    },
    scrollSnapshot() {
      return Object.fromEntries(
        [
          '#info-panel',
          '.stack-layer-list',
          '.context-tools',
          '.context-result',
          '.shade-settings',
          '.shade-content',
          '.street-content',
          '.site-console',
          '.setup-layers',
        ].map((s) => [s, $(s)?.scrollTop || 0]),
      );
    },
    destroy() {
      headObserver.disconnect();
      observer.disconnect();
      window.removeEventListener('resize', update);
      document.removeEventListener('urban-research-update', update);
      document.removeEventListener('urban-computation-progress', progress);
      workspace.removeEventListener('keydown', navKey);
      context.remove();
      prerequisite.remove();
      live.remove();
      mobile.remove();
      skip.remove();
      Object.values(handles).forEach((h) => h.remove());
      sheets.forEach((l) => l.dataset.platformPreloaded || l.remove());
    },
  };
}
