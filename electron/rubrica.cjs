'use strict';
/**
 * Rubrica di "Riorganizza": chi è il cliente e a quale film/serie appartiene un file.
 * Nessuna AI e nessuna connessione: solo parole che conosci tu.
 *
 * Una voce:
 *   { id, cliente, codice, serie, parole:[…], origine:'legenda'|'tu'|'imparato' }
 *   - cliente: nome della cartella del cliente (es. "Disney+")
 *   - codice:  sigla nei nomi dei file secondo la nomenclatura (es. "Dplus")
 *   - serie:   titolo del film/serie (vuoto = voce che riconosce solo il cliente)
 *   - parole:  modi in cui compare nei nomi (es. "OMITB", "Only Murders In The Building")
 *
 * Nomenclatura delle esportazioni (documento di lavoro):
 *   Cliente_TitoloFilm/Serie_NomeLavorazione[_PtN][_Formato][_Piattaforma]_VN
 *   es. Dplus_Loki_Promonuovastagione_Pt1_9x16_IG_V2
 *
 * Salvata in ~/Library/Application Support/Fidati/rubrica.json. Nessuna dipendenza da Electron.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

// ─────────────────────────────────────────────────────────────────────────────
// Parole
// ─────────────────────────────────────────────────────────────────────────────
const plain = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** "VisionQuest_Ep03 (def)" → ['vision','quest','ep03','def'] */
const tokens = (text) =>
  String(text || '')
    .normalize('NFC')
    .replace(/\+/g, ' plus ') // "Disney+" e "D+" → "disney plus", "d plus" (come Dplus)
    .replace(/([a-zà-ÿ])([A-Z])/g, '$1 $2') // CamelCase
    .split(/[^\p{L}\p{N}]+/u)
    .map(plain)
    .filter(Boolean);

/** "Only Murders In The Building" → "onlymurdersinthebuilding" */
const compact = (text) => tokens(text).join('');

/** "promo nuova stagione" → "Promonuovastagione" (stile della nomenclatura: niente spazi né caratteri speciali) */
const squash = (text) => {
  const s = String(text || '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
};

// ─────────────────────────────────────────────────────────────────────────────
// Legenda clienti (dal documento "Come nominare le esportazioni")
// ─────────────────────────────────────────────────────────────────────────────
const LEGENDA = [
  ['20th Century', '20th'],
  ['Bradek', 'BK'],
  ['Cinema In Festa', 'CiF'],
  ['Cliniche Saba', 'CS'],
  ['Coldiretti', 'Coldiretti'],
  ['DC', 'DC', ['DC Comics', 'DC Corporate']],
  ['Disney Global Publishing', 'DGP'],
  ['Disney', 'DisneyIT', ['Disney Corporate']],
  ['Disney+', 'Dplus', ['Disney Plus']],
  ['Eagle Pictures', 'EP'],
  ['Ferrero', 'Ferrero'],
  ['Leone Film Group', 'Leone'],
  ['Lucky Red', 'LR'],
  ['Marvel', 'Marvel'],
  ['Notorious', 'Notorious'],
  ['Paramount', 'Paramount'],
  ['PiperFilm', 'Piper'],
  ['ScreenWeek', 'SW'],
  ['Searchlight', 'SL'],
  ['Sony', 'Sony'],
  ['Universal', 'Uni'],
  ['Universal Horror', 'Uni_Horror'],
  ['Vision Distribution', 'VD'],
  ['Warner', 'Warner'],
];

const legendaVoci = () =>
  LEGENDA.map(([cliente, codice, altre = []]) => ({
    id: 'leg-' + compact(codice),
    cliente,
    codice,
    serie: '',
    parole: [cliente, ...altre],
    origine: 'legenda',
  }));

// ─────────────────────────────────────────────────────────────────────────────
// Riconoscimento
// ─────────────────────────────────────────────────────────────────────────────

/** prepara le voci per la ricerca: ogni modo di scriverle diventa una forma compatta */
function compile(voci) {
  const forms = [];
  for (const v of voci) {
    const all = new Set([v.codice, ...(v.parole || []), v.serie || v.cliente].filter(Boolean));
    if (v.serie) all.delete(v.cliente); // una voce di serie non si riconosce dal solo nome del cliente
    for (const w of all) {
      const c = compact(w);
      // sigle cortissime ("BK", "EP", "SW") valgono solo come primo pezzo del nome, mai in mezzo al testo
      if (c.length >= 2) forms.push({ voce: v, form: c, short: c.length < 4, isCode: w === v.codice });
    }
  }
  forms.sort((a, b) => b.form.length - a.form.length); // le forme più lunghe vincono
  return forms;
}

/**
 * Voci citate in un testo (nome di file o cartella).
 * Una voce è citata se una sequenza di parole consecutive, unite, è uguale a una sua forma:
 * "Vision_Quest", "VisionQuest" e "visionquest" valgono tutti "vision quest".
 * → [{ voce, form, start, end }]
 */
function findIn(text, compiled, { allowShort = false } = {}) {
  const tk = tokens(text);
  const found = [];
  const used = new Set();
  for (const f of compiled) {
    if (f.short && !allowShort) continue;
    for (let i = 0; i < tk.length; i++) {
      let acc = '';
      for (let j = i; j < tk.length && acc.length < f.form.length; j++) {
        acc += tk[j];
        if (acc === f.form) {
          let free = true;
          for (let k = i; k <= j; k++) if (used.has(k)) free = false;
          if (free) {
            for (let k = i; k <= j; k++) used.add(k);
            found.push({ voce: f.voce, form: f.form, start: i, end: j });
          }
          break;
        }
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const VERSION_SEG = /^v(?:er)?(\d{1,3})$/i;
const PART_SEG = /^pt(\d{1,3})$/i;
const FORMAT_SEG = /^\d{1,2}x\d{1,2}$/i;
const PLATFORMS = { ig: 'IG', instagram: 'IG', fb: 'FB', facebook: 'FB', tt: 'TT', tiktok: 'TT' };

/**
 * Legge un nome secondo la nomenclatura:
 *   Cliente_Titolo_Lavorazione[_PtN][_Formato][_Piattaforma]_VN
 * → { voce, titolo, lavorazione, pt, formato, piattaforma, versione, conforme } oppure null
 * Il primo pezzo deve essere una sigla cliente conosciuta (o due pezzi, es. "Uni_Horror").
 */
function parseName(stem, compiled) {
  const segs = String(stem || '')
    .normalize('NFC')
    .split('_')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segs.length < 2) return null;

  // cliente: primi uno o due pezzi
  let voce = null;
  let used = 0;
  for (const n of [2, 1]) {
    if (segs.length <= n) continue;
    const c = compact(segs.slice(0, n).join(' '));
    const hit = compiled.find((f) => f.form === c && !f.voce.serie);
    if (hit) {
      voce = hit.voce;
      used = n;
      break;
    }
  }
  if (!voce) return null;
  let rest = segs.slice(used);

  // parti variabili in fondo: _VN, _IG, _9x16, _Pt1 (in qualunque ordine, solo in coda)
  const out = { voce, pt: null, formato: null, piattaforma: null, versione: null };
  for (let changed = true; changed && rest.length > 1; ) {
    changed = false;
    const last = rest[rest.length - 1];
    const low = last.toLowerCase();
    let m;
    if (!out.versione && (m = last.match(VERSION_SEG))) out.versione = Number(m[1]);
    else if (!out.piattaforma && PLATFORMS[low]) out.piattaforma = PLATFORMS[low];
    else if (!out.formato && FORMAT_SEG.test(last)) out.formato = low;
    else if (!out.pt && (m = last.match(PART_SEG))) out.pt = Number(m[1]);
    else if (!out.pt && /^\d{1,2}$/.test(last) && rest.length > 2) out.pt = Number(last); // "Natale_1" = Pt1 scritto male
    else continue;
    rest = rest.slice(0, -1);
    changed = true;
  }
  if (!rest.length) return null;

  // titolo e lavorazione: con un solo pezzo c'è solo la lavorazione (asset senza film/serie)
  if (rest.length === 1) {
    out.titolo = '';
    out.lavorazione = rest[0];
  } else {
    out.titolo = rest[0];
    out.lavorazione = rest.slice(1).join(' ');
  }
  // se il "titolo" è una sigla o un modo noto di scrivere una serie, si usa il nome della serie
  if (out.titolo) {
    const c = compact(out.titolo);
    const s = compiled.find((f) => f.form === c && f.voce.serie && (!f.voce.cliente || plain(f.voce.cliente) === plain(voce.cliente)));
    out.serieVoce = s ? s.voce : null;
  }
  out.conforme = out.versione != null && segs.every((s) => !/\s/.test(s));
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Archivio su disco
// ─────────────────────────────────────────────────────────────────────────────
let seq = 0;
const newId = () => `v${Date.now().toString(36)}${(++seq).toString(36)}`;

const clean = (s, max = 80) =>
  String(s || '')
    .normalize('NFC')
    .replace(/[/:\\\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function normalizeVoce(v) {
  const cliente = clean(v.cliente);
  if (!cliente) throw new Error('Scrivi il cliente');
  const parole = [...new Set((Array.isArray(v.parole) ? v.parole : String(v.parole || '').split(','))
    .map((p) => clean(p, 120))
    .filter((p) => compact(p).length >= 2))];
  return {
    id: v.id || newId(),
    cliente,
    codice: clean(v.codice, 40).replace(/\s+/g, '_'),
    serie: clean(v.serie),
    parole,
    origine: v.origine || 'tu',
  };
}

class Rubrica {
  constructor(file) {
    this.file = file;
    this.voci = [];
  }

  async load() {
    let saved = { voci: [], tolte: [] };
    try {
      saved = { voci: [], tolte: [], ...JSON.parse(await fsp.readFile(this.file, 'utf8')) };
    } catch {}
    const tolte = new Set(saved.tolte || []);
    const mine = (saved.voci || []).map((v) => {
      try {
        return normalizeVoce(v);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const ids = new Set(mine.map((v) => v.id));
    // la legenda si aggiunge sempre, salvo le voci che hai modificato o tolto
    this.voci = [...legendaVoci().filter((v) => !ids.has(v.id) && !tolte.has(v.id)), ...mine];
    this.tolte = tolte;
    return this;
  }

  async save() {
    const voci = this.voci.filter((v) => v.origine !== 'legenda');
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, voci, tolte: [...this.tolte] }, null, 2));
    await fsp.rename(tmp, this.file);
  }

  list() {
    return [...this.voci].sort(
      (a, b) => a.cliente.localeCompare(b.cliente, 'it') || (a.serie || '').localeCompare(b.serie || '', 'it'),
    );
  }

  /** aggiunge o modifica una voce (una voce della legenda modificata diventa tua) */
  async put(v) {
    const n = normalizeVoce(v);
    const i = this.voci.findIndex((x) => x.id === n.id);
    if (i >= 0) {
      if (this.voci[i].origine === 'legenda') n.origine = 'tu';
      this.voci[i] = n;
    } else this.voci.push(n);
    await this.save();
    return n;
  }

  async remove(id) {
    const v = this.voci.find((x) => x.id === id);
    if (!v) return;
    this.voci = this.voci.filter((x) => x.id !== id);
    if (id.startsWith('leg-')) this.tolte.add(id);
    await this.save();
  }

  /**
   * Impara da una riorganizzazione confermata: il cliente e, se c'è, il titolo.
   * alias: come il titolo era scritto nei file (es. "OMITB"), per riconoscerlo la prossima volta.
   */
  async learn({ cliente, serie, alias = [] }) {
    cliente = clean(cliente);
    serie = clean(serie);
    if (!cliente) return false;
    let changed = false;
    const same = (a, b) => plain(a) === plain(b);
    if (!this.voci.some((v) => !v.serie && (same(v.cliente, cliente) || compact(v.codice) === compact(cliente)))) {
      this.voci.push(normalizeVoce({ cliente, codice: squash(cliente), parole: [cliente], origine: 'imparato' }));
      changed = true;
    }
    if (serie) {
      const words = alias.filter((a) => compact(a).length >= 2 && compact(a) !== compact(serie));
      const v = this.voci.find((x) => same(x.cliente, cliente) && same(x.serie, serie));
      if (!v) {
        this.voci.push(normalizeVoce({ cliente, serie, parole: [serie, ...words], origine: 'imparato' }));
        changed = true;
      } else {
        const add = words.filter((w) => !v.parole.some((p) => compact(p) === compact(w)));
        if (add.length) {
          v.parole.push(...add);
          changed = true;
        }
      }
    }
    if (changed) await this.save();
    return changed;
  }
}

module.exports = { Rubrica, LEGENDA, legendaVoci, compile, findIn, parseName, tokens, compact, squash, plain };
