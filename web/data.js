import { measure } from './geometry.js';
export const areas = [
  {
    id: 'al-jaddaf',
    name: 'Al Jaddaf',
    city: 'Dubai, UAE',
    center: [55.333, 25.222],
    bbox: [25.213, 55.324, 25.23, 55.343],
    tz: 4,
  },
  {
    id: 'msheireb',
    name: 'Msheireb Downtown',
    city: 'Doha, Qatar',
    center: [51.526, 25.284],
    bbox: [25.278, 51.52, 25.289, 51.533],
    tz: 3,
  },
  {
    id: 'lusail',
    name: 'Lusail Marina District',
    city: 'Lusail, Qatar',
    center: [51.531, 25.405],
    bbox: [25.398, 51.524, 25.412, 51.54],
    tz: 3,
  },
  {
    id: 'kafd',
    name: 'KAFD',
    city: 'Riyadh, Saudi Arabia',
    center: [46.641, 24.764],
    bbox: [24.756, 46.633, 24.773, 46.65],
    tz: 3,
  },
];
export function convert(raw, study) {
  const features = [];
  for (const e of raw.elements || []) {
    const t = e.tags || {};
    let kind = t.building
      ? 'building'
      : t.highway
        ? 'road'
        : t.natural === 'water'
          ? 'water'
          : t.landuse || t.leisure
            ? 'landuse'
            : t.amenity || t.railway === 'station'
              ? 'activity'
              : null;
    if (!kind) continue;
    let geometry;
    if (e.type === 'node') geometry = { type: 'Point', coordinates: [e.lon, e.lat] };
    else if (e.type === 'way' && e.geometry?.length > 1) {
      let c = e.geometry.map((p) => [p.lon, p.lat]);
      let closed = c.length >= 4 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1];
      if (kind === 'building' && !closed) continue;
      geometry = {
        type: closed && kind !== 'road' ? 'Polygon' : 'LineString',
        coordinates: closed && kind !== 'road' ? [c] : c,
      };
    } else continue;
    features.push(
      measure(
        {
          type: 'Feature',
          id: `${e.type}/${e.id}`,
          properties: {
            ...t,
            id: `${e.type}/${e.id}`,
            nodes: e.nodes || [],
            kind,
            source: 'OpenStreetMap contributors',
            sourceDate: raw.osm3s?.timestamp_osm_base || null,
            status: 'Detected',
            validation: 'Not independently audited',
          },
          geometry,
        },
        study.center,
      ),
    );
  }
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      source: '© OpenStreetMap contributors · ODbL',
      sourceDate: raw.osm3s?.timestamp_osm_base || null,
      bbox: study.bbox,
      study: study.id,
      method: 'Bounded OSM ways and nodes; multipolygon relations not imported',
    },
  };
}
export function fromGeoJSON(raw, study) {
  if (raw.type !== 'FeatureCollection' || !Array.isArray(raw.features))
    throw Error('Upload a GeoJSON FeatureCollection.');
  const features = raw.features.map((f, i) => {
    if (!['Polygon', 'LineString', 'Point'].includes(f.geometry?.type))
      throw Error('Only Polygon, LineString and Point geometries supported.');
    return measure(
      {
        ...f,
        id: f.id || `upload/${i}`,
        properties: {
          ...f.properties,
          id: f.id || `upload/${i}`,
          kind:
            f.properties?.kind ||
            (f.geometry.type === 'Polygon'
              ? 'building'
              : f.geometry.type === 'LineString'
                ? 'road'
                : 'activity'),
          source: 'User upload',
          sourceDate: raw.metadata?.sourceDate || null,
          status: 'Detected',
          validation: 'Not independently audited',
        },
      },
      study.center,
    );
  });
  return {
    type: 'FeatureCollection',
    features,
    metadata: { ...raw.metadata, source: 'User upload; provenance not source-confirmed', study: study.id },
  };
}
export async function load(study, signal) {
  let cached = localStorage.getItem('osm-' + study.id);
  if (cached) return convert(JSON.parse(cached), study);
  let r = await fetch(`./${study.id}-osm.json`, { signal });
  if (r.ok) {
    let j = await r.json();
    if (j.elements) return convert(j, study);
  }
  throw Error('No cached dataset. Use “Acquire OSM” or upload a GeoJSON extract.');
}
export async function acquire(study) {
  let b = study.bbox.join(',');
  let q = `[out:json][timeout:45];(way[building](${b});way[highway](${b});way[natural=water](${b});way[landuse](${b});node[amenity](${b});node[railway=station](${b}););out body geom;`;
  const r = await fetch('https://overpass.kumi.systems/api/interpreter', {
    method: 'POST',
    body: new URLSearchParams({ data: q }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok)
    throw Error('OSM endpoint returned ' + r.status + '; try again later or upload an extract.');
  let j = await r.json();
  if (j.remark) throw Error(j.remark);
  localStorage.setItem('osm-' + study.id, JSON.stringify(j));
  return convert(j, study);
}
