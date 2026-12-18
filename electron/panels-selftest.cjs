'use strict';
/**
 * Prova l'architettura a pannelli: ogni modulo in electron/features/ si carica da solo,
 * registra solo i suoi comandi, e un pannello spento non ne registra nessuno.
 * Usa un Electron finto: non apre finestre.  Uso: npm test
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

// ── Electron finto: registra i nomi dei comandi ──
const handlers = new Map();
const fakeElectron = {
  app: { getPath: () => '/tmp/fidati-panels-test', whenReady: () => new Promise(() => {}), getVersion: () => '0.0.0', setName() {}, on() {} },
  ipcMain: { handle: (name, fn) => { assert.ok(!handlers.has(name), `comando registrato due volte: ${name}`); handlers.set(name, fn); } },
  shell: {},
  dialog: {},
  BrowserWindow: function () {},
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return req === 'electron' ? 'electron' : resolve.call(this, req, ...rest);
};
require.cache.electron = { id: 'electron', filename: 'electron', loaded: true, exports: fakeElectron };

const F = require('./features/index.cjs');
const ROOT = path.join(__dirname, '..');
const flags = JSON.parse(fs.readFileSync(path.join(ROOT, 'features.json'), 'utf8'));

// stessi pannelli in features.json, nel registro di sistema e in quello dell'interfaccia
const uiIds = [...fs.readFileSync(path.join(ROOT, 'src', 'panels', 'index.js'), 'utf8').matchAll(/^\s{4}id: '([a-z-]+)'/gm)].map((m) => m[1]);
assert.deepStrictEqual(Object.keys(F.PANELS), uiIds, 'electron/features/index.cjs e src/panels/index.js elencano gli stessi pannelli');
assert.deepStrictEqual(Object.keys(flags).sort(), uiIds.slice().sort(), 'features.json ha un interruttore per ogni pannello');
for (const file of Object.values(F.PANELS)) assert.ok(fs.existsSync(path.join(__dirname, 'features', file)), `${file} esiste`);

// interruttori: assente = acceso, false = spento
assert.deepStrictEqual(F.enabled({}), Object.keys(F.PANELS));
assert.deepStrictEqual(F.enabled({ lockup: false, cronologia: false }), ['pulizia', 'riorganizza', 'trasferimento']);

// ogni modulo registra solo i propri comandi
const PREFIX = {
  pulizia: ['fidati:scan', 'fidati:remove', 'fidati:reveal', 'fidati:adobe-running', 'fidati:open-privacy'],
  cronologia: ['log:'],
  riorganizza: ['org:', 'rub:'],
  trasferimento: ['transfer:', 'fidati:unmounted', 'fidati:mount-readonly'],
  lockup: ['lockup:'],
};
const owner = new Map();
for (const id of Object.keys(F.PANELS)) {
  const before = new Set(handlers.keys());
  require(path.join(__dirname, 'features', F.PANELS[id]));
  const mine = [...handlers.keys()].filter((h) => !before.has(h));
  assert.ok(mine.length, `${id}: registra almeno un comando`);
  for (const h of mine) {
    assert.ok(PREFIX[id].some((p) => h === p || (p.endsWith(':') && h.startsWith(p))), `${id}: comando inatteso ${h}`);
    owner.set(h, id);
  }
}
// l'interfaccia chiama solo comandi che esistono (o quelli comuni di main.cjs)
const common = ['fidati:disks', 'fidati:info', 'fidati:folders', 'fidati:set-excluded', 'fidati:pick-excluded', 'fidati:update-check', 'fidati:update-install'];
const called = [...fs.readFileSync(path.join(__dirname, 'preload.cjs'), 'utf8').matchAll(/invoke\('([^']+)'/g)].map((m) => m[1]);
for (const c of called) assert.ok(owner.has(c) || common.includes(c), `preload chiama ${c}, che nessuno registra`);

// operazioni in corso: si bloccano a vicenda per nome
const { ops } = require('./core.cjs');
ops.start('analisi', 'l’analisi');
assert.ok(ops.busy('riorganizza', 'analisi'));
assert.strictEqual(ops.current(), 'l’analisi');
ops.stop('analisi');
assert.strictEqual(ops.current(), null);

console.log(`✓ Pannelli: ${Object.keys(F.PANELS).length} moduli, ${handlers.size} comandi, nessun conflitto`);
