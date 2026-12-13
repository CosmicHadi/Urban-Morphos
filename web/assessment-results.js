const n = (v, d = 1) =>
  Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: d }) : '—';
export function assessmentHeatmap(a) {
  if (a.type !== 'LineString' || !a.rows.some((r) => r.eligible > 0 && r.weight > 0)) return '';
  const length = Math.max(...a.rows.map((r) => r.length)),
    rows = a.rows.filter((r) => r.weight > 0);
  return `<figure><figcaption>Route distance × solar time · darker = more shaded · grey = ineligible ground</figcaption><svg viewBox="0 0 720 ${55 + rows.length * 24}" role="img" aria-label="Route distance time shade heatmap">${rows
    .map(
      (r, i) =>
        `<text x="2" y="${25 + i * 24}">${n(r.hour, 1)}</text>${Array.from(
          { length: 60 },
          (_, j) => {
            const lo = (j * length) / 60,
              hi = ((j + 1) * length) / 60,
              f =
                r.shadedIntervals.reduce(
                  (s, p) => s + Math.max(0, Math.min(hi, p.hi) - Math.max(lo, p.lo)),
                  0,
                ) /
                (hi - lo);
            const eligible = (r.eligibleIntervals || [{ lo: 0, hi: r.length }]).reduce(
              (s, p) => s + Math.max(0, Math.min(hi, p.hi) - Math.max(lo, p.lo)),
              0,
            );
            const shadeFraction = eligible ? Math.min(1, (f * (hi - lo)) / eligible) : null;
            return `<rect x="${60 + j * 10.5}" y="${10 + i * 24}" width="10.6" height="21" fill="${eligible > 0 ? ['#fff0c1', '#d9d0ad', '#a6b5a7', '#648e88', '#28656c'][Math.min(4, Math.floor(shadeFraction * 5))] : '#c9cdd1'}"><title>${n(lo)}–${n(hi)} m · ${eligible > 0 ? n(shadeFraction * 100) + '% of eligible length shaded' : 'Outside eligible open ground'}</title></rect>`;
          },
        ).join('')}`,
    )
    .join(
      '',
    )}<text x="60" y="${42 + rows.length * 24}">0 m</text><text x="690" y="${42 + rows.length * 24}" text-anchor="end">${n(length)} m</text></svg></figure>`;
}
