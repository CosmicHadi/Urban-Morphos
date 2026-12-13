import { spawn } from 'node:child_process';
import { mkdirSync, openSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const project = fileURLToPath(new URL('../', import.meta.url));
const url = 'http://127.0.0.1:5173/';
async function ready() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    if (response.ok && (await response.text()).includes('Urban Morphos')) return true;
    throw Error('Port 5173 is serving another application. Close that server first.');
  } catch (error) {
    if (error.message.includes('another application')) throw error;
    return false;
  }
}
try {
  if (await ready()) console.log('Local website is already running: ' + url);
  else {
    const logs = join(project, '.sites-runtime');
    mkdirSync(logs, { recursive: true });
    const output = openSync(join(logs, 'local-server.log'), 'a'),
      errors = openSync(join(logs, 'local-server-error.log'), 'a');
    let launchError;
    const child = spawn(process.execPath, [join(project, 'scripts', 'serve.mjs')], {
      cwd: project,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', output, errors],
    });
    child.on('error', (error) => (launchError = error));
    child.unref();
    closeSync(output);
    closeSync(errors);
    let started = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (launchError) throw launchError;
      if (await ready()) {
        started = true;
        break;
      }
    }
    if (!started) throw Error('Server did not start. Check .sites-runtime/local-server-error.log.');
    console.log('Local website started: ' + url);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
