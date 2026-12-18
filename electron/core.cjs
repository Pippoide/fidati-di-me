'use strict';
/**
 * Nucleo di Fidati: i servizi che servono a più pannelli.
 *   - finestra e invio di messaggi all'interfaccia
 *   - impostazioni (cartelle escluse, opzioni dei pannelli) in ~/Library/Application Support/Fidati
 *   - dischi collegati
 *   - registri della Cronologia (Pulizia e Riorganizza ci scrivono, Cronologia li mostra)
 *   - operazioni in corso: un pannello non parte se un altro sta toccando i file
 * Qui non c'è nessun comando di un pannello: quelli stanno in electron/features/.
 */
const { app } = require('electron');
const path = require('path');
const fsp = require('fs').promises;
const { listDisks, cloudRoots } = require('./disks.cjs');
const { Journal } = require('./journal.cjs');

const APP_NAME = 'Fidati';

// ── finestra ──
let win = null;
const setWin = (w) => (win = w);
const getWin = () => win;
const send = (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload);

// ── impostazioni ──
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

// ── Cronologia: registri persistenti degli spostamenti ──
let journals = null;
async function getJournals() {
  if (!journals) {
    const dir = path.join(app.getPath('userData'), 'log');
    journals = {
      riorganizza: await new Journal(path.join(dir, 'riorganizzazione.jsonl')).load(),
      pulizia: await new Journal(path.join(dir, 'pulizia.jsonl')).load(),
    };
  }
  return journals;
}
const journalOf = async (kind) => {
  const j = (await getJournals())[kind];
  if (!j) throw new Error('Cronologia sconosciuta');
  return j;
};

// ── operazioni in corso ──
// Ogni pannello annuncia le sue operazioni lunghe con un nome; gli altri le controllano per nome.
// Un pannello spento non annuncia mai nulla, quindi non blocca nessuno.
const running = new Map(); // nome → descrizione ("l'analisi", "la copia"…)
const ops = {
  start: (name, label = name) => running.set(name, label),
  stop: (name) => running.delete(name),
  busy: (...names) => names.some((n) => running.has(n)),
  /** descrizione della prima operazione in corso, o null */
  current: () => running.values().next().value ?? null,
};

module.exports = { APP_NAME, setWin, win: getWin, send, getSettings, saveSettings, findDisk, getJournals, journalOf, ops };
