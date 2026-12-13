const finite = Number.isFinite;
/** Fixed-time exposure along the same route; never a moving-traveller heat dose. */
export function continuityRows(model) {
  return model.frames.map((f) => ({
    hour: f.hour,
    totalSunMinutes: f.sunMinutes,
    longestSunMinutes: f.gapMinutes,
    longestGapMetres: f.gapMetres,
    fragmentation: finite(f.sunMetres) && f.sunMetres > 0 ? f.gapMetres / f.sunMetres : null,
  }));
}
export function continuityHTML(model) {
  const rows = continuityRows(model),
    valid = rows.filter((r) => finite(r.totalSunMinutes)),
    max = Math.max(1, ...valid.map((r) => r.totalSunMinutes)),
    x = (i) => 65 + (i * 740) / Math.max(1, rows.length - 1),
    y = (v) => 190 - (v / max) * 140,
    line = (key) =>
      rows
        .map((r, i) => (finite(r[key]) ? (i ? 'L' : 'M') + x(i) + ',' + y(r[key]) : ''))
        .join(' ');
  return (
    '<section class="route-continuity"><h4>How continuous is the protection?</h4><svg viewBox="0 0 900 245" role="img" aria-label="Total exposed walking minutes and longest uninterrupted exposed walking minutes by solar time"><g fill="currentColor" font-family="Arial" font-size="11"><path d="M60 45V190H825" fill="none" stroke="currentColor"/>' +
    [0, 0.5, 1]
      .map(
        (v) =>
          '<text x="52" y="' +
          (y(v * max) + 4) +
          '" text-anchor="end">' +
          (v * max).toFixed(1) +
          '</text>',
      )
      .join('') +
    '<text x="65" y="20">Exposed walking minutes · fixed-time snapshots</text><path d="' +
    line('totalSunMinutes') +
    '" fill="none" stroke="#b36b34" stroke-width="2"/><path d="' +
    line('longestSunMinutes') +
    '" fill="none" stroke="#357f79" stroke-width="2"/>' +
    rows
      .map(
        (r, i) =>
          '<text x="' +
          x(i) +
          '" y="210" text-anchor="middle">' +
          String(Math.floor(r.hour)).padStart(2, '0') +
          ':' +
          String(Math.round((r.hour % 1) * 60)).padStart(2, '0') +
          '</text>',
      )
      .join('') +
    '<text x="65" y="237" fill="#b36b34">Ochre: total sun exposure</text><text x="350" y="237" fill="#357f79">Teal: longest uninterrupted sun exposure</text></g></svg><p class="shade-note">Compare the same route at each sampled solar time. A long continuous sun gap calls for a different intervention from several short gaps, even when daily shade is equal. Walking speed ' +
    model.speed.toFixed(1) +
    ' m/s is specified; this is not a thermal-stress dose or a journey through changing weather.</p></section>'
  );
}
