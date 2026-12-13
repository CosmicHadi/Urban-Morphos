import { solarAt } from './map-model.js';
const number = (v) => Number(v.toFixed(1));
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthlyGraphic(rows, key) {
  const values = rows.map((r) => r[key]),
    valid = values.filter(Number.isFinite);
  if (!valid.length) return '<p class="no-data">No data</p>';
  const temp = key === 'temperature',
    radiation = key === 'ghi',
    color = temp ? '#a8452f' : radiation ? '#dfb259' : '#6e9a72',
    unit = temp ? '°C' : radiation ? 'kWh/m²' : '%',
    extent = temp ? rows.flatMap((r) => [r.minimum, r.maximum]).filter(Number.isFinite) : valid;
  let lo = temp ? Math.min(0, ...extent) : 0,
    hi = key === 'humidity' ? 100 : Math.max(...extent, 1),
    step = hi - lo > 100 ? 50 : hi - lo > 40 ? 20 : 10;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const x = (i) => 32 + i * 23.2,
    y = (v) => 125 - ((v - lo) / (hi - lo || 1)) * 100;
  let body = '';
  for (let v = lo; v <= hi; v += step)
    body +=
      '<path d="M28 ' +
      y(v) +
      'H299" stroke="#f0f0f0"/><text x="23" y="' +
      (y(v) + 3) +
      '" text-anchor="end">' +
      number(v) +
      '</text>';
  if (temp)
    for (let i = 0; i < rows.length; i++) {
      let r = rows[i];
      if (Number.isFinite(r.minimum) && Number.isFinite(r.maximum))
        body +=
          '<path d="M' +
          x(i) +
          ' ' +
          y(r.minimum) +
          'V' +
          y(r.maximum) +
          '" stroke="' +
          color +
          '" stroke-opacity=".2" stroke-width="8"/>';
    }
  if (radiation)
    body += rows
      .map((r, i) =>
        Number.isFinite(r.ghi)
          ? '<rect x="' +
            (x(i) - 6) +
            '" y="' +
            y(r.ghi) +
            '" width="12" height="' +
            (125 - y(r.ghi)) +
            '" fill="' +
            color +
            '"><title>' +
            months[i] +
            ': ' +
            number(r.ghi) +
            ' kWh/m² GHI</title></rect>' +
            (Number.isFinite(r.dhi)
              ? '<rect x="' +
                (x(i) - 6) +
                '" y="' +
                y(r.dhi) +
                '" width="12" height="' +
                (125 - y(r.dhi)) +
                '" fill="#f0dcae"/>'
              : '')
          : '',
      )
      .join('');
  else {
    let path = '',
      connected = false;
    values.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        connected = false;
        return;
      }
      path += (connected ? 'L' : 'M') + x(i) + ' ' + y(v);
      connected = true;
    });
    body +=
      '<path d="' +
      path +
      '" fill="none" stroke="' +
      color +
      '" stroke-width="1.6"/>' +
      values
        .map((v, i) =>
          Number.isFinite(v)
            ? '<circle cx="' +
              x(i) +
              '" cy="' +
              y(v) +
              '" r="2.8" fill="white" stroke="' +
              color +
              '"><title>' +
              months[i] +
              ': ' +
              number(v) +
              ' ' +
              unit +
              '</title></circle>'
            : '',
        )
        .join('');
  }
  body +=
    months
      .map((m, i) => '<text x="' + x(i) + '" y="141" text-anchor="middle">' + (i + 1) + '</text>')
      .join('') +
    '<text x="28" y="12">' +
    unit +
    '</text>';
  return (
    '<svg class="insight-chart" viewBox="0 0 312 154" role="img" aria-label="Monthly ' +
    key +
    '">' +
    body +
    '</svg><div class="chart-key"><i style="background:' +
    color +
    '"></i>' +
    (temp
      ? 'Monthly mean · pale range = hourly minimum–maximum'
      : radiation
        ? 'GHI total · pale portion = diffuse radiation'
        : 'Monthly mean relative humidity') +
    '</div>'
  );
}
export function windGraphic(series) {
  const colors = ['#dceeef', '#a9d7da', '#6cc0c6', '#339ba3', '#19666b'],
    max = Math.max(1, ...series.wind.map((b) => b.count)),
    radius = 94,
    point = (d, r) => [
      156 + Math.sin((d * Math.PI) / 180) * r,
      131 - Math.cos((d * Math.PI) / 180) * r,
    ];
  let body = '';
  for (let i = 1; i <= 4; i++)
    body +=
      '<circle cx="156" cy="131" r="' +
      (radius * i) / 4 +
      '" fill="none" stroke="#ececec"/><text x="160" y="' +
      (131 - (radius * i) / 4) +
      '">' +
      number(((max * i) / 4 / (series.rows || 1)) * 100) +
      '%</text>';
  for (let i = 0; i < 8; i++) {
    let p = point(i * 45, radius);
    body += '<path d="M156 131L' + p.join(' ') + '" stroke="#ececec"/>';
    let q = point(i * 45, 112);
    body +=
      '<text x="' +
      q[0] +
      '" y="' +
      q[1] +
      '" text-anchor="middle">' +
      ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i] +
      '</text>';
  }
  for (let bin of series.wind) {
    let offset = 0;
    for (let i = 0; i < 5; i++) {
      let count = bin.bins?.[i] || 0;
      if (!count) continue;
      let inner = (radius * offset) / max,
        outer = (radius * (offset + count)) / max,
        a = point(bin.direction - 8, inner),
        b = point(bin.direction - 8, outer),
        c = point(bin.direction + 8, outer),
        d = point(bin.direction + 8, inner);
      body +=
        '<path d="M' +
        a.join(' ') +
        'L' +
        b.join(' ') +
        'A' +
        outer +
        ' ' +
        outer +
        ' 0 0 1 ' +
        c.join(' ') +
        'L' +
        d.join(' ') +
        'A' +
        inner +
        ' ' +
        inner +
        ' 0 0 0 ' +
        a.join(' ') +
        'Z" fill="' +
        colors[i] +
        '"><title>' +
        bin.direction +
        '° · ' +
        count +
        ' hours</title></path>';
      offset += count;
    }
  }
  return (
    '<svg class="wind-rose" viewBox="0 0 312 265" role="img" aria-label="Wind direction and speed frequency">' +
    body +
    '</svg><div class="chart-speed-key">' +
    colors
      .map(
        (c, i) =>
          '<span><i style="background:' +
          c +
          '"></i>' +
          ['0–1', '1–3', '3–5', '5–7', '7+'][i] +
          '</span>',
      )
      .join('') +
    '</div><p class="chart-unit">Wind speed · m/s</p>'
  );
}
export function sunGraphic(study, year) {
  let point = (az, alt) => [
      156 + Math.sin((az * Math.PI) / 180) * (90 - alt),
      124 - Math.cos((az * Math.PI) / 180) * (90 - alt),
    ],
    body = '';
  for (let alt of [0, 30, 60])
    body +=
      '<circle cx="156" cy="124" r="' +
      (90 - alt) +
      '" fill="none" stroke="#ececec"/><text x="160" y="' +
      (124 - (90 - alt)) +
      '">' +
      alt +
      '°</text>';
  for (let i = 0; i < 8; i++) {
    let p = point(i * 45, -16);
    body +=
      '<text x="' +
      p[0] +
      '" y="' +
      p[1] +
      '" text-anchor="middle">' +
      ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i] +
      '</text>';
  }
  for (let [date, color] of [
    ['06-21', '#c2694b'],
    ['03-20', '#dfb259'],
    ['12-21', '#7aa4c0'],
  ]) {
    let path = '',
      started = false;
    for (let h = 0; h <= 24; h += 0.2) {
      let s = solarAt(year + '-' + date, h, study);
      if (s.altitude < 0) {
        started = false;
        continue;
      }
      let p = point(s.azimuth, s.altitude);
      path += (started ? 'L' : 'M') + p.join(' ');
      started = true;
    }
    body += '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="1.4"/>';
  }
  return (
    '<svg class="wind-rose" viewBox="0 0 312 246" role="img" aria-label="Solstice and equinox sun paths">' +
    body +
    '</svg><div class="chart-speed-key"><span><i style="background:#c2694b"></i>June</span><span><i style="background:#dfb259"></i>Equinox</span><span><i style="background:#7aa4c0"></i>December</span></div>'
  );
}
