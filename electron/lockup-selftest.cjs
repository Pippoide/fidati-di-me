'use strict';
/**
 * Prova l'archivio dei lockup (cartella e Supabase simulato) e le regole di posizionamento.
 * Non tocca file reali né la rete.  Uso: npm test
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const L = require('./lockup.cjs');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fidati-lockup-')));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'); // basta l'intestazione
const fontBytes = Buffer.from('OTTO-finto');

/** Supabase Storage finto: stesse rotte e stesse risposte dell'API REST */
function fakeSupabase(key = 'chiave') {
  const objects = new Map();
  const calls = [];
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) });
  const fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(`${method} ${u.pathname}`);
    if (opts.headers?.apikey !== key) return json(401, { message: 'Invalid API key' });
    let m;
    if (method === 'POST' && (m = u.pathname.match(/^\/storage\/v1\/object\/list\/([^/]+)$/))) {
      const { prefix } = JSON.parse(opts.body);
      const seen = new Map();
      for (const k of objects.keys()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length).split('/');
        seen.set(rest[0], rest.length > 1 ? null : 'id');
      }
      return json(200, [...seen].map(([name, id]) => ({ name, id })));
    }
    if (method === 'DELETE') {
      for (const k of JSON.parse(opts.body).prefixes) objects.delete(k);
      return json(200, []);
    }
    if ((m = u.pathname.match(/^\/storage\/v1\/object\/(authenticated\/)?([^/]+)\/(.+)$/))) {
      const k = m[3].split('/').map(decodeURIComponent).join('/');
      if (method === 'POST') {
        assert.strictEqual(opts.headers['x-upsert'], 'true');
        objects.set(k, Buffer.from(opts.body));
        return json(200, { Key: k });
      }
      if (!objects.has(k)) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      const b = objects.get(k);
      return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
    }
    return json(404, { message: 'rotta sconosciuta' });
  };
  return { fetch, objects, calls };
}

async function exercise(store, label) {
  const a = L.archive(store, { author: 'test' });
  assert.deepStrictEqual(await a.clients(), [], `${label}: archivio vuoto`);

  const c = await a.createClient('Caffè Rossi & Figli');
  assert.strictEqual(c.id, 'caffe-rossi-figli');
  const c2 = await a.createClient('Caffè Rossi & Figli'); // stesso nome → id diverso, nessuna sovrascrittura
  assert.strictEqual(c2.id, 'caffe-rossi-figli-2');
  const p = await a.createProject(c.id, 'Spot Estate 2026');
  assert.strictEqual(p.id, 'spot-estate-2026');
  await assert.rejects(a.createProject('non-esiste', 'X'), /Cliente non trovato/);

  // logo e font
  let proj = await a.setAsset(c.id, p.id, 'logo', { bytes: PNG, name: 'Logo Rossi.png' });
  assert.strictEqual(proj.logo.file, 'logo.png');
  proj = await a.setAsset(c.id, p.id, 'font', { bytes: fontBytes, name: 'Brand-Bold.otf' });
  assert.strictEqual(proj.font.file, 'font.otf');
  assert.ok(proj.font.family);
  assert.deepStrictEqual(await a.getAsset(c.id, p.id, 'font'), fontBytes);
  await assert.rejects(a.setAsset(c.id, p.id, 'font', { bytes: fontBytes, name: 'x.exe' }), /non supportato/);
  // un logo SVG sostituisce il PNG (il vecchio file sparisce)
  proj = await a.setAsset(c.id, p.id, 'logo', { bytes: Buffer.from('<svg/>'), name: 'logo.svg' });
  assert.strictEqual(proj.logo.file, 'logo.svg');
  assert.strictEqual(await store.read(`clienti/${c.id}/${p.id}/assets/logo.png`), null);

  proj = await a.updateProject(c.id, p.id, { text: 'DAL 12 MARZO', color: '#ff0000', font: 'hack' });
  assert.strictEqual(proj.text, 'DAL 12 MARZO');
  assert.strictEqual(proj.color, '#ff0000');
  assert.strictEqual(proj.font.file, 'font.otf', 'updateProject non tocca il font');

  // bollini
  let r = await a.addBollini([
    { name: 'IC-6+.png', bytes: PNG },
    { name: 'icona_Violenza.png', bytes: PNG },
    { name: 'leggimi.txt', bytes: PNG },
  ]);
  assert.deepStrictEqual(r.list.map((b) => b.name), ['IC-6+', 'Violenza']);
  r = await a.addBollini([{ name: 'IC-6+.png', bytes: PNG }]); // stesso nome: sostituito, non duplicato
  assert.strictEqual(r.list.length, 2);
  const vid = r.list.find((b) => b.name === 'Violenza').id;
  assert.ok(await a.bollinoBytes(vid));

  // lockup: salva, rileggi, elenca, risalva con meno misure, elimina
  const doc = { logo: { show: true, x: 125, y: 255, w: 250 }, text: { show: true, content: 'DAL 12 MARZO' }, bollini: { show: true, ids: [vid] } };
  const files = [
    { suffix: '@1x', width: 1080, height: 1920, bytes: PNG },
    { suffix: '@2x', width: 2160, height: 3840, bytes: PNG },
  ];
  const saved = await a.saveLockup(c.id, p.id, '9x16', { variantName: 'Con scritta', doc, files, preview: PNG });
  assert.strictEqual(saved.variant, 'con-scritta');
  assert.deepStrictEqual(saved.exports.map((e) => e.file), ['caffe-rossi-figli_spot-estate-2026_9x16_con-scritta@1x.png', 'caffe-rossi-figli_spot-estate-2026_9x16_con-scritta@2x.png']);
  await a.saveLockup(c.id, p.id, '9x16', { variantName: 'Senza scritta', doc: { ...doc, text: { show: false } }, files: files.slice(0, 1), preview: PNG });
  await a.saveLockup(c.id, p.id, '4x5', { variantName: 'Con scritta', doc, files: files.slice(0, 1) });
  let list = await a.lockups(c.id, p.id);
  assert.deepStrictEqual(list.map((l) => `${l.format}/${l.variant}`), ['4x5/con-scritta', '9x16/con-scritta', '9x16/senza-scritta']);
  const back = await a.loadLockup(c.id, p.id, '9x16', 'con-scritta');
  assert.strictEqual(back.logo.w, 250);
  assert.strictEqual(back.by, 'test');
  assert.ok(await a.preview(c.id, p.id, '9x16', 'con-scritta'));
  assert.strictEqual((await a.exportFiles(c.id, p.id, '9x16', 'con-scritta')).length, 2);

  // risalvata con una sola misura: il @2x vecchio viene tolto
  await a.saveLockup(c.id, p.id, '9x16', { variantName: 'Con scritta', doc, files: files.slice(0, 1), preview: PNG });
  assert.strictEqual(await store.read(`clienti/${c.id}/${p.id}/lockup/9x16/con-scritta/caffe-rossi-figli_spot-estate-2026_9x16_con-scritta@2x.png`), null);

  await assert.rejects(a.saveLockup(c.id, p.id, '9x16', { variantName: '', doc, files }), /nome alla variante/);
  await assert.rejects(a.saveLockup(c.id, p.id, '9x16', { variantName: 'X', doc, files: [] }), /almeno una misura/);
  await assert.rejects(a.saveLockup(c.id, p.id, '9x16', { variantName: 'X', doc, files: [{ suffix: '@1x', bytes: Buffer.from('no') }] }), /non è un PNG/);
  await assert.rejects(a.saveLockup(c.id, p.id, '../../etc', { variantName: 'X', doc, files }), /Formato non valido/);
  await assert.rejects(a.saveLockup(c.id, p.id, '9x16', { variantName: 'X', doc, files: [{ suffix: '/../../x', bytes: PNG }] }), /Misura non valida/);
  await assert.rejects(a.loadLockup('..', p.id, '9x16', 'x'), /Cliente non valido/);

  await a.deleteLockup(c.id, p.id, '9x16', 'senza-scritta');
  list = await a.lockups(c.id, p.id);
  assert.deepStrictEqual(list.map((l) => `${l.format}/${l.variant}`), ['4x5/con-scritta', '9x16/con-scritta']);

  const all = await a.clients();
  assert.deepStrictEqual(all.map((x) => x.name), ['Caffè Rossi & Figli', 'Caffè Rossi & Figli']);
  assert.strictEqual(all[0].projects[0].name, 'Spot Estate 2026');

  await a.removeBollino(vid);
  assert.strictEqual((await a.bollini()).length, 1);
  console.log(`  ✓ archivio lockup · ${label}`);
}

(async () => {
  // chiavi: mai fuori dall'archivio
  assert.throws(() => L.assertKey('../x'));
  assert.throws(() => L.assertKey('/etc/passwd'));
  assert.throws(() => L.assertKey('clienti//x'));
  assert.throws(() => L.assertKey('clienti/A'));
  assert.strictEqual(L.slugify('  Opere 18+ / VM  '), 'opere-18-vm');
  assert.strictEqual(L.slugify('***'), 'senza-nome');
  const fstore = new L.FolderStore(path.join(root, 'archivio'));
  assert.throws(() => fstore.abs('a/../../fuori'));

  // 1. cartella (anche condivisa da due "app" nello stesso momento)
  await fstore.check();
  await exercise(fstore, 'cartella');
  const other = L.archive(new L.FolderStore(path.join(root, 'archivio')));
  assert.strictEqual((await other.lockups('caffe-rossi-figli', 'spot-estate-2026')).length, 2, 'una seconda app vede gli stessi lockup');
  assert.ok(!fs.readdirSync(path.join(root, 'archivio')).some((n) => n.endsWith('.tmp')));

  // 2. Supabase simulato
  const sb = fakeSupabase();
  const sstore = new L.SupabaseStore({ url: 'https://prova.supabase.co', key: 'chiave', bucket: 'lockup' }, sb.fetch);
  await sstore.check();
  await exercise(sstore, 'Supabase (simulato)');
  assert.ok(sb.calls.some((c) => c.startsWith('GET /storage/v1/object/authenticated/lockup/')), 'legge senza cache CDN');
  await sstore.heartbeat('app');
  assert.ok(sb.objects.has('keepalive/app.json'), 'il battito scrive keepalive/app.json');
  const wrong = new L.SupabaseStore({ url: 'https://prova.supabase.co', key: 'sbagliata' }, sb.fetch);
  await assert.rejects(wrong.check(), /rifiuta l’accesso/);
  assert.throws(() => new L.SupabaseStore({ url: 'http://insicuro.example', key: 'x' }), /non valido/);

  // 3. regole di posizionamento (src/lib/formats.js, modulo ES)
  const F = await import(path.join(__dirname, '..', 'src', 'lib', 'formats.js'));
  const f916 = F.formatById('9x16');
  // logo in alto a sinistra, scritta in alto a destra, bollini in basso a sinistra
  assert.deepStrictEqual(F.placeAt('tl', 300, 120, f916.safe), { x: 125, y: 255, w: 300, h: 120 });
  assert.deepStrictEqual(F.placeAt('tr', 300, 80, f916.safe), { x: 655, y: 255, w: 300, h: 80 });
  assert.deepStrictEqual(F.placeAt('bl', 400, 110, f916.safe), { x: 125, y: 1530, w: 400, h: 110 });
  // in basso a destra ci sono i pulsanti dell'interfaccia: il box si ferma prima (x1 = 830)
  assert.deepStrictEqual(F.placeAt('br', 200, 100, f916.safe), { x: 630, y: 1540, w: 200, h: 100 });
  // trascinato fuori: torna al punto valido più vicino; dentro resta dov'è
  assert.deepStrictEqual(F.constrain({ x: 0, y: 0, w: 100, h: 100 }, f916.safe), { x: 125, y: 255, w: 100, h: 100 });
  assert.deepStrictEqual(F.constrain({ x: 900, y: 1000, w: 100, h: 100 }, f916.safe), { x: 730, y: 1000, w: 100, h: 100 });
  assert.deepStrictEqual(F.constrain({ x: 300, y: 600, w: 100, h: 100 }, f916.safe), { x: 300, y: 600, w: 100, h: 100 });
  assert.strictEqual(F.constrain({ x: 0, y: 0, w: 2000, h: 100 }, f916.safe), null, 'troppo grande: rifiutato');
  // 3:4 con il contatore del carosello in alto a destra
  const f34 = F.formatById('3x4');
  assert.deepStrictEqual(F.placeAt('tr', 200, 60, f34.safe), { x: 740, y: 64, w: 200, h: 60 });
  assert.ok(!F.inside({ x: 900, y: 64, w: 100, h: 50 }, f34.safe));
  assert.ok(F.inside({ x: 64, y: 64, w: 300, h: 300 }, f34.safe), 'un logo alto attraversa le due fasce a sinistra');
  for (const f of F.FORMATS) {
    for (const [x0, y0, x1, y1] of f.safe) assert.ok(x0 >= 0 && y0 >= 0 && x1 <= f.w && y1 <= f.h && x0 < x1 && y0 < y1, `${f.id}: safe area dentro il formato`);
    assert.ok(F.placeAt('tl', 50, 50, f.safe), `${f.id}: c'è posto`);
  }
  console.log('  ✓ regole di posizionamento');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('✓ Lockup: tutti i controlli superati');
})().catch((err) => {
  console.error(err);
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(1);
});
