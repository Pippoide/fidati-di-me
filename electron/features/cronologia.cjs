'use strict';
/**
 * Cronologia: elenco degli spostamenti registrati e ripristino.
 * Pannello "cronologia": si accende e si spegne in features.json (vedi electron/features/index.cjs).
 * Il modulo viene caricato solo se il pannello è acceso: spento, nessuno dei suoi comandi esiste.
 */
const { ipcMain, shell } = require('electron');
const core = require('../core.cjs');
const { getJournals, journalOf, ops } = core;

ipcMain.handle('log:list', async () => {
  const j = await getJournals();
  return { riorganizza: j.riorganizza.list(), pulizia: j.pulizia.list() };
});

ipcMain.handle('log:restore', async (_e, kind, ids, force) => {
  if (ops.busy('ripristino', 'riorganizza')) throw new Error('Aspetta la fine dell’operazione in corso');
  if (!Array.isArray(ids)) throw new Error('Richiesta non valida');
  ops.start('ripristino', 'il ripristino');
  try {
    const j = await journalOf(kind);
    const res = await j.restore(ids, { force: !!force });
    return { ...res, list: j.list() };
  } finally {
    ops.stop('ripristino');
  }
});

ipcMain.handle('log:forget', async (_e, kind, sessionId) => {
  const j = await journalOf(kind);
  await j.forget(sessionId);
  return j.list();
});

ipcMain.handle('log:reveal', async (_e, kind, entryId) => {
  const e = (await journalOf(kind)).entries.get(entryId);
  if (!e) return;
  const p = e.state === 'restored' ? e.restoredTo : e.to;
  if (p) shell.showItemInFolder(p);
});
