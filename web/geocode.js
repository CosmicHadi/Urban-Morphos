import { englishText } from './english-names.js';
import { studyCity, insideStudyCity } from './site-policy.js';
let last = 0;
export async function geocode(query, city) {
  const selected = studyCity(city.id);
  if (!selected) throw Error('Choose one of the five study cities.');
  let coordinates = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordinates) {
    let lat = Number(coordinates[1]),
      lon = Number(coordinates[2]);
    if (Math.abs(lat) > 85 || Math.abs(lon) > 180) throw Error('Invalid coordinates.');
    if (!insideStudyCity([lon, lat], city.id))
      throw Error('Coordinates must be inside the selected city study area.');
    return [{ name: lat + ', ' + lon, center: [lon, lat] }];
  }
  let key = 'geocode-' + query + '-' + city.name,
    cache = localStorage.getItem(key);
  if (cache)
    return JSON.parse(cache)
      .map((p) => ({ ...p, name: englishText(p.name) }))
      .filter((p) => insideStudyCity(p.center, city.id));
  if (Date.now() - last < 1100) throw Error('Please wait a moment between address searches.');
  last = Date.now();
  let url = new URL('https://nominatim.openstreetmap.org/search');
  Object.entries({
    q: query + ', ' + selected.name,
    viewbox: selected.bounds.join(','),
    bounded: '1',
    countrycodes: selected.countryCode,
    format: 'jsonv2',
    limit: 5,
    'accept-language': 'en',
  }).forEach(([k, v]) => url.searchParams.set(k, v));
  let r;
  try {
    r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  } catch {
    throw Error('Address search did not respond. Check the connection, or enter latitude, longitude.');
  }
  if (!r.ok) throw Error('Address search unavailable. Enter latitude, longitude, or click the map.');
  let result = (await r.json())
    .map((x) => ({ name: englishText(x.display_name), center: [Number(x.lon), Number(x.lat)] }))
    .filter((p) => insideStudyCity(p.center, city.id));
  try {
    localStorage.setItem(key, JSON.stringify(result));
  } catch {}
  return result;
}
