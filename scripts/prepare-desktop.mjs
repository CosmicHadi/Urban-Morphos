import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const seed = resolve('desktop/seed');
await mkdir(seed, { recursive: true });
const source = process.argv[2];
if (source) {
  const manifest = JSON.parse(await readFile(resolve(source, 'project-1-shade.json'), 'utf8'));
  for (const s of manifest.sites) {
    await copyFile(resolve(source, s.cityId + '.morphos.gz'), resolve(seed, s.sha256 + '.gz'));
    for (const d of s.shadeMaps || [])
      await copyFile(
        resolve(source, s.cityId + '-shade-' + d.date + '.gz'),
        resolve(seed, d.sha256 + '.gz'),
      );
  }
  await writeFile(resolve(seed, 'manifest.json'), JSON.stringify(manifest));
  console.log('Prepared five unchanged local sites and twenty seasonal map caches.');
} else
  console.log(
    'No initial study data selected. The app will open with an empty local project store.',
  );
