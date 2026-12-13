# Urban Morphos for Windows

Run the Setup executable and choose a per-user installation folder. The installer creates Desktop/Start menu shortcuts and a normal Windows uninstall entry. It does not need the website password. The local application establishes a temporary loopback-only session for each launch; no private credentials are included.

Saved studies are stored in the application's Windows user-data directory, separately from the installation files. Use Study > Open projects folder to locate the prepared case files. Locally saved workspaces are in this application's browser storage; use Study Setup > Projects > Back up study & results for a portable compressed backup. Keep backups before moving to another Windows account or computer. Uninstallation retains user data.

The five prepared Project 1 sites are copied into local project storage on the first launch when the supplied seed data are present. Existing local copies are never overwritten automatically. Geometry, tables, maps drawn from saved geometry and completed numerical results can reopen offline. Fresh OSM, weather, geocoding, terrain and uncached basemap requests require internet. Use Study > Work offline to prevent the local server from contacting external data providers; the active workspace remains open.

Analysis results use sourced, derived and assumed inputs. Wind, MRT, UTCI and surface-temperature scenarios remain exploratory where calibration/validation has not been supplied. Record dates, extents, methods and evidence before interpreting comparisons. Imported geometry must use EPSG:4326; physical calculations use local metric coordinates.

This build is unsigned unless a separate signing certificate is provided. The installer is not represented as Microsoft-certified. The standard executable icon may remain Electron's default; the application window, installer and Desktop shortcut use the supplied Urban Morphos icon.

Licences and attribution: the packaged web/vendor directory includes the retained licences for MapLibre, polygon-clipping, Flatbush, Clipper, fonts and other supplied libraries. Electron includes its Chromium/Electron licences. OSM data remain subject to ODbL and require attribution; provider-specific weather/terrain/other data terms remain applicable. No licence to private third-party datasets is implied.

Source build: install Node.js and run npm ci, then npm run build. Copy the supplied installation resources/seed folder to desktop/seed to include the prepared cases (or run node scripts/prepare-desktop.mjs with the original project-data directory). Run node scripts/build-icon.mjs and npm run desktop:build. The source archive excludes generated installers, node_modules and the large case seed files.
