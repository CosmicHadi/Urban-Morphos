<div align="center">

<img src="docs/images/logo.png" alt="Urban Morphos logo" width="88">

# Urban Morphos

**Street-segment shade analysis for outdoor activity in hot cities**

[![Website](https://img.shields.io/badge/website-urban--morphos.pages.dev-e85d4a.svg)](https://urban-morphos.pages.dev)
[![Checks](https://github.com/CosmicHadi/Urban-Morphos/actions/workflows/checks.yml/badge.svg)](https://github.com/CosmicHadi/Urban-Morphos/actions/workflows/checks.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://nodejs.org)
[![Map data: OpenStreetMap](https://img.shields.io/badge/map%20data-OpenStreetMap-7ebc6f.svg)](https://www.openstreetmap.org/copyright)

### [Open the website: urban-morphos.pages.dev](https://urban-morphos.pages.dev)

Free to use in any modern browser. No account or installation needed.

[Features](#features) · [Screenshots](#screenshots) · [Getting started](#getting-started) · [Method](#method) · [Citation](#citation)

<img src="docs/images/entry.jpg" alt="Urban Morphos start page" width="900">

</div>

## About

Urban Morphos is a free and open-source tool that shows **when and where buildings shade the sidewalks** of a neighbourhood. It divides streets into segments, calculates the shade on both sidewalks at fixed dates and hours, and compares the results by street direction, height-to-width ratio (H/W) and building coverage.

It was developed for research on street shade and outdoor activity in hot Gulf cities such as Dubai, and is intended for students, researchers, urban designers and planners working on urban morphology, walkability, pedestrian shade and climate-responsive street design.

## Features

| | |
|---|---|
| **Shade maps** | Hourly building shadows and combined shade duration on the four key dates of the year (21 March, 21 June, 23 September and 21 December), in plan and in 3D. |
| **Street measures** | Street direction, H/W ratio and building coverage for every street segment. |
| **Charts** | Box plots, scatter plots and summary tables of sidewalk shade by street direction and H/W band, with the number of segments shown for every group. |
| **Comparisons** | Side-by-side comparison of several neighbourhoods, or of different layout options for one site. |
| **Exports** | Every chart downloads as SVG or PNG; results export as tables (CSV and Excel). |
| **Open data** | Works from OpenStreetMap buildings and streets, with recorded or assigned building heights. |

**Supported cities:** Dubai, Doha, Riyadh, Muscat and Manama. A study area can be up to 4 km across.

## Screenshots

<table>
<tr>
<td width="50%" align="center"><img src="docs/images/shade-dubai-marina.gif" alt="Animated building shadows through the day" width="420"><br><sub><b>Shadow maps</b>: building shadows through the day, in 3D with the sun path</sub></td>
<td width="50%" align="center"><img src="docs/images/shade-maps.jpg" alt="Shade workspace" width="420"><br><sub><b>Shade workspace</b>: hourly shadows beside the combined shade duration</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/images/street-measures.jpg" alt="Street measures" width="420"><br><sub><b>Street measures</b>: street direction, H/W ratio and coverage</sub></td>
<td width="50%" align="center"><img src="docs/images/compare-areas.jpg" alt="Comparing areas" width="420"><br><sub><b>Comparisons</b>: one dot per street segment, across neighbourhoods</sub></td>
</tr>
</table>

## Getting started

### Use the app

1. Open [urban-morphos.pages.dev](https://urban-morphos.pages.dev), press **Enter workspace** and choose a city.
2. Search for a place and draw a circle or shape around the study area.
3. Press **Load info** to load open map data for the area.
4. Work through the numbered steps: **Urban Form**, **Access & Activity**, **Environment** and **Compare**.
5. Use **Download SVG** or **Download PNG** above any chart to save it. **Copy share link** creates a link that reopens the same city and study area.

<details>
<summary><b>Watch the workflow</b></summary>

![Using Urban Morphos, step by step](docs/images/workflow.gif)

</details>

### Run it on your own computer

Requires [Node.js](https://nodejs.org) 22 or later.

```sh
git clone https://github.com/CosmicHadi/Urban-Morphos.git
cd Urban-Morphos
npm install
npm run dev
```

Then open http://127.0.0.1:5173. On Windows you can also double-click `Start Local Website.cmd`.

The app is open to everyone by default. Saving data to the server needs a password: to run a private copy, set `URBAN_PUBLIC_ACCESS=false` and the password variables listed in `.env.example`. A Windows desktop version can be built with `npm run desktop:build`.

## Method

1. **Segments.** Each street is divided into segments wherever the pair of facing buildings changes or the street turns by more than 15°.
2. **Measures.** For each segment the tool records the street direction, the street width, the height of the facing buildings and the resulting H/W ratio. Building coverage is measured for the whole study area.
3. **Shade.** Shade is calculated on both sidewalks from the sun position at each hour, using OpenStreetMap building footprints and recorded or assigned building heights.
4. **Results.** Segments are grouped by street direction (N–S, NE–SW, E–W and NW–SE) and by H/W band, so the shade of each group can be compared at each date and hour.

### Data and accuracy

- Building geometry comes from OpenStreetMap. Where a building has no recorded height, an assigned height is used and marked as such.
- Climate files are EPW records; terrain comes from open elevation tiles.
- Missing values are never treated as zero, and the number of segments is reported for every group.
- The tool measures protection from **direct sun**. It does not measure air temperature, thermal comfort or wind, and trees, canopies and arcades are not included unless they are mapped as buildings. Results are design guidance, not certification.

## Project structure

```text
web/        browser application: maps, analysis engines, charts and styles
backend/    server adapters for building, climate and project data
worker/     request handler for hosting the website
scripts/    local server, build and figure-export scripts
desktop/    Windows desktop app
tests/      automated tests
docs/       metric definitions, data-source notes and README images
data/       study-area definitions and sample map data
```

## Development

```sh
npm run build          # build the website and the server bundle
npm run check:source   # check that every source file is registered
npm test               # run the automated tests
npm run deploy         # publish the website (maintainers only)
```

The same checks run automatically on every change pushed to GitHub. The public website is hosted on Cloudflare Pages; `npm run deploy` builds and publishes it with the settings in `wrangler.jsonc`.

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md), and report security problems as described in [SECURITY.md](SECURITY.md).

## Citation

If you use Urban Morphos in research or practice, please cite:

> Hadithya.C (2026). *Urban Morphos: street-segment shade analysis for outdoor activity* [Computer software]. https://github.com/CosmicHadi/Urban-Morphos

```bibtex
@software{urban_morphos_2026,
  author = {Hadithya.C},
  title  = {Urban Morphos: street-segment shade analysis for outdoor activity},
  year   = {2026},
  url    = {https://github.com/CosmicHadi/Urban-Morphos},
  note   = {Free and open-source software, MIT licence}
}
```

The method is described in the master's thesis *Urban Morphology and Time-Specific Shade for Outdoor Activity in Al Jaddaf, Dubai* (Master of Urban Design and Digital Environments, American University in Dubai, 2026).

## Licence

Released under the [MIT licence](LICENSE). Third-party libraries keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Map data © OpenStreetMap contributors, available under the Open Database Licence.
