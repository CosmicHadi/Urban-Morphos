import { automaticSection, createSectionProfile, sectionSVG } from './section-profile.js';
import { visualHeight } from './heights.js';
import { contains } from './boundary.js';
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function setupSectionWorkspace({
  state,
  map,
  scene,
  tell,
  safeExport,
  onDrawing,
  renderMap,
  fit,
}) {
  let key = null,
    points = [],
    profile = null,
    drawing = null,
    target = null,
    visible = false,
    loading = false,
    error = '',
    picking = false,
    request = null,
    generation = 0,
    markers = [],
    timer = null,
    terrain = null,
    sectionZoom = 1,
    sectionPan = 0,
    sectionPanY = 55;
  const dock = document.createElement('section');
  dock.className = 'terrain-section-dock';
  dock.hidden = true;
  dock.setAttribute('aria-label', 'Live site section');
  document.getElementById('map-stage').append(dock);
  const baseFrame = () => drawing?.contentBounds || { x: 40, y: 55, width: 930, height: 290 };
  let dockLayout = null, visibleFrame = null;
  function layoutSection() {
    if (!drawing || !visible) return;
    const box = visibleFrame || baseFrame(),
      workspace = document.getElementById('workspace'),
      width = dock.clientWidth || map.getContainer().clientWidth,
      height = Math.max(
        90,
        Math.min(window.innerHeight * 0.32, (width * box.height) / box.width + 24),
      ),
      layout = width + ':' + Math.round(height);
    if (layout === dockLayout) return;
    dockLayout = layout;
    workspace.style.setProperty('--section-dock-height', Math.round(height) + 'px');
    dock.style.height = Math.round(height - 8) + 'px';
    map.getContainer().style.bottom = Math.round(height) + 'px';
    requestAnimationFrame(() => {
      if (visible) {
        map.resize();
        fit?.();
      }
    });
  }
  // Deferred one frame: layoutSection resizes the dock itself, which otherwise raised
  // "ResizeObserver loop completed with undelivered notifications".
  let sectionFrame = 0;
  const sectionResize = new ResizeObserver(() => {
    cancelAnimationFrame(sectionFrame);
    sectionFrame = requestAnimationFrame(layoutSection);
  });
  sectionResize.observe(dock);
  function fitSection() {
    const svg = dock.querySelector('svg');
    if (svg) {
      const w = baseFrame().width / sectionZoom;
      if (sectionZoom === 1) sectionPan = baseFrame().x;
      sectionPan = Math.max(0, Math.min(1000 - w, sectionPan || 40));
      // Crop to rendered roofs in the visible horizontal window, including background outlines.
      // Vertical panning must never recreate an empty sky band above the section.
      let roof = 245;
      for (const building of svg.querySelectorAll('[data-section-building], [data-section-background-building]')) {
        const b = building.getBBox();
        if (b.x + b.width >= sectionPan && b.x <= sectionPan + w) roof = Math.min(roof, b.y);
      }
      sectionPanY = Math.max(0, roof - 8);
      visibleFrame = {x: sectionPan, y: sectionPanY, width: w, height: 345 - sectionPanY};
      svg.setAttribute('viewBox', [sectionPan, sectionPanY, w, visibleFrame.height].join(' '));
      svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
      layoutSection();
    }
  }
  function zoomSection(factor) {
    const oldW = baseFrame().width / sectionZoom,
      centreX = sectionPan + oldW / 2,
      scale = 1 / (drawing?.cartography?.metersPerUnit || 1),
      t = profile
        ? Math.max(0, Math.min(1, 0.5 + (centreX - 500) / (profile.length * scale)))
        : 0.5,
      sample = profile?.samples[Math.round(t * ((profile?.samples.length || 1) - 1))],
      groundY = Number.isFinite(sample?.elevation)
        ? 245 - (sample.elevation - (profile.minimum || 0)) * scale
        : 245;
    sectionZoom = Math.max(1, Math.min(32, sectionZoom * factor));
    sectionPan = centreX - baseFrame().width / sectionZoom / 2;
    sectionPanY = groundY - (baseFrame().height / sectionZoom) * 0.75;
    fitSection();
  }
  dock.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomSection(Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );
  let dragPoint = null;
  dock.addEventListener('pointerdown', (e) => {
    dragPoint = [e.clientX, e.clientY];
    dock.setPointerCapture(e.pointerId);
  });
  dock.addEventListener('pointermove', (e) => {
    if (!dragPoint) return;
    sectionPan -=
      ((e.clientX - dragPoint[0]) * baseFrame().width) / (dock.clientWidth * sectionZoom);
    sectionPanY -=
      ((e.clientY - dragPoint[1]) * baseFrame().height) / (dock.clientHeight * sectionZoom);
    dragPoint = [e.clientX, e.clientY];
    fitSection();
  });
  dock.addEventListener('pointerup', () => (dragPoint = null));
  dock.addEventListener('dblclick', () => {
    sectionZoom = 1;
    sectionPan = 40;
    sectionPanY = 55;
    fitSection();
  });
  function hide() {
    dock.hidden = true;
    markers.forEach((m) => m.remove());
    markers = [];
    if (map.getLayer('urban-section-trace'))
      map.setLayoutProperty('urban-section-trace', 'visibility', 'none');
  }
  function reset() {
    request?.abort();
    generation++;
    key = state.boundaryId;
    points = [];
    profile = drawing = terrain = null;
    loading = false;
    error = '';
    picking = false;
    hide();
  }
  function trace() {
    if (!visible || points.length !== 2) return;
    const data = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } },
      ],
    };
    if (!map.getSource('urban-section-trace')) {
      map.addSource('urban-section-trace', { type: 'geojson', data });
      map.addLayer({
        id: 'urban-section-trace',
        type: 'line',
        source: 'urban-section-trace',
        paint: { 'line-color': '#ff5a5a', 'line-width': 3.2 },
      });
    } else map.getSource('urban-section-trace').setData(data);
    map.setLayoutProperty('urban-section-trace', 'visibility', 'visible');
    if (globalThis.maplibregl?.Marker) {
      for (let i = 0; i < 2; i++) {
        if (!markers[i]) {
          const el = document.createElement('button');
          el.className = 'section-endpoint';
          el.textContent = i ? 'B' : 'A';
          el.setAttribute('aria-label', 'Drag section endpoint ' + el.textContent);
          const marker = new maplibregl.Marker({ element: el, draggable: true })
            .setLngLat(points[i])
            .addTo(map);
          marker.on('drag', () => {
            const p = marker.getLngLat(),
              next = [p.lng, p.lat];
            if (contains(next, state.boundary)) {
              points[i] = next;
              trace();
              clearTimeout(timer);
              timer = setTimeout(() => render(target), 100);
            }
          });
          marker.on('dragend', () => {
            clearTimeout(timer);
            render(target);
          });
          markers[i] = marker;
        }
        markers[i].setLngLat(points[i]);
      }
    }
  }
  function render(container) {
    if (container) target = container;
    if (!target) return;
    if (key !== state.boundaryId) {
      reset();
      const ids = [
        'building-building',
        'traffic-road',
        'traffic-footpath',
        'water-sea',
        'water-river',
        'water-lake',
        'water-pond',
        'green-park',
        'green-grass',
        'green-woods',
      ];
      for (const g of state.groups) {
        g.visible = true;
        for (const l of g.leaves)
          if (!['base', 'background', 'boundary', 'text'].includes(l.group))
            l.visible = ids.includes(l.id);
      }
      state.is3d = true;
      renderMap?.();
    }
    if (!state.loaded) return;
    if (points.length < 2 && !picking) {
      points = automaticSection(state.boundary, state.study.center);
    }
    if (points.length === 2) {
      profile = createSectionProfile({
        features: state.data.features.map((f) =>
          f.properties?.kind === 'building'
            ? {
                ...f,
                properties: {
                  ...f.properties,
                  displayHeight: visualHeight(f.properties),
                  heightProxy: false,
                },
              }
            : f,
        ),
        origin: state.study.center,
        start: points[0],
        end: points[1],
        terrain: null,
        flatGround: true,
        boundary: state.boundary,
        sampleCount: 161,
      });
      drawing = sectionSVG(profile, { units: state.units, exaggeration: 'auto', compact: true });
      onDrawing?.(drawing);
    }
    dock.hidden = !visible;
    dock.innerHTML = drawing
      ? drawing.svg +
        '<div class="terrain-section-key">Equal X/Y scale · flat reference baseline · building cuts include display estimates · figures illustrative · scroll or +/− to zoom</div>'
      : '<p>Select two section endpoints.</p>';
    fitSection();
    trace();
    target.innerHTML =
      '<h2>Site section</h2><p class="method-note">Drag A or B on the map to move the cut.</p><div class="reference-actions"><button data-section="draw">' +
      (picking ? 'Cancel drawing' : 'Draw section') +
      '</button><button data-section="reverse">Flip A–B</button><button data-section="zoom-in" aria-label="Zoom section in">+</button><button data-section="zoom-out" aria-label="Zoom section out">−</button><button data-section="export" ' +
      (!drawing ? 'disabled' : '') +
      '>Export</button></div>' +
      (loading ? '<p role="status">Loading ground elevations…</p>' : '') +
      (error
        ? '<p role="status">' + esc(error) + ' <button data-section="retry">Retry</button></p>'
        : '') +
      (profile
        ? '<div class="reference-metrics">' +
          [
            ['Cut length', profile.length, 'm'],
            ['Building intersections', profile.buildings.length, ''],
          ]
            .map(
              ([name, value, unit]) =>
                '<div class="reference-metric"><strong>' +
                (Number.isFinite(value)
                  ? value.toLocaleString('en', { maximumFractionDigits: 1 })
                  : '—') +
                '</strong><small>' +
                unit +
                '</small><span>' +
                name +
                '</span></div>',
            )
            .join('') +
          '</div>'
        : '') +
      '<details><summary>Section method</summary><p class="method-note">Missing-height buildings use the same display-only estimated massing as the map; these are not measured heights. Flat reference baseline; this drawing does not represent terrain levels or site slope. Horizontal and vertical dimensions share the same scale. Zoom for detail. People/cars are proportional scale illustrations; missing tree sizes use schematic symbols, not measurements.</p></details>';
    target.querySelector('[data-section="zoom-in"]').onclick = () => zoomSection(1.5);
    target.querySelector('[data-section="zoom-out"]').onclick = () => zoomSection(1 / 1.5);
    target.querySelector('[data-section="draw"]').onclick = () => {
      picking = !picking;
      if (picking) {
        points = [];
        markers.forEach((m) => m.remove());
        markers = [];
        tell('Choose A and B inside the selected boundary.');
      }
      map.getCanvas().style.cursor = picking ? 'crosshair' : '';
      render(target);
    };
    target.querySelector('[data-section="reverse"]').onclick = () => {
      points.reverse();
      render(target);
    };
    target.querySelector('[data-section="export"]').onclick = () => drawing && safeExport(drawing);
  }
  function click(e) {
    if (!visible || !picking) return;
    const p = [e.lngLat.lng, e.lngLat.lat];
    if (!contains(p, state.boundary)) return;
    points.push(p);
    if (points.length === 2) {
      picking = false;
      map.getCanvas().style.cursor = '';
    }
    render(target);
  }
  function keyboard(e) {
    if (e.key === 'Escape' && picking) {
      picking = false;
      points = [];
      map.getCanvas().style.cursor = '';
      render(target);
    }
  }
  map.on('click', click);
  document.addEventListener('keydown', keyboard);
  return {
    render,
    reset,
    getDrawing: () => drawing,
    getProfile: () => (profile ? { profile, points: structuredClone(points), drawing } : null),
    setVisible(on) {
      const changed = visible !== on;
      visible = on;
      document.body.classList.toggle('terrain-section-mode', on);
      if (!on) { map.getContainer().style.bottom = ''; dockLayout = null; }
      if (!on) {
        hide();
        picking = false;
        map.getCanvas().style.cursor = '';
        return;
      }
      if (changed && state.boundary) {
        const ids = [
          'building-building',
          'traffic-road',
          'traffic-footpath',
          'water-sea',
          'water-river',
          'water-lake',
          'water-pond',
          'green-park',
          'green-grass',
          'green-woods',
        ];
        for (const g of state.groups) {
          g.visible = true;
          for (const l of g.leaves)
            if (!['base', 'background', 'boundary', 'text'].includes(l.group))
              l.visible = ids.includes(l.id);
        }
        state.statisticsMap = null;
        state.is3d = true;
        renderMap?.();
        map.resize();
        map.setPadding({ left: 0, right: 0, top: 0, bottom: 0 });
        const xs = state.boundary.map((p) => p[0]),
          ys = state.boundary.map((p) => p[1]);
        map.fitBounds(
          [
            [Math.min(...xs), Math.min(...ys)],
            [Math.max(...xs), Math.max(...ys)],
          ],
          {
            padding: { left: 35, right: 35, top: 30, bottom: 30 },
            pitch: 35.264,
            bearing: 0,
            duration: 500,
          },
        );
      }
      dock.hidden = false;
      trace();
    },
    destroy() {
      request?.abort();
      clearTimeout(timer);
      hide();
      sectionResize.disconnect();
      dock.remove();
      map.off('click', click);
      document.removeEventListener('keydown', keyboard);
    },
  };
}
