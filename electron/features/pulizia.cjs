'use strict';
/**
 * Pulizia: analisi del disco, "Fidati di me" ed eliminazione.
 * Pannello "pulizia": si accende e si spegne in features.json (vedi electron/features/index.cjs).
 * Il modulo viene caricato solo se il pannello è acceso: spento, nessuno dei suoi comandi esiste.
 */
const { ipcMain, shell } = require('electron');
const { scan, removeItem, runningAdobeApps, trashDir } = require('../scanner.cjs');
const { cloudRoots, capacity } = require('../disks.cjs');
const { trashWithLog } = require('../journal.cjs');
const fsp = require('fs').promises;
const os = require('os');
const core = require('../core.cjs');
const { findDisk, getSettings, send, getJournals, ops } = core;

let registry = new Map(); // id → voce dell'ultima analisi; il renderer non manda mai percorsi
let scanCtx = null; // disco e regole dell'ultima analisi: l'eliminazione resta su quel disco

ipcMain.handle('fidati:scan', async (_e, diskId) => {
  if (ops.busy('analisi', 'riorganizza', 'ripristino')) throw new Error('Analisi già in corso');
  const disk = await findDisk(diskId);
  if (disk.disabled) throw new Error(`${disk.name}: ${disk.disabled}`);
  ops.start('analisi', 'l’analisi');
  try {
    const ctx = {
      diskName: disk.name,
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
    ops.stop('analisi');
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
  // i file scelti a mano che vanno nel Cestino finiscono nella Cronologia (si possono riportare indietro);
  // cache e dati di sistema eliminati subito no
  const log = (await getJournals()).pulizia;
  let session = null;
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
    const trash = async (p) => {
      if (!session) session = await log.startSession({ kind: 'pulizia', label: `Nel Cestino da ${ctx.diskName}`, root: ctx.root });
      await trashWithLog(log, session, p, { trashFn: (q) => shell.trashItem(q), trashDir: trashDir(ctx), size: rec.size });
    };
    const r = await removeItem(rec, ctx, { trash });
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
