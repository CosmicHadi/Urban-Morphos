import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeStudyLink, decodeStudyLink } from '../web/study-link.js';
import { pngDPI } from '../web/png-resolution.js';
import { square } from '../web/boundary.js';
import { studyCity } from '../web/site-policy.js';
import { academicPlate } from '../web/academic-plate.js';
import { planDXF } from '../web/plate-datasets.js';
import { fromGeoJSON } from '../web/osm.js';
import { prepareSite } from '../web/research-data.js';
import { benchmarkGeoJSON } from '../web/research-benchmark.js';
const study = studyCity('dubai'),
  boundary = square(study.center, 400),
  raw = fromGeoJSON(benchmarkGeoJSON(study), study),
  state = {
    study,
    boundary,
    boundaryId: 'test',
    loaded: true,
    date: '2026-03-20',
    data: prepareSite(raw, boundary, study),
    raw,
  };
test('study links round-trip Unicode setup without including credentials or notes', () => {
  state.studyProtocol = {
    label: 'دبي study',
    annotations: 'private research note',
    solarWindow: [8, 16],
  };
  const hash = encodeStudyLink(state),
    link = decodeStudyLink(hash);
  assert.equal(link.protocol.label, 'دبي study');
  assert.equal(link.protocol.annotations, undefined);
  assert.deepEqual(link.boundary, boundary);
  assert.throws(
    () =>
      decodeStudyLink(
        '#morphos=' + btoa(JSON.stringify({ v: 1, city: 'other', boundary, date: state.date })),
      ),
    /Unsupported/,
  );
});
test('PNG physical metadata is 300dpi and repeated writing replaces rather than duplicates it', () => {
  const input = new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC2kAAAAASUVORK5CYII=',
        'base64',
      ),
    ),
    one = pngDPI(input),
    two = pngDPI(one);
  assert.deepEqual(two, one);
  const i = Buffer.from(one).indexOf('pHYs');
  assert.ok(i > 0);
  assert.equal(new DataView(one.buffer).getUint32(i + 4), 11811);
  assert.equal(one[i + 12], 1);
});
test('five plate stages retain explicit named zones and selected physical paper dimensions', () => {
  for (let stage = 1; stage <= 5; stage++) {
    const d = academicPlate(state, { stage });
    assert.equal(d.stage, stage);
    assert.equal(d.physical.width, 420);
    assert.equal(d.physical.height, 297);
    assert.match(d.svg, /A_Protocol_and_provenance/);
    assert.match(d.svg, /B_Primary_spatial_canvas/);
    assert.doesNotMatch(d.svg, /NaN|Infinity|(?:cx|cy|width|height)="undefined"/);
  }
  assert.equal(academicPlate(state, { format: 'square' }).physical.width, 254);
});
test('DXF is a metre-based 2D plan including case boundary and no invented building elevations', () => {
  const d = planDXF(state);
  assert.match(d, /\$INSUNITS\r\n70\r\n6/);
  assert.match(d, /CASE_BOUNDARY/);
  assert.match(d, /LWPOLYLINE/);
  assert.doesNotMatch(d, /\r\n30\r\n/);
});
