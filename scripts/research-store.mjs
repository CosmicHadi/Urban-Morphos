import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
export function createResearchStore(directory) {
  const file = (key) => {
    if (!/^research-v3\/[a-f0-9]{64}\.json$/.test(key)) throw Error('Invalid evidence key');
    return resolve(directory, key.split('/').at(-1));
  };
  return {
    async get(key) {
      try {
        const text = await readFile(file(key), 'utf8');
        return { json: async () => JSON.parse(text) };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, text) {
      await mkdir(directory, { recursive: true });
      try {
        await writeFile(file(key), text, { encoding: 'utf8', flag: 'wx' });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    },
    async list({ limit = 100 } = {}) {
      let names;
      try {
        names = await readdir(directory);
      } catch (e) {
        if (e.code === 'ENOENT') return { objects: [] };
        throw e;
      }
      const objects = [];
      for (const n of names.filter((n) => /^[a-f0-9]{64}\.json$/.test(n)).slice(0, limit)) {
        const r = JSON.parse(await readFile(resolve(directory, n), 'utf8'));
        objects.push({
          key: 'research-v3/' + n,
          customMetadata: {
            label: r.protocol.label,
            city: r.input.study.id,
            date: r.audit.receivedAt,
            version: '3.0.0',
          },
        });
      }
      return { objects, truncated: names.length > limit };
    },
  };
}
