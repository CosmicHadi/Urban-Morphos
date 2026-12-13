// Fixed analytical colours: quantity semantics, never a user-selected cosmetic palette.
// Public Urban Scan evidence identifies the analysis types and volume/capacity colouring;
// exact proprietary per-tool ramp constants are not claimed. Colours below are independent.
import { scientificPalettes } from './academic-symbology.js';
const legacySequential = ['#e2edf0', '#b5d6d2', '#7bb6ad', '#489488', '#287369', '#17564f'];
const sequential = scientificPalettes.ylgnbu;
const movement = ['#313695', '#4575b4', '#74add1', '#fee090', '#f46d43', '#a50026'];
const heat = ['#313695', '#4575b4', '#00bfc4', '#fee090', '#f46d43', '#a50026'];
const wind = ['#26456e', '#228dbc', '#44c6b4', '#a6d96a', '#ffd166', '#d84a3a'];
const solar = ['#3d286f', '#7b3c8c', '#be5f75', '#ed9255', '#f9c852', '#fff1a2'];
const noise = ['#387b59', '#9fbe63', '#f0d16b', '#e99749', '#cb5a57', '#843f6b'];
export function semanticRamp(r = {}) {
  const id = r.id || '',
    u = r.unit || '';
  if (r.isDifference || /delta|difference/i.test(id)) return scientificPalettes.rdbu;
  if (id === 'wind') return wind;
  if (id === 'heat') return heat;
  if (id === 'solar' || id === 'insolation') return solar;
  if (id === 'noise') return noise;
  if (id === 'syntax') return movement;
  if (id === 'pedflow') return ['#fff7ec', '#fee8c8', '#fdbb84', '#fc8d59', '#d7301f', '#7f0000'];
  if (id === 'carflow') return ['#f2f0f7', '#dadaeb', '#bcbddc', '#9e9ac8', '#756bb1', '#54278f'];
  if (id === 'cycling')
    return /recorded provision/.test(u)
      ? ['#e5e5e5', '#b8dfb3', '#5aae61', '#1b7837']
      : ['#f7fcf0', '#ccebc5', '#7bccc4', '#fdae61', '#d7191c'];
  if (['access', 'walkability', 'publicspaces'].includes(id))
    return /min/.test(u)
      ? ['#1b7837', '#7fbf7b', '#d9f0d3', '#fee08b', '#f46d43', '#a50026']
      : ['#f7fcf5', '#d9f0d3', '#a6dba0', '#5aae61', '#238b45', '#005a32'];
  if (id === 'isochrones')
    return ['#fff7fb', '#ece7f2', '#d0d1e6', '#a6bddb', '#3690c0', '#045a8d'];
  if (id === 'transit') return ['#f7fcfd', '#ccece6', '#99d8c9', '#66c2a4', '#2ca25f', '#006d2c'];
  if (id === 'rain') return ['#f7fbff', '#c6dbef', '#6baed6', '#2171b5', '#08306b'];
  if (id === 'green') return ['#ffffe5', '#d9f0a3', '#78c679', '#31a354', '#006837'];
  return /°C|temperature/.test(u) ? heat : sequential;
}
const categories = {
  Residential: '#e4c970',
  Employment: '#db7877',
  Commercial: '#dc7376',
  Office: '#e6a15b',
  Industrial: '#aa8eac',
  Mixed: '#bb90c0',
  Civic: '#a8c6ef',
  Healthcare: '#d96d88',
  Recreation: '#73ad6f',
  Other: '#b6ada0',
  Unknown: '#d5d8dc',
  Groceries: '#a1bd61',
  'Food and drink': '#e49a58',
  Health: '#de6e87',
  Education: '#719ed0',
  Transport: '#8b78b8',
  Shops: '#cd77a8',
  Services: '#43a8a3',
  'Sport and leisure': '#73ad6f',
  Culture: '#b486b8',
  Offices: '#d8ad54',
  Hotels: '#c28769',
  Religion: '#8f83bc',
};
export function semanticCategoryColour(category, explicit) {
  if (explicit && explicit !== '#9ab6b0') return explicit;
  return categories[category] || explicit || '#a4adb7';
}
export function legendExplanation(r = {}) {
  const id = r.id || '',
    u = r.unit || '',
    title = r.title || 'Analysis value',
    method = r.method || '',
    means = {
      program:
        u === 'category'
          ? /satellite/i.test(title)
            ? 'Each colour identifies a satellite land-cover class for the stated source year. Built-up cover is not a functional use or zoning designation.'
            : 'Each colour identifies a mapped land or building use. Grey means the use is unclassified, not vacant.'
          : u === 'nats'
            ? 'Local mix of known building uses: zero means a single use; larger values mean a more varied mix. Unknown uses are excluded.'
            : 'Classification support per building: 0 means unclassified; 1 means a recorded tag or explicitly labelled contextual land-use inference supports a class. It is not data accuracy or confidence.',
      activity:
        u === 'category'
          ? 'Each colour identifies a recorded activity category. A point represents a mapped place, not a visitor or pedestrian count.'
          : /nats/.test(u)
            ? 'Shannon diversity of mapped activity categories. Zero means only one category; larger values indicate more varied services.'
            : /km/.test(u)
              ? 'Mapped activity places per square kilometre. Larger values mean more recorded destinations, not more visitors.'
              : 'Number of mapped activity places at each feature. Presence is not a pedestrian count.',
      access:
        'Number of distinct mapped service categories reachable within the selected walking time from each origin. Higher values mean a wider variety of reachable services, not more visitors or a percentage. Unmapped services are not counted.',
      publicspaces: /min/.test(u)
        ? 'Shortest walking minutes to the nearest mapped public space from each building. Lower values mean closer access; missing values mean no mapped reachable space within the calculation limit.'
        : r.measureMode === 'green'
          ? 'Supplied vegetation/canopy share of a mapped public space, in percent. This does not infer vegetation from a park name.'
          : r.measureMode === 'active' || r.measureMode === 'activeedges'
            ? 'Count of mapped activity places within 100 metres of the public-space representative point. This is a proximity indicator, not measured visits or active frontage.'
            : 'Percentage of positive amenities among explicitly supplied wheelchair, lighting, bench, drinking-water and toilet tags. Unknown tags are excluded from the denominator; this is not an audited overall quality score.',
      walkability:
        'Modelled walking conditions derived from the mapped street network and destinations. Higher scores indicate stronger mapped walking support; they are not observed pedestrian volumes.',
      syntax: /reachable nodes/.test(u)
        ? 'Count of graph vertices reachable within the selected metric radius, averaged at segment endpoints. Higher counts indicate more network reach; values depend on source segmentation.'
        : u === '1/km'
          ? 'Inverse mean reachable network distance, in inverse kilometres, averaged at segment endpoints. Higher values mean shorter average paths; this is metric closeness, not angular NAIN.'
          : /% routed pairs/.test(u)
            ? 'Percentage of reachable ordered graph-node pairs whose shortest paths use each segment. Equal-length alternatives share demand. Higher values indicate potential through movement, not measured traffic.'
            : /mean.*depth/i.test(title + ' ' + u)
              ? 'Mean angular depth to reachable segments within the selected radius. Smaller values mean fewer or gentler direction changes.'
              : /NACH|choice/i.test(title + ' ' + u)
                ? 'Choice measures how often segments lie on shortest routes. Higher values indicate stronger potential through movement; they are not traffic counts.'
                : 'Integration measures how directly a segment connects to the reachable network within the selected radius. Higher values indicate stronger relative accessibility, not measured movement.',
      pedflow:
        'Estimated pedestrians routed along each street per hour under the stated demand input settings. Zero means no modelled trips use that segment, not proof that nobody walks there.',
      carflow:
        'Estimated vehicles routed along each street per hour under the stated demand input settings. Zero means no modelled trips use that segment, not measured empty traffic.',
      transit: /min/.test(u)
        ? 'Walking time to a mapped transit stop or station. Lower minutes indicate closer network access. This does not measure service frequency.'
        : 'Mapped stops, routes or network access. A stop count describes recorded infrastructure, not timetable frequency or ridership.',
      cycling: /recorded provision/.test(u)
        ? 'Recorded cycling provision: 1 means a cycleway or cycle-lane tag is present; 0 means no supported tag was recorded. Zero does not prove a facility is absent.'
        : /index|stress/.test(u)
          ? 'Traffic-stress screening from recorded cycling infrastructure, speed and lane tags. Lower stress values are preferable; unknown tags remain uncertain.'
          : 'Mapped cycling infrastructure. A missing cycling tag does not prove a facility is absent.',
      isochrones:
        'Travel time along the selected network from the chosen origin. Lower minutes are closer. Speeds are input settings and the catchment stops at the selected site boundary.',
      insolation: /shade/.test(u)
        ? 'Geometric cast shadow at the selected solar time. This is building shade, not a temperature measurement.'
        : 'Calculated sunlight duration during the study day, in hours. Larger values mean more direct sun and less building shade.',
      wind: /m\/s/.test(u)
        ? 'Estimated local horizontal wind speed using regional wind data and the building-flow model. This is a screening simulation, not measured pedestrian wind.'
        : 'Local wind speed divided by incoming regional speed: 0 = sheltered; 1 = unchanged; above 1 = accelerated flow. It is a modelled ratio, not m/s.',
      noise: /dB/.test(u)
        ? 'Supplied sound level in decibels. Higher dB means louder sound; source measurement periods must be compared consistently.'
        : 'Relative road-exposure screening: 0 means lower mapped road exposure; 1 means higher exposure. This is not a sound level in dB.',
      heat: /°C/.test(u)
        ? 'Land-surface temperature in degrees Celsius for the stated source date. It is not pedestrian air temperature or a thermal-comfort score.'
        : 'Relative surface-cover heat screening: 0 means lower specified heating potential; 1 means higher potential. It is not measured degrees Celsius.',
      solar: /kWh\/year/.test(u)
        ? 'Modelled annual electricity yield per roof, in kilowatt-hours per year, using the stated roof area and PV input settings.'
        : 'Annual incoming horizontal solar energy, in kilowatt-hours per square metre per year. It is a regional resource estimate, not roof-specific shading.',
    };
  const description =
    means[id] ||
    'Values show ' +
      title.toLowerCase() +
      (u ? ' in ' + u : '') +
      '. Read the method and data source before comparing sites.';
  let lowLabel = 'Lower value',
    highLabel = 'Higher value';
  if (['access', 'isochrones', 'transit'].includes(id) && /min/.test(u)) {
    lowLabel = 'Closer · shorter walk';
    highLabel = 'Farther · longer walk';
  } else if (id === 'wind') {
    lowLabel = 'Sheltered flow';
    highLabel = 'Accelerated flow';
  } else if (['pedflow', 'carflow'].includes(id)) {
    lowLabel = 'Fewer modelled trips';
    highLabel = 'More modelled trips';
  } else if (id === 'syntax') {
    lowLabel = /mean.*depth/i.test(title + ' ' + u)
      ? 'Fewer direction changes'
      : 'Lower network measure';
    highLabel = /mean.*depth/i.test(title + ' ' + u)
      ? 'More direction changes'
      : 'Higher network measure';
  } else if (id === 'cycling') {
    lowLabel = /recorded provision/.test(u) ? 'Provision unrecorded' : 'Lower screened stress';
    highLabel = /recorded provision/.test(u) ? 'Provision tagged' : 'Higher screened stress';
  } else if (id === 'heat') {
    lowLabel = /°C/.test(u) ? 'Cooler surface' : 'Lower heat potential';
    highLabel = /°C/.test(u) ? 'Warmer surface' : 'Higher heat potential';
  } else if (id === 'noise') {
    lowLabel = 'Lower exposure';
    highLabel = 'Higher exposure';
  } else if (id === 'walkability') {
    lowLabel = 'Weaker walking support';
    highLabel = 'Stronger walking support';
  } else if (id === 'solar' || id === 'insolation') {
    lowLabel = 'Less solar exposure';
    highLabel = 'More solar exposure';
  }
  return { title, description, lowLabel, highLabel, unitLabel: u };
}
