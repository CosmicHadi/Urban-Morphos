import { defaultOrigin } from './travel-origin.js';
import { semanticCategoryColour } from './analysis-semantics.js';
import { landColor, buildingUse } from './classification.js';
import {
  featuresOf,
  buildingsOf,
  roadsOf,
  pointOf,
  featureArea,
  featureLength,
  observed,
  activityCategory,
  activityFeatures,
  baseResult,
  valueFeature,
  pointFeature,
  mean,
  finite,
  distance,
  boundaryArea,
  contains,
  project,
} from './context-core.js';
import {
  movementGraph,
  graphReach,
  targetMinutes,
  nearestTargetTimes,
  nearestTargetMinutes,
  nearestNetwork,
} from './context-network.js';

const stat = (label, value, unit) => ({ label, value, ...(unit ? { unit } : {}) });
const sum = (a) => a.reduce((s, v) => s + v, 0);
function areaOf(c) {
  return boundaryArea(c.boundary, c.study.center);
}
function useOf(p) {
  const use = p['building:use'] || p.use || p.building;
  if (p.office || ['office', 'commercial', 'retail', 'industrial', 'warehouse'].includes(use))
    return 'Employment';
  if (
    [
      'apartments',
      'residential',
      'house',
      'detached',
      'terrace',
      'semidetached_house',
      'dormitory',
    ].includes(use)
  )
    return 'Residential';
  if (['mixed', 'mixed_use'].includes(use)) return 'Mixed';
  if (
    [
      'school',
      'university',
      'hospital',
      'civic',
      'public',
      'religious',
      'church',
      'mosque',
    ].includes(use)
  )
    return 'Civic';
  return 'Unknown';
}
function programUse(f, c) {
  const p = f.properties,
    tagged = ['mixed', 'mixed_use'].includes(p['building:use'] || p.use || p.building)
      ? 'Mixed'
      : buildingUse(p);
  if (tagged !== 'Unknown')
    return {
      category: tagged,
      useConfidence: 'recorded tag',
      useMethod: 'Supplied building/use/activity tags',
    };
  const point = pointOf(f),
    mapping = {
      residential: 'Residential',
      commercial: 'Commercial',
      retail: 'Commercial',
      industrial: 'Industrial',
      education: 'Education',
      institutional: 'Civic',
      civic: 'Civic',
      religious: 'Civic',
    };
  const candidates = featuresOf(c)
    .filter(
      (x) =>
        mapping[x.properties?.landuse] && ['Polygon', 'MultiPolygon'].includes(x.geometry.type),
    )
    .filter((x) =>
      (x.geometry.type === 'Polygon' ? [x.geometry.coordinates] : x.geometry.coordinates).some(
        (poly) => contains(point, poly[0]) && !poly.slice(1).some((hole) => contains(point, hole)),
      ),
    )
    .sort((a, b) => featureArea(a, c) - featureArea(b, c));
  if (candidates.length)
    return {
      category: mapping[candidates[0].properties.landuse],
      useInferred: true,
      useConfidence: 'low · area context',
      useMethod:
        'Inferred from smallest containing mapped ' +
        candidates[0].properties.landuse +
        ' land-use polygon; individual building use is not observed',
      useSourceFeature: candidates[0].id,
    };
  return {
    category: 'Unknown',
    useConfidence: 'unclassified',
    useMethod: 'No building-use tag or containing functional land-use polygon',
  };
}
// Radius bins retain all map outputs without the old first40 display omission.
function neighboursOf(features, c, radius) {
  const points = new Map(),
    bins = new Map();
  for (const f of features) {
    const point = project(pointOf(f), c.study.center),
      key = Math.floor(point[0] / radius) + ',' + Math.floor(point[1] / radius);
    points.set(f, point);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(f);
  }
  return (f) => {
    const p = points.get(f),
      x = Math.floor(p[0] / radius),
      y = Math.floor(p[1] / radius),
      out = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const other of bins.get(x + i + ',' + (y + j)) || []) {
          const q = points.get(other);
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= radius) out.push(other);
        }
    return out;
  };
}

const entropy = (c) => {
  const counts = [...c.values()],
    n = sum(counts);
  return n ? sum(counts.map((v) => (-v / n) * Math.log(v / n))) : 0;
};
function counted(fs) {
  const m = new Map();
  for (const f of fs) {
    const k = activityCategory(f.properties);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}
function unavailable(id, title, method, features = [], limitations = []) {
  return baseResult(id, title, { status: 'unavailable', features, method, limitations });
}
export function computePeople(id, c, o = {}) {
  const r = computePeopleRaw(id, c, o);
  if (id === 'program' && (!o.mode || o.mode === 'use')) {
    const colours = {
      Unknown: '#e0dcd5',
      Residential: '#a3d0b4',
      Employment: '#f0d78f',
      Mixed: '#c5b2da',
      Civic: '#a8c6ef',
    };
    for (const f of r.features) {
      const cat = f.properties.category;
      f.properties.color = semanticCategoryColour(cat);
      f.properties.label = cat;
    }
  }
  for (const f of r.features) if (!finite(f.properties.value)) delete f.properties.value;
  return r;
}
function computePeopleRaw(id, c, o = {}) {
  if (id === 'program') return program(c, o);
  if (id === 'activity') return activity(c, o);
  if (id === 'population') return population(c, o);
  if (id === 'economy') return economy(c, o);
  if (id === 'access') return accessibility(c, o);
  if (id === 'publicspaces') return publicspaces(c, o);
  if (id === 'walkability') return walkability(c, o);
  return unavailable(id, id, 'Unknown Use & People analysis identifier.');
}
function program(c, o) {
  if (o.mode === 'cover' && !c.landCover?.features?.length)
    return {
      ...unavailable(
        'program',
        'Satellite land cover',
        'No supported satellite land-cover pixels were returned for this boundary. Building use is not substituted for satellite cover.',
      ),
      unit: 'category',
    };
  if (o.mode === 'cover' && c.landCover?.features?.length)
    return baseResult('program', 'Satellite land cover', {
      status: 'modelled',
      unit: 'category',
      features: c.landCover.features,
      stats: [
        stat('Classified ground samples', c.landCover.features.length),
        stat('Satellite year', 2021),
      ],
      method: c.landCover.method,
      limitations: [
        c.landCover.credit,
        'Functional land use cannot be inferred from a built-up land-cover class.',
      ],
    });
  if (o.mode === 'landuse') {
    const fs = featuresOf(c).filter(
        (f) => f.properties.landuse && ['Polygon', 'MultiPolygon'].includes(f.geometry.type),
      ),
      counts = new Map();
    for (const f of fs)
      counts.set(f.properties.landuse, (counts.get(f.properties.landuse) || 0) + featureArea(f, c));
    return baseResult('program', 'Mapped land use', {
      status: fs.length ? 'measured' : 'unavailable',
      unit: 'category',
      features: fs.map((f) =>
        valueFeature(f, undefined, {
          category: f.properties.landuse,
          color: landColor(f.properties),
        }),
      ),
      stats: [stat('Mapped use polygons', fs.length)],
      rows: [...counts].map(([label, value]) => stat(label, value, 'm²')),
      method:
        'Explicit mapped landuse tags inside the boundary; original land-use colours. Polygons may overlap and do not establish zoning entitlement.',
      limitations: [
        'OSM completeness varies; satellite land-cover mode is available as a separate observed-surface classification.',
      ],
    });
  }
  const bs = buildingsOf(c),
    classification = new Map(bs.map((f) => [f, programUse(f, c)])),
    counts = new Map();
  for (const f of bs) {
    const u = classification.get(f).category;
    counts.set(u, (counts.get(u) || 0) + 1);
  }
  const cats = [
    'Unknown',
    'Residential',
    'Commercial',
    'Office',
    'Industrial',
    'Education',
    'Healthcare',
    'Recreation',
    'Mixed',
    'Civic',
    'Other',
  ];
  let features = bs.map((f) => {
    const classificationOf = classification.get(f);
    return valueFeature(
      f,
      o.mode === 'source'
        ? classificationOf.category === 'Unknown'
          ? 0
          : 1
        : cats.indexOf(classificationOf.category),
      classificationOf,
    );
  });
  if (o.mode === 'mix') {
    const localOf = neighboursOf(bs, c, 200);
    features = bs.map((f) => {
      const local = localOf(f),
        m = new Map();
      for (const x of local) {
        const u = classification.get(x).category;
        if (u !== 'Unknown') m.set(u, (m.get(u) || 0) + 1);
      }
      return valueFeature(f, entropy(m), { category: 'Local use diversity' });
    });
  }
  if (o.places)
    features.push(
      ...activityFeatures(c).map((f) =>
        valueFeature(f, undefined, { category: activityCategory(f.properties) }),
      ),
    );
  return baseResult('program', 'Land use program', {
    status: bs.length
      ? o.mode === 'mix'
        ? 'modelled'
        : features.some((f) => f.properties.useInferred)
          ? 'mixed'
          : 'measured'
      : 'unavailable',
    unit: o.mode === 'mix' ? 'nats' : o.mode === 'source' ? 'known' : 'category',
    features,
    stats: [
      stat('Mapped buildings', bs.length),
      stat('Classified use', bs.length - (counts.get('Unknown') || 0)),
      stat('Contextually inferred use', features.filter((f) => f.properties.useInferred).length),
      stat(
        'Known-use coverage',
        bs.length ? ((bs.length - (counts.get('Unknown') || 0)) / bs.length) * 100 : null,
        '%',
      ),
    ],
    rows: [...counts].map(([label, value]) => stat(label, value)),
    method:
      o.mode === 'mix'
        ? 'Shannon diversity of classified building uses within 200 m of every mapped building; unknown uses excluded.'
        : 'Recorded building/use tags classified into functional categories. Untagged buildings may inherit the smallest containing mapped functional land-use class as an explicitly low-confidence contextual estimate; no use is inferred from shape alone.',
    limitations: [
      'OSM building type and containing land-use class are coarse context proxies, not surveyed floor-by-floor program. Inferred use is labelled in feature attributes; buildings with no supporting tags or functional area remain Unknown. Mix uses straight-line neighbourhoods, not walking catchments.',
    ],
  });
}
function activity(c, o) {
  const fs = activityFeatures(c, o.category || 'all'),
    area = areaOf(c),
    counts = counted(fs);
  let features = fs.map((f) =>
    valueFeature(f, 1, {
      category: activityCategory(f.properties),
      color: semanticCategoryColour(activityCategory(f.properties)),
    }),
  );
  if (o.mode === 'density' || o.mode === 'diversity') {
    const radius = Math.max(50, Math.min(500, Number(o.radius) || 200));
    const localOf = neighboursOf(fs, c, radius);
    features = fs.map((f) => {
      const local = localOf(f);
      return pointFeature(
        pointOf(f),
        o.mode === 'diversity'
          ? entropy(counted(local))
          : local.length / ((Math.PI * radius * radius) / 1e6),
        f.properties.name || 'Activity neighbourhood',
        { radius },
      );
    });
  }
  return baseResult('activity', 'Mapped activities', {
    status: fs.length
      ? o.mode === 'density' || o.mode === 'diversity'
        ? 'modelled'
        : 'measured'
      : 'unavailable',
    unit: o.mode === 'density' ? 'places/km²' : o.mode === 'diversity' ? 'nats' : 'category',
    features,
    stats: [
      stat('Mapped activities', fs.length),
      stat('Mapped categories', counts.size),
      stat('Boundary activity density', area > 0 ? fs.length / (area / 1e6) : null, 'places/km²'),
    ],
    rows: [...counts].map(([label, value]) => stat(label, value)),
    method:
      'Count tagged amenities, shops, workplaces and leisure features; local density/diversity uses bounded-radius disks at every mapped place.',
    limitations: [
      'Mapped place counts are not visits, opening hours or activity intensity. Local disks are not clipped to the boundary; edge densities may be underestimated. A source may duplicate an activity as point and building.',
    ],
  });
}
function population(c, o) {
  if (c.populationEstimate && !o.scenario && !['jobs', 'jobdensity'].includes(o.mode)) {
    const p = c.populationEstimate,
      ha = areaOf(c) / 10000,
      density = o.mode === 'density',
      value = density ? p.total / ha : p.total;
    return baseResult('population', 'WorldPop boundary population', {
      status: 'modelled',
      unit: density ? 'people/ha' : 'people',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [c.boundary] },
          properties: { value, source: p.source },
        },
      ],
      stats: [
        stat('Boundary population estimate', p.total, 'people'),
        stat('Boundary population density', p.total / ha, 'people/ha'),
        stat('Data year', p.year),
      ],
      method:
        p.kind +
        ' · ' +
        p.source +
        '. The provider aggregates its 100 m population model inside the selected boundary.',
      limitations: [
        p.attribution,
        'Boundary total is not assigned to individual buildings or treated as a census. Modelled population is year-specific.',
      ],
    });
  }
  const jobs = ['jobs', 'jobdensity'].includes(o.mode),
    density = ['density', 'jobdensity'].includes(o.mode),
    bs = buildingsOf(c);
  let measured = 0,
    modelled = 0;
  const features = bs.map((f) => {
    let v = observed(
        f.properties,
        ...(jobs
          ? ['jobs', 'employees', 'employment']
          : ['population', 'residents', 'population:residents']),
      ),
      source = 'unknown';
    if (v !== null && v >= 0) {
      measured++;
      source = 'supplied attribute';
    } else {
      v = undefined;
      if (o.scenario) {
        const use = useOf(f.properties),
          eligible = jobs ? use === 'Employment' : use === 'Residential',
          levels = observed(f.properties, 'building:levels', 'levels'),
          space = Number(jobs ? (o.jobSpace ?? 30) : (o.livingSpace ?? 35));
        if (eligible && levels > 0 && levels <= 200 && space > 0) {
          v = (featureArea(f, c) * levels) / space;
          modelled++;
          source = 'floor-area scenario';
        }
      }
    }
    const a = featureArea(f, c);
    return valueFeature(f, finite(v) ? (density && a > 0 ? v / (a / 10000) : v) : undefined, {
      total: finite(v) ? v : undefined,
      source,
    });
  });
  const total = sum(features.map((f) => f.properties.total).filter(finite)),
    known = measured + modelled;
  return baseResult('population', jobs ? 'Jobs' : 'Residents', {
    status: modelled ? (measured ? 'mixed' : 'modelled') : measured ? 'measured' : 'unavailable',
    unit: density ? 'people/ha footprint' : 'people',
    features,
    stats: [
      stat(
        known ? 'Known / modelled subtotal' : 'Population unavailable',
        known ? total : null,
        'people',
      ),
      stat('Supplied counts', measured),
      stat('Scenario counts', modelled),
      stat('Building count coverage', bs.length ? (known / bs.length) * 100 : null, '%'),
      stat(
        'Known subtotal / whole site',
        known && areaOf(c) > 0 ? total / (areaOf(c) / 10000) : null,
        'people/ha',
      ),
    ],
    method:
      'Nonnegative supplied counts take precedence. Explicit scenario: footprint × tagged storeys ÷ floor area/person or job, for eligible single-use buildings only.',
    limitations: [
      'No counts are generated unless the floor-area scenario is enabled. Height alone is not converted to storeys. Mixed/unknown uses remain missing. Density map divides by individual footprint area; site statistic uses entire selected boundary. Scenario uses all tagged floor area is usable and occupied.',
    ],
  });
}
function economy(c, o) {
  const names =
    o.mode === 'price'
      ? ['price_per_m2', 'sale_price_m2']
      : o.mode === 'rent'
        ? ['rent_per_m2', 'rent_m2']
        : ['value_index', 'property_value', 'value'];
  const fs = buildingsOf(c);
  let measured = 0,
    scenario = 0;
  const features = fs.map((f) => {
    let v = observed(f.properties, ...names);
    if (v !== null && v >= 0) measured++;
    else {
      v = undefined;
      if (o.scenario && finite(Number(o.price)) && Number(o.price) >= 0) {
        v = Number(o.price);
        scenario++;
      }
    }
    return valueFeature(f, v);
  });
  return baseResult('economy', 'Supplied property values', {
    status: scenario ? (measured ? 'mixed' : 'modelled') : measured ? 'measured' : 'unavailable',
    unit: o.mode === 'price' || o.mode === 'rent' ? 'source currency/m²' : 'source units',
    features,
    stats: [
      stat('Supplied values', measured),
      stat('Scenario values', scenario),
      stat('Missing values', fs.length - measured - scenario),
      stat('Mean known value', mean(features.map((f) => f.properties.value))),
    ],
    method: `Uses ${names.join(', ')} attributes only; explicit price scenario can fill missing entries.`,
    limitations: [
      'No market prices inferred from morphology or neighbourhood. Currency, valuation date and rental period must be consistent in supplied data; no conversion or validation is performed.',
    ],
  });
}
function accessibility(c, o) {
  const g = movementGraph(c, { mode: 'walking' }),
    origins = buildingsOf(c).length
      ? buildingsOf(c)
      : [...g.nodes.values()].map((n) => pointFeature(n.coord, undefined, 'Network origin')),
    targets = activityFeatures(c, o.category || 'all'),
    minutes = Math.min(20, Math.max(1, Number(o.minutes) || 15)),
    groups = new Map();
  let connected = 0;
  for (const f of targets) {
    const category = activityCategory(f.properties);
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(pointOf(f));
  }
  const solutions = [...groups.values()].map((points) => nearestTargetTimes(g, points, minutes)),
    travel = [],
    features = origins.map((f) => {
      const point = pointOf(f),
        snap = nearestNetwork(g, point),
        valid = !!snap.edge && snap.distance <= 150;
      if (valid) connected++;
      const reachable = solutions
        .map((solution) => nearestTargetMinutes(g, solution, point, snap))
        .filter((t) => t !== null);
      travel.push(...reachable);
      return pointFeature(
        point,
        valid ? reachable.length : undefined,
        'Reachable service categories',
        {
          reachablePlaces: reachable.length ? undefined : 0,
          categoryCount: reachable.length,
          meanNearestCategoryMinutes: mean(reachable),
        },
      );
    });
  return baseResult('access', 'Walking access to services', {
    status: g.edges.length && origins.length ? 'modelled' : 'unavailable',
    unit: 'reachable service categories',
    features,
    stats: [
      stat('Analysed origins', origins.length),
      stat('Origins connected within 150 m', connected),
      stat('Mapped destinations', targets.length),
      stat('Mapped destination categories', groups.size),
      stat('Mean reachable categories', mean(features.map((f) => f.properties.value))),
      stat('Mean walk to nearest reachable category', mean(travel), 'min'),
      stat('Time allowance', minutes, 'min'),
    ],
    method:
      'Reverse multi-source shortest paths at 80 m/min for every mapped destination category, evaluated at every building origin (all network vertices if no buildings). Exact directed segment connectors ≤150 m are included. Values count distinct reachable categories, not destination visits.',
    limitations: [
      'Uniform walking speed and no crossing delay. Unsnapped origins are missing, not zero services. Mean time is to the nearest reachable service in each category, not every destination or all residents.',
      'No destinations outside the supplied boundary are included. Absence of mapped services may reflect incomplete mapping, not actual absence.',
    ],
  });
}

function publicspaces(c, o) {
  const fs = featuresOf(c).filter((f) => {
      const p = f.properties;
      return (
        (['park', 'garden', 'playground', 'recreation_ground'].includes(p.leisure) ||
          p.place === 'square' ||
          p.landuse === 'recreation_ground' ||
          (p.highway === 'pedestrian' && f.geometry.type === 'Polygon')) &&
        !['private', 'no'].includes(p.access)
      );
    }),
    acts = activityFeatures(c),
    g = o.mode === 'access' ? movementGraph(c, { mode: 'walking' }) : null;
  let features;
  const mode = o.mode || 'mapped';
  if (mode === 'mapped')
    return baseResult('publicspaces', 'Mapped public spaces', {
      measureMode: mode,
      status: fs.length ? 'mapped' : 'unavailable',
      unit: 'category',
      features: fs.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          category: f.properties.leisure || f.properties.place || 'Public space',
          color: '#4f9477',
          value: featureArea(f, c),
        },
      })),
      stats: [
        stat('Mapped public spaces', fs.length),
        stat('Mapped polygon area', sum(fs.map((f) => featureArea(f, c))), 'm²'),
      ],
      method:
        'Mapped parks, gardens, playgrounds, recreation areas, squares and pedestrian polygons; explicit private/no-access features excluded. This map does not invent amenity-quality scores.',
      limitations: ['Mapped designation does not review entrances, condition or public ownership.'],
    });
  if (mode === 'access') {
    const origins = buildingsOf(c),
      solution = nearestTargetTimes(g, fs.map(pointOf), 60);
    features = origins.map((f) => {
      const time = nearestTargetMinutes(g, solution, pointOf(f));
      return pointFeature(pointOf(f), time ?? undefined, 'Walk to nearest public space', {
        withinFiveMinutes: time === null ? null : time <= 5,
      });
    });
  } else
    features = fs.map((f) => {
      const p = f.properties;
      let v;
      if (mode === 'green') {
        const supplied = observed(p, 'green_share', 'vegetation_percent', 'canopy_percent');
        v = supplied !== null && supplied >= 0 && supplied <= 100 ? supplied : undefined;
      } else if (mode === 'active' || mode === 'activeedges')
        v = acts.filter((a) => distance(pointOf(a), pointOf(f)) <= 100).length;
      else {
        const tags = ['wheelchair', 'lit', 'bench', 'drinking_water', 'toilets'],
          known = tags.filter((k) => p[k] !== undefined);
        v = known.length
          ? (known.filter((k) => ['yes', 'designated'].includes(p[k])).length / known.length) * 100
          : undefined;
      }
      return valueFeature(f, v);
    });
  return baseResult(
    'publicspaces',
    mode === 'access'
      ? 'Walking access to public spaces'
      : mode === 'active' || mode === 'activeedges'
        ? 'Mapped activities near public spaces'
        : mode === 'green'
          ? 'Supplied public-space vegetation share'
          : 'Recorded public-space amenity tags',
    {
      measureMode: mode,
      status: features.some((f) => finite(f.properties.value))
        ? mode === 'access' || mode === 'active' || mode === 'activeedges'
          ? 'modelled'
          : 'measured'
        : 'unavailable',
      unit:
        mode === 'green' || mode === 'quality'
          ? '%'
          : mode === 'access'
            ? 'min to nearest public space'
            : 'count',
      features,
      stats: [
        stat('Mapped public spaces', fs.length),
        stat('Mapped polygon area', sum(fs.map((f) => featureArea(f, c))), 'm²'),
        stat(
          'Features with selected indicator',
          features.filter((f) => finite(f.properties.value)).length,
        ),
      ],
      method:
        mode === 'quality'
          ? 'Positive amenity-tag share among explicitly present wheelchair/lit/bench/drinking_water/toilets tags. Missing tags excluded; not an overall quality score.'
          : mode === 'active' || mode === 'activeedges'
            ? 'Mapped activities within 100 m of representative space point; proximity proxy, not surveyed active frontage.'
            : mode === 'green'
              ? 'Supplied green_share, vegetation_percent or canopy_percent values (0–100). A park designation alone is not a measured vegetation share.'
              : 'Shortest directed walking minutes from every mapped building to the nearest mapped public-space representative point, up to 60 minutes; 80 m/min and connectors within 150 m. The five-minute flag is reported separately.',
      limitations: [
        'Private/no-access spaces excluded. Representative points do not resolve entrances or frontage. Green designations do not measure vegetation cover; quality requires supplied amenity tags.',
      ],
    },
  );
}
function walkability(c, o) {
  const roads = roadsOf(c),
    g = movementGraph(c, { mode: 'walking' }),
    eligible = g.sourceRoads,
    total = sum(eligible.map(featureLength)),
    activities = activityFeatures(c),
    minutes = Math.max(1, Math.min(30, Number(o.minutes) || 15)),
    groups = new Map();
  let known = 0,
    side = 0;
  const sidewalk = (p) => {
    if (['footway', 'pedestrian', 'steps'].includes(p.highway)) return 100;
    const tags = [p.sidewalk, p['sidewalk:left'], p['sidewalk:right'], p['sidewalk:both']].filter(
      (v) => v !== undefined,
    );
    return tags.length
      ? tags.some((v) => ['both', 'left', 'right', 'yes', 'separate', 'designated'].includes(v))
        ? 100
        : tags.every((v) => ['no', 'none'].includes(v))
          ? 0
          : null
      : null;
  };
  for (const f of eligible) {
    const value = sidewalk(f.properties),
      length = featureLength(f);
    if (value !== null) {
      known += length;
      if (value > 0) side += length;
    }
  }
  for (const f of activities) {
    const category = activityCategory(f.properties);
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(pointOf(f));
  }
  const requested = o.measure || o.mode || 'access',
    mode = requested === 'access' && !groups.size ? 'connectivity' : requested,
    undirected = new Map([...g.nodes.keys()].map((id) => [id, new Set()]));
  for (const e of g.edges) {
    undirected.get(e.a).add(e.b);
    undirected.get(e.b).add(e.a);
  }
  const intersections = [...g.nodes.values()].filter((n) => undirected.get(n.id).size >= 3);
  let features, method, unit;
  if (mode === 'sidewalk') {
    const byId = new Map(eligible.map((f) => [f.id, sidewalk(f.properties)]));
    features = g.edges.map((e) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: e.coords },
      properties: {
        value: byId.get(e.feature) ?? undefined,
        missingReason: byId.get(e.feature) === null ? 'Sidewalk provision not tagged' : undefined,
      },
    }));
    unit = '% sidewalk provision';
    method =
      'Explicit sidewalk tags or dedicated footway/pedestrian/steps geometry. Values 100=recorded provision, 0=explicitly absent; unrecorded provision stays missing.';
  } else if (mode === 'connectivity') {
    const scores = new Map();
    for (const node of g.nodes.values()) {
      const reach = graphReach(g, node.coord, minutes);
      scores.set(
        node.id,
        reach.edges.reduce((n, e) => n + e.length, 0),
      );
    }
    features = g.edges.map((e) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: e.coords },
      properties: { value: mean([scores.get(e.a), scores.get(e.b)]), segment: e.id },
    }));
    unit = 'm reachable walking network';
    method =
      'Walking network length reachable within ' +
      minutes +
      ' minutes, averaged at segment endpoints. Uses actual mapped connectivity and 80 m/min walking speed.' +
      (requested === 'access' && !groups.size
        ? ' No mapped services were supplied: the map shows network reach instead of an empty service score.'
        : '');
  } else {
    const counts = new Map(g.edges.map((e) => [e.id, 0]));
    for (const points of groups.values()) {
      const { times } = nearestTargetTimes(g, points, minutes);
      for (const [id, time] of times)
        if (time !== null && time <= minutes) counts.set(id, counts.get(id) + 1);
    }
    features = g.edges.map((e) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: e.coords },
      properties: {
        value: counts.get(e.id),
        segment: e.id,
        categoriesAvailable: groups.size,
        timeAllowance: minutes,
      },
    }));
    unit = 'reachable service categories';
    method =
      'Number of distinct mapped service categories reachable from each street-segment midpoint within ' +
      minutes +
      ' minutes. Shortest walking paths at 80 m/min, with target connectors at most 150 m. This is a service-access constituent of walkability, not a universal comfort/safety score.';
  }
  const origin = o.origin || defaultOrigin(c.boundary, c.study.center),
    originReach = graphReach(g, origin, minutes);
  const originCategories = [...groups.values()].filter((points) =>
    points.some((p) => targetMinutes(g, originReach, p) !== null),
  ).length;
  return baseResult(
    'walkability',
    mode === 'sidewalk'
      ? 'Recorded pedestrian provision'
      : mode === 'connectivity'
        ? 'Walking network reach'
        : 'Walking access to everyday services',
    {
      origin,
      status: eligible.length ? 'modelled' : 'unavailable',
      unit,
      features,
      stats: [
        stat(
          'From origin · reachable walking network',
          sum(originReach.edges.map((e) => e.length)),
          'm',
        ),
        stat('From origin · service categories', originCategories),
        stat('Eligible walking network', total, 'm'),
        stat('Analysed segments', features.length),
        stat('Time allowance', minutes, 'min'),
        stat('Sidewalk-tag coverage', total ? (known / total) * 100 : null, '% length'),
        stat(
          'Sidewalk provision among known tags',
          known ? (side / known) * 100 : null,
          '% length',
        ),
        stat('Mapped junctions (degree ≥3)', intersections.length),
        stat(
          'Junction density',
          areaOf(c) > 0 ? intersections.length / (areaOf(c) / 1e6) : null,
          'per km²',
        ),
        stat('Mapped service categories', groups.size),
        stat('Excluded road features', roads.length - eligible.length),
      ],
      method,
      limitations: [
        'This indicator measures access or network opportunity, not audited crossing safety, slope, shade, lighting or pedestrian comfort. Missing service/sidewalk mapping affects the result.',
        'Every eligible segment is analysed; targets outside the selected boundary are omitted. A uniform result may mean all streets reach the same mapped services within the selected time. Missing sidewalk tags are not treated as absence.',
      ],
    },
  );
}
