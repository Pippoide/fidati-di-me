'use strict';
/**
 * Pannelli di Fidati.
 *
 * Quali sono accesi lo decide features.json, nella cartella principale del progetto:
 *   { "pulizia": true, "riorganizza": true, "cronologia": true, "trasferimento": true, "lockup": true }
 * Lo stesso file lo legge l'interfaccia (src/panels/index.js), così schede e comandi restano allineati.
 *
 * Spegnere un pannello: metti false in features.json e rifai la build.
 * Toglierlo del tutto: spegnilo, poi cancella il suo file qui (electron/features/<nome>.cjs),
 * il suo componente in src/ e la sua riga in PANELS qui sotto e in src/panels/index.js.
 */
const path = require('path');

/** nome → file del modulo (solo il processo di sistema) */
const PANELS = {
  pulizia: './pulizia.cjs',
  riorganizza: './riorganizza.cjs',
  cronologia: './cronologia.cjs',
  trasferimento: './trasferimento.cjs',
  lockup: './lockup.cjs',
};

function readFlags() {
  try {
    return require(path.join(__dirname, '..', '..', 'features.json'));
  } catch {
    return {}; // file assente: tutto acceso
  }
}

/** i pannelli accesi, nell'ordine di PANELS (un nome assente da features.json vale "acceso") */
function enabled(flags = readFlags()) {
  return Object.keys(PANELS).filter((id) => flags[id] !== false);
}

/** carica i moduli dei pannelli accesi: ognuno registra da sé i suoi comandi */
function load(flags) {
  const ids = enabled(flags);
  for (const id of ids) require(PANELS[id]);
  return ids;
}

module.exports = { PANELS, enabled, load, readFlags };
