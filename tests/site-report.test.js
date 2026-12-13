import test from 'node:test';
import assert from 'node:assert/strict';
import { composeReport } from '../web/site-report.js';
test('report exports only selected parts and namespaces repeated map clips', () => {
  let drawing = {
    width: 100,
    height: 100,
    svg: '<svg><defs><clipPath id="site"><rect width="10" height="10"/></clipPath></defs><g clip-path="url(#site)"><path d="M0 0L1 1"/></g></svg>',
  };
  let parts = ['Location', 'View'].map((name) => ({
      name,
      drawing,
      note: 'Measured geometry',
      source: 'OSM',
      acquired: '2026-10-28',
    })),
    scene = { study: { name: 'Dubai' }, date: '2026-10-28' };
  let out = composeReport(parts, scene);
  let ids = [...out.svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 2);
  assert.match(out.svg, /Location/);
  assert.match(out.svg, /View/);
  assert.doesNotMatch(composeReport([parts[0]], scene).svg, /02 \/ View/);
  assert.throws(() => composeReport([], scene), /Select/);
  assert.doesNotMatch(out.svg, /<image/);
});
