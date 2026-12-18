'use strict';
const { fontNames } = require('./fontname.cjs');
/**
 * Archivio dei lockup, comune a tutte le app Fidati.
 *
 * Gerarchia:  Cliente › Progetto › Formato › Variante
 *
 *   bollini/index.json                          elenco dei bollini (nome → file)
 *   bollini/<id>.png
 *   clienti/<cliente>/cliente.json              { name }
 *   clienti/<cliente>/<progetto>/progetto.json  { name, logo, font, text, color }
 *   clienti/<cliente>/<progetto>/assets/logo.png · font.otf
 *   clienti/<cliente>/<progetto>/lockup/<formato>/<variante>/lockup.json   composizione (rigenerabile)
 *   clienti/<cliente>/<progetto>/lockup/<formato>/<variante>/preview.png   miniatura
 *   clienti/<cliente>/<progetto>/lockup/<formato>/<variante>/<nome>@2x.png PNG esportati
 *
 * Due "magazzini" con la stessa interfaccia (read, write, list, remove):
 *   - folder:   una cartella (sul Mac, o sincronizzata da Google Drive / Dropbox)
 *   - supabase: lo Storage di un progetto Supabase gratuito, raggiungibile da ogni Mac
 *
 * L'interfaccia non manda mai percorsi: solo identificativi (slug) che qui vengono
 * controllati prima di diventare una chiave dell'archivio.
 */
const fsp = require('fs').promises;
const path = require('path');
const os = require('os');

// ── chiavi e nomi ────────────────────────────────────────────────────────────

/** "Caffè Rossi & Figli" → "caffe-rossi-figli" */
function slugify(name) {
  const s = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return s || 'senza-nome';
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
function assertId(id, what = 'Identificativo') {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error(`${what} non valido`);
  return id;
}

const SEG_RE = /^[a-z0-9][a-z0-9._@-]*$/;
/** ogni chiave dell'archivio passa da qui: niente "..", niente "/" iniziali, solo caratteri sicuri */
function assertKey(key) {
  const parts = String(key).split('/');
  if (!parts.length || parts.some((p) => !SEG_RE.test(p) || p.includes('..'))) throw new Error(`Chiave d'archivio non valida: ${key}`);
  return parts.join('/');
}

const CONTENT_TYPES = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const typeOf = (key) => CONTENT_TYPES[path.extname(key).toLowerCase()] || 'application/octet-stream';

// ── magazzino: cartella ──────────────────────────────────────────────────────

class FolderStore {
  constructor(root) {
    if (!root || !path.isAbsolute(root)) throw new Error('Cartella dell’archivio non valida');
    this.root = path.resolve(root);
    this.kind = 'folder';
  }
  abs(key) {
    const p = path.resolve(this.root, assertKey(key));
    if (!p.startsWith(this.root + path.sep)) throw new Error('Chiave fuori dall’archivio');
    return p;
  }
  async read(key) {
    try {
      return await fsp.readFile(this.abs(key));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  async write(key, bytes) {
    const p = this.abs(key);
    await fsp.mkdir(path.dirname(p), { recursive: true });
    // scrittura atomica: chi legge dall'altra app non vede mai un file a metà
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, bytes);
    await fsp.rename(tmp, p);
  }
  /** contenuto diretto di una "cartella": { dirs: [nome], files: [nome] } */
  async list(prefix) {
    const dir = prefix ? this.abs(prefix) : this.root;
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return { dirs: [], files: [] };
      throw e;
    }
    const ok = (e) => SEG_RE.test(e.name) && !e.name.endsWith('.tmp');
    return {
      dirs: entries.filter((e) => e.isDirectory() && ok(e)).map((e) => e.name),
      files: entries.filter((e) => e.isFile() && ok(e)).map((e) => e.name),
    };
  }
  async remove(keys) {
    for (const k of keys) await fsp.rm(this.abs(k), { force: true });
    // cartelle rimaste vuote: via, così l'archivio resta pulito
    for (const k of keys) {
      let d = path.dirname(this.abs(k));
      while (d.startsWith(this.root + path.sep)) {
        try {
          await fsp.rmdir(d);
        } catch {
          break;
        }
        d = path.dirname(d);
      }
    }
  }
  async check() {
    await fsp.mkdir(this.root, { recursive: true });
    const probe = `.fidati-prova-${process.pid}`;
    await fsp.writeFile(path.join(this.root, probe), 'ok');
    await fsp.rm(path.join(this.root, probe), { force: true });
  }
}

// ── magazzino: Supabase Storage (API REST, nessuna libreria) ─────────────────

class SupabaseStore {
  constructor({ url, key, bucket = 'lockup' }, fetchImpl = globalThis.fetch) {
    const u = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+$/i.test(u)) throw new Error('Indirizzo Supabase non valido (es. https://abcd.supabase.co)');
    if (!key) throw new Error('Manca la chiave Supabase (anon / publishable)');
    if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(bucket)) throw new Error('Nome del bucket non valido');
    this.url = u;
    this.key = String(key).trim();
    this.bucket = bucket;
    this.kind = 'supabase';
    this.fetch = fetchImpl;
  }
  headers(extra = {}) {
    return { apikey: this.key, Authorization: `Bearer ${this.key}`, ...extra };
  }
  objUrl(key, kind = '') {
    const enc = assertKey(key).split('/').map(encodeURIComponent).join('/');
    return `${this.url}/storage/v1/object/${kind}${this.bucket}/${enc}`;
  }
  async fail(res, what) {
    let msg = '';
    try {
      const j = await res.json();
      msg = j.message || j.error || '';
    } catch {}
    if (res.status === 401 || res.status === 403 || /row-level security|Unauthorized|signature/i.test(msg))
      throw new Error(`Supabase rifiuta l’accesso (${what}): controlla chiave e regole del bucket. ${msg}`.trim());
    throw new Error(`Supabase: ${what} non riuscito (${res.status}) ${msg}`.trim());
  }
  async read(key) {
    // endpoint "authenticated": niente cache CDN, quindi si legge sempre l'ultima versione
    const res = await this.fetch(this.objUrl(key, 'authenticated/'), { headers: this.headers() });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status === 404 || res.status === 400) {
      const body = await res.text().catch(() => '');
      if (res.status === 404 || /not.?found/i.test(body)) return null;
      throw new Error(`Supabase: lettura non riuscita (${res.status}) ${body}`.trim());
    }
    return this.fail(res, 'lettura');
  }
  async write(key, bytes) {
    const res = await this.fetch(this.objUrl(key), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': typeOf(key), 'x-upsert': 'true', 'cache-control': 'no-cache' }),
      body: bytes,
    });
    if (!res.ok) await this.fail(res, 'caricamento');
  }
  async list(prefix) {
    const dirs = [];
    const files = [];
    for (let offset = 0; ; offset += 1000) {
      const res = await this.fetch(`${this.url}/storage/v1/object/list/${this.bucket}`, {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix: prefix ? assertKey(prefix) + '/' : '', limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!res.ok) await this.fail(res, 'elenco');
      const rows = await res.json();
      for (const r of rows) {
        if (!SEG_RE.test(r.name)) continue; // ".emptyFolderPlaceholder" e simili
        (r.id == null ? dirs : files).push(r.name);
      }
      if (rows.length < 1000) break;
    }
    return { dirs, files };
  }
  async remove(keys) {
    if (!keys.length) return;
    const res = await this.fetch(`${this.url}/storage/v1/object/${this.bucket}`, {
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: keys.map(assertKey) }),
    });
    if (!res.ok) await this.fail(res, 'eliminazione');
  }
  /**
   * "battito": scrive un file minuscolo così il progetto Supabase gratuito risulta attivo
   * e non viene messo in pausa (succede dopo una settimana senza richieste).
   */
  async heartbeat(who = 'app') {
    const at = new Date().toISOString();
    await this.write(`keepalive/${assertKey(who)}.json`, Buffer.from(JSON.stringify({ at, who })));
    return at;
  }
  async check() {
    const probe = `prova/fidati-${process.pid}.json`;
    await this.list('');
    await this.write(probe, Buffer.from('{"ok":true}'));
    const back = await this.read(probe);
    if (!back) throw new Error('Supabase: il file di prova non si rilegge. Controlla le regole di lettura del bucket.');
    await this.remove([probe]);
  }
}

function makeStore(cfg, fetchImpl) {
  if (cfg?.kind === 'supabase') return new SupabaseStore(cfg.supabase || {}, fetchImpl);
  return new FolderStore(cfg?.folder);
}

// ── archivio: operazioni ad alto livello ─────────────────────────────────────

const FONT_EXT = ['.otf', '.ttf', '.woff', '.woff2'];
const IMAGE_EXT = ['.png', '.svg', '.jpg', '.jpeg', '.webp'];

const readJson = async (store, key) => {
  const b = await store.read(key);
  if (!b) return null;
  try {
    return JSON.parse(b.toString('utf8'));
  } catch {
    return null;
  }
};
const writeJson = (store, key, data) => store.write(key, Buffer.from(JSON.stringify(data, null, 2)));
const cleanName = (s, max = 80) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

function archive(store, { author = os.userInfo().username } = {}) {
  const cKey = (c) => `clienti/${assertId(c, 'Cliente')}`;
  const pKey = (c, p) => `${cKey(c)}/${assertId(p, 'Progetto')}`;
  const vKey = (c, p, f, v) => `${pKey(c, p)}/lockup/${assertId(f, 'Formato')}/${assertId(v, 'Variante')}`;

  /** slug libero tra quelli già usati: "rossi", "rossi-2", … */
  const freeId = (name, taken) => {
    const base = slugify(name);
    let id = base;
    for (let i = 2; taken.includes(id); i++) id = `${base.slice(0, 55)}-${i}`;
    return id;
  };

  async function clients() {
    const { dirs } = await store.list('clienti');
    const out = await Promise.all(
      dirs.filter((d) => ID_RE.test(d)).map(async (id) => {
        const meta = (await readJson(store, `${cKey(id)}/cliente.json`)) || {};
        const { dirs: pd } = await store.list(cKey(id));
        const projects = await Promise.all(
          pd.filter((d) => ID_RE.test(d)).map(async (pid) => ({ id: pid, ...((await readJson(store, `${pKey(id, pid)}/progetto.json`)) || { name: pid }) }))
        );
        projects.sort((a, b) => a.name.localeCompare(b.name, 'it'));
        return { id, name: meta.name || id, projects };
      })
    );
    return out.sort((a, b) => a.name.localeCompare(b.name, 'it'));
  }

  async function createClient(name) {
    name = cleanName(name);
    if (!name) throw new Error('Scrivi il nome del cliente');
    const { dirs } = await store.list('clienti');
    const id = freeId(name, dirs);
    await writeJson(store, `${cKey(id)}/cliente.json`, { name, createdAt: new Date().toISOString(), by: author });
    return { id, name, projects: [] };
  }

  async function createProject(c, name) {
    name = cleanName(name);
    if (!name) throw new Error('Scrivi il nome del progetto');
    if (!(await readJson(store, `${cKey(c)}/cliente.json`))) throw new Error('Cliente non trovato');
    const { dirs } = await store.list(cKey(c));
    const id = freeId(name, dirs);
    const project = { name, text: '', color: '#ffffff', createdAt: new Date().toISOString(), by: author };
    await writeJson(store, `${pKey(c, id)}/progetto.json`, project);
    return { id, ...project };
  }

  /**
   * i loghi del progetto (varianti: positivo, negativo, orizzontale…).
   * I progetti creati con un solo logo ("logo": {...}) diventano una lista di un elemento.
   */
  const logosOf = (meta) =>
    Array.isArray(meta.logos) ? meta.logos.filter((l) => ID_RE.test(l.id)) : meta.logo?.file ? [{ id: 'logo', name: 'Logo', ...meta.logo }] : [];

  async function getProject(c, p) {
    const meta = await readJson(store, `${pKey(c, p)}/progetto.json`);
    if (!meta) throw new Error('Progetto non trovato');
    const logos = logosOf(meta);
    const out = { id: p, ...meta, logos };
    delete out.logo;
    return out;
  }
  const writeProject = async (c, p, meta) => {
    const next = { ...meta };
    delete next.id;
    delete next.logo;
    await writeJson(store, `${pKey(c, p)}/progetto.json`, next);
    return { id: p, ...next };
  };

  /** aggiunge uno o più loghi; uno con lo stesso nome viene sostituito */
  async function addLogos(c, p, files) {
    const meta = await getProject(c, p);
    const logos = [...meta.logos];
    for (const { name, bytes } of files) {
      const ext = path.extname(name || '').toLowerCase();
      if (!IMAGE_EXT.includes(ext)) throw new Error(`Formato non supportato: usa ${IMAGE_EXT.join(', ')}`);
      if (bytes.length > 25e6) throw new Error('File troppo grande (massimo 25 MB)');
      const label = cleanName(path.basename(name, path.extname(name)).replace(/[_]+/g, ' '), 60) || 'Logo';
      const same = logos.find((l) => l.name.toLowerCase() === label.toLowerCase());
      const id = same?.id || freeId(label, logos.map((l) => l.id));
      const file = `logo-${id}${ext === '.jpeg' ? '.jpg' : ext}`;
      await store.write(`${pKey(c, p)}/assets/${file}`, bytes);
      if (same && same.file !== file) await store.remove([`${pKey(c, p)}/assets/${assertKey(same.file)}`]).catch(() => {});
      const info = { id, name: label, file, original: path.basename(name).slice(0, 120), updatedAt: new Date().toISOString() };
      if (same) Object.assign(same, info);
      else logos.push(info);
    }
    return writeProject(c, p, { ...meta, logos });
  }
  async function renameLogo(c, p, id, name) {
    const meta = await getProject(c, p);
    const l = meta.logos.find((x) => x.id === assertId(id, 'Logo'));
    if (!l) throw new Error('Logo non trovato');
    if (cleanName(name, 60)) l.name = cleanName(name, 60);
    return writeProject(c, p, meta);
  }
  async function removeLogo(c, p, id) {
    const meta = await getProject(c, p);
    const l = meta.logos.find((x) => x.id === assertId(id, 'Logo'));
    if (!l) return meta;
    await store.remove([`${pKey(c, p)}/assets/${assertKey(l.file)}`]).catch(() => {});
    return writeProject(c, p, { ...meta, logos: meta.logos.filter((x) => x !== l) });
  }

  /** campi modificabili dall'interfaccia; logo e font passano da setAsset */
  async function updateProject(c, p, patch = {}) {
    const meta = await getProject(c, p);
    const next = { ...meta };
    if (typeof patch.name === 'string' && cleanName(patch.name)) next.name = cleanName(patch.name);
    if (typeof patch.text === 'string') next.text = patch.text.slice(0, 500);
    if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) next.color = patch.color;
    next.updatedAt = new Date().toISOString();
    return writeProject(c, p, next);
  }

  async function setAsset(c, p, kind, { bytes, name }) {
    const ext = path.extname(name || '').toLowerCase();
    const allowed = kind === 'font' ? FONT_EXT : null; // i loghi passano da addLogos
    if (!allowed) throw new Error('Tipo di file non previsto');
    if (!allowed.includes(ext)) throw new Error(`Formato non supportato: usa ${allowed.join(', ')}`);
    if (bytes.length > 25e6) throw new Error('File troppo grande (massimo 25 MB)');
    const meta = await getProject(c, p);
    const file = `${kind}${ext === '.jpeg' ? '.jpg' : ext}`;
    // un logo o font precedente con un'altra estensione non serve più
    const old = meta[kind]?.file;
    await store.write(`${pKey(c, p)}/assets/${file}`, bytes);
    if (old && old !== file) await store.remove([`${pKey(c, p)}/assets/${old}`]).catch(() => {});
    const info = { file, original: path.basename(name).slice(0, 120), updatedAt: new Date().toISOString() };
    if (kind === 'font') info.family = `Fidati ${c}-${p}`; // nome interno, unico per progetto
    return writeProject(c, p, { ...meta, [kind]: info });
  }

  /** nomi del font del progetto (PostScript per i livelli di testo del PSD), null se non c'è */
  async function fontInfo(c, p) {
    const bytes = await getAsset(c, p, 'font');
    if (!bytes) return null;
    try {
      return fontNames(bytes);
    } catch {
      return null;
    }
  }

  /** font, oppure un logo (id; senza id il primo) */
  async function getAsset(c, p, kind, id) {
    const meta = await getProject(c, p);
    const file = kind === 'logo' ? (id ? meta.logos.find((l) => l.id === id) : meta.logos[0])?.file : kind === 'font' ? meta.font?.file : null;
    if (!file) return null;
    return store.read(`${pKey(c, p)}/assets/${assertKey(file)}`);
  }

  // ── bollini (libreria comune a tutti i clienti) ──
  async function bollini() {
    const idx = (await readJson(store, 'bollini/index.json')) || [];
    return idx.filter((b) => ID_RE.test(b.id));
  }
  async function bollinoBytes(id) {
    const b = (await bollini()).find((x) => x.id === assertId(id, 'Bollino'));
    return b ? store.read(`bollini/${assertKey(b.file)}`) : null;
  }
  async function addBollini(files) {
    const idx = await bollini();
    const added = [];
    for (const { name, bytes } of files) {
      const ext = path.extname(name).toLowerCase();
      if (!['.png', '.svg', '.webp'].includes(ext)) continue;
      const label = cleanName(path.basename(name, path.extname(name)).replace(/[_]+/g, ' ').replace(/^icona\s+/i, ''));
      // stesso nome: si sostituisce l'immagine, non si duplica
      const same = idx.find((b) => b.name.toLowerCase() === label.toLowerCase());
      const id = same?.id || freeId(label, idx.map((b) => b.id));
      const file = `${id}${ext}`;
      await store.write(`bollini/${file}`, bytes);
      if (same) Object.assign(same, { file, updatedAt: new Date().toISOString() });
      else idx.push({ id, name: label, file, createdAt: new Date().toISOString() });
      added.push(id);
    }
    idx.sort((a, b) => a.name.localeCompare(b.name, 'it'));
    await writeJson(store, 'bollini/index.json', idx);
    return { list: idx, added };
  }
  async function removeBollino(id) {
    const idx = await bollini();
    const b = idx.find((x) => x.id === assertId(id, 'Bollino'));
    if (!b) return idx;
    await store.remove([`bollini/${b.file}`]);
    const next = idx.filter((x) => x !== b);
    await writeJson(store, 'bollini/index.json', next);
    return next;
  }

  // ── lockup ──
  async function lockups(c, p) {
    const base = `${pKey(c, p)}/lockup`;
    const { dirs: formats } = await store.list(base);
    const out = [];
    await Promise.all(
      formats.filter((f) => ID_RE.test(f)).map(async (f) => {
        const { dirs: variants } = await store.list(`${base}/${f}`);
        await Promise.all(
          variants.filter((v) => ID_RE.test(v)).map(async (v) => {
            const doc = await readJson(store, `${vKey(c, p, f, v)}/lockup.json`);
            if (doc) out.push({ format: f, variant: v, name: doc.variantName || v, updatedAt: doc.updatedAt, by: doc.by, exports: doc.exports || [] });
          })
        );
      })
    );
    return out.sort((a, b) => a.format.localeCompare(b.format) || a.name.localeCompare(b.name, 'it'));
  }

  async function loadLockup(c, p, f, v) {
    const doc = await readJson(store, `${vKey(c, p, f, v)}/lockup.json`);
    if (!doc) throw new Error('Lockup non trovato');
    return doc;
  }

  /**
   * salva composizione, miniatura e PNG esportati di una variante.
   * files: [{ suffix: '@2x', width, height, bytes }]; i PNG vecchi non più esportati vengono tolti.
   */
  async function saveLockup(c, p, f, { variantName, doc, preview, files }) {
    variantName = cleanName(variantName, 60);
    if (!variantName) throw new Error('Dai un nome alla variante (es. “Con scritta”)');
    assertId(f, 'Formato');
    if (!Array.isArray(files) || !files.length) throw new Error('Scegli almeno una misura o il PSD');
    await getProject(c, p);
    const v = slugify(variantName);
    const dir = vKey(c, p, f, v);
    const exports = [];
    for (const file of files) {
      const suffix = String(file.suffix || '');
      const ext = file.ext === 'psd' ? 'psd' : 'png';
      if (!/^(@[0-9a-z.]{1,12})?$/i.test(suffix) || (ext === 'png' && !suffix)) throw new Error('Misura non valida');
      if (ext === 'png' ? !isPng(file.bytes) : !isPsd(file.bytes)) throw new Error(`Il file esportato non è un ${ext.toUpperCase()}`);
      const name = `${c}_${p}_${f}_${v}${suffix.toLowerCase()}.${ext}`;
      await store.write(`${dir}/${name}`, file.bytes);
      exports.push({ file: name, width: file.width | 0, height: file.height | 0, label: ext === 'psd' ? 'PSD' : suffix });
    }
    if (preview && isPng(preview)) await store.write(`${dir}/preview.png`, preview);
    const saved = { ...doc, format: f, variantName, exports, updatedAt: new Date().toISOString(), by: author, v: 1 };
    await writeJson(store, `${dir}/lockup.json`, saved);
    const keep = new Set(['lockup.json', 'preview.png', ...exports.map((e) => e.file)]);
    const { files: present } = await store.list(dir);
    const stale = present.filter((n) => !keep.has(n)).map((n) => `${dir}/${n}`);
    if (stale.length) await store.remove(stale);
    return { format: f, variant: v, name: variantName, updatedAt: saved.updatedAt, by: author, exports };
  }

  /** tutte le versioni (una per formato) di una variante: { formato: lockup.json } */
  async function loadVariant(c, p, v) {
    assertId(v, 'Variante');
    const { dirs: formats } = await store.list(`${pKey(c, p)}/lockup`);
    const out = {};
    await Promise.all(
      formats.filter((f) => ID_RE.test(f)).map(async (f) => {
        const doc = await readJson(store, `${vKey(c, p, f, v)}/lockup.json`);
        if (doc) out[f] = doc;
      })
    );
    if (!Object.keys(out).length) throw new Error('Lockup non trovato');
    return out;
  }

  async function deleteLockup(c, p, f, v) {
    const dir = vKey(c, p, f, v);
    const { files } = await store.list(dir);
    await store.remove(files.map((n) => `${dir}/${n}`));
  }

  const preview = (c, p, f, v) => store.read(`${vKey(c, p, f, v)}/preview.png`);

  /** i PNG di una variante, per scaricarli: [{ name, bytes }] */
  async function exportFiles(c, p, f, v) {
    const doc = await loadLockup(c, p, f, v);
    const out = [];
    for (const e of doc.exports || []) {
      const bytes = await store.read(`${vKey(c, p, f, v)}/${assertKey(e.file)}`);
      if (bytes) out.push({ name: e.file, bytes });
    }
    return out;
  }

  return {
    store,
    clients,
    createClient,
    createProject,
    getProject,
    updateProject,
    setAsset,
    getAsset,
    addLogos,
    fontInfo,
    renameLogo,
    removeLogo,
    loadVariant,
    bollini,
    bollinoBytes,
    addBollini,
    removeBollino,
    lockups,
    loadLockup,
    saveLockup,
    deleteLockup,
    preview,
    exportFiles,
  };
}

const isPsd = (b) => Buffer.isBuffer(b) && b.length > 26 && b.readUInt32BE(0) === 0x38425053; // "8BPS"
const isPng = (b) => Buffer.isBuffer(b) && b.length > 8 && b.readUInt32BE(0) === 0x89504e47;

module.exports = { slugify, assertId, assertKey, FolderStore, SupabaseStore, makeStore, archive, FONT_EXT, IMAGE_EXT };
