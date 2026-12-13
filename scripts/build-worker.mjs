import { readFile, readdir, mkdir, writeFile, rm, cp } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

// 1. Browser assets: package authored files and licensed vendored resources.
const assets = {};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.geojson': 'application/geo+json',
  '.epw': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};
async function collectAssets(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = prefix + '/' + item.name;
    if (item.isDirectory()) {
      if (!item.name.startsWith('.')) await collectAssets(resolve(directory, item.name), path);
    } else {
      assets[path] = {
        type: types[extname(item.name)] || 'application/octet-stream',
        body: (await readFile(resolve(directory, item.name))).toString('base64'),
      };
    }
  }
}

// 2. Server adapters: controlled local modules, isolated to avoid identifier collisions.
// Static import declarations may span lines; whitespace must not affect deployment.
function stripModule(source) {
  return source
    .replace(/^import\s+(?:[\s\S]*?\s+from\s+)?['"][^'"]+['"]\s*;\s*/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');
}
async function adapter(name, paths) {
  const sources = await Promise.all(paths.map((path) => readFile(path, 'utf8')));
  return (
    'const ' +
    name +
    '=(()=>{\n' +
    sources.map(stripModule).join('\n') +
    '\nreturn ' +
    name +
    ';\n})();\n'
  );
}
const adapters = [
  ['{publicAccess,publicShell}', ['backend/public-access.js']],
  ['buildingDataResponse', ['backend/building-data.js']],
  ['publicDataResponse', ['backend/public-data.js']],
  ['dayWindResponse', ['web/site-policy.js', 'web/daily-wind.js', 'backend/day-wind.js']],
  ['projectsResponse', ['web/site-policy.js', 'backend/projects.js']],
  ['researchRecordsResponse', ['web/site-policy.js', 'backend/research-records.js']],
];
const serverModules = [];
for (const [name, paths] of adapters) serverModules.push(await adapter(name, paths));
serverModules.push(stripModule(await readFile('worker/handler.js', 'utf8')));
const handler = serverModules.join('\n');
if (/^import\s/m.test(handler)) throw Error('Worker bundle contains an unresolved static import.');

// 3. Deployment outputs: the manifest and Worker are generated, never hand-edited.
await collectAssets('web');
await mkdir('dist/server', { recursive: true });
await writeFile(
  'dist/server/index.js',
  handler +
    '\nconst assets=' +
    JSON.stringify(assets) +
    ';\nexport default createHandler(assets);\n',
);
// Cloudflare Workers: the same server code, with web files served by the assets binding
// (see wrangler.jsonc), so the script stays inside the Workers size limit.
await mkdir('dist/cloudflare', { recursive: true });
await writeFile('dist/cloudflare/index.js', handler + '\nexport default createHandler({});\n');
// Cloudflare Pages: the web files plus the same server code as _worker.js.
await rm('dist/pages', { recursive: true, force: true });
await cp('web', 'dist/pages', { recursive: true });
await writeFile('dist/pages/_worker.js', handler + '\nexport default createHandler({});\n');
console.log('Built Worker with ' + Object.keys(assets).length + ' protected/public assets.');
