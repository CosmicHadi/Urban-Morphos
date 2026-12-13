import { shadowFootprint, shadeTimes, shadeDaylight, seasonalDays } from './shade-engine.js';
import { solarAt } from './map-model.js';
import { lineExposure } from './line-exposure.js';
import { routeExposure } from './route-exposure.js';
function object(id, ring, height, baseHeight, kind) {
  return {
    id,
    rings: [ring],
    height,
    baseHeight,
    shadeKind: kind,
    method: 'design scenario',
    bounds: [
      Math.min(...ring.map((p) => p[0])),
      Math.min(...ring.map((p) => p[1])),
      Math.max(...ring.map((p) => p[0])),
      Math.max(...ring.map((p) => p[1])),
    ],
  };
}
export function routeInterventions(group, options) {
  const { type, width = 3, height = 3, start = 0, length = 30 } = options;
  if (!['canopy', 'trees'].includes(type)) throw Error('Choose canopy or tree-crown scenario.');
  if (
    !(
      width >= 1 &&
      width <= 12 &&
      height >= 2 &&
      height <= 20 &&
      start >= 0 &&
      length >= 1 &&
      start < group.length &&
      start + length <= group.length + 0.01
    )
  )
    throw Error(
      'Keep the intervention inside the selected route; width 1–12 m and top height 2–20 m.',
    );
  let chain = 0,
    objects = [];
  for (const r of group.routes) {
    const lo = Math.max(0, start - chain),
      hi = Math.min(r.length, start + length - chain),
      dx = (r.b[0] - r.a[0]) / r.length,
      dy = (r.b[1] - r.a[1]) / r.length,
      at = (s) => [r.a[0] + dx * s, r.a[1] + dy * s];
    if (hi > lo) {
      if (type === 'canopy') {
        const a = at(lo),
          b = at(hi),
          nx = (-dy * width) / 2,
          ny = (dx * width) / 2,
          ring = [
            [a[0] + nx, a[1] + ny],
            [b[0] + nx, b[1] + ny],
            [b[0] - nx, b[1] - ny],
            [a[0] - nx, a[1] - ny],
            [a[0] + nx, a[1] + ny],
          ];
        objects.push(
          object('proposal-canopy-' + objects.length, ring, height, height - 0.2, 'overhead'),
        );
      } else {
        for (
          let s = lo + Math.min(width / 2, (hi - lo) / 2);
          s < hi;
          s += Math.max(width * 1.3, 4)
        ) {
          const c = at(s),
            ring = Array.from({ length: 25 }, (_, i) => {
              const a = (i / 24) * Math.PI * 2;
              return [c[0] + (width / 2) * Math.cos(a), c[1] + (width / 2) * Math.sin(a)];
            });
          objects.push(
            object(
              'proposal-tree-' + objects.length,
              ring,
              height,
              Math.max(0.5, height * 0.45),
              'tree',
            ),
          );
        }
      }
    }
    chain += r.length;
  }
  return objects;
}
export function compareRouteProposal(prepared, group, date, options, progress = () => {}) {
  const objects = routeInterventions(group, options),
    dates = [...new Set([date, ...seasonalDays(Number(date.slice(0, 4))).map((d) => d.date)])],
    seasons = [],
    selected = {};
  for (let d = 0; d < dates.length; d++) {
    const day = dates[d],
      daylight = shadeDaylight(day, prepared.study),
      window = prepared.settings.studyWindow || [daylight.start, daylight.end],
      start = Math.max(daylight.start, window[0]),
      end = Math.max(start, Math.min(daylight.end, window[1])),
      times = shadeTimes(start, end, prepared.settings.interval),
      variants = [];
    for (let version = 0; version < 2; version++) {
      const models = version ? [...prepared.buildings, ...objects] : prepared.buildings,
        frames = times.map((t) => {
          const solar = solarAt(day, t.hour, prepared.study),
            shadow = shadowFootprint(models, solar, prepared.ring);
          return { ...t, solar, shadow };
        }),
        routes = group.routes.map((r) => {
          const exposures = frames.map((f) => lineExposure(r, f.shadow, prepared.open));
          return {
            ...r,
            atTime: exposures.map((e) => e.fraction),
            sunIntervals: exposures.map((e) => e.sun),
          };
        }),
        g = { ...group, routes },
        result = { frames },
        exposure = routeExposure(g, result, { speed: options.speed || 1.2 });
      variants.push(exposure);
      if (day === date) selected[version] = { frames, group: g, model: exposure };
      progress(d * 2 + version + 1, dates.length * 2);
    }
    seasons.push({
      date: day,
      label:
        seasonalDays(Number(day.slice(0, 4))).find((s) => s.date === day)?.label || 'Selected day',
      baselineShade: variants[0].meanFraction,
      proposalShade: variants[1].meanFraction,
      delta:
        variants[0].meanFraction === null || variants[1].meanFraction === null
          ? null
          : (variants[1].meanFraction - variants[0].meanFraction) * 100,
      baselineGap: variants[0].longestGap,
      proposalGap: variants[1].longestGap,
    });
  }
  return {
    routeId: group.id,
    date,
    options,
    objects,
    seasons,
    selected,
    method:
      'Same eligible pedestrian lines, geometry snapshot, source height input settings and LAST window. Opaque raised canopy or opaque cylindrical crown envelopes; not thermal comfort, tree transmission, evapotranspiration or wind prediction. Scenario dimensions are not surveyed elements.',
    createdAt: new Date().toISOString(),
  };
}
