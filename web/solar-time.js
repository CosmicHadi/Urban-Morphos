export const cityTimezones = {
  dubai: 'Asia/Dubai',
  doha: 'Asia/Qatar',
  riyadh: 'Asia/Riyadh',
  muscat: 'Asia/Muscat',
  manama: 'Asia/Bahrain',
};
export function equationOfTime(date, hour = 12) {
  const d = new Date(date + 'T00:00:00Z'),
    day = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000),
    g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g))
  );
}
export function solarTimestamp(date, hour, study) {
  let utc = hour - study.center[0] / 15;
  for (let i = 0; i < 5; i++) utc = hour - study.center[0] / 15 - equationOfTime(date, utc) / 60;
  return Date.parse(date + 'T00:00:00Z') + utc * 3600000;
}
export function civilLabel(date, hour, study) {
  const timestamp = solarTimestamp(date, hour, study);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: cityTimezones[study.id] || 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(timestamp));
}
