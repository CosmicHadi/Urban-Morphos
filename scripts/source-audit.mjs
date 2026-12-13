import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, posix } from 'node:path';

// Ordered responsibility categories. Runtime paths stay stable for imports and workers.
const categories = [
  ['entry', 'Application entry and site policy'],
  ['shell', 'Application shell and navigation'],
  ['data', 'Source acquisition and provenance'],
  ['spatial', 'Shared spatial mathematics and indexing'],
  ['analysis', 'Analytical engines and contracts'],
  ['workflow', 'Analysis workflows and controllers'],
  ['render', 'Map, chart, section and interface rendering'],
  ['export', 'Exports, reports and model formats'],
  ['server', 'Authentication and server adapters'],
  ['tooling', 'Build and developer tooling'],
  ['test', 'Automated verification'],
];
const roots = ['web', 'backend', 'worker', 'scripts', 'tests', 'database'];
async function walk(path) {
  const out = [];
  for (const item of await readdir(path, { withFileTypes: true })) {
    if (
      item.name === 'vendor' ||
      item.name === 'weather' ||
      item.name === 'runtime' ||
      item.name.startsWith('.') ||
      item.name.startsWith('research.bundle.js')
    )
      continue;
    const file = path + '/' + item.name;
    if (item.isDirectory()) out.push(...(await walk(file)));
    else if (['.js', '.mjs', '.css', '.html', '.sql'].includes(extname(file))) out.push(file);
  }
  return out;
}
function category(file) {
  const name = posix.basename(file);
  if (!file.includes('/')) return 'tooling';
  if (file.startsWith('tests/')) return 'test';
  if (file.startsWith('backend/') || file.startsWith('worker/')) return 'server';
  if (file.startsWith('scripts/') || file.startsWith('database/')) return 'tooling';
  if (
    /^(research\.js|entrance\.js|index\.html|theme\.js|login-city\.js|site-policy\.js|cities\.js)$/.test(
      name,
    )
  )
    return 'entry';
  if (/export|report|pdf|print|model-formats|apparatus|plate|bundle|protocol-io/.test(name))
    return 'export';
  if (/workspace|panel|worker-pool|scene-preparation|route-exposure-panel/.test(name))
    return 'workflow';
  if (/platform|navigation|setup-console|study-setup|presentation|studio/.test(name))
    return 'shell';
  if (
    /acquir|osm|enrichment|climate|weather|epw|terrain|source|context-data|country|geocod/.test(
      name,
    )
  )
    return 'data';
  if (
    /geometry|boundary|^network\.|heights|statistics|spatial|scene-index|line-exposure|solar|sun|solar-time/.test(
      name,
    )
  )
    return 'spatial';
  if (
    /engine|core|context-(people|network|syntax|environment|wind)|contract|academic-|calibration|semantics|benchmark|design-test/.test(
      name,
    )
  )
    return 'analysis';
  return 'render';
}
const files = [
  ...(await Promise.all(roots.map(walk))).flat(),
  'package.json',
  '.prettierrc.json',
  '.editorconfig',
  'Start Local Website.cmd',
].sort();
const inventory = {
  categories: categories.map(([id, name]) => ({ id, name })),
  files: files.map((path) => ({ path, category: category(path) })),
};
const target = 'docs/SOURCE-CATEGORIES.json';
if (process.argv.includes('--write'))
  await writeFile(target, JSON.stringify(inventory, null, 2) + '\n');
else {
  const saved = JSON.parse(await readFile(target, 'utf8'));
  if (JSON.stringify(saved) !== JSON.stringify(inventory))
    throw Error('Source categories are stale. Run node scripts/source-audit.mjs --write.');
}

// Check local imports and worker/resource URLs, including exact filename case for Linux.
async function allFiles(path) {
  const out = [];
  for (const item of await readdir(path, { withFileTypes: true })) {
    const f = path + '/' + item.name;
    if (item.isDirectory()) out.push(...(await allFiles(f)));
    else out.push(f);
  }
  return out;
}
const known = new Set(
  (await Promise.all([...roots, 'data', 'docs', 'dist'].map(allFiles))).flat(),
);
let links = 0;
for (const file of files.filter((f) => /\.(m?js)$/.test(f))) {
  const source = await readFile(file, 'utf8'),
    refs = new Set();
  for (const pattern of [
    /(?:\bfrom\s*|\bimport\s*\(|\bnew URL\s*\()\s*['"](\.[^'"]+)['"]/g,
    /^import\s*['"](\.[^'"]+)['"]/gm,
  ])
    for (const match of source.matchAll(pattern)) refs.add(match[1]);
  for (const ref of refs) {
    const path = posix.normalize(posix.join(posix.dirname(file), ref));
    if (
      (file.endsWith('.browser.mjs') &&
        path === '../recon/tooling/ditto/scripts/lib/playwright-loader.mjs') ||
      path === './' ||
      path === '.' ||
      path.startsWith('.sites-runtime/') ||
      path.startsWith('.local/') ||
      (ref.endsWith('/') &&
        [...known].some((file) => file.startsWith(path.replace(/\/$/, '') + '/')))
    )
      continue;
    if (!known.has(path))
      throw Error(file + ': missing or case-mismatched local dependency ' + ref);
    links++;
  }
}
console.log(
  'Source audit passed: ' +
    files.length +
    ' categorized files; ' +
    links +
    ' local imports/resource URLs verified.',
);
