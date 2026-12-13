# Free environmental data expansion

Checked 29 October 2026 against primary provider documentation. SOURCE = official documentation/catalogue; PARTIAL = endpoint documented but this session did not establish successful browser CORS/data retrieval. No source implies complete coverage or engineering accuracy. Research only; no code changed.

## Practical acquisition order

| Layer | First useful source | Legitimate fallback | Output identity |
|---|---|---|---|
| Land surface temperature | Cloud/quality-filtered Landsat Collection 2 Level-2 | MODIS MOD11A2 regional pixel/composite | Satellite-derived surface °C, acquisition date; never pedestrian air temperature |
| Trees/green | Local authority canopy polygons when licensed; mapped OSM trees/parks | ESA WorldCover tree/grass/shrub classes; Sentinel-2 NDVI | Classified tree-cover/vegetation area, not individual crowns or three-tree facade visibility |
| Solar resource | Geographically relevant EPW with radiation | ERA5 complete year; NASA POWER; server-side PVGIS | Regional horizontal irradiation, not measured roof yield |
| Rain/snow/wind/humidity | Nearby quality-controlled station/EPW | Open-Meteo ERA5; NASA POWER for supported variables | Regional observed or reanalysis series, explicitly distinguished |
| Terrain | Local public DTM/LiDAR where available | Copernicus DEM or SRTM/Mapzen | Coarse elevation; not measured kerbs/drains |
| Noise | Licensed local observations or official strategic maps | Explicit geometry-only proximity indicator | Keep observed dB, modelled strategic dB, and unitless screening separate |

All acquisition should be lazy per selected tool, cached by source/version/tile/date, clipped to site, and cancellable. A missing observation can become a clearly named alternative analysis; it must not silently become a fabricated observation.

## Immediately implementable anonymous services

### 1. Regional climate — Open-Meteo (SOURCE)

[Historical API](https://open-meteo.com/en/docs/historical-weather-api), [pricing/terms](https://open-meteo.com/en/pricing), [official OpenAPI](https://github.com/open-meteo/open-meteo/blob/main/openapi/historical-weather.yml).

`GET https://archive-api.open-meteo.com/v1/archive?latitude=25.2&longitude=55.3&start_date=2025-01-01&end_date=2025-12-31&models=era5&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,rain,snowfall,snow_depth,shortwave_radiation,diffuse_radiation&wind_speed_unit=ms&timezone=UTC`

No account/key for noncommercial free API; 10,000 calls/day and no uptime guarantee. CC BY 4.0 data attribution; commercial hosted API use needs a paid licence or an alternative/self-hosted route. ERA5 global 0.25°, hourly, 1940 onward, about five days delay; ERA5-Land 0.1°/1950 onward has different variable availability. Global includes UAE. Wind is 10m model wind; rain/precipitation hourly sums mm, snowfall cm, snow depth m; radiation preceding-hour mean W/m². Preserve returned units and nulls; aggregate complete years rather than extrapolate missing radiation. This is reanalysis, not an urban sensor field.

### 2. NASA POWER — independent climate/solar fallback (SOURCE/PARTIAL)

[Official request examples](https://power.larc.nasa.gov/docs/tutorials/service-data-request/api/), [API documentation](https://power.larc.nasa.gov/api/pages/), [NASA description](https://power.larc.nasa.gov/resources/power-one-pager.pdf).

`GET https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN,T2M,WS10M,PRECTOTCORR&community=RE&longitude=55.3&latitude=25.2&start=20250101&end=20251231&format=JSON`

Hourly equivalent is `/api/temporal/hourly/point`; request manageable periods. Public no-key requests are documented; NASA makes these products freely available. Global including UAE; coarse satellite-derived/model meteorological grids, with resolution/time availability varying by parameter/product. Read returned parameter units, source metadata and fill value (commonly −999), rather than assuming Open-Meteo units. In particular daily solar energy is not hourly irradiance. POWER temperature/skin-temperature model products are not a substitute for spatially resolved satellite LST. At most five concurrent requests per NASA tutorial; our adapter should use fewer. Exact CORS and requested-variable runtime response remain to be checked before enabling browser fetch.

### 3. Actual surface-temperature observations — Landsat (SOURCE/PARTIAL)

[USGS product/scaling/limitations](https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature), [public Microsoft access policy](https://planetarycomputer.microsoft.com/docs/), [live collection JSON](https://planetarycomputer.microsoft.com/api/stac/v1/collections/landsat-c2-l2), [STAC search tutorial](https://stacspec.org/en/tutorials/reading-stac-planetary-computer/).

Anonymous catalogue: `GET https://planetarycomputer.microsoft.com/api/stac/v1/search?collections=landsat-c2-l2&bbox=55.2,25.1,55.3,25.2&datetime=2025-01-01T00:00:00Z/2025-12-31T23:59:59Z&limit=10`.

Inspect item assets (thermal band, QA pixel, temperature QA), projection and scale metadata; use public asset URLs and documented anonymous short-lived SAS signing when required. No user account; anonymous reads throttled. USGS products have unrestricted reuse; collection JSON's generic `license: proprietary` is contradicted by its explicit Public Domain licence link and USGS product policy—record the latter rather than invent a restrictive USGS licence.

Global scene-based archive from 1982, Landsat8 from April2013/Landsat9 February2022 onward, including UAE where valid scenes exist. Delivered30m grid; thermal sensor footprint is coarser. Decode DN×0.00341802+149 K, then subtract273.15°C; DN0 is fill. Reject clouds/shadows and unsuitable QA; ASTER emissivity gaps can persist. Use a COG reader in Worker with HTTP Range, reproject pixels, clip to boundary, cache dated raster. Return acquisition/clear-pixel coverage. This is retrieved surface temperature; cloud gaps, overpass timing and emissivity uncertainty remain. It cannot establish a heat-island anomaly without a comparable rural/reference acquisition.

### 4. Coarser LST without downloading imagery — ORNL TESViS (SOURCE/PARTIAL)

[Official JSON REST API](https://modis.ornl.gov/data/modis_webservice.html), [NASA MOD11A2.061 specification](https://www.earthdata.nasa.gov/data/catalog/lpcloud-mod11a2-061).

Discover exact current product/band names rather than hard-code a retired version:

`GET https://modis.ornl.gov/rst/api/v1/products`

`GET https://modis.ornl.gov/rst/api/v1/MOD11A2/bands`

`GET https://modis.ornl.gov/rst/api/v1/MOD11A2/dates?latitude=25.2&longitude=55.3`

`GET https://modis.ornl.gov/rst/api/v1/MOD11A2/subset?latitude=25.2&longitude=55.3&startDate=A2025001&endDate=A2025001&kmAboveBelow=2&kmLeftRight=2`

`Accept: application/json`; use discovered product identifier if changed. Up to10 composite dates/request. MOD11A2 is global land1km8-day average, 2000 onward, day/night bands plus QA; unrestricted EOSDIS reuse with citation. Scale0.02K; convert to°C and mask fill0/QC failures. Label coarse composite/date explicitly; a500m-radius site may contain only a few independent observations. Never interpolate that into invented30m measurements. Direct Earthdata bulk files can require free Earthdata Login; the documented synchronous ORNL subset endpoint does not ask for credentials. CORS/runtime availability unverified here.

### 5. Green/tree cover — ESA WorldCover (SOURCE/PARTIAL)

[Official access/licence](https://esa-worldcover.org/en/data-access), [manual](https://worldcover2021.esa.int/data/docs/WorldCover_PUM_V2.0.pdf), [public collection](https://planetarycomputer.microsoft.com/api/stac/v1/collections/esa-worldcover).

Anonymous Dubai tile: `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N24E054_Map.tif`.

Use3° tile southwest corner (floor latitude/longitude to multiple3), explicit N/S/E/W naming. Public AWS no-sign-request; CC BY4.0 attribution required. Global land including UAE,10m classified pixels for2020/2021;2021v200 algorithm differs from2020v100, so naive change differences are unsafe. Class10 trees,20 shrubs,30 grass,40 crop,50 built,60 bare,70 snow/ice,80 water,90 wetland,95 mangrove,100 moss/lichen. Worker COG window read and area-weighted site clipping are feasible; WMS is presentation RGB and unsuitable for analytical classification. WorldCover class10 is a categorical tree-cover estimate, not crown delineation/canopy closure%. Can support a separately labelled2021 tree-cover proportion, never assert current30% neighborhood canopy compliance or visible3trees. Composite NDVI is also available but indicates vegetation greenness, not trees alone.

### 6. Terrain — bounded anonymous alternatives (SOURCE/PARTIAL)

[OpenTopoData datasets/limits](https://www.opentopodata.org/), [API](https://www.opentopodata.org/api/), [SRTM](https://www.opentopodata.org/datasets/srtm/).

`GET https://api.opentopodata.org/v1/srtm30m,aster30m,mapzen?locations=25.2,55.3|25.201,55.301`

Provider returns first non-null value per point; max100locations/request,1request/second,1000calls/day. SRTM30/90m covers roughly60°N–56°S (UAE included); ASTER/Mapzen alternatives extend coverage but have their own artefacts/voids. Public test API no key; software MIT is not a blanket data licence—preserve dataset-specific attribution. Cache grids, throttle, and expose native source/resolution.

[Copernicus DEM AWS](https://registry.opendata.aws/copernicus-dem/) offers public GLO30/GLO90 COG objects without AWS credentials, with its stated Copernicus DEM licence/attribution. It is a DSM, not guaranteed bare earth. [Terrain Tiles AWS](https://registry.opendata.aws/terrain-tiles/) has global tiled elevations; follow [Tilezen source attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Terrarium tile URL pattern: `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`; decode `(R*256+G+B/256)-32768` metres. Tile pixel size is not evidence of new measured detail. None of these coarse products measures curb/drain geometry; rain results remain terrain-runoff scenarios.

## Regional or server-assisted alternatives

**PVGIS solar (SOURCE).** [JRC API](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en): `GET https://re.jrc.ec.europa.eu/api/v5_3/seriescalc?lat=25.2&lon=55.3&startyear=2020&endyear=2020&raddatabase=PVGIS-ERA5&outputformat=json`. Public no-key service; official docs prohibit AJAX/CORS, so use our Node server, not a browser/Worker bypass.30calls/s/IP ceiling. Radiation database/year/geographic coverage varies; inspect response and JRC reuse terms. SARAH3 regional satellite-derived solar and ERA5 model resource are alternatives, not measured individual roof radiation. A newer v6 endpoint is documented at [official Swagger](https://photovoltaic-geographic-information-system.ec.europa.eu/api/v6/docs); do not silently migrate request/units without testing.

**Global Solar Atlas (SOURCE).** [Official FAQ](https://globalsolaratlas.info/support/faq): free CC BY4.0 GeoTIFF/ASCII downloads, useful cached regional long-term solar raster. Public downloadable raster availability is not a permission/guarantee for undocumented private point APIs. Prefer published download products or ERA5/POWER before scraping application internals.

**Noise (SOURCE/PARTIAL).** [EEA END catalogue](https://www.eea.europa.eu/en/datahub/datahubitem-view/c952f520-8d71-42c9-b74c-b7eb002f939b), [2022 contours metadata](https://sdi.eea.europa.eu/catalogue/eea-statistical-data/api/records/853e72e4-4642-47d1-8556-2cc231bd43e0): reported European strategic Lden/Lnight contour polygons,2021 reference period/2022 mapping round, incomplete country/source coverage; modelled contours, not point measurements. Catalogue lists GeoPackage/REST/WMS. Documented service: `https://noise.discomap.eea.europa.eu/arcgis/rest/services/noiseStoryMap/Noise_exposure_2025/MapServer?f=pjson`; discover actual layer IDs then use each layer's `/query?geometry=minLon,minLat,maxLon,maxLat&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&outSR=4326&f=geojson`. Check source-specific licence/metadata and service query limits; WMS colours alone are not analytical dB. No verified comparable no-auth global/UAE noise raster found. Retain explicitly unitless road-proximity fallback there.

**Station observations (SOURCE).** [NOAA Global Hourly catalogue](https://www.ncei.noaa.gov/access/search/datasets/global-hourly/), [Access API documentation](https://www.ncei.noaa.gov/support/access-data-service-api-user-documentation), [new GHCNh documentation](https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh_DOCUMENTATION.pdf). Public station archives provide observed wind/weather where stations/records exist, including international stations. Do not assume the legacy Global Hourly archive is current: migrate to GHCNh manifests and parse station quality flags. Hourly station records are not automatically an EPW typical meteorological year or representative of every neighborhood. More implementation effort than ERA5; cache station inventory and real observation coverage.

## UAE-specific evidence and honest limits

[Dubai Municipality open data](https://www.dm.gov.ae/open-data2/) lists environment/public-health and other categories, but this research did not verify a licensed downloadable citywide canopy/LST/noise API behind those categories. [UAE NCM yearly climate reports](https://www.ncm.gov.ae/services/climate-reports-yearly?lang=en) exposes station classes but returned “No data found” in the retrieved public page. [NCM national air quality map](https://airquality.ncm.gov.ae/?lang=en) is a public viewer, not a verified documented open API licence. These are discovery/manual-import candidates; do not label undocumented application calls as guaranteed open services or confuse Saudi `ncm.gov.sa` with UAE `ncm.gov.ae`. ERA5, POWER, Landsat, MODIS, WorldCover and SRTM provide legitimate UAE regional alternatives within the limits above.

## Verification boundary

Official documentation and live Planetary Computer collection JSON were checked. Specific large-raster, search, ORNL and EEA requests timed out or were not supported, and direct Node fetch probes to several providers failed during the check. Therefore browser CORS, latency and sample decode are **PARTIAL**, not proven failed services. Before shipping an adapter: run one real site query, check HTTP status/CORS/range support, validate no-data/QA, confirm actual returned date/units/resolution, and save a fixture. Do not create permanent empty results merely because one provider is down: try the documented compatible alternative, state the changed source/date/resolution, and preserve the distinction between observation, retrieval and model.
