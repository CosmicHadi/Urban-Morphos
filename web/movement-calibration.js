const validDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
export function parseCountsCSV(text) {
  const rows = [];
  let row = [],
    value = '',
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n';
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(value.replace(/\r$/, ''));
      value = '';
      if (c === '\n') {
        if (row.some((v) => v.trim())) rows.push(row);
        row = [];
      }
    } else value += c;
  }
  if (quoted) throw Error('Unclosed quoted CSV field.');
  const header = rows.shift()?.map((x) => x.replace(/^\uFEFF/, '').trim()),
    required = ['segment_key', 'observed_count', 'duration_minutes', 'observation_date', 'source'];
  if (!header || required.some((k) => !header.includes(k)))
    throw Error('CSV requires ' + required.join(', '));
  if (rows.length > 50000) throw Error('Maximum50,000 count records.');
  const parsed = rows.map((values) => {
    const r = Object.fromEntries(header.map((k, i) => [k, values[i] || ''])),
      count = Number(r.observed_count),
      duration = Number(r.duration_minutes);
    if (
      !r.segment_key ||
      !r.observed_count.trim() ||
      !Number.isFinite(count) ||
      count < 0 ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      !validDate(r.observation_date) ||
      !r.source.trim()
    )
      throw Error(
        'Every count needs a segment key, nonnegative count, positive duration, date and source. Blank count is not zero.',
      );
    return { ...r, count, hourly: (count * 60) / duration };
  });
  const keys = parsed.map((r) => r.segment_key);
  if (new Set(keys).size !== keys.length)
    throw Error(
      'Aggregate repeated observations to one explicitly defined period per segment before fitting.',
    );
  return parsed;
}
export function calibrateMovement(result, counts = []) {
  if (!counts.length) return result;
  const index = new Map(counts.map((r) => [r.segment_key, r])),
    pairs = result.features
      .map((f) => ({ f, o: index.get(f.properties.segmentKey) }))
      .filter((p) => p.o && Number.isFinite(p.f.properties.value)),
    den = pairs.reduce((s, p) => s + p.f.properties.value ** 2, 0);
  if (pairs.length < 3 || !den)
    return {
      ...result,
      calibration: {
        status: 'Insufficient matched nonzero scenario support',
        matched: pairs.length,
        uploaded: counts.length,
      },
      limitations: [
        ...(result.limitations || []),
        'At least3matched segments and nonzero model support are required for a fitted scale.',
      ],
    };
  const factor = pairs.reduce((s, p) => s + p.f.properties.value * p.o.hourly, 0) / den,
    rmse = Math.sqrt(
      pairs.reduce((s, p) => s + (p.f.properties.value * factor - p.o.hourly) ** 2, 0) /
        pairs.length,
    );
  return {
    ...result,
    status: 'calibrated scenario; not observed flow',
    features: result.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        uncalibratedValue: f.properties.value,
        value: Number.isFinite(f.properties.value) ? f.properties.value * factor : null,
        observedHourly: index.get(f.properties.segmentKey)?.hourly ?? null,
      },
    })),
    calibration: {
      status: 'Fitted multiplicative scale; independent validation absent',
      matched: pairs.length,
      uploaded: counts.length,
      factor,
      trainingRMSE: rmse,
      observations: counts,
    },
    limitations: [
      ...(result.limitations || []),
      'CSV observations are user-supplied, not independently source-confirmed. Same-sample RMSE is calibration fit, not out-of-sample validation. Unmeasured links remain modelled; a scale fit does not calibrate the OD pattern.',
    ],
  };
}
