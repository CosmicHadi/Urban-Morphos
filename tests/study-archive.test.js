import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveGraph, restoreArchiveGraph } from '../web/study-archive.js';
test('archive preserves shared geometry without repeating and omits credentials', () => {
  const geometry = {
      coordinates: [
        [1, 2],
        [3, 4],
      ],
    },
    source = { a: geometry, b: geometry, password: 'secret', runs: [{ geometry }] };
  const saved = archiveGraph(source),
    out = restoreArchiveGraph(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(out.a, geometry);
  assert.equal(out.a, out.b);
  assert.equal(out.a, out.runs[0].geometry);
  assert.equal(out.password, undefined);
});
test('archive restores self references and rejects invalid references', () => {
  const v = {};
  v.self = v;
  const out = restoreArchiveGraph(JSON.parse(JSON.stringify(archiveGraph(v))));
  assert.equal(out.self, out);
  assert.throws(() =>
    restoreArchiveGraph({ storageEncoding: 'graph-1', nodes: [], entry: { $umRef: 2 } }),
  );
});

test('background codec round trips shared results and opens legacy JSON archives', async () => {
  let received;
  globalThis.self = {
    postMessage: (value) => {
      received = value;
    },
  };
  await import('../web/project-codec-worker.js');
  const geometry = {
    coordinates: [
      [0, 1],
      [1, 2],
    ],
  };
  await self.onmessage({
    data: { action: 'encode', value: { application: 'UrbanMorphos', a: geometry, b: geometry } },
  });
  assert.ok(received.value instanceof Blob);
  const blob = received.value;
  await self.onmessage({ data: { action: 'decode', value: blob } });
  assert.equal(received.value.a, received.value.b);
  const legacy = await new Response(
    new Blob([JSON.stringify({ application: 'UrbanMorphos', version: 2 })])
      .stream()
      .pipeThrough(new CompressionStream('gzip')),
  ).blob();
  await self.onmessage({ data: { action: 'decode', value: legacy } });
  assert.equal(received.value.version, 2);
  delete globalThis.self;
});
