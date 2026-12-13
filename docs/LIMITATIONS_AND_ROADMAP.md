# Known limitations and development roadmap

This is a functional early analytical prototype, not the full ten-phase research platform. The browser contains actual calculations and cached OSM geometry, not fabricated charts or ML results.

## Implemented
3D tagged-height extrusion, selectable features, OSM roads/water/land use/amenities, bounded Gulf loading structure, GeoJSON import, metric/status filters, local geometry metrics, approximate time/date solar position, building shadows, ray-sampled segment exposure, connected shortest/exposure-weighted routes, reachable network catchment, illustrative activity intensity, missingness/IQR inspection, seeded geometry clustering, map-linked histogram/flags/clusters, constrained evidence queries, GeoJSON/CSV/PNG exports and provenance inspector. Python research service supplies UTM block faces, geometry audit, clustering stability and gated spatial-group predictive validation.

## Limits
- The Al Jaddaf sample is a rectangular analytical window, not a verified neighbourhood boundary. Downloaded 2026-10-12; official OSM XML did not provide an extract base timestamp, shown as No Data.
- OSM multipolygon relations are excluded. Land use, amenities, foot access and heights can be incomplete. Height tags are Detected, not Measured.
- No-data height buildings remain flat and cannot occlude sunshine; missingness biases shade high or low depending on omitted structure. Inferred levels use 3 m/floor only by opt-in.
- Streets without explicit pedestrian prohibition are provisionally walkable. Sidewalks, crossings, barriers, grade separation and destination entrances require field audit. Shared OSM node IDs determine connectivity.
- Shade is sampled, assumes vertical building prisms and level ground, and omits trees, canopies, material, humidity, wind and radiant temperature. No thermal-comfort output is claimed.
- Activity schedules are illustrative. They update a contextual demand indicator, filter tagged destination categories, and optionally scale route penalties by (1 + relative demand). This is an explicit scenario assumption; they do not select activity-specific origin/destination pairs. No observed route choice prediction.
- Road-ring blocks in the backend are inferred centreline faces. Cadastral plots, H/W, setback variation, block permeability, visual axes and full nine-variable clustering remain incomplete.
- Gulf comparison loads cached bounded datasets; comparison windows differ. Lusail has only five mapped building observations in its current window. It is not an unbiased neighbourhood ranking.
- Browser clusters have reproducible seeds; backend ARI tests seed sensitivity. No independent performance labels are supplied, so predictive scores and SHAP are unavailable by default.
- Static hosting runs browser modules, not the Python research service or PostGIS. Install backend dependencies and run it separately for those modules. Database migration and persistent correction editing are future work.
- CSV/GeoJSON/PNG, SVG footprint diagrams and downloadable HTML analytical reports work; publication-ready PDF reports remain future work. Exported JSON evidence is included in GeoJSON metadata.
- External MapLibre assets, basemap tiles and fonts need network access; no bundled offline map engine. OSM endpoints may rate-limit or fail; use cached snapshots/uploads.
- GeoJSON imports support simple Polygon/LineString/Point only, not shapefile/GeoPackage or multipolygon ingestion. Import metadata is not verified.

## Next research stages
1. Validate study boundaries, heights, street edges, crossings and entrances with site audit.
2. Full OSM relation importer, projected persistent GIS pipeline and PostGIS migrations.
3. Cadastral plots/block metrics, permeability and visual corridors with manual verification.
4. Validate solar against pvlib or equivalent; shade masks against photographs; sensitivity to height missingness and sample interval.
5. Actual activity counts and routes, temporal demand weighting and audited destination catchments.
6. Condition-labelled environmental observations, cluster stability and held-out Gulf comparisons.
7. Spatial-group prediction with baseline superiority/uncertainty checks, then SHAP with map-linked IDs and causation warning.
8. Typed evidence retrieval, report/SVG output, authenticated backend and persistent data correction/version history.
