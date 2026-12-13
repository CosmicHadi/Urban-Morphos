// Keep basemap traffic on the app origin, including URLs returned inside TileJSON.
export function basemapURL(value, origin) {
  const url = new URL(value, origin);
  const provider =
    url.hostname === 'tiles.openfreemap.org'
      ? 'openfree'
      : url.hostname === 'tile.openstreetmap.org'
        ? 'osm'
        : null;
  if (!provider) return value;
  const local = new URL('/api/basemap', origin);
  local.searchParams.set('provider', provider);
  local.searchParams.set('path', url.pathname);
  return local.href;
}
