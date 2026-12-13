import { hydrateSavedShade } from '../web/saved-project-data.js';
import { packSavedProject, restoreSavedProject } from '../web/saved-project-codec.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { projectsResponse, validateProjectManifest } from '../backend/projects.js';
import { studyCities } from '../web/site-policy.js';
import { projectCache, savedContextResult } from '../web/saved-project-data.js';
test('twenty-five saved references commit with metadata checks and no open object bodies', async () => {
  let checked = 0,
    written = 0;
  const sha = 'a'.repeat(64),
    dates = ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-21'];
  const manifest = {
    schema: 'urban-morphos-saved-project-1',
    id: 'project-1',
    name: 'Project 1',
    sites: studyCities.map((c) => ({
      cityId: c.id,
      label: 'Saved site',
      center: c.center,
      radius: 2000,
      sha256: sha,
      bytes: 1,
      shadeMaps: dates.map((date) => ({ date, sha256: sha, bytes: 1 })),
    })),
  };
  const store = {
    head: async () => {
      checked++;
      return { size: 1 };
    },
    get: async () => {
      throw Error('Opening bodies during existence checks can exhaust edge connections');
    },
    put: async () => {
      written++;
    },
  };
  const response = await projectsResponse(
    new Request('https://example.test/api/projects/project-1', {
      method: 'POST',
      body: JSON.stringify(manifest),
    }),
    store,
  );
  assert.equal(response.status, 201);
  assert.equal(checked, 25);
  assert.equal(written, 2);
});
test('saved project commits only after five checksummed cases exist', async () => {
  const entries = new Map(),
    store = {
      head: async (k) => (entries.has(k) ? { key: k } : null),
      get: async (k) =>
        entries.has(k)
          ? { body: entries.get(k), json: async () => JSON.parse(entries.get(k)) }
          : null,
      put: async (k, v) => entries.set(k, v),
    };
  const sites = studyCities.map((c) => {
    const bytes = gzipSync(JSON.stringify({ city: c.id }));
    return {
      cityId: c.id,
      label: 'Central site',
      center: c.center,
      radius: 2000,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
      body: bytes,
    };
  });
  const manifest = {
    schema: 'urban-morphos-saved-project-1',
    id: 'project-1',
    name: 'Project 1',
    sites: sites.map(({ body, ...s }) => s),
  };
  const request = (url, body) =>
    new Request('https://example.test/api/projects/project-1' + url, { method: 'POST', body });
  assert.equal((await projectsResponse(request('', JSON.stringify(manifest)), store)).status, 409);
  for (const s of sites) {
    assert.equal(
      (await projectsResponse(request('?case=' + s.cityId + '&sha=' + s.sha256, s.body), store))
        .status,
      201,
    );
  }
  const shade = gzipSync(JSON.stringify({ schema: 'urban-morphos-shade-map-1' })),
    shadeSha = createHash('sha256').update(shade).digest('hex');
  manifest.sites[0].shadeMaps = [{ date: '2026-03-20', sha256: shadeSha, bytes: shade.length }];
  assert.equal((await projectsResponse(request('', JSON.stringify(manifest)), store)).status, 409);
  assert.equal(
    (await projectsResponse(request('?case=dubai&sha=' + shadeSha, shade), store)).status,
    201,
  );
  assert.equal((await projectsResponse(request('', JSON.stringify(manifest)), store)).status, 201);
  const read = await projectsResponse(
    new Request('https://example.test/api/projects/project-1'),
    store,
  );
  assert.equal((await read.json()).sites.length, 5);
  const map = await projectsResponse(
    new Request('https://example.test/api/projects/project-1?case=dubai&shadeDate=2026-03-20'),
    store,
  );
  assert.equal(map.status, 200);
  assert.equal(map.headers.get('X-Content-SHA256'), shadeSha);
  assert.deepEqual(Buffer.from(await map.arrayBuffer()), shade);
  assert.equal(
    (
      await projectsResponse(
        new Request('https://example.test/api/projects/project-1?case=dubai&shadeDate=2026-06-21'),
        store,
      )
    ).status,
    404,
  );

  assert.throws(() =>
    validateProjectManifest({ ...manifest, sites: [sites[0], ...manifest.sites.slice(0, 4)] }),
  );
  assert.equal(
    (
      await projectsResponse(
        request('?case=dubai&sha=' + sites[0].sha256, gzipSync('wrong')),
        store,
      )
    ).status,
    400,
  );
});
test('saved analysis cache cannot survive a boundary revision or changed settings', () => {
  const state = {
    boundaryId: 'a',
    revision: 1,
    savedAnalyses: {
      siteKey: 'a:1',
      context: { wind: { options: { fine: true }, result: { ok: true } } },
    },
  };
  assert.ok(savedContextResult(state, 'wind', { fine: true }));
  assert.equal(savedContextResult(state, 'wind', { fine: false }), null);
  state.revision = 2;
  assert.equal(projectCache(state), null);
});

test('internal saved-project references round-trip route and point values', () => {
  const route = { id: 'r', a: [0, 0], b: [10, 0], pointIndices: [0] },
    value = { hours: 1, fraction: 0.5, daylightHours: 2, longestSun: 1, mask: [true, false] };
  const snapshot = {
    precomputed: {
      context: {},
      shade: {
        prepared: {
          supported: 1,
          missing: 0,
          routes: [route],
          points: [{ point: [1, 2], weight: 1, route: 0 }],
        },
        results: [
          {
            date: '2026-03-20',
            times: [{}, {}],
            daylightHours: 2,
            pointValues: [value],
            routes: [
              {
                ...route,
                sampledLength: 10,
                hours: 1,
                fraction: 0.5,
                longestSun: 1,
                longestGapMetres: 5,
                atTime: [1, 0],
                sunIntervals: [[], []],
              },
            ],
          },
        ],
      },
    },
    researchArtifacts: { records: [] },
  };
  const restored = restoreSavedProject(
    JSON.parse(JSON.stringify(packSavedProject(structuredClone(snapshot)))),
  );
  assert.deepEqual(restored.precomputed.shade.results[0].pointValues[0], value);
  assert.deepEqual(
    restored.precomputed.shade.results[0].routes,
    snapshot.precomputed.shade.results[0].routes,
  );
});

test('saved shade geometry hydrates the matching date without changing numerical route results', () => {
  const routes = [{ id: 'walk', fraction: 0.5 }],
    cache = {
      prepared: { points: [], routes, buildings: [] },
      results: [
        {
          date: '2026-03-20',
          routes,
          frames: [{ hour: 12, shadow: [], area: 0 }],
          meanFraction: 0.5,
        },
      ],
    };
  const restored = hydrateSavedShade(cache, {
    date: '2026-03-20',
    geometry: { buildings: [{ id: 'b' }] },
    shadows: [
      [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      ],
    ],
    frameAreas: [0.5],
    zones: [],
    common: [],
    commonArea: 0,
    maxFraction: 0.5,
  });
  assert.equal(restored.prepared.buildings.length, 1);
  assert.equal(restored.result.routes, routes);
  assert.equal(restored.result.meanFraction, 0.5);
  assert.equal(restored.result.frames[0].area, 0.5);
  assert.equal(cache.prepared.buildings.length, 0);
  assert.throws(() => hydrateSavedShade(cache, { date: '2026-06-21', shadows: [] }));
});
