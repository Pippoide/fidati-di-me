'use strict';
/**
 * Processo di sistema di Fidati: finestra, comandi comuni (dischi, cartelle escluse),
 * aggiornamenti. I comandi di ogni pannello stanno in electron/features/ e vengono caricati
 * solo se il pannello è acceso in features.json.
 */
const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');
const path = require('path');
const fsp = require('fs').promises;
const { listDisks, listFolders, onDisk } = require('./disks.cjs');
const updater = require('./updater.cjs');
const core = require('./core.cjs');
const features = require('./features/index.cjs');
const { APP_NAME, send, getSettings, saveSettings, findDisk, ops } = core;

const DEV = process.env.FIDATI_DEV === '1';
app.setName(APP_NAME);

function createWindow() {
  const win = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    title: APP_NAME,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0c0c0e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  core.setWin(win);
  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // i link esterni si aprono nel browser, mai dentro l'app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ── pannelli accesi (features.json) ──────────────────────────────────────────
const PANELS_ON = features.load();

// ── comuni: dischi, cartelle ed esclusioni ───────────────────────────────────
ipcMain.handle('fidati:disks', () => listDisks());
ipcMain.handle('fidati:info', () => ({ name: APP_NAME, version: app.getVersion(), panels: PANELS_ON }));

ipcMain.handle('fidati:folders', async (_e, diskId) =>
  listFolders(await findDisk(diskId), { excluded: (await getSettings()).excluded })
);

ipcMain.handle('fidati:set-excluded', async (_e, diskId, folder, excluded) => {
  const disk = await findDisk(diskId);
  const s = await getSettings();
  const known = (await listFolders(disk, { excluded: s.excluded })).some((f) => f.path === folder);
  if (!known) throw new Error('Cartella non valida');
  s.excluded = s.excluded.filter((p) => p !== folder);
  if (excluded) s.excluded.push(folder);
  await saveSettings();
  return listFolders(disk, { excluded: s.excluded });
});

ipcMain.handle('fidati:pick-excluded', async (_e, diskId) => {
  const disk = await findDisk(diskId);
  const res = await dialog.showOpenDialog(core.win(), {
    title: 'Escludi una cartella',
    buttonLabel: 'Escludi',
    defaultPath: disk.root,
    properties: ['openDirectory'],
  });
  const s = await getSettings();
  if (!res.canceled && res.filePaths[0]) {
    let folder = res.filePaths[0];
    try {
      folder = await fsp.realpath(folder);
    } catch {}
    if (!onDisk(folder, disk)) throw new Error(`Scegli una cartella che si trova su “${disk.name}”`);
    if (!s.excluded.includes(folder)) s.excluded.push(folder);
    await saveSettings();
  }
  return listFolders(disk, { excluded: s.excluded });
});

// ── aggiornamenti ────────────────────────────────────────────────────────────
let pendingUpdate = null;

ipcMain.handle('fidati:update-check', async () => {
  const current = app.getVersion();
  if (!app.isPackaged) return { current }; // in sviluppo non si aggiorna
  try {
    pendingUpdate = await updater.check({ current });
    const { latest, size, page } = pendingUpdate;
    return { current, latest, size, page };
  } catch {
    return { current }; // offline o GitHub non raggiungibile: si riprova al prossimo avvio
  }
});

ipcMain.handle('fidati:update-install', async () => {
  if (!pendingUpdate || !pendingUpdate.latest) throw new Error('Nessun aggiornamento disponibile');
  const op = ops.current();
  if (op) throw new Error(`Aspetta: è in corso ${op}`);
  const swapAndRelaunch = await updater.prepare(pendingUpdate, {
    tmpDir: app.getPath('temp'),
    onProgress: (p) => send('fidati:update-progress', p),
  });
  swapAndRelaunch();
  app.quit();
});

/**
 * Menu dell'app senza lo zoom dell'intera finestra: ⌘+ ⌘− ⌘0 servono allo zoom dell'editor dei lockup.
 * Restano Modifica (copia, incolla…) e Finestra.
 */
function setMenu() {
  const view = [{ role: 'togglefullscreen', label: 'Schermo intero' }];
  if (!app.isPackaged) view.unshift({ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { label: 'Vista', submenu: view },
      { role: 'windowMenu' },
    ])
  );
}

app.whenReady().then(() => {
  setMenu();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
