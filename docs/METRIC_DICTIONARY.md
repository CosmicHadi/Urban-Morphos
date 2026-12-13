# Metric dictionary / version 0.1

| Metric | Definition / unit | Status | Limit |
|---|---|---|---|
| Footprint area | Shoelace polygon area after local metre projection / m² | Detected | Closed OSM way, no multipolygons or survey audit |
| Building orientation | Longest footprint edge bearing, axial 0–180° | Detected | Not psychological legibility |
| Street orientation | Endpoint bearing, axial 0–180° | Detected | Curved roads need per-segment analysis |
| Road length | Sum of projected segment distances / m | Detected | OSM geometry quality |
| Height | Numeric OSM height tag / m | Detected | Tagged, not verified measured |
| Height inference | building:levels × 3 m | Inferred | Explicit opt-in, assumption only |
| Width | Numeric OSM width tag / m | Detected | Street edge and sidewalk width unavailable |
| Sun altitude / azimuth | Approximate NOAA fractional-year equations / ° | Inferred | Civil time + area UTC offset; not validated ephemeris |
| Shade fraction | Ray-to-building-footprint intersection, maximum ray reach height/tan(altitude); samples ≤15 m | Inferred | Missing heights, canopy/trees/terrain excluded; night has zero exposure, not 100% building shade |
| Route shade | Distance-weighted segment shade / % | Inferred | Spatial approximation; no UTCI/PET |
| Exposure score | Sum segment length × exposed fraction / exposed-m | Inferred | No physical thermal dose |
| Weighted route cost | Sum length × (1 + penalty × exposed fraction) / cost-m | Inferred | Scenario parameter, not observed choice |
| Walking time | Route distance / 80 m/min | Inferred | Illustrative speed |
| Network catchment | Complete reachable edges ≤800 m shortest network distance | Detected geometry + Inferred speed | Not a polygon area isochrone |
| Activity intensity | Gaussian illustrative hourly peaks / relative % | Inferred | Not site-specific observed demand; filters tagged destination categories and optionally scales route penalties by (1 + demand); does not select origin/destination pairs |
| Footprint outlier | Outside Q1−1.5 IQR or Q3+1.5 IQR | Detected | Flag for inspection, not an error declaration |
| Geometry cluster | Standardised log footprint + sin/cos double axial orientation; seeded k-means | Detected analytical pattern | Not all nine morphology variables; frequency ≠ performance |
| Backend block area/coverage | Polygonised road-centreline face and intersecting footprints / m², % | Inferred | Not cadastral block; prototype service only |

H/W, cadastral plot metrics, audited block permeability, setbacks, street-edge width, visual-axis continuity, UTCI/PET, validated performance labels and SHAP are No Data or Not Yet Implemented. No universal optimum is assumed.
