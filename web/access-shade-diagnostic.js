import { movementGraph, graphReach, nearestNetwork } from './context-network.js';
import { activityFeatures, pointOf, activityCategory } from './context-core.js';
import { unproject } from './geometry.js';
import { quantile } from './research-statistics.js';
export function accessShadeDiagnostic(context, routes, { minutes = 15 } = {}, progress = () => {}) {
  const c = { ...context, features: context.sourceFeatures || context.features },
    g = movementGraph(c),
    targets = activityFeatures(c)
      .map((f) => ({
        category: activityCategory(f.properties),
        snap: nearestNetwork(g, pointOf(f)),
      }))
      .filter((t) => t.snap.edge && t.snap.distance <= 150),
    out = routes.map((r, i) => {
      const midpoint = unproject(
          [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2],
          context.study.center,
        ),
        reach = graphReach(g, midpoint, minutes),
        categories = new Set();
      for (const t of targets) {
        const e = t.snap.edge,
          reverse = g.nodes.get(e.b).edges.some((link) => link.to === e.a && link.e.id === e.id),
          da = reach.dist.get(e.a),
          db = reverse ? reach.dist.get(e.b) : Infinity;
        let distance = Math.min(
          (da ?? Infinity) + t.snap.t * e.length,
          (db ?? Infinity) + (1 - t.snap.t) * e.length,
        );
        if (e.id === reach.snap.edge?.id && (t.snap.t >= reach.snap.t || reverse))
          distance = Math.min(distance, Math.abs(t.snap.t - reach.snap.t) * e.length);
        if (reach.snap.edge && reach.snap.distance + distance + t.snap.distance <= reach.budget)
          categories.add(t.category);
      }
      progress(i + 1, routes.length);
      return { ...r, accessScore: reach.snap.edge ? categories.size : null };
    }),
    access = out.map((r) => r.accessScore).filter(Number.isFinite),
    shade = out.map((r) => r.fraction).filter(Number.isFinite),
    high = quantile(access, 0.75),
    low = quantile(shade, 0.25),
    discriminating = new Set(access).size > 1 && new Set(shade).size > 1;
  return {
    routes: out.map((r) => {
      const highAccess =
          Number.isFinite(r.accessScore) && r.accessScore > 0 && r.accessScore >= high,
        lowShade = Number.isFinite(r.fraction) && r.fraction <= low;
      if (!Number.isFinite(r.accessScore) || !Number.isFinite(r.fraction))
        return {
          ...r,
          diagnosticClass: 'Unsupported access or shade input',
          diagnosticColor: '#8b9297',
          flagged: false,
        };
      return {
        ...r,
        diagnosticClass: highAccess
          ? lowShade
            ? 'High access / low shade'
            : 'High access / higher shade'
          : lowShade
            ? 'Lower access / low shade'
            : 'Lower access / higher shade',
        diagnosticColor: highAccess
          ? lowShade
            ? '#ff5a5a'
            : '#009e73'
          : lowShade
            ? '#cc79a7'
            : '#0072b2',
        flagged: discriminating && highAccess && lowShade,
      };
    }),
    thresholds: { accessUpperQuartile: high, shadeLowerQuartile: low, discriminating },
    method:
      'Reachable mapped service categories within15min on the supplied buffered walking graph; maximum150m connector. High/low thresholds are within-case quartiles, not validated thermal thresholds. Missing destinations and disconnected source topology remain limitations.',
  };
}
