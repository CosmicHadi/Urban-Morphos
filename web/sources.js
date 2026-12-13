export const sourcesForCity = {
  dubai: [
    [
      'Dubai Municipality / Dubai Pulse',
      'https://www.dubaipulse.gov.ae/',
      'Building, planning and land records where openly licensed. Not automatically loaded; cadastral/zoning claims remain No Data.',
    ],
    [
      'UAE climate files',
      'https://climate.onebuilding.org/WMO_Region_2_Asia/ARE_United_Arab_Emirates/',
      'EPW/TMYx regional climate; requires station/file selection.',
    ],
  ],
  'abu-dhabi': [
    [
      'Abu Dhabi Spatial Data Infrastructure',
      'https://www.sdi.abudhabi.ae/',
      'Authoritative geospatial reference; restricted layers require permission and are not scraped.',
    ],
    [
      'UAE climate files',
      'https://climate.onebuilding.org/WMO_Region_2_Asia/ARE_United_Arab_Emirates/',
      'Regional EPW climate.',
    ],
  ],
  doha: [
    [
      'Qatar Open Data',
      'https://www.data.gov.qa/',
      'Official local datasets; cadastral and zoning geometry must be supplied if not openly available.',
    ],
  ],
  'lusail-city': [
    [
      'Qatar Open Data',
      'https://www.data.gov.qa/',
      'Official regional statistics and accessible spatial datasets.',
    ],
  ],
  riyadh: [
    [
      'Saudi Open Data',
      'https://open.data.gov.sa/',
      'Official local statistics and accessible planning data; no specified zoning or parcel data.',
    ],
  ],
};
export const commonSources = [
  [
    'EPW typical-year weather',
    'https://climate.onebuilding.org/',
    'Bundled TMYx 2011–2025 station files; Lawrie & Crawley / NOAA ISD + ERA5 radiation. Not current site weather.',
  ],
  [
    'OpenFreeMap basemaps',
    'https://openfreemap.org/quick_start/',
    'Positron / Liberty vector styles. © OpenFreeMap / OpenMapTiles and © OpenStreetMap contributors.',
  ],
  [
    'OpenStreetMap geometry',
    'https://www.openstreetmap.org/copyright',
    'Footprints, building parts, roads, amenities, mapped vegetation and water / ODbL. Separate from the basemap provider.',
  ],
  [
    'Overture Maps buildings',
    'https://docs.overturemaps.org/guides/buildings/',
    'Global footprint gap-fill candidate; buildings are ODbL. Official calendar lists October 2026, but latest STAC release must be source-confirmed. GeoJSON import only; do not double-count overlapping OSM buildings.',
  ],
  [
    'Global terrain tiles',
    'https://registry.opendata.aws/terrain-tiles/',
    'Global mixed-source terrain, not exclusively USGS 3DEP. Survey years vary. Retained optional terrain module, not a street-level height survey.',
  ],
  [
    'Open-Meteo ERA5',
    'https://open-meteo.com/en/docs/historical-weather-api',
    'Free non-commercial regional reanalysis, not a site weather station; optional 2025 annual wind/temperature summaries.',
  ],
];
