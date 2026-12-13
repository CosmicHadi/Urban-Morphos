# Urban Morphos

Urban Morphos is a free and open-source tool that shows when and where buildings shade the sidewalks of a neighbourhood. It divides streets into segments, calculates the shade on both sidewalks at fixed dates and hours, and compares the results by street direction, height-to-width ratio (H/W) and building coverage.

It was developed for research on street shade and outdoor activity in hot Gulf cities, and it can be used by students, researchers and designers who want to compare existing street layouts or test new ones.

![Urban Morphos start page](docs/images/entry.jpg)

## What it does

- **Shade maps:** hourly shade from 08:00 to 15:00 on the four key dates of the year (21 March, 21 June, 23 September and 21 December), in plan and in 3D.
- **Street measures:** street direction, H/W ratio and building coverage for every street segment.
- **Charts:** box plots and summaries of sidewalk shade by street direction and H/W band, with the number of segments shown for every group.
- **Comparisons:** side-by-side comparison of several neighbourhoods, or of different layout options for one site.
- **Exports:** every chart can be downloaded as SVG or PNG, and results can be exported as tables.

Supported cities: Dubai, Doha, Riyadh, Muscat and Manama. A study area can be up to 4 km across.

## Screenshots

**Shade maps.** Hourly building shadows (left) and the combined shade duration over the day (right), shown in 3D with north at the top-left.

![Animated and combined shade maps for Dubai Marina](docs/images/shade-maps.jpg)

**Shade through the year.** The same Al Jaddaf streets on the four key dates, from 08:00 to 15:00.

![Shade on the four key dates in Al Jaddaf](docs/images/shade-four-dates.gif)

**Street measures.** H/W ratio and number of segments for each street direction, with the values in a table below.

![Street measures by street direction](docs/images/street-measures.jpg)

**Comparing areas.** One dot per street segment for five Dubai neighbourhoods, with a trend line for each.

![Comparison of five Dubai neighbourhoods](docs/images/compare-areas.jpg)

## How to use it

1. Open the app and choose a city. To see a finished example, press **Or try the Dubai example (Project 1)**, which opens a prepared project with five Dubai neighbourhoods and Al Jaddaf.
2. Search for a place and draw a circle or shape around the study area.
3. Press **Load info** to load open map data for the area.
4. Work through the numbered steps: Urban Form, Access & Activity, Environment and Compare.
5. Use **Download SVG** or **Download PNG** above any chart to save it. **Copy share link** creates a link that reopens the same city and study area.

![Using Urban Morphos, step by step](docs/images/workflow.gif)

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run dev
```

Then open http://127.0.0.1:5173 in your browser. On Windows you can also double-click `Start Local Website.cmd`.

The app is open to everyone by default. Saving data to the server needs a password; to run a private copy, set `URBAN_PUBLIC_ACCESS=false` and the password variables listed in `.env.example`. Never put passwords in source files.

A Windows desktop version can be built with `npm run desktop:build`.

## Method

1. **Segments.** Each street is divided into segments wherever the pair of facing buildings changes or the street turns by more than 15°.
2. **Measures.** For each segment the tool records the street direction, the street width, the height of the facing buildings and the resulting H/W ratio. Building coverage is measured for the whole study area.
3. **Shade.** Shade is calculated on both sidewalks from the sun position at each hour, using OpenStreetMap building footprints and recorded or assigned building heights.
4. **Results.** Segments are grouped by street direction (N–S, NE–SW, E–W and NW–SE) and by H/W band, so the shade of each group can be compared at each date and hour.

## Data and accuracy

The tool uses OpenStreetMap geometry, building height records where they exist, EPW climate files and open terrain tiles. Where a building has no recorded height, an assigned height is used and marked as such. Missing values are never treated as zero.

Urban Morphos measures protection from direct sun. It does not measure air temperature, thermal comfort or wind, and trees, canopies and arcades are not included unless they are mapped as buildings. Results are design guidance, not certification.

## Development

```sh
npm test               # run the automated tests
npm run check:source   # check that every source file is registered
npm run build          # build the website for hosting
```

The website can be hosted on Cloudflare Workers; the settings are in `wrangler.jsonc`. Contributions are welcome: keep each change focused, explain any change to a numerical method and add a test for it.

## How to cite

If you use Urban Morphos in research or practice, please cite:

> Hadithya.C (2026). *Urban Morphos: street-segment shade analysis for outdoor activity* [Computer software]. https://github.com/CosmicHadi/Urban-Morphos

The method is described in the master's thesis *Urban Morphology and Time-Specific Shade for Outdoor Activity in Al Jaddaf, Dubai* (Master of Urban Design and Digital Environments, American University in Dubai, 2026).

## Licence

Urban Morphos is released under the MIT licence (see `LICENSE`). Third-party libraries keep their own licences, listed in `THIRD_PARTY_NOTICES.md`. Map data © OpenStreetMap contributors, available under the Open Database Licence.
