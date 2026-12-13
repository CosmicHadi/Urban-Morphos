const descriptions = {
  program: [
    'The map shows how recorded building uses are distributed.',
    'Look for gaps between homes, workplaces and daily services; unknown use remains unclassified.',
  ],
  activity: [
    'The map locates recorded services and destinations.',
    'Clusters show concentrations of mapped facilities, rather than actual visitor numbers.',
  ],
  population: [
    'These are supported counts or the explicitly enabled floor-area estimates.',
    'Use their distribution to compare potential demand for services; the subtotal is not a complete population census.',
  ],
  economy: [
    'These values come from supplied property records.',
    'Compare locations only when currency, valuation date and rental period are consistent.',
  ],
  access: [
    'Higher values mean more service categories are reachable within your walking-time allowance.',
    'Low-access areas are candidates for better connections or additional services; destinations outside this boundary are excluded.',
  ],
  publicspaces: [
    'This shows the mapped public spaces and the selected access or amenity indicator.',
    'Compare underserved places, then review entrances, access rights and missing amenity tags on site.',
  ],
  walkability: [
    'These are separate indicators of network connectivity and recorded sidewalks.',
    'They help identify where to investigate pedestrian links; missing tags do not prove that a sidewalk is absent.',
  ],
  syntax: [
    'The values compare reach or shortest-path prominence in the selected street network.',
    'Prominent links may concentrate movement; metric graph measures do not establish actual footfall or exact angular space syntax.',
  ],
  pedflow: [
    'The map assigns the selected hourly walking demand to connected street paths.',
    'Higher-volume links are candidates for pedestrian capacity and shade studies. Moving dots sample estimated trips, not observed people.',
  ],
  carflow: [
    'The map assigns the selected hourly vehicle demand to connected street paths.',
    'Compare where your scenario concentrates traffic. This is not a measured traffic count or calibrated congestion forecast.',
  ],
  transit: [
    'This shows recorded stops, routes or their selected walking access.',
    'Stop presence identifies potential connections; it does not establish frequency, reliability or service quality.',
  ],
  cycling: [
    'The map compares recorded cycling provision or the selected stress proxy.',
    'Use discontinuities to investigate network gaps; missing cycling tags remain unknown.',
  ],
  isochrones: [
    'Highlighted links can be reached from your chosen origin within the travel allowance.',
    'Gaps can reflect disconnected streets or travel restrictions; this follows the mapped network rather than a distance circle.',
  ],
  parking: [
    'The result totals reported capacity and any explicitly enabled area estimates.',
    'Compare potential supply with supported demand data; capacity does not tell you occupancy or turnover.',
  ],
  insolation: [
    'Higher sunlight-hour values mean longer direct-sun exposure; selected-time shadows show the shaded ground at that time.',
    'Compare exposed pedestrian links with the detailed shade study. Geometric sun and shade do not alone measure thermal comfort.',
  ],
  wind: [
    'The velocity field shows the modelled horizontal response to the site’s prevailing wind direction from its regional wind records.',
    'A ratio above 1 indicates acceleration relative to inflow; below 1 indicates shelter. This 2D estimate does not include tower downwash or certify comfort.',
  ],
  noise: [
    'This shows supplied noise records or the explicitly selected road-proximity index.',
    'Use a proximity index to locate places for acoustic investigation; it cannot be interpreted as decibels.',
  ],
  rain: [
    'The terrain simulation moves rainfall between ground cells and records water depth over time.',
    'Compare accumulation points and drainage scenarios. Coarse terrain and specified drainage do not establish a flood forecast.',
  ],
  green: [
    'The result shows mapped individual trees, supplied canopy cover or distance to recorded green spaces.',
    'It can identify mapping gaps and greening opportunities; tree visibility and complete 3-30-300 compliance require additional evidence.',
  ],
  heat: [
    'This shows supplied surface temperatures or the explicitly selected surface-cover index.',
    'Compare mapped cover patterns to target further thermal study; a cover index is not temperature or pedestrian heat stress.',
  ],
  solar: [
    'The result combines supported solar-resource data with the selected horizontal-roof input settings.',
    'Compare preliminary roof potential; detailed shading, roof orientation, structure and electrical design still need assessment.',
  ],
};
const text = (value) =>
  typeof value === 'number'
    ? Number.isFinite(value)
      ? value.toLocaleString('en', { maximumFractionDigits: 2 })
      : null
    : value === null || value === undefined
      ? null
      : String(value);
export function interpretContext(result, options = {}) {
  if (!result) return null;
  if (result.status === 'unavailable')
    return {
      summary: 'There is not enough supported data to produce this result.',
      meaning: result.method || 'Add the required source data or choose an available measure.',
    };
  const copy = descriptions[result.id] || [
    'This result describes the selected mapped indicator.',
    'Review its source coverage before using it in design.',
  ];
  const statistics = (result.stats || [])
    .filter((s) => text(s.value) !== null)
    .slice(0, 2)
    .map(
      (s) =>
        s.label +
        ': ' +
        (/year/i.test(s.label) ? String(s.value) : text(s.value)) +
        (s.unit ? ' ' + s.unit : ''),
    )
    .join(' · ');
  let meaning = copy[1];
  if (result.id === 'syntax' && options.mode === 'angular')
    return {
      summary:
        statistics +
        '. This compares how much angular turning is needed to reach other street segments.',
      meaning:
        'Higher NAIN indicates easier angular access; NACH describes modelled through-route prominence. These are calculated network properties, not measured movement. Zero-depth integration is undefined.',
    };
  if (result.id === 'program' && options.mode === 'landuse')
    return {
      summary: statistics + '. The polygons show explicitly recorded functional land-use tags.',
      meaning:
        'Compare residential, commercial and other mapped uses; these records are not planning permission and coverage can be incomplete.',
    };
  if ((result.id === 'program' || result.id === 'green') && options.mode === 'cover')
    return {
      summary:
        statistics +
        '. The satellite map classifies built-up ground, vegetation, bare ground and water.',
      meaning:
        'These are dated surface-cover classes. They do not identify residential/commercial use, planning zoning, individual trees or current canopy measurements.',
    };
  if (result.id === 'wind' && options.mode !== 'flow')
    meaning =
      'This is regional climate or geometric obstruction context, not a calculated local wind-speed field.';
  if (result.id === 'rain' && options.mode !== 'simulation')
    meaning =
      'These are scenario runoff amounts only; this screening mode does not route water or predict puddles.';
  return { summary: (statistics ? statistics + '. ' : '') + copy[0], meaning };
}
