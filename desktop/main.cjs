const { app, BrowserWindow, Menu, shell, session } = require('electron');
const { randomBytes, pbkdf2Sync, createHash } = require('node:crypto');
const { join, dirname } = require('node:path');
const { pathToFileURL } = require('node:url');
const { mkdir, readFile, writeFile, copyFile, access } = require('node:fs/promises');
app.setName('Urban Morphos');
// Installs the bundled Project 1, or upgrades an existing copy to a newer bundled one. A copy is
// upgraded only while it is an untouched earlier seed: its manifest matches the seed marker
// written at install time, or (installs before the marker existed) it predates the orientation
// update. New files are added; the previous manifest is kept as manifest-<sha256>.json, the
// same history convention the project backend uses, and no existing file is removed.
async function installProjectSeed(seed, directory) {
  let bundled;
  try {
    bundled = await readFile(join(seed, 'manifest.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const target = join(directory, 'manifest.json'),
    marker = join(directory, 'seed-manifest.sha256'),
    hash = (text) => createHash('sha256').update(text).digest('hex');
  let current = null;
  try {
    current = await readFile(target, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (current === bundled) return;
  if (current !== null) {
    let seeded = null;
    try {
      seeded = (await readFile(marker, 'utf8')).trim();
    } catch {}
    let untouched;
    try {
      untouched = seeded ? seeded === hash(current) : !JSON.parse(current).orientationUpdatedAt;
    } catch {
      untouched = false;
    }
    if (!untouched) return;
    await writeFile(join(directory, 'manifest-' + hash(current) + '.json'), current);
  }
  const manifest = JSON.parse(bundled);
  for (const site of manifest.sites)
    for (const record of [site, ...(site.shadeMaps || [])]) {
      const destination = join(directory, record.sha256 + '.gz');
      try {
        await access(destination);
      } catch {
        await copyFile(join(seed, record.sha256 + '.gz'), destination);
      }
    }
  await writeFile(target, bundled);
  await writeFile(marker, hash(bundled));
}
if (!app.requestSingleInstanceLock()) app.quit();
let window, server, config;
const port = 44887,
  origin = `http://127.0.0.1:${port}`;
app.on('second-instance', () => {
  if (window) {
    window.show();
    window.focus();
  }
});
app
  .whenReady()
  .then(async () => {
    const root = app.getAppPath(),
      userData = app.getPath('userData'),
      projectDirectory = join(userData, 'projects'),
      recordDirectory = join(userData, 'records');
    await mkdir(projectDirectory, { recursive: true });
    await mkdir(recordDirectory, { recursive: true });
    const { createProjectStore } = await import(
      pathToFileURL(join(root, 'scripts/project-store.mjs'))
    );
    const { createResearchStore } = await import(
      pathToFileURL(join(root, 'scripts/research-store.mjs'))
    );
    const { createServer } = await import(pathToFileURL(join(root, 'scripts/server.mjs')));
    const store = createProjectStore(projectDirectory);
    await installProjectSeed(join(process.resourcesPath, 'seed'), projectDirectory);
    const password = randomBytes(32).toString('hex'),
      salt = randomBytes(24).toString('hex');
    config = {
      URBAN_PASSWORD_HASH: pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex'),
      URBAN_PASSWORD_SALT: salt,
      URBAN_PUBLIC_ACCESS: 'true',
      URBAN_OFFLINE: process.argv.includes('--offline'),
      projectStore: store,
      researchStore: createResearchStore(recordDirectory),
    };
    server = createServer(config);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    const login = await fetch(origin + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ password }),
    });
    if (!login.ok) throw Error('Local workspace session could not start.');
    const token = login.headers.get('set-cookie').match(/urban_session=([^;]+)/)?.[1];
    if (!token) throw Error('Local workspace session unavailable.');
    await session.defaultSession.cookies.set({
      url: origin,
      name: 'urban_session',
      value: token,
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
    });
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      const url = new URL(details.url);
      callback({
        cancel:
          !!config.URBAN_OFFLINE &&
          ['http:', 'https:'].includes(url.protocol) &&
          url.origin !== origin,
      });
    });
    window = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 860,
      minHeight: 640,
      title: 'Urban Morphos',
      icon: join(process.resourcesPath, 'icon.ico'),
      backgroundColor: '#f3f5f7',
      // Open filling the screen (maximised, menu still visible); shown once ready to avoid a flash.
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    });
    window.once('ready-to-show', () => {
      window.maximize();
      window.show();
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== origin) {
        event.preventDefault();
        if (/^https:\/\//i.test(url)) shell.openExternal(url);
      }
    });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    const menu = () =>
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: 'Study',
            submenu: [
              { label: 'Open projects folder', click: () => shell.openPath(projectDirectory) },
              {
                label: 'Work offline',
                type: 'checkbox',
                checked: !!config.URBAN_OFFLINE,
                click: (item) => {
                  config.URBAN_OFFLINE = item.checked;
                  window.setTitle('Urban Morphos' + (item.checked ? ' · Offline' : ''));
                },
              },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
          {
            label: 'View',
            submenu: [
              { role: 'reload' },
              { role: 'resetZoom' },
              { role: 'zoomIn' },
              { role: 'zoomOut' },
              { role: 'togglefullscreen' },
            ],
          },
          {
            label: 'Help',
            submenu: [
              {
                label: 'Local data and licences',
                click: () => shell.openPath(join(process.resourcesPath, 'INSTALLATION.md')),
              },
            ],
          },
        ]),
      );
    menu();
    window.webContents.on('did-finish-load', async () => {
      await writeFile(
        join(userData, 'last-launch.json'),
        JSON.stringify(
          {
            ready: true,
            version: app.getVersion(),
            at: new Date().toISOString(),
            url: window.webContents.getURL(),
            projectDirectory,
            offline: !!config.URBAN_OFFLINE,
          },
          null,
          2,
        ),
      );
    });
    window.webContents.on('render-process-gone', async (_e, detail) =>
      writeFile(join(userData, 'renderer-failure.json'), JSON.stringify(detail)),
    );
    await window.loadURL(origin);
  })
  .catch(async (error) => {
    const { dialog } = require('electron');
    dialog.showErrorBox('Urban Morphos could not start', error.message);
    app.quit();
  });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => server?.close());
