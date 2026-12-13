import { assertSiteScope, studyCity } from './site-policy.js';
export function encodeStudyLink(state) {
  const p = state.studyProtocol || {},
    value = {
      v: 1,
      city: state.study.id,
      boundary: state.boundary,
      date: state.date,
      protocol: {
        label: p.label,
        fabric: p.fabric,
        sampleId: p.sampleId,
        solarWindow: p.solarWindow,
      },
    };
  return (
    '#morphos=' +
    btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  );
}
export function decodeStudyLink(hash) {
  if (!hash.startsWith('#morphos=')) return null;
  if (hash.length > 24000) throw Error('Study link exceeds its supported size.');
  const value = JSON.parse(
    decodeURIComponent(escape(atob(hash.slice(9).replaceAll('-', '+').replaceAll('_', '/')))),
  );
  if (value.v !== 1 || !studyCity(value.city)) throw Error('Unsupported study link.');
  if (!Array.isArray(value.boundary) || value.boundary.length > 200)
    throw Error('Unsupported study boundary.');
  assertSiteScope(value.boundary, value.city);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.date)) throw Error('Unsupported reference date.');
  return value;
}
