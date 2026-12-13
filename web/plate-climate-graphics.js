import { solarAt } from './map-model.js';
export function sunPathProof(study, year) {
  const cx = 160,
    cy = 135,
    R = 95;
  let body =
    '<circle cx="160" cy="135" r="95" fill="none" stroke="#b6b9b1"/><path d="M55 135H265M160 30V240" stroke="#d5d7d1"/><text x="160" y="25" text-anchor="middle">N</text>';
  for (const [i, day] of ['06-21', '03-20', '12-21'].entries()) {
    const points = [];
    for (let h = 4; h <= 20; h += 0.25) {
      const s = solarAt(year + '-' + day, h, study);
      if (s.altitude <= 0) continue;
      const r = R * Math.tan((((90 - s.altitude) / 2) * Math.PI) / 180),
        a = (s.azimuth * Math.PI) / 180;
      points.push([cx + Math.sin(a) * r, cy - Math.cos(a) * r]);
    }
    body +=
      '<path d="' +
      points.map((p, j) => (j ? 'L' : 'M') + p.join(',')).join(' ') +
      '" stroke="' +
      ['#bd821c', '#477c68', '#75609c'][i] +
      '" fill="none" stroke-width="2"/><text x="12" y="' +
      (267 + i * 15) +
      '">' +
      day +
      ' · LAST reference</text>';
  }
  return {
    width: 320,
    height: 320,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><g font-family="Arial,sans-serif" font-size="11" fill="#343a35"><text x="12" y="14" font-weight="bold">Stereographic solar paths</text>' +
      body +
      '</g></svg>',
  };
}
export function windRoseProof(state) {
  const rows =
      state.climate?.rows ||
      state.researchStreet?.sections?.[0]?.frames
        ?.filter((f) => f.isHourly !== false)
        .map((f) => ({ speed: f.wind?.referenceSpeed, direction: f.wind?.referenceDirection })) ||
      [],
    valid = rows.filter(
      (r) => Number.isFinite(r.speed) && Number.isFinite(r.direction) && r.speed > 0,
    ),
    bins = new Array(12).fill(0);
  for (const r of valid) bins[Math.floor(((r.direction + 15) % 360) / 30)]++;
  const max = Math.max(1, ...bins);
  let body = '<circle cx="160" cy="145" r="95" fill="none" stroke="#b7bdb5"/>';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6,
      x = 160 + ((Math.sin(a) * bins[i]) / max) * 90,
      y = 145 - ((Math.cos(a) * bins[i]) / max) * 90;
    body += '<path d="M160 145L' + x + ' ' + y + '" stroke="#477c68" stroke-width="12"/>';
  }
  body +=
    '<text x="160" y="36" text-anchor="middle">N</text><text x="12" y="270">' +
    (valid.length
      ? valid.length + ' supported non-calm records'
      : 'Regional wind records not loaded') +
    '</text><text x="12" y="288">' +
    (state.climate ? 'Loaded regional climate period' : 'Selected-day regional forcing') +
    '</text>';
  return {
    width: 320,
    height: 320,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><g font-family="Arial,sans-serif" font-size="11" fill="#343a35"><text x="12" y="14" font-weight="bold">Regional wind rose / frequency</text>' +
      body +
      '</g></svg>',
  };
}
