'use strict';
/**
 * Lockup: PNG trasparenti con logo, scritta e bollini, archivio comune (cartella o Supabase).
 * Pannello "lockup": si accende e si spegne in features.json (vedi electron/features/index.cjs).
 * Il modulo viene caricato solo se il pannello è acceso: spento, nessuno dei suoi comandi esiste.
 */
const { ipcMain, app, shell, dialog } = require('electron');
const path = require('path');
const fsp = require('fs').promises;
const L = require('../lockup.cjs');
const core = require('../core.cjs');

// ── lockup: archivio comune a tutti i Mac con Fidati ────────────────────────────
// La configurazione sta in una cartella con un nome fisso ("Fidati Lockup"), non in quella
// dell'app: resta lo stesso anche se un giorno l'app cambiasse nome.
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
  const res = await dialog.showOpenDialog(core.win(), {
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
  const res = await dialog.showOpenDialog(core.win(), {
    title: font ? 'Font del progetto' : 'Loghi del progetto',
    message: font ? undefined : 'Puoi scegliere più loghi insieme (positivo, negativo, orizzontale…).',
    properties: font ? ['openFile'] : ['openFile', 'multiSelections'],
    filters: [font ? { name: 'Font', extensions: ['otf', 'ttf', 'woff', 'woff2'] } : { name: 'Immagini', extensions: ['png', 'svg', 'webp', 'jpg', 'jpeg'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const a = await arc();
  if (font) return a.setAsset(c, p, 'font', { bytes: await fsp.readFile(res.filePaths[0]), name: path.basename(res.filePaths[0]) });
  const files = await Promise.all(res.filePaths.map(async (f) => ({ name: path.basename(f), bytes: await fsp.readFile(f) })));
  return a.addLogos(c, p, files);
});
ipcMain.handle('lockup:asset', async (_e, c, p, kind, id) => {
  if (!['logo', 'font'].includes(kind)) throw new Error('Tipo di file non previsto');
  return (await arc()).getAsset(c, p, kind, id ? String(id) : undefined);
});
ipcMain.handle('lockup:font-info', async (_e, c, p) => (await arc()).fontInfo(c, p));
ipcMain.handle('lockup:rename-logo', async (_e, c, p, id, name) => (await arc()).renameLogo(c, p, id, String(name || '')));
ipcMain.handle('lockup:remove-logo', async (_e, c, p, id) => (await arc()).removeLogo(c, p, id));
ipcMain.handle('lockup:load-variant', async (_e, c, p, v) => (await arc()).loadVariant(c, p, v));
ipcMain.handle('lockup:bollini', async () => {
  const a = await arc();
  const list = await a.bollini();
  return Promise.all(list.map(async (b) => ({ ...b, bytes: await a.bollinoBytes(b.id) })));
});
ipcMain.handle('lockup:import-bollini', async () => {
  const res = await dialog.showOpenDialog(core.win(), {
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

/** scarica i file (PNG e PSD) di una o più varianti in una cartella scelta, divisi Cliente/Progetto/Formato/Variante */
ipcMain.handle('lockup:download', async (_e, c, p, items) => {
  const a = await arc();
  const res = await dialog.showOpenDialog(core.win(), { title: 'Dove salvo i lockup?', properties: ['openDirectory', 'createDirectory'] });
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
