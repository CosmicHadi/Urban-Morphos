# Code organization

The source is grouped by responsibility in [docs/SOURCE-CATEGORIES.json](docs/SOURCE-CATEGORIES.json). Every authored JavaScript, stylesheet, HTML page, build script, test and SQL schema is assigned a category. Runtime paths remain stable so browser imports, worker URLs and saved deployments continue to resolve.

| Order | Category | Responsibility |
|---|---|---|
| 1 | Entry | Login/bootstrap, city policy and application entry |
| 2 | Shell | Navigation, layout, shared controls and state continuity |
| 3 | Data | Open-data acquisition, weather/terrain adapters and provenance |
| 4 | Spatial | Geometry, boundaries, graph/index helpers and units |
| 5 | Analysis | Numerical engines, analytical contracts and validation |
| 6 | Workflow | Controllers, settings, jobs, caching and cancellation |
| 7 | Rendering | Maps, charts, sections, annotations and styles |
| 8 | Export | SVG/PNG/PDF, reports, models and portable records |
| 9 | Server | Authentication, authorization, API and asset delivery |
| 10 | Tooling | Build, source audit and database schema |
| 11 | Tests | Pure-function, security, integration and rendering regressions |

Within modules, imports come first, followed by constants/state, pure helpers, computation or rendering routines, interaction bindings, and public lifecycle APIs. Existing initialization dependencies take precedence: declarations and callbacks are not blindly reordered. Build and delivery routines use section headings around these responsibilities. Formatting exposes the scope of every statement instead of packing entire functions onto one line.

## Checks and maintenance

- `npm run format` formats authored browser/server/build/test code with pinned Prettier3.6.2.
- `npm run format:check` checks that formatting remains consistent.
- `npm run check:source` verifies the complete category inventory and local imports/resource URLs, including filename case.
- `node scripts/source-audit.mjs --write` updates the index when files are added or removed.
- `npm test` and `npm run build` verify behavior and the generated Worker.

The formatter is a development tool fetched on demand; it adds no runtime dependency. Licensed libraries in `web/vendor`, weather/geographic datasets, generated `dist`, and historical reference material are excluded from formatting. Source values, numerical algorithms, authentication boundaries and public module paths must remain intact.

The build script uses explicit adapter groups and handles multiline imports. Build output is generated and must never be edited directly. Follow [DESIGN.md](DESIGN.md), [UI_AUDIT.md](UI_AUDIT.md) and [progress.md](progress.md) for product conventions, diagnosed issues and release history.

