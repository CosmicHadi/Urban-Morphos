import { okabeIto } from './academic-symbology.js';
const legacyUseColors = {
  Residential: '#d7b65c',
  Commercial: '#cf797c',
  Office: '#d69a60',
  Industrial: '#a78ab7',
  Education: '#719ec8',
  Healthcare: '#56a69e',
  Recreation: '#7da66d',
  Other: '#a99f91',
  Unknown: '#aeb8c2',
};
export const useColors = okabeIto;
export function buildingUse(p) {
  let x = String(p['building:use'] || p.use || p.building || p.class?.primary || '').toLowerCase();
  if (p.amenity && ['school', 'university', 'college', 'kindergarten'].includes(p.amenity))
    return 'Education';
  if (p.amenity && ['hospital', 'clinic', 'doctors'].includes(p.amenity)) return 'Healthcare';
  if (/residential|apartments|house|villa|detached|dormitory/.test(x)) return 'Residential';
  if (p.office || /office/.test(x)) return 'Office';
  if (p.shop || /commercial|retail|hotel|shop/.test(x)) return 'Commercial';
  if (/industrial|warehouse|factory/.test(x)) return 'Industrial';
  if (/school|university|college/.test(x)) return 'Education';
  if (/hospital|clinic/.test(x)) return 'Healthcare';
  if (/stadium|sports|recreation/.test(x)) return 'Recreation';
  return x && x !== 'yes' ? 'Other' : 'Unknown';
}
export function landColor(p) {
  let x = p.landuse || p.leisure || p.natural || '';
  if (/residential/.test(x)) return '#e4c970';
  if (/commercial|retail/.test(x)) return '#dc7376';
  if (/industrial/.test(x)) return '#aa8eac';
  if (/park|forest|grass|garden|recreation|wood/.test(x)) return '#add398';
  if (x === 'water') return '#83b6cf';
  return '#dbdee3';
}
export function roadColor(p) {
  return /motorway|trunk|primary/.test(p.highway)
    ? '#c17867'
    : /secondary|tertiary/.test(p.highway)
      ? '#d7b665'
      : /footway|path|pedestrian|steps/.test(p.highway)
        ? '#679887'
        : '#8b96a6';
}
export function isGreen(p) {
  return /park|forest|grass|garden|recreation|wood|meadow/.test(
    p.landuse || p.leisure || p.natural || '',
  );
}
export function isTransit(p) {
  return (
    p.railway === 'station' ||
    p.highway === 'bus_stop' ||
    p.public_transport === 'platform' ||
    p.public_transport === 'station'
  );
}
export function ageYear(p) {
  let raw = p.start_date || p['building:year'] || p.year_built;
  if (!raw) return null;
  let y = Number(String(raw).slice(0, 4));
  return /^\d{4}/.test(String(raw)) && y > 1500 && y <= new Date().getUTCFullYear() ? y : null;
}
