// Catalogue facts are distinct from data loaded in the active study.
export const SOURCE_REVIEW_DATE = '2026-10-29';
export const sourceCategories = [
  ['buildings', 'Buildings'],
  ['geography', 'Geography'],
  ['environment', 'Environment'],
];
const gulf = ['dubai', 'abu-dhabi', 'doha', 'lusail-city', 'riyadh'];
const doc = (url) => ({ verification: 'Official documentation reviewed', evidence: url });
const blocked = {
  verification: 'Provider access blocked; screenshot/reference reviewed',
  evidence: null,
};
export const sourceCatalogue = [
  {
    id: 'esa-worldcover',
    title: 'ESA WorldCover — satellite land cover',
    categories: ['geography', 'environment'],
    cities: gulf,
    global: true,
    url: 'https://esa-worldcover.org/en/data-access',
    coverage: 'Global land; 2021 classification, source gaps possible',
    resolution: 'Native 10 m; app uses bounded clipped samples, labelled with analysis cell size',
    dataDate: '2021 v200',
    licence: 'CC BY 4.0; ESA/Copernicus attribution retained',
    integration: 'legacy',
    priority: 'Connected satellite surface-cover option',
    description:
      'Actual on-demand COG byte-range reads through the authenticated fixed-provider adapter. Tree/grass/built-up/bare/water classes. This is land cover, not residential/commercial zoning or an individual canopy survey. Selected Dubai boundary decoded successfully on 29 October 2026.',
    ...doc('https://esa-worldcover.org/en/data-access'),
  },
  {
    id: 'worldpop',
    title: 'WorldPop — boundary population estimate',
    categories: ['buildings', 'geography'],
    cities: gulf,
    global: true,
    url: 'https://api.worldpop.org/v2/',
    coverage: 'Global model coverage; provider-valid land polygons',
    resolution: '100 m source population model; boundary aggregate only',
    dataDate: '2025 model by default; provider data year retained',
    licence: 'CC BY 4.0 / WorldPop attribution; anonymous API quota applies',
    integration: 'legacy',
    priority: 'Automatic population fallback when building counts are absent',
    description:
      'Connected no-key polygon aggregation, fetched only for Residents/Density when supplied counts are absent. Source total is not redistributed to buildings or presented as a census. Real small Dubai polygon returned a supported estimate during source review.',
    ...doc('https://api.worldpop.org/v2/'),
  },
  {
    id: 'modis-lst',
    title: 'NASA MODIS / ORNL — satellite surface temperature',
    categories: ['environment'],
    cities: gulf,
    global: true,
    url: 'https://modis.ornl.gov/data/modis_webservice.html',
    coverage: 'Global land with supported clear-sky pixels; clouds and product gaps remain',
    resolution: 'Approximately 1 km MOD11A2 eight-day composite',
    dataDate: 'Latest supported composite at/before study date; actual date retained',
    licence: 'NASA open Earth-science data; ORNL DAAC dataset/service citation',
    integration: 'legacy',
    priority: 'Connected satellite fallback for surface-temperature mode',
    description:
      'Fetches a bounded subset only for the selected heat tool; fill/poor-quality samples are excluded and pixel footprints clipped to boundary. Daytime surface temperature is not pedestrian air temperature, thermal comfort or an urban–rural anomaly. Dubai source payload source-confirmed, including QA bands.',
    ...doc('https://modis.ornl.gov/data/modis_webservice.html'),
  },
  {
    id: 'angular-syntax',
    title: 'Independent angular segment space syntax',
    categories: ['geography'],
    cities: gulf,
    global: true,
    url: 'https://github.com/SpaceGroupUCL/depthmapX/blob/master/docs/howdoi.md',
    coverage: 'Computed from the selected eligible street graph',
    resolution: 'Directed segments; bounded to 400 retained segments',
    dataDate: 'Current supplied street geometry and selected metric radius',
    licence:
      'Independent implementation of published equations; original depthmapX code not copied',
    integration: 'legacy',
    priority: 'Computed NAIN / NACH / mean angular depth',
    description:
      'Worker computes angular turns and directed route depth, then published normalisations. Not a downloadable OSM attribute or relabelled metric closeness. Zero total depth leaves integration undefined; independent segmentation/tie conventions and boundary effects are disclosed.',
    ...doc('https://github.com/SpaceGroupUCL/depthmapX/blob/master/docs/howdoi.md'),
  },
  {
    id: 'osm',
    title: 'OpenStreetMap geometry & pedestrian network',
    categories: ['buildings', 'geography'],
    cities: gulf,
    url: 'https://www.openstreetmap.org/copyright',
    coverage: 'Global; local completeness varies',
    resolution: 'Individual mapped features',
    dataDate: 'Per-feature edit timestamps where supplied; acquisition date recorded separately',
    licence: 'ODbL; attribution required',
    integration: 'connected',
    priority: 'Primary live geometry',
    description:
      'Footprints, building parts, tagged heights, roads, mapped land, water and walking access. Live refresh bypasses bundled snapshots and the seven-day browser cache. Map freshness is not a survey-quality guarantee.',
    ...doc('https://wiki.openstreetmap.org/wiki/API_v0.6'),
  },
  {
    id: 'overture',
    title: 'Overture Maps — buildings, transportation & base',
    categories: ['buildings', 'geography'],
    cities: gulf,
    url: 'https://docs.overturemaps.org/guides/buildings/',
    coverage: 'Global; inspect local feature sources',
    resolution: 'Vector footprints / parts / network',
    dataDate: '2026-10-21.0 is the newest release listed in the live STAC checked 28 October 2026',
    licence: 'Buildings: ODbL. Review licence/attribution for each other theme.',
    integration: 'import',
    priority: 'Preferred footprint gap-fill candidate',
    description:
      'Monthly conflated data, prioritising OSM and adding other open/ML sources. Footprint imagery date and height source can differ from release date. Do not blindly merge with OSM: overlapping buildings and parts must be reconciled. GeoJSON import is available; a direct GeoParquet feed is not connected.',
    ...doc(
      'https://raw.githubusercontent.com/OvertureMaps/docs/main/docs/guides/buildings/index.mdx',
    ),
  },
  {
    id: 'microsoft-buildings',
    title: 'Microsoft Global ML Building Footprints',
    categories: ['buildings'],
    cities: gulf,
    url: 'https://github.com/microsoft/GlobalMLBuildingFootprints',
    coverage: '225 regions in current documentation; inspect coverage tiles for the chosen site',
    resolution: 'ML-derived roofprints; height only where supplied',
    dataDate: 'Official README reports global refresh 2026-08-13; imagery dates vary',
    licence: 'CDLA Permissive 2.0',
    integration: 'reference',
    priority: 'Alternative footprint source',
    description:
      'Useful where OSM is sparse. Heights are estimates, not surveyed measurements; -1 means missing. Footprint confidence is not height confidence. Recent height additions in other countries do not establish Gulf height coverage.',
    ...doc('https://raw.githubusercontent.com/microsoft/GlobalMLBuildingFootprints/main/README.md'),
  },
  {
    id: 'local-authorities',
    title: 'Local authoritative heights, parcels & land records',
    categories: ['buildings'],
    cities: gulf,
    url: 'https://www.dubaipulse.gov.ae/',
    coverage: 'Selected municipality / city only',
    resolution: 'Dataset-dependent; potentially survey or cadastral geometry',
    dataDate: 'Dataset-specific; current site datasets not source-confirmed',
    licence: 'Dataset-specific; access and redistribution must be checked',
    integration: 'reference',
    priority: 'Preferred when openly available and audited',
    description:
      'Use local municipal records for heights, canyon edges, year built and parcels where legally accessible. The US assessor/county sources in the reference do not cover Gulf cities. Country portals below are discovery links, not loaded records.',
    ...blocked,
  },
  {
    id: 'us-city-heights',
    title: 'US city / county heights & assessor records',
    categories: ['buildings'],
    cities: [],
    url: 'https://sitedia.app/us/data',
    coverage: 'Listed US cities / counties only',
    resolution: 'Record / building / parcel dependent',
    dataDate: 'Varies by jurisdiction; not a Gulf dataset',
    licence: 'Each jurisdiction has separate terms',
    integration: 'out-of-coverage',
    priority: 'Reference only',
    description:
      'Includes the city/county sources and Cook County building records in the screenshot. They cannot provide local Gulf heights, year built, parcels or land use.',
    ...blocked,
  },
  {
    id: 'usgs3dep',
    title: 'USGS 3DEP elevation / lidar',
    categories: ['buildings', 'geography'],
    cities: [],
    url: 'https://www.usgs.gov/3d-elevation-program',
    coverage: 'United States and covered territories',
    resolution: 'Product-dependent lidar / elevation',
    dataDate: 'Survey year varies',
    licence: 'Review product metadata / USGS terms',
    integration: 'out-of-coverage',
    priority: 'Not a Gulf height source',
    description:
      'Sitedia-derived US lidar heights are not a downloadable global height service. Do not substitute US 3DEP coverage for Gulf building or terrain data.',
    ...blocked,
  },
  {
    id: 'openfreemap',
    title: 'OpenFreeMap — Positron / Liberty',
    categories: ['buildings', 'geography'],
    cities: gulf,
    url: 'https://openfreemap.org/quick_start/',
    coverage: 'Global map context',
    resolution: 'Vector basemap tiles; zoom-dependent',
    dataDate: 'Provider-managed updates; not source-feature acquisition dates',
    licence: 'Retain OpenFreeMap / OpenMapTiles / OSM attribution',
    integration: 'reference',
    priority: 'Basemap context',
    description:
      'The map attempts OpenFreeMap vector context, with OpenStreetMap raster context as a fallback if the vector endpoint is unavailable. A basemap is not a building-attribute download.',
    ...blocked,
  },
  {
    id: 'nominatim',
    title: 'Nominatim geocoding',
    categories: ['geography'],
    cities: gulf,
    url: 'https://nominatim.org/release-docs/latest/api/Search/',
    coverage: 'Global OSM-derived location search',
    resolution: 'Search result, not survey geometry',
    dataDate: 'Provider index; no universal observation date',
    licence: 'ODbL data and public-server usage policy',
    integration: 'connected-search',
    priority: 'Location search',
    description:
      'Button-triggered, cached name search or direct coordinates. No bulk requests or autocomplete. A search result does not establish dataset completeness.',
    ...blocked,
  },
  {
    id: 'terrarium',
    title: 'Mapzen / AWS Terrain Tiles — Terrarium',
    categories: ['geography'],
    cities: gulf,
    url: 'https://registry.opendata.aws/terrain-tiles/',
    coverage: 'Global mixed-source terrain',
    resolution: 'Source-dependent; raster tile zoom is not native measurement resolution',
    dataDate: 'Mixed survey years; updated based on community feedback',
    licence: 'Underlying source attribution varies',
    integration: 'legacy',
    priority: 'Existing terrain context',
    description:
      'The on-demand terrain sampler decodes Terrarium heights. These are global mixed-source tiles, not exclusively USGS 3DEP. Not street-canyon survey geometry or guaranteed recent bare-earth data.',
    ...doc(
      'https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/terrain-tiles.yaml',
    ),
  },
  {
    id: 'copdem',
    title: 'Copernicus DEM GLO-30 / GLO-90',
    categories: ['geography'],
    cities: gulf,
    url: 'https://registry.opendata.aws/copernicus-dem/',
    coverage: 'GLO-90 worldwide; GLO-30 public coverage has some withheld tiles',
    resolution: '30 m / 90 m digital surface model',
    dataDate: 'AWS registry specifies Copernicus DEM 2021 release; tile availability may change',
    licence: 'Copernicus DEM licence; required attribution',
    integration: 'reference',
    priority: 'Additional terrain comparison source',
    description:
      'A documented alternative for regional elevation checks. It includes buildings/vegetation: DSM is not bare-earth DTM and cannot resolve pedestrian slopes or supply individual building heights. Not automatically newer or more accurate than local surveys.',
    ...doc(
      'https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/copernicus-dem.yaml',
    ),
  },
  {
    id: 'gedtm30',
    title: 'GEDTM30 — global elevation / terrain',
    categories: ['geography'],
    cities: gulf,
    url: 'https://codeberg.org/openlandmap/GEDTM30',
    coverage: 'Global product candidate; inspect actual tile coverage',
    resolution: '30 m nominal product; review current specification',
    dataDate: 'GitHub repository now redirects to Codeberg; current dataset release not documented',
    licence: 'Current data licence must be source-confirmed before use',
    integration: 'reference',
    priority: 'Evaluate before adoption',
    description:
      'Updated the reference to the project’s new Codeberg home. The current release, terrain model, validation and licence could not be checked because the provider is blocked. Not treated as a source-confirmed improvement.',
    ...doc('https://raw.githubusercontent.com/openlandmap/GEDTM30/main/README.md'),
  },
  {
    id: 'ngi-topography',
    title: 'NGI Digital Topographic Map 1:5,000',
    categories: ['geography'],
    cities: [],
    url: 'https://map.ngii.go.kr/',
    coverage: 'Republic of Korea',
    resolution: '1:5,000 mapping product',
    dataDate: 'Sheet / survey dependent; not checked live',
    licence: 'NGI product-specific terms',
    integration: 'out-of-coverage',
    priority: 'Reference only',
    description:
      'National topography in the reference screenshot. Not a source for Dubai, Abu Dhabi, Doha, Lusail or Riyadh.',
    ...blocked,
  },
  {
    id: 'ngi-road',
    title: 'NGI HD Road Map',
    categories: ['geography'],
    cities: [],
    url: 'https://map.ngii.go.kr/ms/pblictn/preciseRoadMap.do',
    coverage: 'Republic of Korea',
    resolution: 'Detailed road mapping where provided',
    dataDate: 'Dataset / survey dependent',
    licence: 'NGI product-specific terms',
    integration: 'out-of-coverage',
    priority: 'Reference only',
    description:
      'Does not establish Gulf road widths, street edges or pedestrian-surface geometry.',
    ...blocked,
  },
  {
    id: 'gsi-dem',
    title: 'GSI elevation tiles — DEM10B',
    categories: ['geography'],
    cities: [],
    url: 'https://maps.gsi.go.jp/development/ichiran.html',
    coverage: 'Japan',
    resolution: '10 m product where available',
    dataDate: 'Tile / survey dependent',
    licence: 'GSI usage terms and attribution',
    integration: 'out-of-coverage',
    priority: 'Reference only',
    description:
      'Japan-specific elevation source; not applicable to the selected Gulf study cities.',
    ...blocked,
  },
  {
    id: 'esri-imagery',
    title: 'Esri World Imagery',
    categories: ['geography'],
    cities: gulf,
    url: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
    coverage: 'Global mosaic; resolution and date vary',
    resolution: 'Tile / contributor dependent',
    dataDate: 'Tile-level imagery capture dates must be checked',
    licence: 'Esri / contributor service terms; no blanket export permission specified',
    integration: 'reference',
    priority: 'Visual audit context only',
    description:
      'Potential context imagery, not automatically reusable analytical/export data. No automatic scraping, offline download or extraction is implemented.',
    ...blocked,
  },
  {
    id: 'naip',
    title: 'USDA NAIP aerial imagery',
    categories: ['geography'],
    cities: [],
    url: 'https://www.fsa.usda.gov/resources/programs/aerial-photography/imagery-programs/naip-imagery',
    coverage: 'Covered United States areas',
    resolution: 'Acquisition-dependent aerial imagery',
    dataDate: 'State / survey year varies',
    licence: 'Review source imagery metadata',
    integration: 'out-of-coverage',
    priority: 'Reference only',
    description:
      'The Sitedia aerial/tree source is US-specific. It is not Gulf aerial imagery or a global urban canopy inventory.',
    ...blocked,
  },
  {
    id: 'epw',
    title: 'EPW / TMYx — Climate.OneBuilding',
    categories: ['environment'],
    cities: gulf,
    url: 'https://climate.onebuilding.org/',
    coverage:
      'Bundled stations for Dubai, Abu Dhabi, Doha and Riyadh; nearest Doha station for Lusail',
    resolution: 'Station / representative typical-year hourly series',
    dataDate: 'Bundled files: TMYx 2011–2025; newer station releases not source-confirmed',
    licence: 'Retain file/station/provider credit; review redistribution terms',
    integration: 'bundled-weather',
    priority: 'Retain for seasonal climate context',
    description:
      'Typical-year weather is not current weather or a measured street microclimate. A newer historical/forecast API does not replace TMY methodology. Station distance, period and acquisition date must stay explicit.',
    ...blocked,
  },
  {
    id: 'era5',
    title: 'ECMWF ERA5 / ERA5-Land via Open-Meteo',
    categories: ['environment'],
    cities: gulf,
    url: 'https://open-meteo.com/en/docs/historical-weather-api',
    coverage: 'Global model grids',
    resolution: 'ERA5 ~0.25°; ERA5-Land ~0.1° product context',
    dataDate: 'Query-specific historical period; complete-year 2025 remains supported',
    licence: 'Data CC BY 4.0; free hosted API is for non-commercial use',
    integration: 'legacy',
    priority: 'Supplementary actual-year context',
    description:
      'Live historical API successfully checked for Dubai, 1–2 October 2026. The historical loader requests ERA5, not ERA5-Land. Near-surface model wind is not a validated street-canyon flow simulation.',
    ...doc('https://raw.githubusercontent.com/open-meteo/open-meteo/main/README.md'),
  },
  {
    id: 'cams',
    title: 'ECMWF CAMS via Open-Meteo',
    categories: ['environment'],
    cities: gulf,
    url: 'https://open-meteo.com/en/docs/air-quality-api',
    coverage: 'Global / regional atmospheric model domains',
    resolution: 'Model-dependent, regional scale',
    dataDate: 'Model run / forecast / archive dependent; not source-confirmed here',
    licence: 'Provider attribution and API terms must be checked',
    integration: 'reference',
    priority: 'Optional atmospheric context',
    description:
      'Air-quality/atmospheric composition context. Not wind CFD, shade geometry, measured cooling or a substitute for meteorological boundary conditions.',
    ...blocked,
  },
  {
    id: 'landsat',
    title: 'Landsat 8/9 Collection 2 Level-2',
    categories: ['environment', 'geography'],
    cities: gulf,
    url: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2',
    coverage: 'Global scenes; scene quality varies',
    resolution: '30 m product grid; thermal measurement has coarser native resolution',
    dataDate:
      'Scene capture date and processing version must be selected; USGS catalogue adds scenes daily',
    licence: 'USGS data unrestricted with source credit; review access-service terms',
    integration: 'reference',
    priority: 'Regional surface / land-cover context',
    description:
      'Use surface-reflectance and surface-temperature quality masks. Land-surface temperature is not pedestrian air temperature, UTCI or measured cooling. No scene has been loaded into the site.',
    ...doc(
      'https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/usgs-landsat.yaml',
    ),
  },
  {
    id: 'sentinel2',
    title: 'Sentinel-2 Collection 1 Level-2A',
    categories: ['environment', 'geography'],
    cities: gulf,
    url: 'https://earth-search.aws.element84.com/v1/collections/sentinel-2-c1-l2a',
    coverage: 'Global land scenes; inspect clouds, date and tile',
    resolution: '10 / 20 / 60 m, depending on band',
    dataDate: 'Rolling scene acquisition; collection and scene dates must be pinned',
    licence: 'Copernicus Sentinel legal notice; provider attribution',
    integration: 'reference',
    priority: 'Preferred open vegetation/land-cover imagery candidate',
    description:
      'Added the current Collection 1 Earth Search access path documented by the AWS registry, alongside the supplied Planetary Computer reference. Appropriate for regional vegetation context, not individual sidewalk or tree geometry.',
    ...doc(
      'https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/sentinel-2-l2a-cogs.yaml',
    ),
  },
  {
    id: 'chmv2',
    title: 'WRI / Meta High Resolution Canopy Height v2',
    categories: ['environment'],
    cities: gulf,
    url: 'https://registry.opendata.aws/dataforgood-fb-forestsv2/',
    coverage: 'Global product; inspect local tiles and model quality',
    resolution: 'High-resolution ML canopy-height maps; inspect tile metadata',
    dataDate:
      'Registry cites 2026 CHMv2; source imagery dates vary and observation-date GeoJSON is supplied',
    licence: 'CC BY 4.0; preserve WRI / Meta / imagery credit',
    integration: 'reference',
    priority: 'Preferred canopy-height evaluation candidate',
    description:
      'Corrected the catalogue link to the current official registry entry. This is modelled vegetation height, not building height or an audited species-specific urban-tree model. Do not add it as building-only shade occlusion without a separate agreed method.',
    ...doc(
      'https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/dataforgood-fb-forestsv2.yaml',
    ),
  },
  {
    id: 'flood',
    title: 'JRC / CEMS GloFAS river flood hazard',
    categories: ['environment'],
    cities: gulf,
    url: 'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/CEMS-GLOFAS/flood_hazard/',
    coverage: 'Mapped river-flood domains; local applicability must be checked',
    resolution: 'Product-specific regional hazard grid',
    dataDate: 'Screenshot names v2.1.2; current release not source-confirmed',
    licence: 'Inspect product licence, citation and return periods',
    integration: 'reference',
    priority: 'Optional risk context',
    description:
      'River-flood hazard is not an urban storm-drain, coastal flood or street-level pluvial flood model. No local engineering claim or live hazard layer is implied.',
    ...blocked,
  },
  {
    id: 'computed-environment',
    title: 'Solar / sky-view / thermal outputs in the reference',
    categories: ['environment'],
    cities: gulf,
    url: 'https://sitedia.app/us/data',
    coverage: 'Derived results, not a transferable raw dataset',
    resolution: 'Depends on geometry, sampling and physical method',
    dataDate: 'Depends on the chosen inputs and simulation period',
    licence: 'Reference outputs/code not specified reusable',
    integration: 'method-required',
    priority: 'Calculate independently',
    description:
      'Existing solar/sky-view code is a preliminary approximation. Seasonal pedestrian shade, duration maps and validated thermal comfort require their own agreed methods and validation; refreshing source data does not implement them.',
    ...blocked,
  },
];
export function applicableSources(category, city, { includeOutside = false } = {}) {
  return sourceCatalogue.filter(
    (s) =>
      s.categories.includes(category) && (includeOutside || s.global || s.cities.includes(city)),
  );
}
export function sourceState(source, { metadata = {}, liveBasemap = false } = {}) {
  if (source.id === 'osm' && metadata.sourceId === 'osm')
    return {
      code: 'loaded',
      label:
        metadata.acquisitionMode === 'live-osm'
          ? 'LOADED · LIVE OSM ACQUISITION'
          : metadata.acquisitionMode === 'cache'
            ? 'LOADED · DATED BROWSER CACHE'
            : 'LOADED · DATED SNAPSHOT',
    };
  if (source.id === 'nominatim')
    return { code: 'connected', label: 'SEARCH CONNECTED · NO GEOMETRY DATASET' };
  if (source.integration === 'out-of-coverage')
    return { code: 'outside', label: 'OUTSIDE SELECTED CITIES’ COVERAGE' };
  if (source.integration === 'method-required')
    return { code: 'method', label: 'REQUIRES INDEPENDENT METHOD' };
  if (source.integration === 'bundled-weather')
    return { code: 'available', label: 'BUNDLED · NOT LOADED IN THIS PROCESS' };
  if (source.integration === 'legacy')
    return { code: 'available', label: 'ON-DEMAND MODULE · NOT LOADED' };
  if (source.integration === 'import')
    return { code: 'import', label: 'GEOJSON IMPORT · LIVE FEED NOT CONNECTED' };
  return { code: 'reference', label: 'CATALOGUE REFERENCE · NOT LOADED' };
}
