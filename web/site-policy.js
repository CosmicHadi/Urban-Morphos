// Study envelopes constrain this private five-city program; not legal jurisdiction boundaries.
export const MAX_SITE_EXTENT = 4000;
export const studyCities = [
  {
    id: 'dubai',
    name: 'Dubai',
    city: 'United Arab Emirates',
    countryCode: 'ae',
    center: [55.2708, 25.2048],
    tz: 4,
    bounds: [54.9, 24.8, 55.65, 25.45],
  },
  {
    id: 'doha',
    name: 'Doha',
    city: 'Qatar',
    countryCode: 'qa',
    center: [51.531, 25.285],
    tz: 3,
    bounds: [51.35, 25.13, 51.65, 25.43],
  },
  {
    id: 'riyadh',
    name: 'Riyadh',
    city: 'Saudi Arabia',
    countryCode: 'sa',
    center: [46.6753, 24.7136],
    tz: 3,
    bounds: [46.35, 24.3, 47.05, 25.1],
  },
  {
    id: 'muscat',
    name: 'Muscat',
    city: 'Oman',
    countryCode: 'om',
    center: [58.4059, 23.588],
    tz: 4,
    bounds: [58.0, 23.35, 58.75, 23.85],
  },
  {
    id: 'manama',
    name: 'Manama',
    city: 'Bahrain',
    countryCode: 'bh',
    center: [50.586, 26.2235],
    tz: 3,
    bounds: [50.48, 26.12, 50.65, 26.29],
  },
];
export const dubaiNeighbourhoods = [
  { id: 'dubai-marina', name: 'Dubai Marina', center: [55.1400, 25.0800] },
  { id: 'downtown-dubai', name: 'Downtown Dubai', center: [55.2750, 25.1910] },
  { id: 'business-bay', name: 'Business Bay', center: [55.2635, 25.1815] },
  { id: 'al-barsha', name: 'Al Barsha', center: [55.2010, 25.1120] },
  { id: 'al-fahidi', name: 'Al Fahidi', center: [55.2994, 25.2638] },
  { id: 'al-jaddaf', name: 'Al Jaddaf', center: [55.326326, 25.209915] },
];
export const studyCity = (id) => {
  const city = studyCities.find((c) => c.id === id);
  if (city) return city;
  const site = dubaiNeighbourhoods.find((s) => s.id === id);
  return site ? { ...studyCities[0], ...site, parentCityId: 'dubai', cityName: 'Dubai' } : undefined;
};
export function insideStudyCity(point, id) {
  const b = studyCity(id)?.bounds;
  return (
    !!b &&
    point?.length === 2 &&
    point.every(Number.isFinite) &&
    point[0] >= b[0] &&
    point[0] <= b[2] &&
    point[1] >= b[1] &&
    point[1] <= b[3]
  );
}
export function siteExtent(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return Infinity;
  const lat = ((ring.reduce((s, p) => s + p[1], 0) / ring.length) * Math.PI) / 180,
    x = ring.map((p) => p[0]),
    y = ring.map((p) => p[1]);
  return Math.max(
    (((Math.max(...x) - Math.min(...x)) * Math.PI) / 180) * 6371000 * Math.cos(lat),
    (((Math.max(...y) - Math.min(...y)) * Math.PI) / 180) * 6371000,
  );
}
export function assertSiteScope(ring, id) {
  if (!studyCity(id)) throw Error('Choose Dubai, Doha, Riyadh, Muscat or Manama.');
  if (!Array.isArray(ring) || !ring.every((p) => insideStudyCity(p, id)))
    throw Error('Select a site inside the chosen city study area.');
  if (siteExtent(ring) > MAX_SITE_EXTENT + 1)
    throw Error(
      'The selected site must be at most 4 km across (2 km circle radius). Reduce the boundary.',
    );
  return true;
}
