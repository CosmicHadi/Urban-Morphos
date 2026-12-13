# Built environment and people: source expansion

Research date: 29 October 2026. Scope: official/provider documentation and browser-readable public metadata, not a claim that every dataset has been downloaded or locally validated. **SOURCE** = provider documentation confirms the fact. **PARTIAL** = discovery/access or local completeness still needs a live integration check. No authenticated data, bypasses or proprietary reference-application data are proposed.

## Immediate decision

Use OSM plus Overture for mapped functional uses/buildings/amenities; add a separately labelled ESA land-cover layer and JRC gridded population. These can improve global coverage without a paid account. They cannot provide complete parcel zoning, storeys, jobs or property values everywhere. Preserve unknowns and report source/epoch/coverage for each result.

**Land use** means human function (housing, retail, industry, education). **Land cover** means physical surface (trees, grass, built-up, water, bare ground). A remotely classified built-up pixel cannot establish residential versus commercial use, an individual building's occupancy, or legal permitted use. Never silently substitute land cover for the program/land-use diagram.

## Sources that are practical without credentials

### OSM / Overpass — SOURCE, local completeness PARTIAL

- [OSM copyright/licence](https://www.openstreetmap.org/copyright): ODbL, attribution and applicable derivative-database obligations. Global volunteer coverage; dates and richness differ by feature.
- [Overpass operator's public-service limits](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html): anonymous queries are supported, but public instances are shared and load-shed requests; the operator explicitly discourages using them as the backend of a general application. Cache private low-volume queries; use extracts/self-hosting for growth.
- Candidate endpoint: `https://overpass-api.de/api/interpreter`, GET or POST query. Query one small bbox containing the selected boundary, then clip locally. Retrieve tagged buildings/parts, `height`, `building:levels`, building/use tags, landuse polygons, amenities, shops, leisure, transit stops and route relations. An absent tag is not zero/absence.
- Footprints are vector observations of variable mapping precision, not a fixed-resolution survey. Neither building heights nor floor counts are universally populated. Transit relations are not a dependable timetable.

### Overture — SOURCE, selected-site extraction PARTIAL

- [Official anonymous cloud access and STAC](https://docs.overturemaps.org/getting-data/cloud-sources/): discover releases from `https://stac.overturemaps.org/catalog.json`, pin a release, then read GeoParquet assets in its type collections. Public S3 `s3://overturemaps-us-west-2/release/<RELEASE>/` and Azure `https://overturemapswestus2.blob.core.windows.net/release/<RELEASE>/` require no provider API account. Monthly release date is not each feature's survey date.
- Use theme/type partitions, bbox row-group filters and selected columns, followed by exact geometry intersection. [Official DuckDB examples](https://docs.overturemaps.org/getting-data/duckdb/) demonstrate remote queries. Avoid a whole-world browser scan; enforce byte/time/row limits and cache regional extracts. SQL LIMIT alone does not guarantee a small remote scan. Browser CORS and HTTP range behavior remain to be tested on the chosen assets.
- Do **not** use Overture's inspection PMTiles as a production basemap: its own access documentation warns that their availability/schema is not guaranteed.

| Theme / type | What it adds | Licence / caveat |
|---|---|---|
| `buildings/building`, `building_part` | Conflated footprints/roofprints, source provenance; optional heights/storeys and building parts | [Buildings guide](https://docs.overturemaps.org/guides/buildings/) confirms ODbL. Global ambition does not mean complete local geometry or attributes. |
| Building attributes | Optional `height`, `num_floors`, `min_height`, `has_parts` | [Schema](https://docs.overturemaps.org/schema/reference/buildings/building/). Preserve missingness and per-property sources. Model-derived heights must remain estimates. No fixed vector spatial resolution. |
| `base/land_use` | Human-use polygons | [Base guide](https://docs.overturemaps.org/guides/base/): translated OSM landuse, **not independent** gap filling. Base theme ODbL. |
| `base/land_cover` | Physical surface polygons | Same guide: derived from ESA WorldCover, not functional zoning. Retain original raster epoch/resolution in provenance. |
| `places/place` | Additional classified businesses/services | [Places guide](https://docs.overturemaps.org/guides/places/): non-OSM sources, CDLA-Permissive-2.0 / Apache-2.0 depending on source. Preserve confidence, status and source metadata; deduplicate against OSM. Transit stops belong to infrastructure rather than places. |

Retain the [official per-source attributions](https://docs.overturemaps.org/attribution/) in exports, not just “Overture”. Spatially matching a shop to a building is evidence of an activity at that location; it does not prove the entire building's use.

### ESA WorldCover — SOURCE, selected COG range access PARTIAL

[Provider access, licence and delivery documentation](https://esa-worldcover.org/en/data-access) confirms global 10 m products for 2020/v100 and 2021/v200, 11 physical cover classes, EPSG:4326 COG map tiles in a 3° grid, CC BY 4.0. Anonymous S3 is documented: `s3://esa-worldcover/v200/2021/map/`. Read only intersecting COG blocks and preserve the supplied categorical legend/colours. No Terrascope login is required for this route; its separate viewer/Python download routes do require login.

Candidate Dubai-area tile: `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N24E054_Map.tif`. Filename follows the documented product convention; binary existence, CORS and byte-range behavior were **not** confirmed in this session. Discover/select assets from the actual bucket/index before shipping. WMS/WMTS RGB images are visualization, not numeric classification data. Do not claim 2021 is present-day land cover or infer building function from built-up cover.

### JRC GHS-POP — SOURCE, selected asset integration PARTIAL

[Official product](https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php) and [JRC-managed anonymous AWS listing](https://registry.opendata.aws/ghs-pop/) establish global residential population estimates/projections, 100 m/1 km or 3/30 arcsecond grids, five-year epochs 1975–2030, CC BY 4.0. Anonymous COG source: `s3://jrc-ghsl/ghs-pop/`, eu-central-1; discover keys with unsigned prefix listing. [Official tiled downloads](https://human-settlement.emergency.copernicus.eu/download.php?ds=pop) are another no-login route.

Fetch only intersecting blocks; select 2020 estimates or explicitly label 2025/2030 projections. Values are **persons per raster cell**, not persons/m²; partial-boundary allocation needs overlap weighting and an explicit within-cell-uniform assumption. NoData stays unknown. These are disaggregated census/administrative estimates, not a building census or jobs dataset. Do not distribute the same cell total into every footprint or add this total to building counts. Maintain a separate population-grid layer/source choice.

### JRC GHS-BUILT-H — SOURCE, useful only as coarse fallback

[JRC-managed source and licence](https://registry.opendata.aws/ghs-built-h/) documents global 2018 net and gross building-height estimates at ~100 m / 3 arcseconds, CC BY 4.0, anonymous buckets `s3://jrc-ghsl/ghs-built-h-anbh/` and `s3://jrc-ghsl/ghs-built-h-agbh/` (eu-central-1). Use ANBH for a labelled cell-average building-height context layer; AGBH has a different volume-per-surface meaning. Neither supplies building storeys or measured per-building heights. These data combine older elevation observations with 2018 satellite markers. They are unsuitable as unlabelled exact shadow geometry.

### Microsoft footprints — SOURCE; less suitable for interactive bounded requests

[Provider repository](https://github.com/microsoft/GlobalMLBuildingFootprints) confirms global country/quadkey-sharded gzipped GeoJSONL, CDLA-Permissive-2.0, optional modelled heights in metres; height `-1` means missing. Footprint and height coverage differ. Imagery vintage varies. Discover current files via the repository's current `dataset-links.csv` URL; hosting changed in 2026, so do not pin obsolete hosts. Compressed shards do not provide COG/Parquet spatial range filtering: preprocess/cache regional extracts with a byte cap rather than fetching huge shards per map movement. Prefer Overture's conflated cloud format first; avoid overlapping duplicate buildings.

## Other global providers: useful but not immediate no-auth guarantees

- **WorldPop — SOURCE/PARTIAL:** [Provider data catalogue](https://hub.worldpop.org/project/list) describes Global2 country grids at 100 m/1 km for 2015–2030; [licence FAQ](https://www.worldpop.org/faq/) confirms CC BY 4.0. [API OpenAPI](https://api.worldpop.org/v2/openapi.json) exposes `POST /v2/population` and `GET /v2/tasks/{task_id}` with an optional X-API-Key parameter; the same specification describes approval-based API accounts. Anonymous calculation quota/availability was not live-tested. Prefer discovered public raster assets, verifying COG layout before range reads; ordinary GeoTIFF is not automatically COG. Catalog `https://catalog.worldpop.org/` returned 502 in this investigation. Do not make this the sole fallback until a UAE asset/anonymous request is tested.
- **Dynamic World — SOURCE:** [Official catalogue](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1) provides 10 m nine-class probabilities/labels from 2015 onward, CC BY 4.0, but Earth Engine computation requires an eligible configured project/account. This is not a verified no-auth backend. It also does not supply functional parcel uses.
- **Google Open Buildings V3 — SOURCE:** [Provider coverage/licence](https://sites.research.google/gr/open-buildings/) lists its countries, geometry/confidence only, dual CC BY 4.0 or ODbL. The listed V3 geography does **not** include UAE. Do not advertise it as Dubai height/storey coverage; its large compressed S2 shards also need preprocessing.

## Dubai/UAE: official opportunities and access limits

| Need | Primary source | Verified availability and next step |
|---|---|---|
| Building usages, floor information, parks, entrances, communities | [Dubai Municipality Open Data](https://www.dm.gov.ae/open-data2/) | SOURCE: catalogue explicitly lists Building Usages, Floor Level Information, Building Summary, parks coordinates and community/entrance datasets. It permits use with source acknowledgement and points to Dubai Pulse. PARTIAL: no live anonymous spatial download/API, schema, refresh date, geometry linkage or complete licence for each file established here. Inspect individual resources before an adapter is promised. |
| Building entrances | [Official Makani terms](https://www.dm.gov.ae/open-data2/open-data-for-makani/) | SOURCE: free reusable entrance geotagging under its acceptable-use conditions; resale of Makani data prohibited. It is not a footprint, floor count or ownership feed. PARTIAL: current bulk endpoint not verified. |
| Parcel zoning / detailed geospatial information | [Municipality GIS Projects](https://www.dm.gov.ae/municipality-business/planning-and-construction/geographic-information-systems/gis-projects/) | SOURCE: Dubai Here includes detailed geospatial information. PARTIAL: public viewing does not establish an open redistributable API/licence. No verified anonymous parcel-zoning vector endpoint was located. Do not extract restricted services or call a regulation PDF a complete spatial dataset. |
| Transactions, rent, valuation | [DLD Real Estate Data](https://dubailand.gov.ae/en/open-data/real-estate-data/) | SOURCE: official tables and CSV export for date/area/property transactions, amounts and areas; previous years directed to Dubai Pulse. Public page includes CAPTCHA validation. PARTIAL: no confirmed ungated documented API, field-level redistribution licence, automatic download or dependable building-ID join. Use a normally obtained official CSV with preserved dates/units; never bypass CAPTCHA. A transaction is not a current asking price or every building's value. |
| Transit | [RTA Open Data](https://www.rta.ae/wps/portal/rta/ae/home/open-data?lang=en) and [official Pulse GTFS resource](https://www.dubaipulse.gov.ae/data/rta-public-transports/rta_gtfs-open) | SOURCE: RTA directs data consumers to Pulse. PARTIAL: the Pulse page timed out here; current anonymous feed, feed licence and service-calendar dates were not validated. Use mapped OSM stops/routes until a current official GTFS archive is obtained and checked; do not invent frequencies. Third-party feed registries can help discovery but do not establish operator permission/freshness. |
| Residents/jobs | [UAE official statistics platform](https://stats.gov.ae/) and [official Census atlas](https://atlas.fgic.gov.ae/uaeatlas/Population/UAECensus?lang=en) | SOURCE: population/employment statistical publications exist. PARTIAL: no anonymous complete building-level residents/jobs grid or workplace-point feed established. Aggregated employment statistics cannot be assigned to every local office. Obtain licensed fine-area counts or use explicitly enabled floor-area job scenarios; retain unknown observed jobs. |

## Pragmatic acquisition order

1. Retain uploaded/verified local observations and their dates/licences; they outrank coarse global proxies.
2. On site selection, cache a bounded OSM geometry/tag request; concurrently or on demand fetch an Overture regional extract. Conflate geometries; do not concatenate overlapping footprints or duplicate POIs. Prefer explicit observed attributes and retain conflicts/source lineage.
3. On Land Cover selection, read the intersecting ESA categorical COG window. Keep this distinct from functional Land Use; show unclassified functional areas honestly.
4. On Population selection, load an epoch-selected JRC population window, retain per-cell counts, clip/weight to boundary, and label model/projection. No global jobs/price proxy masquerades as observations.
5. For Dubai enrichment, add official resource-specific adapters only after endpoint, licence, join key, data epoch and actual returned geometry are checked. Normal CSV import is a useful fallback when automatic access is gated.
6. Do not eagerly load all themes. Per-tool byte/row/time limits, cancellation, immutable source cache keyed by release/tile/bbox, and partial-coverage messages keep the app responsive. Attach the exact source/version/epoch/licence and measured-versus-estimated label to maps, tables and exports.

## Verification boundary

Provider pages and public JSON documentation above were read. No full dataset or bulk tile was downloaded; no credentials were created. Binary COG/GeoParquet HTTP range/CORS probes could not be completed using this session's network tooling; these remain integration gates, not successful tests. Free data does not guarantee a free unlimited hosted API, current data, complete local attributes or survey accuracy.
