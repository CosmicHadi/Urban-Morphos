/** Presentation only: these counts do not replace empirical N or readiness checks. */
export function comparisonGuidance({
  loaded = false,
  busy = false,
  current = null,
  records = [],
  saved = [],
} = {}) {
  const count = records.length,
    alreadySaved = !!current && saved.some((s) => s.id === current.id);
  if (busy)
    return {
      count,
      heading: 'Preparing this site',
      description: 'This site is being calculated. Saved cases remain available below.',
      action: 'wait',
    };
  if (!loaded)
    return {
      count,
      heading: count < 2 ? 'Add two areas to compare' : 'Areas to compare',
      description:
        'Draw and load a study area in step 1, or open the Dubai example. Compare areas of similar size.',
      action: 'setup',
    };
  if (!current)
    return {
      count,
      heading: 'Calculate this site',
      description:
        'Retry the current-site calculation before adding it to your comparison. Existing saved cases are retained.',
      action: 'recalculate',
    };
  if (current && !alreadySaved)
    return {
      count,
      heading: count < 2 ? 'Save your first comparison site' : 'Add this site to your cases',
      description:
        'Give the current site a recognizable label, then save its metrics before selecting another boundary.',
      action: 'add',
    };
  return {
    count,
    heading: count < 2 ? 'Add another matched site' : 'Comparison cases',
    description:
      count < 2
        ? 'Your saved case stays in this browser. Select and load another study area to build a matched comparison.'
        : 'Inspect the readiness checks before interpreting differences between cases.',
    action: 'setup',
  };
}
