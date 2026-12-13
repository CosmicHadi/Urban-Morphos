import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
export function createProjectStore(directory) {
  const file = (key) => {
    if (
      !/^saved-projects\/project-1\/(?:manifest(?:-[a-f0-9]{64})?\.json|[a-f0-9]{64}\.gz)$/.test(
        key,
      )
    )
      throw Error('Invalid saved-project key.');
    return resolve(directory, key.split('/').at(-1));
  };
  return {
    async head(key) {
      try {
        const metadata = await stat(file(key));
        return { key, size: metadata.size };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async get(key) {
      try {
        const bytes = await readFile(file(key));
        return {
          body: bytes,
          arrayBuffer: async () => bytes,
          json: async () => JSON.parse(bytes.toString('utf8')),
        };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, data) {
      await mkdir(directory, { recursive: true });
      await writeFile(file(key), data);
    },
  };
}
