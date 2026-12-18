'use strict';
/**
 * Trasferimento ordinato: copia tra due dischi o cartelle, ognuno al suo posto.
 * Pannello "trasferimento": si accende e si spegne in features.json (vedi electron/features/index.cjs).
 * Il modulo viene caricato solo se il pannello è acceso: spento, nessuno dei suoi comandi esiste.
 */
const { ipcMain, app, shell, dialog } = require('electron');
const { capacity, listUnmounted, mountReadOnly } = require('../disks.cjs');
const path = require('path');
const fsp = require('fs').promises;
const T = require('../transfer.cjs');
const core = require('../core.cjs');
const { findDisk, send, ops } = core;

// dischi collegati ma non aperti da macOS (anche quelli di Disk Drill): servono come partenza
ipcMain.handle('fidati:unmounted', () => listUnmounted());
ipcMain.handle('fidati:mount-readonly', (_e, id) => mountReadOnly(String(id)));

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
    const res = await dialog.showOpenDialog(core.win(), {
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
  const res = await dialog.showOpenDialog(core.win(), {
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
  ops.start('copia', 'la copia');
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
    ops.stop('copia');
  }
  return { results, entries: [...tr.plan.values()].map(pubEntry), dest: await capacity(tr.dest.root) };
});

ipcMain.handle('transfer:reveal', (_e, id, side) => {
  const e = tr.plan.get(id);
  if (!e) return;
  const p = side === 'src' ? e.srcDir : e.destDir;
  fsp.access(p).then(() => shell.showItemInFolder(p), () => shell.showItemInFolder(path.dirname(p)));
});
