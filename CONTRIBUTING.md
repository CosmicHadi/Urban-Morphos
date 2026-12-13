# Contributing to Urban Morphos

Thank you for helping improve Urban Morphos.

## Reporting a problem

Describe what you did, what you expected and what happened. Include the city, the approximate study area and a screenshot where possible. Do not include passwords or private data.

## Proposing a change

1. Keep changes focused: one fix or feature per change.
2. Follow the conventions in [CODE_ORGANIZATION.md](CODE_ORGANIZATION.md).
3. Register any new source file in `docs/SOURCE-CATEGORIES.json` (or run `node scripts/source-audit.mjs --write`).
4. Run the checks before submitting:

```sh
npm run check:source
npm test
npm run build
```

## Accuracy

Do not change numerical methods, units or source attribution without explaining why and adding a test. Results must stay traceable to their street segment, date and hour.

## Licence

By contributing you agree that your contribution is released under the MIT licence of this project.
