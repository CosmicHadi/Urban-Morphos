import { stackLift, stackWallPath } from './stack-motion.js';
import { basemapColours } from './basemap-palette.js';
import { diagramGeometry } from './diagram-geometry.js';
import { layerColour } from './map-output.js';
import { matchesLayer, layerHasFeatures } from './map-layers.js';
import { project } from './geometry.js';
import { visualHeight } from './heights.js';

const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(Number(v)) ? Number(v) : a));
const groupNames = {
  traffic: 'Transport',
  water: 'Water',
  green: 'Green',
  building: 'Building',
  businesses: 'Businesses',
  facilities: 'Facilities',
  infrastructure: 'Infrastructure',
  cadastre: 'Cadastre',
  contour: 'Contour',
};

/** Build analytical planes from real mapped layers. Unavailable data never produces a plane. */
export function deriveStackPlates(scene) {
  const groups = scene.groups || [],
    layers = scene.layers || groups.flatMap((g) => g.leaves || []),
    features = scene.data?.features || [],
    plates = [{ id: 'site', sourceIds: [], name: 'Site', enabled: true }];
  for (const group of groups) {
    if (['base', 'text', 'background', 'boundary'].includes(group.id)) continue;
    const present = layers.filter(
      (l) =>
        l.group === group.id && l.key !== 'caption' && layerHasFeatures(l, features),
    );
    if (['environment', 'building-info'].includes(group.id)) {
      for (const l of present)
        plates.push({
          id: l.id,
          sourceIds: [l.id],
          name: l.name,
          enabled: l.visible && group.visible !== false,
        });
    } else if (group.id === 'green') {
      for (const l of present)
        plates.push({
          id: l.id,
          sourceIds: [l.id],
          name: l.name,
          enabled: l.visible && group.visible !== false,
        });
    } else if (present.length) {
      const active = present.filter((l) => l.visible && group.visible !== false);
      plates.push({
        id: 'group-' + group.id,
        sourceIds: (group.id === 'traffic'
          ? present.filter((l) => l.key === 'hierarchy')
          : active.length
            ? active
            : present
        ).map((l) => l.id),
        name: group.id === 'traffic' ? 'Road hierarchy' : groupNames[group.id] || group.title,
        enabled: active.length > 0,
      });
    }
  }
  return plates;
}

/** Shared rotation/projection for every plane; x/y coordinates stay aligned across layers. */
export function stackProjection(rotation = 0, elevation = 35, zoom = 100) {
  const r = (rotation * Math.PI) / 180,
    s = (zoom / 100) * 0.78,
    y = Math.sin((elevation * Math.PI) / 180) * 0.58;
  return {
    a: s * (Math.cos(r) + 0.58 * Math.sin(r)),
    b: y * (-Math.cos(r) + Math.sin(r)),
    c: s * (-Math.sin(r) + 0.58 * Math.cos(r)),
    d: y * (Math.sin(r) + Math.cos(r)),
  };
}
export function stackPlanePoint(point, anchor, projection) {
  const x = point[0] - 300,
    y = point[1] - 330;
  return [310 + projection.a * x + projection.c * y, anchor + projection.b * x + projection.d * y];
}

// Bounds include a full rotation envelope so animation never crops or changes fit.
export function explodedLayout(
  plates,
  { rotation = 0, elevation = 35, spacing = 120, tags = true, roofClearance = 0 } = {},
) {
  const anchors = plates.map((_, i) => (plates.length - 1 - i) * spacing),
    p = stackProjection(rotation, elevation, 100),
    points = [
      [35, 80],
      [565, 80],
      [565, 580],
      [35, 580],
    ],
    corners = anchors.flatMap((y) => points.map((pt) => stackPlanePoint(pt, y, p)));
  const envelope = anchors.flatMap((y) =>
    Array.from({ length: 32 }, (_, i) => stackProjection((i * 360) / 32, elevation, 100)).flatMap(
      (q) => points.map((pt) => stackPlanePoint(pt, y, q)),
    ),
  );
  if (!envelope.length)
    return { anchors, p, corners, viewBox: [0, 0, 700, 450], centre: [350, 225], labelX: 600 };
  const labelX = Math.max(...envelope.map((v) => v[0])) + 28,
    minX = Math.min(...envelope.map((v) => v[0])) - 24,
    maxX = tags
      ? labelX + Math.max(100, ...plates.map((v) => Math.min(40, v.name.length) * 7.5))
      : labelX - 4,
    minY = Math.min(...envelope.map((v) => v[1])) - 28 - roofClearance,
    maxY = Math.max(...envelope.map((v) => v[1])) + 28;
  return {
    anchors,
    p,
    corners,
    labelX,
    viewBox: [minX, minY, maxX - minX, maxY - minY],
    centre: [(minX + maxX) / 2, (minY + maxY) / 2],
  };
}

export function setupMapStack({ state, scene, map, tell, safeExport }) {
  let target = null,
    visible = false,
    plates = [],
    key = null,
    rotation = 0,
    zoom = 1,
    pan = [0, 0],
    drag = null,
    frame = null,
    lastTime = 0,
    playing = false;
  const view = {
      spacing: 120,
      elevation: 35,
      speed: 6,
      overlay: true,
      borders: false,
      tags: true,
      guides: false,
      textOutline: true,
    },
    geometryCache = new Map(),
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = document.createElement('div');
  stage.id = 'map-stack-stage';
  stage.hidden = true;
  stage.tabIndex = 0;
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', 'Exploded analytical map layers');
  stage.style.cssText =
    'position:absolute;inset:0;z-index:8;background:var(--panel);overflow:hidden;touch-action:none';
  document.getElementById('map-stage').append(stage);
  const selected = () => plates.filter((p) => p.enabled);
  function seed() {
    const next = state.boundaryId + ':' + state.revision;
    if (key === next) return;
    stop();
    key = next;
    plates = deriveStackPlates(scene()).filter(
      (p) =>
        p.id !== 'site' &&
        !p.sourceIds.some((id) =>
          [
            'building-info-floors',
            'building-info-bcr',
            'building-info-far',
            'environment-trees',
          ].includes(id),
        ),
    );
    const preferred = new Set(['group-building', 'group-traffic', 'group-water', 'group-green']);
    plates.forEach((p) => (p.enabled = preferred.has(p.id)));
    if (!selected().length)
      plates.slice(0, Math.min(3, plates.length)).forEach((p) => (p.enabled = true));
    geometryCache.clear();
    rotation = 0;
    zoom = 1;
    pan = [0, 0];
  }
  function plan(plate) {
    const s = scene(),
      p = stackProjection(rotation, view.elevation, 100),
      cacheKey =
        JSON.stringify(p) +
        ':' +
        plate.sourceIds.join(',') +
        ':' +
        s.theme +
        ':' +
        JSON.stringify(
          s.layers
            .filter((l) => plate.sourceIds.includes(l.id))
            .map((l) => [l.color, l.stroke, l.width, l.ramp]),
        );
    if (!geometryCache.has(cacheKey)) {
      let layers =
        plate.id === 'basemap'
          ? s.layers
              .filter((l) =>
                [
                  'traffic-road',
                  'traffic-footpath',
                  'water-sea',
                  'water-lake',
                  'water-river',
                  'water-pond',
                  'green-park',
                  'green-grass',
                  'green-woods',
                ].includes(l.id),
              )
              .map((l) => ({
                ...l,
                color:
                  l.group === 'water'
                    ? basemapColours.water
                    : l.group === 'green'
                      ? basemapColours.park
                      : basemapColours.road,
                stroke: basemapColours.roadEdge,
                opacity: 100,
              }))
          : s.layers.filter((l) => plate.sourceIds.includes(l.id));
      if (plate.id === 'group-traffic') layers = layers.filter((l) => l.key === 'hierarchy');
      const geometry = diagramGeometry({
        data: s.data,
        boundary: s.boundary,
        study: s.study,
        layers,
        colour: (l, f, fs) =>
          l.group === 'building' ? basemapColours.building3d : layerColour(l, f, fs),
        animatedStack: true,
        context: false,
        projection: 'stack',
        stackCamera: p,
        elevation: view.elevation,
      });
      geometryCache.set(
        cacheKey,
        (plate.id === 'basemap'
          ? '<polygon points="' +
            geometry.boundaryPoints +
            '" fill="' +
            basemapColours.ground +
            '"/>'
          : '') + geometry.markup,
      );
      while (geometryCache.size > 16) geometryCache.delete(geometryCache.keys().next().value);
    }
    return geometryCache.get(cacheKey);
  }
  function layout() {
    const s = scene(),
      pts = s.boundary.map((p) => project(p, s.study.center)),
      xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]),
      span = Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
      height = Math.max(
        0,
        ...s.data.features
          .filter((f) => f.properties.kind === 'building')
          .map((f) => visualHeight(f.properties)),
      );
    const result = explodedLayout([...selected(), { id: 'basemap', name: '' }], {
      ...view,
      rotation,
      roofClearance: ((height * 480) / span) * Math.cos((view.elevation * Math.PI) / 180),
    });
    const max = result.anchors[0] || 0;
    result.anchors = result.anchors.map((y) => max - y);
    return result;
  }
  function camera() {
    const g = stage.querySelector('[data-stack-camera]'),
      c = stage._centre;
    if (g && c)
      g.setAttribute(
        'transform',
        'translate(' +
          (c[0] + pan[0]) +
          ' ' +
          (c[1] + pan[1]) +
          ') scale(' +
          zoom +
          ') translate(' +
          -c[0] +
          ' ' +
          -c[1] +
          ')',
      );
  }
  function drawing() {
    const s = scene(),
      ds = selected(),
      l = layout(),
      ink = s.theme === 'light' ? '#313a36' : '#dde5de',
      bg = s.theme === 'light' ? '#f8f7f4' : '#141619';
    const baseGeometry = plan({ id: 'basemap', sourceIds: [] });
    let annotations = '';
    let body =
      '<g data-stack-basemap data-stack-anchor="' +
      l.anchors.at(-1) +
      '" transform="translate(310 ' +
      l.anchors.at(-1) +
      ') matrix(' +
      [l.p.a, l.p.b, l.p.c, l.p.d, 0, 0].join(' ') +
      ') translate(-300 -330)">' +
      baseGeometry +
      '</g>';
    for (let i = 0; i < ds.length; i++) {
      const y = l.anchors[i],
        corner = [l.labelX - 40, y],
        prefix = 'exploded-' + i + '-',
        geometry = plan(ds[i])
          .replace(/\bid="([^"]+)"/g, (_, id) => 'id="' + prefix + id + '"')
          .replace(/url\(#([^)]+)\)/g, (_, id) => 'url(#' + prefix + id + ')');
      body +=
        '<g data-stack-plane="' +
        esc(ds[i].id) +
        '" data-stack-anchor="' +
        y +
        '" transform="translate(310 ' +
        y +
        ') matrix(' +
        [l.p.a, l.p.b, l.p.c, l.p.d, 0, 0].join(' ') +
        ') translate(-300 -330)"><rect x="35" y="80" width="530" height="500" fill="' +
        'none' +
        '"/>' +
        geometry +
        (view.borders
          ? '<rect x="35" y="80" width="530" height="500" fill="none" stroke="#ff5a5a" stroke-width="1"/>'
          : '') +
        '</g>';
      if (view.tags)
        annotations +=
          '<path data-stack-leader="' +
          i +
          '" d="M' +
          corner.join(' ') +
          'H' +
          (l.labelX - 8) +
          '" stroke="' +
          ink +
          '" stroke-dasharray="5 5" fill="none"/><text data-stack-tag="' +
          i +
          '" x="' +
          l.labelX +
          '" y="' +
          (corner[1] + 4) +
          '" fill="' +
          ink +
          '" font-size="13"' +
          (view.textOutline
            ? ' stroke="' + bg + '" stroke-width="3" paint-order="stroke" stroke-linejoin="round"'
            : '') +
          '>' +
          esc(ds[i].name.slice(0, 40)) +
          '</text>';
    }
    if (view.guides && ds.length > 1)
      for (const [i, point] of [
        [35, 80],
        [565, 80],
        [565, 580],
        [35, 580],
      ].entries()) {
        const a = stackPlanePoint(point, l.anchors[0], l.p),
          b = stackPlanePoint(point, l.anchors.at(-1), l.p);
        body +=
          '<path data-stack-guide="' +
          i +
          '" d="M' +
          a.join(' ') +
          'L' +
          b.join(' ') +
          '" fill="none" stroke="' +
          ink +
          '" stroke-opacity="1" stroke-dasharray="5 6"/>';
      }
    if (!ds.length)
      body +=
        '<text x="350" y="225" text-anchor="middle" fill="' +
        ink +
        '" font-size="16">Select mapped layers to build the exploded view.</text>';
    return {
      title: 'Exploded map layers',
      width: Math.ceil(l.viewBox[2]),
      height: Math.ceil(l.viewBox[3]),
      svg:
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        l.viewBox[2] +
        '" height="' +
        l.viewBox[3] +
        '" viewBox="' +
        l.viewBox.join(' ') +
        '" preserveAspectRatio="xMidYMid meet"><desc>' +
        esc(s.study.name) +
        ' · aligned mapped layers · ' +
        esc(s.data.metadata?.source || 'Loaded site geometry') +
        '</desc><g data-stack-camera font-family="Geist,Arial,sans-serif">' +
        body +
        '</g><g data-stack-annotations font-family="Geist,Arial,sans-serif">' +
        annotations +
        '</g></svg>',
      centre: l.centre,
    };
  }
  let positionFrame = null,
    motion = null;
  function rotateScene() {
    if (!motion) return draw();
    const start = performance.now(),
      p = stackProjection(rotation, view.elevation, 100);
    for (const [node, anchor] of motion.planes)
      node.setAttribute(
        'transform',
        'translate(310 ' +
          anchor +
          ') matrix(' +
          [p.a, p.b, p.c, p.d, 0, 0].join(' ') +
          ') translate(-300 -330)',
      );
    for (const [node, h] of motion.roofs)
      node.setAttribute('transform', 'translate(' + stackLift(p, h).join(' ') + ')');
    for (const [node, edges, bottom, top] of motion.walls)
      node.setAttribute('d', stackWallPath(edges, bottom, top, p));
    const guidePoints = [
      [35, 80],
      [565, 80],
      [565, 580],
      [35, 580],
    ];
    for (const node of stage.querySelectorAll('[data-stack-guide]')) {
      const point = guidePoints[Number(node.dataset.stackGuide)];
      const a = stackPlanePoint(point, motion.planes[0][1], p);
      const b = stackPlanePoint(point, motion.planes.at(-1)[1], p);
      node.setAttribute('d', 'M' + a.join(' ') + 'L' + b.join(' '));
    }
    stage.dataset.motionFrames = String(Number(stage.dataset.motionFrames || 0) + 1);
    stage.dataset.motionCostMs = (performance.now() - start).toFixed(2);
  }

  function position() {
    if (positionFrame !== null) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = null;
      rotateScene();
    });
  }
  function draw() {
    if (!visible || !state.loaded || !state.boundary) return;
    const d = drawing();
    stage.hidden = false;
    stage.innerHTML = d.svg;
    stage._centre = d.centre;
    motion = {
      planes: [...stage.querySelectorAll('[data-stack-anchor]')].map((n) => [
        n,
        Number(n.dataset.stackAnchor),
      ]),
      roofs: [...stage.querySelectorAll('[data-stack-roof]')].map((n) => [
        n,
        Number(n.dataset.stackRoof),
      ]),
      walls: [...stage.querySelectorAll('[data-stack-edges]')].map((n) => [
        n,
        n.dataset.stackEdges.split(',').map(Number),
        Number(n.dataset.stackBottom),
        Number(n.dataset.stackTop),
      ]),
    };
    camera();
  }
  function playbackButton() {
    const b = target?.querySelector('[data-stack-play]');
    if (b) {
      b.textContent = playing ? 'Pause rotation' : 'Play rotation';
      b.setAttribute('aria-pressed', String(playing));
    }
  }
  function stop() {
    if (positionFrame !== null) cancelAnimationFrame(positionFrame);
    positionFrame = null;
    playing = false;
    lastTime = 0;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    playbackButton();
  }
  function tick(time) {
    if (!playing || !visible || document.hidden || reduced.matches) {
      stop();
      return;
    }
    if (lastTime)
      rotation = (rotation + view.speed * Math.min(0.1, (time - lastTime) / 1000)) % 360;
    lastTime = time;
    rotateScene();
    frame = requestAnimationFrame(tick);
  }
  function toggle() {
    if (playing) {
      stop();
      return;
    }
    if (reduced.matches) {
      tell(
        'Rotation is disabled by your reduced-motion preference. Use the rotation step buttons.',
      );
      return;
    }
    playing = true;
    lastTime = 0;
    playbackButton();
    frame = requestAnimationFrame(tick);
  }
  function resetView() {
    stop();
    rotation = 0;
    zoom = 1;
    pan = [0, 0];
    view.elevation = 35;
    draw();
  }
  function reorder(id, delta, focus = 'handle') {
    const enabled = plates,
      at = enabled.findIndex((p) => p.id === id),
      other = enabled[at + delta];
    if (!other) return;
    const a = plates.findIndex((p) => p.id === id),
      b = plates.indexOf(other);
    [plates[a], plates[b]] = [plates[b], plates[a]];
    render(target);
    target.querySelector('[data-stack-' + focus + '="' + CSS.escape(id) + '"]')?.focus();
    tell(
      enabled[at].name + ' moved to position ' + (at + delta + 1) + ' of ' + enabled.length + '.',
    );
  }
  function bindLayerHandles() {
    const list = target.querySelector('[data-stack-layer-list]'),
      rows = target.querySelector('.stack-plates');
    target.querySelectorAll('[data-stack-handle]').forEach((handle) => {
      let gesture = null;
      const finish = (commit) => {
        if (!gesture) return;
        const { frame, moved, pointerId } = gesture;
        gesture = null;
        cancelAnimationFrame(frame);
        list.onpointermove =
          list.onpointerup =
          list.onpointercancel =
          list.onlostpointercapture =
            null;
        if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId);
        if (commit && moved) {
          const ordered = [...rows.children].map((row) =>
            plates.find((p) => p.id === row.dataset.stackRow),
          );
          let i = 0;
          plates = ordered;
        }
        render(target);
        target
          .querySelector('[data-stack-handle="' + CSS.escape(handle.dataset.stackHandle) + '"]')
          ?.focus();
        if (commit && moved) {
          const active = plates,
            at = active.findIndex((p) => p.id === handle.dataset.stackHandle);
          tell(active[at].name + ' moved to position ' + (at + 1) + ' of ' + active.length + '.');
        }
      };
      const move = () => {
        if (!gesture || !handle.isConnected) {
          if (gesture) finish(false);
          return;
        }
        if (gesture.moved) {
          const bounds = list.getBoundingClientRect(),
            edge = 30,
            y = gesture.y;
          if (y < bounds.top + edge) list.scrollTop -= Math.min(10, (bounds.top + edge - y) / 3);
          else if (y > bounds.bottom - edge)
            list.scrollTop += Math.min(10, (y - bounds.bottom + edge) / 3);
          const row = handle.closest('[data-stack-row]'),
            others = [...rows.children].filter((e) => e !== row);
          const before = others.find((e) => {
            const r = e.getBoundingClientRect();
            return y < r.top + r.height / 2;
          });
          if (row.nextElementSibling !== (before || null)) rows.insertBefore(row, before || null);
        }
        gesture.frame = requestAnimationFrame(move);
      };
      handle.onpointerdown = (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        handle.focus();
        list.setPointerCapture(e.pointerId);
        gesture = {
          start: e.clientY,
          y: e.clientY,
          pointerId: e.pointerId,
          moved: false,
          frame: requestAnimationFrame(move),
        };
        list.onpointermove = (e) => {
          if (!gesture) return;
          gesture.y = e.clientY;
          if (Math.abs(e.clientY - gesture.start) > 4) {
            gesture.moved = true;
            handle.closest('[data-stack-row]').classList.add('is-dragging');
          }
        };
        list.onpointerup = () => finish(true);
        list.onpointercancel = () => finish(false);
        list.onlostpointercapture = () => finish(false);
      };
      handle.onkeydown = (e) => {
        if (e.key === 'Escape' && gesture) {
          e.preventDefault();
          finish(false);
        } else if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          reorder(handle.dataset.stackHandle, e.key === 'ArrowUp' ? -1 : 1);
        }
      };
    });
  }
  function render(container) {
    const listScroll = container.querySelector('[data-stack-layer-list]')?.scrollTop || 0,
      moreOpen = container.querySelector('[data-stack-layer-list] details')?.open || false;
    target = container;
    seed();
    const active = selected(),
      inactive = plates.filter((p) => !p.enabled),
      row = (p, i) =>
        '<div class="stack-plate-row" data-stack-row="' +
        esc(p.id) +
        '"><button class="stack-drag-handle" data-stack-handle="' +
        esc(p.id) +
        '" aria-label="Reorder ' +
        esc(p.name) +
        '" title="Drag to reorder; use arrow keys when focused"><svg width="12" height="18" viewBox="0 0 12 18" aria-hidden="true" focusable="false"><g fill="currentColor"><circle cx="3" cy="4" r="1.4"/><circle cx="9" cy="4" r="1.4"/><circle cx="3" cy="9" r="1.4"/><circle cx="9" cy="9" r="1.4"/><circle cx="3" cy="14" r="1.4"/><circle cx="9" cy="14" r="1.4"/></g></svg></button><input type="checkbox" data-stack-review="' +
        esc(p.id) +
        '" aria-label="Include ' +
        esc(p.name) +
        '" ' +
        (p.enabled ? 'checked' : '') +
        '><input type="text" data-stack-label="' +
        esc(p.id) +
        '" aria-label="Layer ' +
        (i + 1) +
        ' label" maxlength="40" value="' +
        esc(p.name) +
        '"></div>';
    target.innerHTML =
      '<section class="stack-panel" aria-label="Exploded map settings"><header class="stack-panel-header"><h2>Exploded maps</h2><p>Select and order mapped layers.</p></header><div class="stack-layer-list" data-stack-layer-list role="region" aria-label="Map layers" tabindex="0"><label class="stack-all"><input type="checkbox" data-stack-all ' +
      (plates.length && active.length === plates.length ? 'checked' : '') +
      '> Select all mapped layers</label><div class="stack-plates">' +
      plates.map(row).join('') +
      '</div>' +
      '</div><section class="stack-controls" aria-label="View controls"><h3>View controls</h3><div class="stack-control-grid">' +
      [
        ['spacing', 'Layer spacing', 0, 240, 'px'],
        ['elevation', 'Elevation angle', 10, 80, '°'],
        ['zoom', 'Zoom', 45, 300, '%'],
        ['speed', 'Rotation speed', 1, 30, '°/s'],
      ]
        .map(
          ([k, label, min, max, unit]) =>
            '<label class="stack-setting">' +
            { spacing: 'Spacing', elevation: 'Tilt', zoom: 'Zoom', speed: 'Speed' }[k] +
            '<span><input type="number" data-stack-setting="' +
            k +
            '" aria-label="' +
            label +
            '" min="' +
            min +
            '" max="' +
            max +
            '" value="' +
            (k === 'zoom' ? Math.round(zoom * 100) : view[k]) +
            '"> ' +
            unit +
            '</span></label>',
        )
        .join('') +
      '</div><div class="reference-actions stack-playback"><button data-stack-play aria-pressed="' +
      playing +
      '">' +
      (playing ? 'Pause rotation' : 'Play rotation') +
      '</button><button data-stack-turn="-15" aria-label="Rotate maps 15 degrees counterclockwise">↶</button><button data-stack-turn="15" aria-label="Rotate maps 15 degrees clockwise">↷</button></div><div class="stack-toggle-grid">' +
      [
        ['tags', 'Layer labels'],
        ['textOutline', 'Text outline'],
      ]
        .map(
          ([k, label]) =>
            '<label class="stack-setting"><input type="checkbox" data-stack-flag="' +
            k +
            '" aria-label="' +
            label +
            '" ' +
            (view[k] ? 'checked' : '') +
            '><span>' +
            {
              overlay: 'Overlay',
              borders: 'Borders',
              tags: 'Labels',
              textOutline: 'Text outline',
              guides: 'Guides',
            }[k] +
            '</span></label>',
        )
        .join('') +
      '</div><div class="reference-actions stack-footer-actions"><button data-stack-reset>Reset view</button><button data-stack-export ' +
      (!active.length ? 'disabled' : '') +
      '>Preview &amp; export</button></div><p class="stack-help">Drag to pan; Shift-drag to rotate; scroll to zoom. Keyboard: ←/→ rotate, +/− zoom, 0 resets. Drag a dotted layer handle to reorder, or focus it and use ↑/↓. Layer labels also support Alt + ↑/↓. Rotation plays only when requested.</p></section></section>';
    target.querySelector('[data-stack-layer-list]').scrollTop = listScroll;
    target.querySelector('[data-stack-all]').onchange = (e) => {
      plates.forEach((p) => (p.enabled = e.target.checked));
      render(target);
    };
    target.querySelectorAll('[data-stack-check]').forEach(
      (c) =>
        (c.onchange = () => {
          plates.find((p) => p.id === c.dataset.stackCheck).enabled = c.checked;
          render(target);
        }),
    );
    target.querySelectorAll('[data-stack-label]').forEach((c) => {
      c.oninput = () => {
        plates.find((p) => p.id === c.dataset.stackLabel).name =
          c.value.trim().slice(0, 40) || 'Untitled';
        draw();
      };
      c.onkeydown = (e) => {
        if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          reorder(c.dataset.stackLabel, e.key === 'ArrowUp' ? -1 : 1, 'label');
        }
      };
    });
    bindLayerHandles();
    target.querySelectorAll('[data-stack-setting]').forEach(
      (c) =>
        (c.oninput = () => {
          if (!Number.isFinite(c.valueAsNumber)) return;
          const k = c.dataset.stackSetting,
            n = clamp(c.value, c.min, c.max);
          if (k === 'zoom') zoom = n / 100;
          else view[k] = n;
          draw();
        }),
    );
    target.querySelectorAll('[data-stack-flag]').forEach(
      (c) =>
        (c.onchange = () => {
          view[c.dataset.stackFlag] = c.checked;
          draw();
        }),
    );
    target.querySelector('[data-stack-play]').onclick = toggle;
    target.querySelectorAll('[data-stack-turn]').forEach(
      (b) =>
        (b.onclick = () => {
          rotation = (rotation + Number(b.dataset.stackTurn) + 360) % 360;
          position();
        }),
    );
    target.querySelector('[data-stack-reset]').onclick = () => {
      resetView();
      render(target);
    };
    target.querySelector('[data-stack-export]').onclick = () => {
      stop();
      safeExport(drawing());
    };
    draw();
  }
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = clamp(zoom * Math.exp(-e.deltaY * 0.0015), 0.45, 3);
      camera();
      const c = target?.querySelector('[data-stack-setting="zoom"]');
      if (c) c.value = Math.round(zoom * 100);
    },
    { passive: false },
  );
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = {
      x: e.clientX,
      y: e.clientY,
      startY: e.clientY,
      plane: e.shiftKey ? null : e.target.closest('[data-stack-plane]')?.dataset.stackPlane,
      rotate: e.shiftKey,
    };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.rotate) {
      rotation += dx * 0.4;
      position();
    } else if (drag.plane) {
      const plane = stage.querySelector('[data-stack-plane="' + CSS.escape(drag.plane) + '"]');
      if (plane) {
        drag.transform ||= plane.getAttribute('transform');
        const svg = stage.querySelector('svg'),
          ratio = svg.viewBox.baseVal.height / svg.getBoundingClientRect().height;
        plane.setAttribute(
          'transform',
          'translate(0 ' + (e.clientY - drag.startY) * ratio + ') ' + drag.transform,
        );
      }
    } else {
      pan = [clamp(pan[0] + dx, -300, 300), clamp(pan[1] + dy, -250, 250)];
      camera();
    }
  });
  stage.addEventListener('pointerup', (e) => {
    if (drag?.plane) {
      const steps = Math.round((e.clientY - drag.startY) / Math.max(40, view.spacing * 0.5));
      for (let i = 0; i < Math.min(plates.length, Math.abs(steps)); i++)
        reorder(drag.plane, Math.sign(steps));
      draw();
    }
    drag = null;
  });
  stage.addEventListener('pointercancel', () => (drag = null));
  stage.addEventListener('dblclick', () => {
    resetView();
    if (target) render(target);
  });
  stage.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      rotation += e.key === 'ArrowRight' ? 5 : -5;
      position();
    } else if (['+', '=', '-', '0'].includes(e.key)) {
      e.preventDefault();
      if (e.key === '0') resetView();
      else {
        zoom = clamp(zoom * (e.key === '-' ? 0.9 : 1.1), 0.45, 3);
        camera();
      }
    }
  });
  const visibilityChange = () => {
      if (document.hidden) stop();
    },
    reduceChange = () => {
      if (reduced.matches) stop();
    };
  document.addEventListener('visibilitychange', visibilityChange);
  reduced.addEventListener('change', reduceChange);
  return {
    render,
    setVisible(on) {
      visible = !!on && !!state.loaded;
      stage.hidden = !visible;
      if (!visible) stop();
      else if (target) draw();
    },
    reset() {
      stop();
      key = null;
      plates = [];
      geometryCache.clear();
      stage.hidden = true;
    },
    destroy() {
      stop();
      document.removeEventListener('visibilitychange', visibilityChange);
      reduced.removeEventListener('change', reduceChange);
      stage.remove();
    },
  };
}
