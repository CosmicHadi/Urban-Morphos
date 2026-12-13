export const routeKey = (section, tool) => section + ':' + tool;
// Presentation readiness is independent of analytical results: a boundary is not loaded data.
export function workspaceReadiness(state) {
  if (!state.cityChosen)
    return {
      kind: 'empty',
      label: 'Choose city',
      site: 'No city selected',
      action: 'Set study area →',
    };
  const city = state.study?.name || 'Selected city';
  if (state.siteLoading)
    return {
      kind: 'loading',
      label: 'Loading site data…',
      site: city + ' · loading data',
      action: 'View loading status →',
    };
  if (state.siteLoadError)
    return {
      kind: 'error',
      label: 'Data load failed',
      site: city + (state.loaded ? ' · previous data retained' : ' · boundary retained'),
      action: 'Review site data →',
    };
  if (state.loaded)
    return { kind: 'ready', label: 'Site ready', site: city + ' · selected site', action: null };
  if (state.boundary)
    return {
      kind: 'empty',
      label: 'Load site data',
      site: city + ' · boundary ready',
      action: 'Load site data →',
    };
  return {
    kind: 'empty',
    label: 'Select area',
    site: city + ' · choose boundary',
    action: 'Set study area →',
  };
}
export function createWorkspaceMemory() {
  let epoch = null;
  const routes = new Map(),
    lastTools = new Map();
  return {
    scope(key) {
      if (key !== epoch) {
        epoch = key;
        routes.clear();
        lastTools.clear();
      }
    },
    save(section, tool, value) {
      routes.set(routeKey(section, tool), value);
      lastTools.set(section, tool);
    },
    get(section, tool) {
      return routes.get(routeKey(section, tool));
    },
    last(section) {
      return lastTools.get(section);
    },
    clear() {
      routes.clear();
      lastTools.clear();
    },
  };
}
export function boundedPaneWidth(
  value,
  { edge = 'right', viewport = 1600, other = 0, comparison = false } = {},
) {
  const min = edge === 'left' ? 220 : 280,
    max = Math.max(
      min,
      Math.min(edge === 'left' ? 420 : comparison ? 960 : 600, viewport - other - 360),
    );
  return Math.round(
    Math.max(
      min,
      Math.min(max, Number.isFinite(Number(value)) ? Number(value) : edge === 'left' ? 280 : 360),
    ),
  );
}
