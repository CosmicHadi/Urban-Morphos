import { transliterate } from './vendor/transliteration.js';

// Prefer supplied English names. Romanization is a fallback for proper names,
// never a claim that an official English translation has been supplied.
const cache = new Map(),
  latin = /^[\p{Script=Latin}\p{N}\p{P}\p{Z}\p{M}]+$/u;
const aliases = new Map([
  ['قناة دبي', 'Dubai Canal'],
  ['قناة دبي المائية', 'Dubai Water Canal'],
  ['قناة الجداف - دبي', 'Al Jaddaf Canal - Dubai'],
  ['مراسي درايف', 'Marasi Drive'],
]);
export function englishText(value, fallback = '') {
  const source = String(value ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim();
  if (!source) return fallback;
  if (latin.test(source)) return source;
  if (cache.has(source)) return cache.get(source) || fallback;
  const text =
    aliases.get(source) ||
    transliterate(source, { unknown: '', trim: true }).replace(/\s+/g, ' ').trim();
  if (cache.size >= 10000) cache.clear();
  cache.set(source, text);
  return text || fallback;
}
export function englishName(properties = {}, fallback = '') {
  for (const key of [
    'name:en',
    'official_name:en',
    'name_en',
    'nameEn',
    'english_name',
    'name:latin',
    'int_name',
  ]) {
    const text = String(properties[key] ?? '').trim();
    if (text && latin.test(text)) return text;
  }
  return englishText(properties.name ?? properties.label, fallback);
}
export function englishProperties(properties = {}) {
  const p = { ...properties };
  if (p.name || p['name:en'] || p.name_en || p.int_name) {
    p['name:original'] = p['name:original'] || p.name;
    p.name = englishName(p);
  }
  if (p.label) p.label = englishText(p.label);
  return p;
}
