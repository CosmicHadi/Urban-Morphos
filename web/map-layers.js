import { basemapColours } from './basemap-palette.js';
import { analysisPalettes } from './analysis-palettes.js';
// Independently implemented layer catalogue, based on the reference's visible UI.
import { layerVisuals } from './visual-tokens.js';
const make = (id, title, names, open = false) => ({
  id,
  title,
  open,
  visible: true,
  leaves: names.map(([key, name]) => ({
    id: id + '-' + key,
    key,
    name,
    visible: false,
    color: '#bbbbbb',
    stroke: '#777777',
    width: 1.2,
    opacity: 100,
    pattern: 'solid',
  })),
});
export function defaultLayerGroups() {
  const groups = [
    make(
      'base',
      'Base',
      [
        ['area', 'Area'],
        ['site', 'Site'],
        ['screen', 'Screen'],
      ],
      true,
    ),
    make('text', 'Text', [
      ['road', 'Road'],
      ['place', 'Place'],
      ['country', 'Country'],
      ['water', 'Water'],
      ['peak', 'Peak height'],
      ['airport', 'Airport'],
    ]),
    make('boundary', 'Boundary', [
      ['caption', 'Caption'],
      ['admin', 'Admin boundary'],
      ['country', 'Country'],
      ['state', 'State'],
      ['county', 'County'],
      ['district', 'District'],
      ['maritime', 'Maritime boundary'],
    ]),
    make('environment', 'Environment', [
      ['caption', 'Caption'],
      ['wind', 'Wind'],
      ['sunpath', 'Sun path'],
      ['view', 'View'],
      ['shadow', 'Shadow'],
      ['sunhours', 'Sunlight hours'],
      ['radiation', 'Solar radiation'],
      ['comfort', 'Thermal comfort'],
      ['sky', 'Sky view factor'],
      ['slope', 'Slope'],
      ['noise', 'Traffic noise'],
      ['congestion', 'Traffic congestion'],
      ['walkshed', 'Walkshed'],
      ['flood', 'Flood'],
      ['temperature', 'Surface temperature'],
      ['ndvi', 'Vegetation (NDVI)'],
      ['population', 'Population density'],
      ['trees', 'Trees'],
    ]),
    make('building-info', 'Building info', [
      ['caption', 'Caption'],
      ['use', 'Building use'],
      ['floors', 'Floors'],
      ['households', 'Households'],
      ['year', 'Year built'],
      ['far', 'FAR'],
      ['bcr', 'BCR'],
      ['height', 'Building height'],
      ['area', 'Footprint area'],
    ]),
    make('businesses', 'Businesses', [
      ['caption', 'Caption'],
      ['restaurants', 'Restaurants'],
      ['cafes', 'Cafés & bars'],
      ['retail', 'Retail'],
      ['personal', 'Personal services'],
      ['health', 'Health'],
      ['education', 'Education'],
      ['finance', 'Finance & real estate'],
      ['offices', 'Offices & professional'],
      ['hotels', 'Hotels'],
      ['culture', 'Culture & leisure'],
      ['automotive', 'Automotive'],
    ]),
    make('facilities', 'Facilities', [
      ['caption', 'Caption'],
      ['transit', 'Stops & stations'],
      ['education', 'Education'],
      ['health', 'Health'],
      ['culture', 'Culture'],
      ['worship', 'Worship'],
      ['civic', 'Civic'],
      ['leisure', 'Leisure'],
      ['vehicles', 'Vehicles'],
      ['sites', 'Sites'],
    ]),
    make('infrastructure', 'Infrastructure', [
      ['caption', 'Caption'],
      ['plants', 'Power plants'],
      ['generators', 'Generators'],
      ['substations', 'Substations'],
      ['towers', 'Transmission towers'],
      ['poles', 'Utility poles'],
      ['communication', 'Communication towers'],
      ['lines', 'Power lines'],
    ]),
    make('building', 'Building', [
      ['caption', 'Caption'],
      ['building', 'Building'],
    ]),
    make(
      'traffic',
      'Traffic',
      [
        ['hierarchy', 'Road hierarchy'],
        ['caption', 'Caption'],
        ['hd', 'HD road map'],
        ['tunnel', 'Tunnel'],
        ['ferry', 'Ferry'],
        ['elevated', 'Elevated road'],
        ['railbridge', 'Railway bridge'],
        ['tram', 'Tram'],
        ['subway', 'Subway'],
        ['bridgeline', 'Bridge line'],
        ['bridge', 'Bridge'],
        ['footbridge', 'Footbridge'],
        ['ramp', 'Ramp'],
        ['cycleway', 'Cycleway'],
        ['steps', 'Steps'],
        ['cable', 'Cable car / Lift'],
        ['railland', 'Railway land'],
        ['motorwayline', 'Motorway (line)'],
        ['motorway', 'Motorway'],
        ['roadline', 'Road (line)'],
        ['road', 'Road'],
        ['footpath', 'Footpath (line)'],
        ['railway', 'Railway'],
        ['runway', 'Runway'],
        ['pier', 'Pier'],
      ],
      true,
    ),
    make('cadastre', 'Cadastre', [
      ['caption', 'Caption'],
      ['parcel', 'Parcel'],
      ['zoning', 'Zoning'],
      ['category', 'Land category'],
      ['area', 'Parcel area'],
      ['value', 'Land value'],
      ['sale', 'Sale price'],
    ]),
    make('contour', 'Contour', [
      ['caption', 'Caption'],
      ['elevation', 'Elevation label (m)'],
      ['lines', 'Contour lines'],
      ['bathymetry', 'Bathymetric contours'],
      ['depth', 'Depth label (m)'],
    ]),
    make(
      'water',
      'Water',
      [
        ['caption', 'Caption'],
        ['canal', 'Canal'],
        ['stream', 'Stream'],
        ['riverline', 'River line'],
        ['drain', 'Drain'],
        ['pool', 'Swimming pool'],
        ['sea', 'Sea'],
        ['river', 'River'],
        ['lake', 'Lake'],
        ['pond', 'Pond'],
      ],
      true,
    ),
    make(
      'green',
      'Green',
      [
        ['tree', 'Trees'],
        ['caption', 'Caption'],
        ['woods', 'Woods'],
        ['grass', 'Grass'],
        ['farmland', 'Farmland'],
        ['wetland', 'Wetland'],
        ['sand', 'Sand'],
        ['glacier', 'Glacier'],
        ['national', 'National park'],
        ['protected', 'Protected area'],
        ['park', 'Park'],
        ['recreation', 'Recreation ground'],
        ['reserve', 'Nature reserve'],
        ['historic', 'Historic district'],
        ['cemetery', 'Cemetery'],
      ],
      true,
    ),
    make('background', 'Background', [
      ['satellite', 'Satellite'],
      ['default', 'Default'],
    ]),
  ];
  for (const g of groups)
    for (const l of g.leaves) {
      l.group = g.id;
      l.color =
        g.id === 'water'
          ? '#78a4b5'
          : g.id === 'green'
            ? '#9eae8e'
            : g.id === 'traffic'
              ? '#9b9996'
              : g.id === 'building'
                ? '#bdbdbd'
                : '#999999';
      l.visible = [
        'base-area',
        'base-site',
        'building-building',
        'traffic-road',
        'traffic-footpath',
        'water-sea',
        'water-river',
        'water-lake',
        'water-pond',
        'green-park',
        'green-woods',
        'green-grass',
        'background-default',
      ].includes(l.id);
    }
  for (const g of groups) for (const l of g.leaves) Object.assign(l, layerVisuals[l.id] || {});
  for (const g of groups)
    for (const l of g.leaves) {
      if (g.id === 'text' || l.key === 'caption') l.visible = false;
      if (g.id === 'building') {
        l.color = basemapColours.building;
        l.stroke = basemapColours.buildingEdge;
      }
      if (g.id === 'water') l.color = l.stroke = basemapColours.water;
      if (g.id === 'green')
        l.color = l.stroke =
          l.key === 'woods'
            ? basemapColours.wood
            : l.key === 'farmland'
              ? basemapColours.golf
              : basemapColours.park;
      if (g.id === 'traffic' && l.key !== 'hierarchy') l.color = l.stroke = basemapColours.road;
    }
  return groups;
}
export function numericAttribute(p, key) {
  const n = (v) =>
    (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) &&
    Number.isFinite(Number(v))
      ? Number(v)
      : null;
  if (key === 'height') return p.heightProxy ? null : n(p.displayHeight);
  if (key === 'floors') return n(p['building:levels']);
  if (key === 'households') return n(p['building:flats']);
  if (key === 'year') {
    const m = String(p.start_date || p['building:year'] || '').match(/^\d{4}/);
    return m ? Number(m[0]) : null;
  }
  if (key === 'area') return n(p.metrics?.area?.value);
  if (key === 'far') return n(p.far);
  if (key === 'bcr') return n(p.bcr);
  return null;
}
export function matchesLayer(layer, f) {
  const p = f.properties || {},
    k = layer.key,
    g = layer.group;
  if (k === 'caption') return false;
  if (g === 'building' || g === 'building-info')
    return (
      p.kind === 'building' &&
      f.geometry.type === 'Polygon' &&
      (g === 'building' || k === 'use' || numericAttribute(p, k) !== null)
    );
  if (g === 'traffic' && k === 'hierarchy') return !!p.highway && f.geometry.type === 'LineString';
  if (g === 'green' && k === 'tree') return p.natural === 'tree' && f.geometry.type === 'Point';
  if (g === 'traffic') {
    const h = p.highway || '',
      r = p.railway || '',
      bridge = p.bridge && p.bridge !== 'no';
    return k === 'road' || k === 'roadline'
      ? p.kind === 'road' &&
          ![
            'motorway',
            'motorway_link',
            'footway',
            'path',
            'pedestrian',
            'steps',
            'cycleway',
          ].includes(h)
      : k === 'motorway' || k === 'motorwayline'
        ? /motorway/.test(h)
        : k === 'footpath'
          ? ['footway', 'path', 'pedestrian'].includes(h)
          : k === 'tunnel'
            ? p.tunnel && p.tunnel !== 'no'
            : k === 'ferry'
              ? p.route === 'ferry'
              : k === 'elevated'
                ? p.kind === 'road' && bridge
                : k === 'railbridge'
                  ? r && bridge
                  : k === 'tram'
                    ? r === 'tram'
                    : k === 'subway'
                      ? r === 'subway'
                      : k === 'bridgeline' || k === 'bridge'
                        ? p.man_made === 'bridge'
                        : k === 'footbridge'
                          ? bridge && ['footway', 'path'].includes(h)
                          : k === 'ramp'
                            ? p.ramp === 'yes'
                            : k === 'cycleway'
                              ? h === 'cycleway'
                              : k === 'steps'
                                ? h === 'steps'
                                : k === 'cable'
                                  ? !!p.aerialway
                                  : k === 'railland'
                                    ? p.landuse === 'railway'
                                    : k === 'railway'
                                      ? r === 'rail'
                                      : k === 'runway'
                                        ? p.aeroway === 'runway' || p.aeroway === 'taxiway'
                                        : k === 'pier'
                                          ? p.man_made === 'pier'
                                          : false;
  }
  if (g === 'water')
    return k === 'canal'
      ? p.waterway === 'canal'
      : k === 'stream'
        ? p.waterway === 'stream'
        : k === 'riverline'
          ? p.waterway === 'river'
          : k === 'drain'
            ? ['drain', 'ditch'].includes(p.waterway)
            : k === 'pool'
              ? p.leisure === 'swimming_pool'
              : k === 'sea'
                ? p.water === 'sea' || p.natural === 'bay' || p.place === 'sea'
                : k === 'river'
                  ? p.water === 'river'
                  : k === 'lake'
                    ? p.kind === 'water' &&
                      !p.waterway &&
                      !['pond', 'sea', 'river', 'pool'].includes(p.water)
                    : k === 'pond'
                      ? p.water === 'pond'
                      : false;
  if (g === 'green')
    return k === 'woods'
      ? ['wood', 'forest'].includes(p.natural || p.landuse)
      : k === 'grass'
        ? ['grass', 'meadow', 'grassland'].includes(p.landuse || p.natural)
        : k === 'farmland'
          ? ['farmland', 'farmyard', 'orchard', 'vineyard'].includes(p.landuse)
          : k === 'wetland'
            ? p.natural === 'wetland'
            : k === 'sand'
              ? p.natural === 'sand' || p.natural === 'beach'
              : k === 'glacier'
                ? p.natural === 'glacier'
                : k === 'national'
                  ? p.boundary === 'national_park'
                  : k === 'protected'
                    ? p.boundary === 'protected_area'
                    : k === 'park'
                      ? p.leisure === 'park' || p.leisure === 'garden'
                      : k === 'recreation'
                        ? p.landuse === 'recreation_ground' || p.leisure === 'pitch'
                        : k === 'reserve'
                          ? p.leisure === 'nature_reserve'
                          : k === 'historic'
                            ? !!p.historic
                            : k === 'cemetery'
                              ? p.landuse === 'cemetery' || p.amenity === 'grave_yard'
                              : false;
  if (g === 'businesses') {
    const a = p.amenity || '',
      shop = p.shop || '',
      office = p.office || '';
    return k === 'restaurants'
      ? ['restaurant', 'fast_food', 'food_court'].includes(a)
      : k === 'cafes'
        ? ['cafe', 'bar', 'pub', 'biergarten'].includes(a)
        : k === 'retail'
          ? !!shop && !['hairdresser', 'beauty', 'car', 'car_repair'].includes(shop)
          : k === 'personal'
            ? ['hairdresser', 'beauty', 'laundry', 'dry_cleaning', 'massage'].includes(shop)
            : k === 'health'
              ? ['pharmacy', 'clinic', 'doctors', 'dentist', 'hospital'].includes(a)
              : k === 'education'
                ? ['school', 'university', 'college', 'kindergarten'].includes(a)
                : k === 'finance'
                  ? ['bank', 'atm'].includes(a) || ['estate_agent', 'financial'].includes(office)
                  : k === 'offices'
                    ? !!office
                    : k === 'hotels'
                      ? ['hotel', 'hostel', 'guest_house', 'motel'].includes(p.tourism)
                      : k === 'culture'
                        ? ['cinema', 'theatre', 'arts_centre'].includes(a)
                        : k === 'automotive'
                          ? ['car', 'car_repair', 'car_parts'].includes(shop) || a === 'fuel'
                          : false;
  }
  if (g === 'facilities') {
    const a = p.amenity || '';
    return k === 'transit'
      ? !!p.public_transport || p.highway === 'bus_stop' || p.railway === 'station'
      : k === 'education'
        ? ['school', 'university', 'college', 'library', 'kindergarten'].includes(a)
        : k === 'health'
          ? ['hospital', 'clinic', 'doctors', 'pharmacy'].includes(a)
          : k === 'culture'
            ? ['theatre', 'cinema', 'arts_centre'].includes(a) || p.tourism === 'museum'
            : k === 'worship'
              ? a === 'place_of_worship'
              : k === 'civic'
                ? [
                    'townhall',
                    'courthouse',
                    'police',
                    'fire_station',
                    'post_office',
                    'community_centre',
                  ].includes(a)
                : k === 'leisure'
                  ? !!p.leisure
                  : k === 'vehicles'
                    ? ['parking', 'fuel', 'bicycle_parking', 'charging_station'].includes(a)
                    : k === 'sites'
                      ? p.tourism === 'attraction' || !!p.historic
                      : false;
  }
  if (g === 'infrastructure')
    return k === 'plants'
      ? p.power === 'plant'
      : k === 'generators'
        ? p.power === 'generator'
        : k === 'substations'
          ? p.power === 'substation'
          : k === 'towers'
            ? p.power === 'tower'
            : k === 'poles'
              ? p.power === 'pole'
              : k === 'communication'
                ? p.man_made === 'communications_tower' || p.man_made === 'mast'
                : k === 'lines'
                  ? ['line', 'minor_line', 'cable'].includes(p.power)
                  : false;
  if (g === 'cadastre')
    return k === 'parcel'
      ? p.kind === 'parcel'
      : k === 'zoning'
        ? p.kind === 'zoning'
        : k === 'category'
          ? p.kind === 'parcel' && !!p.landuse
          : k === 'area'
            ? p.kind === 'parcel' && Number.isFinite(p.metrics?.area?.value)
            : k === 'value'
              ? p.kind === 'parcel' && p.land_value !== undefined
              : k === 'sale'
                ? p.kind === 'parcel' && p.sale_price !== undefined
                : false;
  if (g === 'contour') return p.kind === 'contour' && ['lines', 'elevation'].includes(k);
  if (g === 'boundary')
    return (
      p.boundary &&
      (['country', 'state', 'county', 'district'].includes(k)
        ? Number(p.admin_level) === { country: 2, state: 4, county: 6, district: 8 }[k]
        : k === 'maritime'
          ? p.maritime === 'yes'
          : true)
    );
  if (g === 'environment' && p.overlay === k) return true;
  if (g === 'environment' && k === 'trees') return p.natural === 'tree';
  return false;
}
// matchesLayer depends only on a layer's group/key and the feature itself, so the matching
// subset of one feature array is computed once and reused (layer tree, statistics, scenes).
// Like the map's displayFeatures cache, it assumes a loaded feature array is replaced, not
// edited in place; a changed length also invalidates it.
const layerMatchCache = new WeakMap();
export function layerMatches(features, layer) {
  let entry = layerMatchCache.get(features);
  if (!entry || entry.length !== features.length) {
    entry = { length: features.length, lists: new Map() };
    layerMatchCache.set(features, entry);
  }
  const key = layer.group + '|' + layer.key;
  if (!entry.lists.has(key)) entry.lists.set(key, features.filter((f) => matchesLayer(layer, f)));
  return entry.lists.get(key);
}
export const layerHasFeatures = (layer, features) => layerMatches(features, layer).length > 0;
export function layerRequirement(layer, features) {
  const id = layer.id;
  const methods = {
    'environment-comfort': 'A thermal-comfort method and meteorological inputs are required.',
    'environment-noise': 'Traffic, surface and acoustic-model inputs are required.',
    'environment-congestion': 'A live or observed traffic dataset is required.',
    'environment-flood': 'A locally applicable flood-hazard raster must be connected.',
    'environment-temperature': 'A selected surface-temperature scene must be connected.',
    'environment-ndvi': 'Red / near-infrared imagery and a scene date are required.',
    'environment-population': 'A dated population raster must be connected.',
    'environment-view': 'Choose an observation point and a validated visibility method.',
    'traffic-hd': 'A local HD road-map source must be connected.',
    'background-satellite':
      'An imagery provider with appropriate access and export rights must be connected.',
    'contour-lines': 'A contour dataset must be connected.',
    'contour-elevation': 'An elevation-label dataset must be connected.',
    'contour-bathymetry': 'Bathymetric contours must be connected.',
    'contour-depth': 'A depth dataset must be connected.',
  };
  if (methods[id] && !layerHasFeatures(layer, features)) return methods[id];
  if (layer.key === 'caption') return null;
  if (
    layer.group === 'building-info' &&
    !['use', 'caption'].includes(layer.key) &&
    !layerHasFeatures(layer, features)
  )
    return 'This attribute is not present in the loaded building data.';
  if (layer.group === 'cadastre' && !layerHasFeatures(layer, features))
    return 'Load local parcel or zoning geometry with this attribute.';
  if (
    layer.group === 'boundary' &&
    !['country', 'caption', 'admin'].includes(layer.key) &&
    !layerHasFeatures(layer, features)
  )
    return 'Load the corresponding administrative boundary dataset.';
  if (
    layer.group === 'text' &&
    ['country', 'peak', 'airport', 'water', 'place'].includes(layer.key) &&
    !features.some((f) => f.properties.name)
  )
    return 'Load named map features to display their labels.';
  return null;
}
export const palettes = analysisPalettes;
export function applyPalette(groups, palette) {
  const colors = palette.scene || palette.colors;
  for (const g of groups)
    for (const l of g.leaves) {
      l.swatch = null;
      l.swatchBorder = null;
      l.ramp = null;
      l.color =
        g.id === 'building' || g.id === 'building-info'
          ? colors[0]
          : g.id === 'traffic'
            ? colors[1]
            : g.id === 'water'
              ? colors[2]
              : g.id === 'green'
                ? colors[3]
                : colors[4];
    }
  return groups;
}
