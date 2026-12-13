import test from 'node:test';
import assert from 'node:assert/strict';
import { researchRecordsResponse } from '../backend/research-records.js';
import {
  studyReadiness,
  resultStatus,
  comparisonChecks,
  provenanceHTML,
} from '../web/research-contract.js';
import { assignHeights } from '../web/heights.js';
import { createHandler } from '../worker/handler.js';
import { pbkdf2Sync } from 'node:crypto';
import { comparisonDrawing } from '../web/comparison-graphics.js';
const boundary = [
  [55.27, 25.2],
  [55.275, 25.2],
  [55.275, 25.205],
  [55.27, 25.205],
  [55.27, 25.2],
];
const record = () => ({
  schema: 'urban-morphos-evidence-3',
  protocol: { label: 'Dubai sample', question: 'How much shade?' },
  input: { study: { id: 'dubai', name: 'Dubai' }, boundary, features: [] },
  result: { values: { building_coverage: 0 } },
});
test('production Worker evidence route requires a password session and rejects foreign origins', async () => {
  const data = new Map(),
    env = {
      URBAN_PASSWORD_SALT: 'v3-test',
      URBAN_PASSWORD_HASH: pbkdf2Sync('fixture-only', 'v3-test', 100000, 32, 'sha256').toString(
        'hex',
      ),
      BUCKET: {
        get: async (k) => (data.has(k) ? { json: async () => JSON.parse(data.get(k)) } : null),
        put: async (k, v) => data.set(k, v),
        delete: async (k) => data.delete(k),
        list: async () => ({ objects: [] }),
      },
    };
  const call = (path, options = {}) =>
    createHandler({}).fetch(new Request('https://site.example' + path, options), env);
  assert.equal((await call('/api/research-records')).status, 401);
  assert.equal(
    (await call('/api/research-records', { method: 'POST', body: JSON.stringify(record()) }))
      .status,
    401,
  );
  const login = await call('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: 'fixture-only' }),
    }),
    cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal(
    (
      await call('/api/research-records', {
        headers: { Cookie: cookie, Origin: 'https://foreign.example' },
      })
    ).status,
    403,
  );
  assert.equal((await call('/api/research-records', { headers: { Cookie: cookie } })).status, 200);
  assert.equal(
    (
      await call('/api/research-records', {
        method: 'POST',
        headers: { Cookie: cookie },
        body: JSON.stringify(record()),
      })
    ).status,
    201,
  );
});
test('evidence archive roundtrips immutable content and lists only research keys', async () => {
  const objects = new Map();
  let writes = 0;
  const store = {
    get: async (k) =>
      objects.has(k) ? { json: async () => JSON.parse(objects.get(k).body) } : null,
    put: async (k, body, options) => {
      writes++;
      objects.set(k, { body, ...options });
    },
    list: async (options) => {
      assert.equal(options.prefix, 'research-v3/');
      return {
        objects: [...objects].map(([key, v]) => ({ key, customMetadata: v.customMetadata })),
      };
    },
  };
  const req = () =>
    new Request('https://local/api/research-records', {
      method: 'POST',
      body: JSON.stringify(record()),
    });
  const first = await researchRecordsResponse(req(), store),
    a = await first.json();
  assert.equal(first.status, 201);
  assert.match(a.id, /^[a-f0-9]{64}$/);
  assert.equal((await researchRecordsResponse(req(), store)).status, 201);
  assert.equal(writes, 1);
  const saved = await (
    await researchRecordsResponse(
      new Request('https://local/api/research-records?id=' + a.id),
      store,
    )
  ).json();
  assert.equal(saved.audit.immutable, true);
  assert.equal(saved.result.values.building_coverage, 0);
  const list = await (
    await researchRecordsResponse(new Request('https://local/api/research-records'), store)
  ).json();
  assert.equal(list.records[0].label, 'Dubai sample');
  assert.equal(list.records[0].id, a.id);
});
test('evidence rejects invalid city, malformed geometry, oversized input and invalid identifiers', async () => {
  const store = {};
  for (const mutate of [
    (r) => (r.input.study.id = 'paris'),
    (r) => (r.input.boundary[0] = [0, 0]),
    (r) =>
      (r.input.features = [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [200, 25] } },
      ]),
  ]) {
    const r = record();
    mutate(r);
    const response = await researchRecordsResponse(
      new Request('https://local/api/research-records', {
        method: 'POST',
        body: JSON.stringify(r),
      }),
      store,
    );
    assert.equal(response.status, 400);
  }
  assert.equal(
    (
      await researchRecordsResponse(
        new Request('https://local/api/research-records', {
          method: 'POST',
          body: '{}',
          headers: { 'content-length': String(9 * 1024 * 1024) },
        }),
        store,
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await researchRecordsResponse(
        new Request('https://local/api/research-records?id=../sessions'),
        store,
      )
    ).status,
    400,
  );
  assert.equal(
    (await researchRecordsResponse(new Request('https://local/api/research-records'), null)).status,
    503,
  );
});
test('readiness distinguishes valid height tags, levels and unsupported visual proxies', () => {
  const features = [{ height: '20' }, { height: 'unknown', 'building:levels': '4' }, {}].map(
    (p) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [boundary] },
      properties: { kind: 'building', metrics: {}, ...p },
    }),
  );
  assignHeights(features);
  const r = studyReadiness({ data: { features }, study: { center: [55.27, 25.2] } });
  assert.equal(r.tagged, 1);
  assert.equal(r.inferred, 1);
  assert.equal(r.unknown, 1);
  assert.equal(r.supported, 2);
});
test('research states distinguish zero, not run and insufficient input; provenance escapes HTML', () => {
  assert.equal(resultStatus({ values: { shade_percent: 0 } }, 'shade_percent'), 'Calculated');
  assert.equal(resultStatus({ values: {} }, 'shade_percent'), 'Study not run');
  assert.equal(resultStatus({ values: {} }, 'height_mean'), 'Insufficient input');
  assert.match(provenanceHTML({ shade: { source: '<script>' } }), /&lt;script&gt;/);
  const samples = [
    { area: 100, values: { x: 1 }, protocol: { fabric: 'mixed' }, methodVersion: 'old' },
    { area: 150, values: { x: 1 }, protocol: { fabric: 'mixed' }, methodVersion: 'new' },
  ];
  assert.ok(comparisonChecks(samples, 'x').some((w) => w.text.includes('versions differ')));
  assert.ok(comparisonChecks(samples, 'x').some((w) => w.text.includes('Boundary areas')));
});
test('comparison chart draws negative values from a zero baseline without negative rectangle widths', () => {
  const drawing = comparisonDrawing([
    { cityId: 'dubai', city: 'Dubai', values: { building_coverage: -10 } },
    { cityId: 'london', city: 'London', values: { building_coverage: 20 } },
  ]);
  assert.doesNotMatch(drawing.svg, /width="-/);
  assert.match(drawing.svg, />-10</);
  assert.match(drawing.svg, />20</);
});
