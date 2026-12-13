import { englishProperties } from './english-names.js';
import { measure } from './geometry.js';
function kind(t) {
  return t.building || t['building:part']
    ? 'building'
    : (t.highway && t.highway !== 'bus_stop') ||
        (t.railway && t.railway !== 'station') ||
        t.route === 'ferry' ||
        t.aerialway ||
        t.aeroway ||
        t.man_made === 'pier'
      ? 'road'
      : t.natural === 'water' || t.water || t.waterway || t.leisure === 'swimming_pool'
        ? 'water'
        : t.landuse ||
            t.leisure ||
            t.natural === 'wood' ||
            t.natural === 'grassland' ||
            t.natural === 'wetland' ||
            t.natural === 'sand' ||
            t.natural === 'beach' ||
            t.natural === 'glacier'
          ? 'landuse'
          : t.natural === 'tree'
            ? 'tree'
            : t.amenity ||
                t.shop ||
                t.office ||
                t.tourism ||
                t.railway === 'station' ||
                t.highway === 'bus_stop' ||
                t.public_transport
              ? 'activity'
              : t.power || t.man_made === 'communications_tower' || t.man_made === 'mast'
                ? 'infrastructure'
                : t.boundary
                  ? 'boundary'
                  : t.place || t.natural === 'peak'
                    ? 'context'
                    : null;
}
function joinWays(parts) {
  let rings = [];
  while (parts.length) {
    let r = parts.shift();
    let changed = true;
    while (changed && r[0].join(',') !== r.at(-1).join(',')) {
      changed = false;
      for (let i = 0; i < parts.length; i++) {
        let p = parts[i],
          end = r.at(-1).join(',');
        if (end === p[0].join(',') || end === p.at(-1).join(',')) {
          if (end === p.at(-1).join(',')) p = p.toReversed();
          r.push(...p.slice(1));
          parts.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (r.length >= 4 && r[0].join(',') === r.at(-1).join(',')) rings.push(r);
  }
  return rings;
}
export function convert(raw, study) {
  let features = [],
    elements = raw.elements || [],
    ways = new Map(elements.filter((e) => e.type === 'way').map((e) => [e.id, e])),
    claimed = new Set(),
    date = raw.osm3s?.timestamp_osm_base || null;
  const add = (e, g, t, suffix = '') => {
    let k = kind(t);
    if (!k) return;
    let id = `${e.type}/${e.id}${suffix}`;
    features.push(
      measure(
        {
          type: 'Feature',
          id,
          geometry: g,
          properties: {
            ...englishProperties(t),
            id,
            nodes: e.nodes || [],
            kind: k,
            buildingPart: !!t['building:part'],
            source: 'OpenStreetMap contributors',
            sourceDate: date,
            sourceFeatureUpdatedAt: e.timestamp || null,
            status: 'Detected',
            validation: 'Not independently audited',
          },
        },
        study.center,
      ),
    );
  };
  for (let e of elements.filter(
    (e) =>
      e.type === 'relation' &&
      ['multipolygon', 'boundary'].includes(e.tags?.type) &&
      kind(e.tags || {}),
  )) {
    let outer = [],
      inner = [];
    for (let m of e.members || []) {
      let w = ways.get(Number(m.ref));
      if (m.type !== 'way' || !w?.geometry?.length) continue;
      let c = w.geometry.map((p) => [p.lon, p.lat]);
      if (m.role === 'inner') inner.push(c);
      else outer.push(c);
    }
    let rings = joinWays(outer),
      holes = joinWays(inner);
    if (rings.length)
      for (let m of e.members || []) if (m.type === 'way') claimed.add(Number(m.ref));
    for (let [i, r] of rings.entries())
      add(
        e,
        { type: 'Polygon', coordinates: [r, ...holes.filter((h) => pointIn(h[0], r))] },
        e.tags,
        i ? `/${i}` : '',
      );
  }
  for (let e of elements) {
    let t = e.tags || {},
      k = kind(t);
    if (!k || e.type === 'relation' || (claimed.has(e.id) && e.type === 'way')) continue;
    if (e.type === 'node') {
      add(e, { type: 'Point', coordinates: [e.lon, e.lat] }, t);
      continue;
    }
    let c = e.geometry?.map((p) => [p.lon, p.lat]);
    if (!c || c.length < 2) continue;
    let closed = c.length >= 4 && c[0].join(',') === c.at(-1).join(',');
    if (k === 'building' && !closed) continue;
    add(
      e,
      {
        type: closed && k !== 'road' ? 'Polygon' : 'LineString',
        coordinates: closed && k !== 'road' ? [c] : c,
      },
      t,
    );
  }
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      source: '© OpenStreetMap contributors / ODbL',
      sourceDate: date,
      loadedAt: new Date().toISOString(),
      acquiredAt: raw.acquiredAt || null,
      sourceId: 'osm',
      acquisitionMode: raw.acquisitionMode || 'unspecified',
      sourceURL: raw.sourceURL || null,
      queryBBox: raw.queryBBox || study.bbox,
      bbox: study.bbox,
      study: study.id,
      method:
        'OSM ways, multipolygon relations and mapped building parts; local geometry measurements',
    },
  };
}
function pointIn(p, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (
      r[i][1] > p[1] !== r[j][1] > p[1] &&
      p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
    )
      c = !c;
  return c;
}
export function fromGeoJSON(raw, study) {
  if (raw.type !== 'FeatureCollection' || !Array.isArray(raw.features))
    throw Error('Upload a GeoJSON FeatureCollection.');
  let features = [];
  for (let [i, f] of raw.features.entries()) {
    let gs =
      f.geometry?.type === 'MultiPolygon'
        ? f.geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates }))
        : f.geometry?.type === 'MultiLineString'
          ? f.geometry.coordinates.map((coordinates) => ({ type: 'LineString', coordinates }))
          : [f.geometry];
    for (let [j, g] of gs.entries()) {
      if (!['Polygon', 'LineString', 'Point'].includes(g?.type)) continue;
      let id = String(f.id || f.properties?.id || 'upload/' + i) + (j ? '/' + j : ''),
        p = f.properties || {},
        k =
          p.kind ||
          (g.type === 'Polygon' ? 'building' : g.type === 'LineString' ? 'road' : 'activity');
      features.push(
        measure(
          {
            type: 'Feature',
            id,
            geometry: g,
            properties: {
              ...englishProperties(p),
              id,
              kind: k,
              source: p.source || 'User upload / source not source-confirmed',
              sourceDate: raw.metadata?.sourceDate || null,
              status: 'Detected',
              validation: 'Not independently audited',
            },
          },
          study.center,
        ),
      );
    }
  }
  if (!features.length) throw Error('No supported geometry found.');
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      ...raw.metadata,
      source: raw.metadata?.benchmark
        ? raw.metadata.source
        : 'User GeoJSON / provenance not independently source-confirmed',
      sourceId: 'user-import',
      acquisitionMode: 'user-import',
      study: study.id,
    },
  };
}
