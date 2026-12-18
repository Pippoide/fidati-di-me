'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fsp = require('fs').promises;
const os = require('os');
const { scan, removeItem, runningAdobeApps } = require('./scanner.cjs');
const { listDisks, listFolders, cloudRoots, onDisk, capacity, listUnmounted, mountReadOnly } = require('./disks.cjs');
const updater = require('./updater.cjs');
const T = require('./transfer.cjs');
const L = require('./lockup.cjs');

const DEV = process.env.FIDATI_DEV === '1';
// "Fidati" o "Fidati BK": nomi diversi → impostazioni e registri separati, le due app convivono
const APP_NAME = require('../package.json').productName || 'Fidati';
app.setName(APP_NAME);

let win;
let registry = new Map(); // id → voce dell'ultima analisi; il renderer non manda mai percorsi
let scanCtx = null; // disco e regole dell'ultima analisi: l'eliminazione resta su quel disco
let scanning = false;

function createWindow() {
  win = new BrowserWindow({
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
  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // i link esterni si aprono nel browser, mai dentro l'app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ── impostazioni (cartelle escluse), salvate in ~/Library/Application Support/Fidati ──
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = null;

async function getSettings() {
  if (settings) return settings;
  try {
    settings = JSON.parse(await fsp.readFile(settingsFile(), 'utf8'));
    if (!Array.isArray(settings.excluded)) throw new Error();
  } catch {
    // primo avvio: le cartelle sincronizzate (Dropbox, iCloud Drive…) partono escluse
    settings = { excluded: await cloudRoots() };
    await saveSettings();
  }
  return settings;
}

async function saveSettings() {
  await fsp.mkdir(path.dirname(settingsFile()), { recursive: true });
  await fsp.writeFile(settingsFile(), JSON.stringify(settings, null, 2));
}

/** il disco richiesto dall'interfaccia, solo se è davvero collegato */
async function findDisk(diskId) {
  const disk = (await listDisks()).find((d) => d.id === diskId);
  if (!disk) throw new Error('Disco non trovato: è stato scollegato?');
  return disk;
}

const send = (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload);

ipcMain.handle('fidati:disks', () => listDisks());
ipcMain.handle('fidati:unmounted', () => listUnmounted());
ipcMain.handle('fidati:mount-readonly', (_e, id) => mountReadOnly(String(id)));
ipcMain.handle('fidati:info', () => ({ name: APP_NAME, channel: updater.CHANNEL, version: app.getVersion() }));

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
  const res = await dialog.showOpenDialog(win, {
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

ipcMain.handle('fidati:scan', async (_e, diskId) => {
  if (scanning) throw new Error('Analisi già in corso');
  const disk = await findDisk(diskId);
  if (disk.disabled) throw new Error(`${disk.name}: ${disk.disabled}`);
  scanning = true;
  try {
    const ctx = {
      kind: disk.kind,
      root: disk.root,
      home: os.homedir(),
      tmp: os.tmpdir(),
      exclude: [...(await getSettings()).excluded],
      cloudRoots: disk.kind === 'system' ? await cloudRoots() : [],
      dev: (await fsp.lstat(disk.root)).dev,
      uid: process.getuid(),
      diskId: disk.id,
    };
    registry = new Map();
    scanCtx = null;
    const result = await scan(ctx, { onProgress: (p) => send('fidati:progress', p) });
    registry = result.registry;
    scanCtx = ctx;
    return { groups: result.groups, scanned: result.scanned, disk: await capacity(disk.root) };
  } finally {
    scanning = false;
  }
});

ipcMain.handle('fidati:adobe-running', () => runningAdobeApps());

ipcMain.handle('fidati:remove', async (_e, ids) => {
  if (!scanCtx || !Array.isArray(ids)) return { results: [], disk: null };
  // il disco dell'analisi deve essere ancora lo stesso, e valgono anche le esclusioni aggiunte nel frattempo
  let sameDisk = false;
  try {
    sameDisk = (await fsp.lstat(scanCtx.root)).dev === scanCtx.dev;
  } catch {}
  const ctx = { ...scanCtx, exclude: [...new Set([...scanCtx.exclude, ...(await getSettings()).excluded])] };
  const adobeOpen = await runningAdobeApps();
  const results = [];
  for (const id of ids) {
    const rec = registry.get(id);
    if (!sameDisk) {
      results.push({ id, ok: false, freed: 0, error: 'Il disco non è più collegato' });
      continue;
    }
    if (!rec) {
      results.push({ id, ok: false, freed: 0, error: 'Elemento non più valido: rifai l’analisi' });
      continue;
    }
    // con un'app Adobe aperta la sua cache è in uso: non si tocca
    if (rec.groupId === 'adobe' && adobeOpen.length) {
      results.push({ id, ok: false, freed: 0, error: `Chiudi prima ${adobeOpen.join(', ')}` });
      continue;
    }
    const r = await removeItem(rec, ctx, { trash: (p) => shell.trashItem(p) });
    if (r.ok) registry.delete(id);
    results.push({ id, ...r });
  }
  return { results, disk: sameDisk ? await capacity(scanCtx.root) : null };
});

ipcMain.handle('fidati:reveal', (_e, id) => {
  const rec = registry.get(id);
  if (rec) shell.showItemInFolder(rec.path);
});

ipcMain.handle('fidati:open-privacy', () =>
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles')
);

// ── trasferimento ordinato ───────────────────────────────────────────────────
// La partenza si legge e basta: si copia verso l'arrivo, senza mai sovrascrivere.
const tr = { src: null, dest: null, depth: 0, roles: [], plan: new Map(), original: new Map(), running: false, stop: false };
const trSend = (p) => send('fidati:transfer-progress', p);
const label = (root) => path.basename(root) || root;

/** l'elemento come lo vede l'interfaccia: percorsi relativi alle due radici */
function pubEntry(e) {
  const rel = (root, p) => path.relative(root, p) || '.';
  return {
    id: e.id,
    kind: e.kind,
    name: e.name,
    role: e.role,
    src: rel(tr.src.root, e.srcDir),
    dest: rel(tr.dest.root, e.destDir),
    via: e.via,
    match: e.match,
    custom: !!e.custom,
    suggestions: e.suggestions.map((s, i) => ({ index: i, dest: rel(tr.dest.root, s.destDir), why: s.why })),
    files: e.files,
    size: e.size,
    skipped: e.skipped,
    skippedSize: e.skippedSize,
    selected: e.selected,
  };
}

async function realDir(p) {
  const real = await fsp.realpath(p);
  if (!(await fsp.stat(real)).isDirectory()) throw new Error('Scegli una cartella');
  return real;
}

ipcMain.handle('transfer:pick', async (_e, which, diskId) => {
  if (tr.running) throw new Error('Copia in corso');
  if (which !== 'src' && which !== 'dest') throw new Error('Scelta non valida');
  let root;
  if (diskId) {
    const disk = await findDisk(diskId);
    if (which === 'dest' && disk.disabled) throw new Error(`${disk.name}: ${disk.disabled}, non può essere l’arrivo`);
    root = disk.root;
  } else {
    const res = await dialog.showOpenDialog(win, {
      title: which === 'src' ? 'Cartella di partenza' : 'Cartella di arrivo',
      buttonLabel: 'Scegli',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    root = res.filePaths[0];
  }
  root = await realDir(root);
  if (which === 'dest') {
    try {
      await fsp.access(root, require('fs').constants.W_OK);
    } catch {
      throw new Error('Sulla cartella di arrivo non si può scrivere');
    }
  }
  tr[which] = { root, name: label(root) };
  tr.plan = new Map();
  return { root, name: label(root), ...(await capacity(root)) };
});

ipcMain.handle('transfer:analyze', async () => {
  if (!tr.src || !tr.dest) throw new Error('Scegli partenza e arrivo');
  if (T.inside(tr.dest.root, tr.src.root) || T.inside(tr.src.root, tr.dest.root)) {
    throw new Error('Partenza e arrivo non possono stare una dentro l’altra');
  }
  const read = async (side) => {
    const r = await T.readTree(tr[side].root, { onProgress: (p) => trSend({ phase: 'read', side, ...p }) });
    tr[side].tree = r.tree;
    const { levels, suggested } = T.detectLevels(r.tree);
    return { root: tr[side].root, name: tr[side].name, folders: r.folders, truncated: r.truncated, levels, suggested };
  };
  return { src: await read('src'), dest: await read('dest') };
});

ipcMain.handle('transfer:plan', async (_e, depth, roles) => {
  if (!tr.src?.tree || !tr.dest?.tree) throw new Error('Leggi prima la struttura');
  depth = Math.max(1, Math.min(8, parseInt(depth, 10) || 1));
  roles = (Array.isArray(roles) ? roles : []).slice(0, depth).map((r) => String(r).slice(0, 40));
  trSend({ phase: 'plan' });
  const plan = await T.buildPlan({ srcTree: tr.src.tree, destTree: tr.dest.tree, depth, roles });
  tr.depth = depth;
  tr.roles = roles;
  tr.plan = new Map(plan.map((e) => [e.id, e]));
  tr.original = new Map(plan.map((e) => [e.id, e]));
  return { entries: plan.map(pubEntry), dest: await capacity(tr.dest.root) };
});

const getEntry = (id) => {
  const e = tr.plan.get(id);
  if (!e) throw new Error('Elemento non valido: rifai il piano');
  if (tr.running) throw new Error('Copia in corso');
  return e;
};

/** destinazione scelta dall'utente: deve stare dentro l'arrivo */
ipcMain.handle('transfer:choose-dest', async (_e, id) => {
  const e = getEntry(id);
  const res = await dialog.showOpenDialog(win, {
    title: `Dove copiare “${e.name}”?`,
    buttonLabel: 'Copia qui',
    defaultPath: path.dirname(e.destDir),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return pubEntry(e);
  const chosen = await realDir(res.filePaths[0]);
  const destDir = e.only ? chosen : path.join(chosen, path.basename(e.srcDir));
  T.assertCopyTarget(destDir, { srcRoot: tr.src.root, destRoot: tr.dest.root });
  const next = { ...(await T.remeasure(e, destDir, { match: 'manual' })), custom: true };
  tr.plan.set(id, next);
  return pubEntry(next);
});

ipcMain.handle('transfer:use-suggestion', async (_e, id, index) => {
  const e = getEntry(id);
  const s = e.suggestions[index];
  if (!s) throw new Error('Suggerimento non valido');
  const next = { ...(await T.remeasure(e, s.destDir, { match: 'elsewhere' })), custom: true };
  tr.plan.set(id, next);
  return pubEntry(next);
});

ipcMain.handle('transfer:reset-dest', (_e, id) => {
  getEntry(id);
  const orig = tr.original.get(id);
  tr.plan.set(id, orig);
  return pubEntry(orig);
});

ipcMain.handle('transfer:stop', () => {
  tr.stop = true;
});

ipcMain.handle('transfer:run', async (_e, ids) => {
  if (tr.running) throw new Error('Copia già in corso');
  if (!Array.isArray(ids) || !ids.length) throw new Error('Nessun elemento selezionato');
  const entries = ids.map((id) => tr.plan.get(id)).filter((e) => e && e.kind !== 'present');
  const ctx = { srcRoot: tr.src.root, destRoot: tr.dest.root };
  const total = entries.reduce((s, e) => s + e.size, 0);
  const totalFiles = entries.reduce((s, e) => s + e.files, 0);
  const { free } = await capacity(tr.dest.root);
  if (free && total > free) throw new Error(`Spazio insufficiente all’arrivo: servono ${Math.ceil(total / 1e9)} GB`);
  tr.running = true;
  tr.stop = false;
  const results = [];
  let doneBytes = 0;
  let doneFiles = 0;
  const logFile = path.join(app.getPath('userData'), 'trasferimenti.log');
  try {
    for (const e of entries) {
      if (tr.stop) {
        results.push({ id: e.id, ok: false, error: 'Interrotto' });
        continue;
      }
      const base = doneBytes;
      try {
        const r = await T.copyEntry(e, ctx, {
          shouldStop: () => tr.stop,
          onFile: ({ file, bytes }) => {
            doneFiles++;
            trSend({ phase: 'copy', name: e.name, current: file, bytes: base + bytes, total, files: doneFiles, totalFiles });
          },
        });
        doneBytes += r.bytes;
        results.push({ id: e.id, ok: !r.errors.length, ...r });
        await fsp
          .appendFile(logFile, JSON.stringify({ at: new Date().toISOString(), from: e.srcDir, to: e.destDir, files: r.copied, bytes: r.bytes, skipped: r.skipped }) + '\n')
          .catch(() => {});
      } catch (err) {
        results.push({ id: e.id, ok: false, error: err.message, errors: err.partial?.errors || [] });
        if (/Spazio esaurito/.test(err.message)) tr.stop = true;
      }
      // a copia fatta l'elemento risulta "già presente"
      tr.plan.set(e.id, await T.remeasure(e, e.destDir, { kind: e.kind }));
    }
  } finally {
    tr.running = false;
  }
  return { results, entries: [...tr.plan.values()].map(pubEntry), dest: await capacity(tr.dest.root) };
});

ipcMain.handle('transfer:reveal', (_e, id, side) => {
  const e = tr.plan.get(id);
  if (!e) return;
  const p = side === 'src' ? e.srcDir : e.destDir;
  fsp.access(p).then(() => shell.showItemInFolder(p), () => shell.showItemInFolder(path.dirname(p)));
});


// ── lockup: archivio comune a tutte le app Fidati ────────────────────────────
// La configurazione sta in una cartella con un nome fisso ("Fidati Lockup"), non in quella
// dell'app: così Fidati e Fidati BK sullo stesso Mac usano lo stesso archivio.
const lockupHome = () => path.join(app.getPath('appData'), 'Fidati Lockup');
const lockupCfgFile = () => path.join(lockupHome(), 'config.json');
let lockupCfg = null;
let lockupArc = null;

async function lockupConfig() {
  if (lockupCfg) return lockupCfg;
  try {
    lockupCfg = JSON.parse(await fsp.readFile(lockupCfgFile(), 'utf8'));
  } catch {
    lockupCfg = { kind: 'folder', folder: path.join(lockupHome(), 'Archivio') };
  }
  return lockupCfg;
}
async function arc() {
  if (!lockupArc) lockupArc = L.archive(L.makeStore(await lockupConfig()));
  return lockupArc;
}
/** configurazione per l'interfaccia: la chiave Supabase non torna mai indietro */
const publicCfg = (c) => ({
  kind: c.kind,
  folder: c.folder,
  supabase: c.supabase ? { url: c.supabase.url, bucket: c.supabase.bucket, hasKey: !!c.supabase.key } : null,
});
const toBuf = (b) => (Buffer.isBuffer(b) ? b : Buffer.from(b instanceof ArrayBuffer ? new Uint8Array(b) : b));

ipcMain.handle('lockup:config', async () => publicCfg(await lockupConfig()));

// Supabase gratuito va in pausa dopo una settimana senza richieste: finché un'app Fidati
// è aperta manda un battito all'avvio e poi una volta al giorno (in silenzio se offline).
async function lockupHeartbeat() {
  try {
    const cfg = await lockupConfig();
    if (cfg.kind === 'supabase') await L.makeStore(cfg).heartbeat('app');
  } catch {}
}
app.whenReady().then(() => {
  setTimeout(lockupHeartbeat, 15000);
  setInterval(lockupHeartbeat, 24 * 3600 * 1000).unref?.();
});

ipcMain.handle('lockup:set-config', async (_e, next) => {
  const cur = await lockupConfig();
  let cfg;
  if (next?.kind === 'supabase') {
    const s = next.supabase || {};
    // chiave lasciata vuota = tieni quella salvata
    const key = s.key || (cur.supabase?.url === s.url ? cur.supabase?.key : '');
    cfg = { ...cur, kind: 'supabase', supabase: { url: String(s.url || '').trim(), bucket: String(s.bucket || 'lockup').trim(), key } };
  } else {
    cfg = { ...cur, kind: 'folder', folder: cur.folder || path.join(lockupHome(), 'Archivio') };
  }
  const store = L.makeStore(cfg);
  await store.check(); // si salva solo un archivio che risponde davvero
  await fsp.mkdir(lockupHome(), { recursive: true });
  await fsp.writeFile(lockupCfgFile(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
  lockupCfg = cfg;
  lockupArc = L.archive(store);
  return publicCfg(cfg);
});

ipcMain.handle('lockup:pick-folder', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Cartella dell’archivio lockup',
    message: 'Scegli la cartella condivisa (per esempio dentro Google Drive o Dropbox).',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return publicCfg(await lockupConfig());
  const cfg = { ...(await lockupConfig()), kind: 'folder', folder: res.filePaths[0] };
  const store = L.makeStore(cfg);
  await store.check();
  await fsp.mkdir(lockupHome(), { recursive: true });
  await fsp.writeFile(lockupCfgFile(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
  lockupCfg = cfg;
  lockupArc = L.archive(store);
  return publicCfg(cfg);
});

ipcMain.handle('lockup:clients', async () => (await arc()).clients());
ipcMain.handle('lockup:create-client', async (_e, name) => (await arc()).createClient(name));
ipcMain.handle('lockup:create-project', async (_e, c, name) => (await arc()).createProject(c, name));
ipcMain.handle('lockup:project', async (_e, c, p) => {
  const a = await arc();
  const [project, lockups] = await Promise.all([a.getProject(c, p), a.lockups(c, p)]);
  return { project, lockups };
});
ipcMain.handle('lockup:update-project', async (_e, c, p, patch) => (await arc()).updateProject(c, p, patch));

ipcMain.handle('lockup:pick-asset', async (_e, c, p, kind) => {
  const font = kind === 'font';
  const res = await dialog.showOpenDialog(win, {
    title: font ? 'Font del progetto' : 'Logo del progetto',
    properties: ['openFile'],
    filters: [font ? { name: 'Font', extensions: ['otf', 'ttf', 'woff', 'woff2'] } : { name: 'Immagini', extensions: ['png', 'svg', 'webp', 'jpg', 'jpeg'] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const file = res.filePaths[0];
  return (await arc()).setAsset(c, p, font ? 'font' : 'logo', { bytes: await fsp.readFile(file), name: path.basename(file) });
});
ipcMain.handle('lockup:asset', async (_e, c, p, kind) => {
  if (!['logo', 'font'].includes(kind)) throw new Error('Tipo di file non previsto');
  return (await arc()).getAsset(c, p, kind);
});

ipcMain.handle('lockup:bollini', async () => {
  const a = await arc();
  const list = await a.bollini();
  return Promise.all(list.map(async (b) => ({ ...b, bytes: await a.bollinoBytes(b.id) })));
});
ipcMain.handle('lockup:import-bollini', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Importa bollini',
    message: 'Scegli una o più immagini (PNG con trasparenza o SVG).',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Immagini', extensions: ['png', 'svg', 'webp'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const files = await Promise.all(res.filePaths.map(async (f) => ({ name: path.basename(f), bytes: await fsp.readFile(f) })));
  return (await arc()).addBollini(files);
});
ipcMain.handle('lockup:remove-bollino', async (_e, id) => (await arc()).removeBollino(id));

ipcMain.handle('lockup:load', async (_e, c, p, f, v) => (await arc()).loadLockup(c, p, f, v));
ipcMain.handle('lockup:save', async (_e, c, p, f, data) => {
  const files = (data?.files || []).map((x) => ({ ...x, bytes: toBuf(x.bytes) }));
  return (await arc()).saveLockup(c, p, f, { ...data, files, preview: data?.preview ? toBuf(data.preview) : null });
});
ipcMain.handle('lockup:delete', async (_e, c, p, f, v) => (await arc()).deleteLockup(c, p, f, v));
ipcMain.handle('lockup:preview', async (_e, c, p, f, v) => (await arc()).preview(c, p, f, v));

/** scarica i PNG di una o più varianti in una cartella scelta, divisi Cliente/Progetto/Formato/Variante */
ipcMain.handle('lockup:download', async (_e, c, p, items) => {
  const a = await arc();
  const res = await dialog.showOpenDialog(win, { title: 'Dove salvo i lockup?', properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  const root = res.filePaths[0];
  const client = (await a.clients()).find((x) => x.id === c);
  const project = await a.getProject(c, p);
  const safe = (s) => String(s).replace(/[/:\\]/g, '-').replace(/^\.+/, '').trim() || 'senza-nome';
  let count = 0;
  let firstDir = null;
  for (const it of items || []) {
    const doc = await a.loadLockup(c, p, it.format, it.variant);
    const dir = path.join(root, safe(client?.name || c), safe(project.name), safe(it.formatLabel || it.format), safe(doc.variantName || it.variant));
    await fsp.mkdir(dir, { recursive: true });
    firstDir ??= dir;
    for (const f of await a.exportFiles(c, p, it.format, it.variant)) {
      await fsp.writeFile(path.join(dir, path.basename(f.name)), f.bytes);
      count++;
    }
  }
  if (firstDir) shell.showItemInFolder(firstDir);
  return { count, folder: root };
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
  if (scanning) throw new Error('Aspetta la fine dell’analisi');
  if (tr.running) throw new Error('Aspetta la fine della copia');
  const swapAndRelaunch = await updater.prepare(pendingUpdate, {
    tmpDir: app.getPath('temp'),
    onProgress: (p) => win && !win.isDestroyed() && win.webContents.send('fidati:update-progress', p),
  });
  swapAndRelaunch();
  app.quit();
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
