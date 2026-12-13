import { build } from 'esbuild';
import { readdir, writeFile } from 'node:fs/promises';
const workers = (await readdir('web')).filter((n) => n.endsWith('-worker.js'));
const common = {
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  legalComments: 'external',
  logLevel: 'warning',
  metafile: true,
};
const main = await build({
  ...common,
  entryPoints: ['web/research.js'],
  outfile: 'web/research.bundle.js',
});
const compiled = await build({
  ...common,
  entryPoints: workers.map((n) => 'web/' + n),
  outdir: 'web/runtime',
});
await writeFile(
  'web/runtime/build.json',
  JSON.stringify({
    version: 1,
    workers,
    entryRequestsBefore: Object.keys(main.metafile.inputs).length,
    entryRequestsAfter: 1,
    entryBytes: main.metafile.outputs['web/research.bundle.js'].bytes,
  }),
);
console.log(
  `Browser runtime: ${Object.keys(main.metafile.inputs).length} entry modules -> one bundle; ${workers.length} bundled worker entries.`,
);
