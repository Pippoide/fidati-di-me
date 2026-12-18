'use strict';
/**
 * Riorganizza: progetti smistati per cliente, con la Rubrica delle sigle.
 * Pannello "riorganizza": si accende e si spegne in features.json (vedi electron/features/index.cjs).
 * Il modulo viene caricato solo se il pannello è acceso: spento, nessuno dei suoi comandi esiste.
 */
const { ipcMain, app, shell, dialog } = require('electron');
const { runningAdobeApps } = require('../scanner.cjs');
const { cloudRoots, onDisk, inside } = require('../disks.cjs');
const { Rubrica } = require('../rubrica.cjs');
const path = require('path');
const fsp = require('fs').promises;
const os = require('os');
const organizer = require('../organizer.cjs');
const ORG = require('../organizer-rules.cjs');
const core = require('../core.cjs');
const { findDisk, getSettings, saveSettings, send, getJournals, ops } = core;

// ── Rubrica (clienti, film/serie e sigle) ───────────────────────────────────
let rubricaP = null;
const getRubrica = () => (rubricaP ??= new Rubrica(path.join(app.getPath('userData'), 'rubrica.json')).load());

ipcMain.handle('rub:list', async () => (await getRubrica()).list());
ipcMain.handle('rub:put', async (_e, voce) => {
  const r = await getRubrica();
  await r.put(voce);
  return r.list();
});
ipcMain.handle('rub:remove', async (_e, id) => {
  const r = await getRubrica();
  await r.remove(String(id));
  return r.list();
});

// ── Riorganizza ──────────────────────────────────────────────────────────────
let org = null; // ultima analisi: { ctx, clusters: Map, existing, sessionId }

const orgSettings = async () => {
  const s = await getSettings();
  s.organize = { threshold: ORG.DEFAULT_THRESHOLD, rename: true, dest: {}, ...(s.organize || {}) };
  return s.organize;
};

/** contesto di sicurezza per spostare file sul disco scelto */
async function orgContext(disk) {
  const exclude = [...(await getSettings()).excluded];
  return {
    kind: disk.kind,
    root: disk.root,
    home: os.homedir(),
    exclude,
    cloudRoots: disk.kind === 'system' ? await cloudRoots() : [],
    dev: (await fsp.lstat(disk.root)).dev,
  };
}

const defaultDest = (disk) => (disk.kind === 'system' ? path.join(os.homedir(), 'Documents', 'Clienti') : path.join(disk.root, 'Clienti'));

ipcMain.handle('org:options', async (_e, diskId) => {
  const disk = await findDisk(diskId);
  const o = await orgSettings();
  return { threshold: o.threshold, rename: o.rename, dest: o.dest[disk.id] || defaultDest(disk) };
});

ipcMain.handle('org:set-options', async (_e, { threshold, rename }) => {
  const o = await orgSettings();
  if (Number.isFinite(threshold)) o.threshold = Math.max(0, Math.min(100, Math.round(threshold)));
  if (typeof rename === 'boolean') {
    o.rename = rename;
    if (org) org.rename = rename;
  }
  await saveSettings();
  return { threshold: o.threshold, rename: o.rename };
});

async function pickFolder(disk, { title, buttonLabel, create }) {
  const res = await dialog.showOpenDialog(core.win(), {
    title,
    buttonLabel,
    defaultPath: disk.root,
    properties: ['openDirectory', ...(create ? ['createDirectory'] : [])],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  let folder = res.filePaths[0];
  try {
    folder = await fsp.realpath(folder);
  } catch {}
  if (folder !== disk.root && !onDisk(folder, disk)) throw new Error(`Scegli una cartella che si trova su “${disk.name}”`);
  return folder;
}

ipcMain.handle('org:pick-source', async (_e, diskId) => {
  const disk = await findDisk(diskId);
  return pickFolder(disk, { title: 'Cartella da riordinare', buttonLabel: 'Scegli' });
});

ipcMain.handle('org:pick-dest', async (_e, diskId) => {
  const disk = await findDisk(diskId);
  const folder = await pickFolder(disk, { title: 'Dove creare la cartella dei clienti', buttonLabel: 'Usa questa cartella', create: true });
  if (!folder) return null;
  organizer.assertDestination(folder, await orgContext(disk));
  const o = await orgSettings();
  o.dest[disk.id] = folder;
  await saveSettings();
  return folder;
});

/** cluster → dati per l'anteprima (con le destinazioni calcolate se cliente e progetto ci sono) */
function previewOf(c, client, series, project) {
  let moves = null;
  let error = null;
  if (client && project) {
    try {
      moves = organizer.materialize(c, { client, series, project, destRoot: org.ctx.destRoot, existing: org.existing, rename: org.rename }).moves;
    } catch (e) {
      error = e.message;
    }
  }
  return {
    id: c.id,
    client,
    series,
    project,
    confidence: c.confidence,
    reasons: c.reasons,
    size: c.items.reduce((s, i) => s + (i.size || 0), 0),
    count: c.items.reduce((s, i) => s + (i.count || 1), 0),
    hasLinks: c.items.some((i) => i.group),
    hasPackage: c.items.some((i) => i.kind === 'dir'),
    error,
    items: c.items.map((it, i) => ({
      from: it.from,
      name: it.name,
      kind: it.kind,
      size: it.size,
      sub: it.sub,
      linked: !!it.group,
      to: moves ? path.relative(org.ctx.destRoot, moves[i].to) : null,
      renamed: moves ? moves[i].renamed : false,
    })),
  };
}

ipcMain.handle('org:analyze', async (_e, diskId, source) => {
  if (ops.busy('riorganizza', 'analisi')) throw new Error('Operazione già in corso');
  const disk = await findDisk(diskId);
  if (disk.disabled) throw new Error(`${disk.name}: ${disk.disabled}`);
  const o = await orgSettings();
  const ctx = { ...(await orgContext(disk)), destRoot: o.dest[disk.id] || defaultDest(disk) };
  organizer.assertDestination(ctx.destRoot, ctx);
  const whole = !source;
  const src = whole ? (disk.kind === 'system' ? os.homedir() : disk.root) : source;
  if (!whole && src !== disk.root && !onDisk(src, disk)) throw new Error('La cartella non è sul disco scelto');
  if (!whole) organizer.assertMovable(src, { ...ctx, destRoot: null });
  if (inside(src, ctx.destRoot)) throw new Error('Questa cartella è già dentro la cartella Clienti');
  ops.start('riorganizza', 'la riorganizzazione');
  try {
    const skipTop = whole ? (disk.kind === 'system' ? new Set(['Library', 'Applications']) : new Set(['System Volume Information', '$RECYCLE.BIN', 'Backups.backupdb', 'lost+found'])) : new Set();
    const res = await organizer.analyze({
      sources: [src],
      rubrica: (await getRubrica()).list(),
      destRoot: ctx.destRoot,
      exclude: ctx.exclude,
      dev: ctx.dev,
      skipTop,
      isAllowed: (p) => {
        try {
          organizer.assertMovable(p, ctx);
          return true;
        } catch {
          return false;
        }
      },
      onProgress: (p) => send('org:progress', p),
    });
    org = { ctx: { ...ctx, sources: [src] }, clusters: new Map(res.clusters.map((c) => [c.id, c])), existing: res.existing, rename: o.rename, sessionId: null, diskName: disk.name };
    return {
      source: src,
      dest: ctx.destRoot,
      stats: res.stats,
      adobeOpen: await runningAdobeApps(),
      clusters: res.clusters.map((c) => previewOf(c, c.client, c.series, c.project)),
    };
  } finally {
    ops.stop('riorganizza');
  }
});

ipcMain.handle('org:preview', (_e, id, client, series, project) => {
  const c = org && org.clusters.get(id);
  if (!c) throw new Error('Rifai l’analisi');
  return previewOf(c, organizer.safeName(client), organizer.safeName(series), organizer.safeName(project));
});

/** sposta i progetti scelti. jobs: [{ id, client, series, project }] */
ipcMain.handle('org:apply', async (_e, jobs) => {
  if (!org) throw new Error('Rifai l’analisi');
  if (ops.busy('riorganizza', 'analisi', 'ripristino')) throw new Error('Operazione già in corso');
  if (!Array.isArray(jobs) || !jobs.length) return { moved: 0, failed: [], applied: [] };
  const list = jobs.map((j) => {
    const cluster = org.clusters.get(j.id);
    if (!cluster) throw new Error('Progetto non più valido: rifai l’analisi');
    const client = organizer.safeName(j.client);
    const series = organizer.safeName(j.series);
    const project = organizer.safeName(j.project);
    if (!client || !project) throw new Error('Ogni progetto deve avere cliente e lavorazione');
    return { cluster, client, series, project };
  });
  // il disco deve essere ancora lo stesso; valgono anche le esclusioni aggiunte nel frattempo
  try {
    if ((await fsp.lstat(org.ctx.root)).dev !== org.ctx.dev) throw new Error();
  } catch {
    throw new Error('Il disco non è più collegato');
  }
  const ctx = { ...org.ctx, exclude: [...new Set([...org.ctx.exclude, ...(await getSettings()).excluded])] };
  ops.start('riorganizza', 'la riorganizzazione');
  try {
    const log = (await getJournals()).riorganizza;
    if (!org.sessionId) org.sessionId = await log.startSession({ kind: 'riorganizza', label: `Riorganizzazione su ${org.diskName}`, root: ctx.sources[0] });
    const res = await organizer.apply(list, {
      destRoot: ctx.destRoot,
      existing: org.existing,
      rename: org.rename,
      journal: log,
      sessionId: org.sessionId,
      sources: ctx.sources,
      assertMovable: (p) => organizer.assertMovable(p, ctx),
      onProgress: (p) => send('org:progress', p),
    });
    // la rubrica impara cliente e film/serie confermati (anche la sigla usata nei file, es. OMITB)
    const rub = await getRubrica();
    const okFrom = new Set(res.results.filter((x) => x.ok).map((x) => x.from));
    for (const j of list) {
      if (!j.cluster.items.some((i) => okFrom.has(i.from))) continue;
      const sameSeries = j.series && j.series === j.cluster.series;
      try {
        await rub.learn({ cliente: j.client, serie: j.series, alias: sameSeries ? [...(j.cluster.aliases || [])] : [] });
      } catch {}
    }
    for (const j of list) org.clusters.delete(j.cluster.id);
    org.existing = await organizer.readExisting(ctx.destRoot);
    return {
      moved: res.moved,
      failed: res.failed.map((f) => ({ name: path.basename(f.from), path: f.from, error: f.error })),
      applied: jobs.map((j) => j.id),
    };
  } finally {
    ops.stop('riorganizza');
  }
});

ipcMain.handle('org:reveal', (_e, p) => {
  if (!org || typeof p !== 'string') return;
  // si mostrano solo percorsi dell'ultima analisi o della cartella Clienti
  const known = p === org.ctx.destRoot || inside(p, org.ctx.destRoot) || [...org.clusters.values()].some((c) => c.items.some((i) => i.from === p));
  if (!known) return;
  if (p === org.ctx.destRoot) shell.openPath(p);
  else shell.showItemInFolder(p);
});
