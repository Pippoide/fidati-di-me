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

  // più loghi (varianti) e font
  let proj = await a.addLogos(c.id, p.id, [
    { bytes: PNG, name: 'Logo Rossi.png' },
    { bytes: PNG, name: 'Logo_Rossi_negativo.png' },
  ]);
  assert.deepStrictEqual(proj.logos.map((l) => [l.id, l.name, l.file]), [
    ['logo-rossi', 'Logo Rossi', 'logo-logo-rossi.png'],
    ['logo-rossi-negativo', 'Logo Rossi negativo', 'logo-logo-rossi-negativo.png'],
  ]);
  assert.deepStrictEqual(await a.getAsset(c.id, p.id, 'logo', 'logo-rossi-negativo'), PNG);
  assert.deepStrictEqual(await a.getAsset(c.id, p.id, 'logo'), PNG, 'senza id: il primo logo');
  await assert.rejects(a.addLogos(c.id, p.id, [{ bytes: PNG, name: 'x.exe' }]), /non supportato/);
  proj = await a.renameLogo(c.id, p.id, 'logo-rossi-negativo', 'Negativo');
  assert.strictEqual(proj.logos[1].name, 'Negativo');
  proj = await a.setAsset(c.id, p.id, 'font', { bytes: fontBytes, name: 'Brand-Bold.otf' });
  assert.strictEqual(proj.font.file, 'font.otf');
  assert.ok(proj.font.family);
  assert.deepStrictEqual(await a.getAsset(c.id, p.id, 'font'), fontBytes);
  await assert.rejects(a.setAsset(c.id, p.id, 'font', { bytes: fontBytes, name: 'x.exe' }), /non supportato/);
  // stesso nome in SVG: sostituisce il PNG (il vecchio file sparisce), non si duplica
  proj = await a.addLogos(c.id, p.id, [{ bytes: Buffer.from('<svg/>'), name: 'Logo Rossi.svg' }]);
  assert.strictEqual(proj.logos.length, 2);
  assert.strictEqual(proj.logos[0].file, 'logo-logo-rossi.svg');
  assert.strictEqual(await store.read(`clienti/${c.id}/${p.id}/assets/logo-logo-rossi.png`), null);
  proj = await a.removeLogo(c.id, p.id, 'logo-rossi-negativo');
  assert.deepStrictEqual(proj.logos.map((l) => l.id), ['logo-rossi']);
  assert.strictEqual(await store.read(`clienti/${c.id}/${p.id}/assets/logo-logo-rossi-negativo.png`), null);

  // progetto creato con la versione precedente (un solo "logo"): diventa una lista
  const old = await a.createProject(c.id, 'Vecchio');
  await store.write(`clienti/${c.id}/${old.id}/assets/logo.png`, PNG);
  await store.write(`clienti/${c.id}/${old.id}/progetto.json`, Buffer.from(JSON.stringify({ name: 'Vecchio', logo: { file: 'logo.png', original: 'a.png' } })));
  const migrated = await a.getProject(c.id, old.id);
  assert.deepStrictEqual(migrated.logos.map((l) => [l.id, l.file]), [['logo', 'logo.png']]);
  assert.strictEqual(migrated.logo, undefined);
  assert.deepStrictEqual(await a.getAsset(c.id, old.id, 'logo', 'logo'), PNG);
  const withMore = await a.addLogos(c.id, old.id, [{ bytes: PNG, name: 'Bianco.png' }]);
  assert.deepStrictEqual(withMore.logos.map((l) => l.id), ['logo', 'bianco']);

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
  const PSD = Buffer.concat([Buffer.from('8BPS'), Buffer.alloc(40)]);
  const files = [
    { suffix: '@1x', width: 1080, height: 1920, bytes: PNG },
    { suffix: '@2x', width: 2160, height: 3840, bytes: PNG },
  ];
  // PSD accanto ai PNG
  const withPsd = await a.saveLockup(c.id, p.id, '3x4', { variantName: 'Con scritta', doc, files: [files[0], { suffix: '', ext: 'psd', width: 1080, height: 1440, bytes: PSD }] });
  assert.deepStrictEqual(withPsd.exports.map((e) => [e.file, e.label]), [
    ['caffe-rossi-figli_spot-estate-2026_3x4_con-scritta@1x.png', '@1x'],
    ['caffe-rossi-figli_spot-estate-2026_3x4_con-scritta.psd', 'PSD'],
  ]);
  await assert.rejects(a.saveLockup(c.id, p.id, '3x4', { variantName: 'X', doc, files: [{ suffix: '', ext: 'psd', bytes: PNG }] }), /non è un PSD/);
  await assert.rejects(a.saveLockup(c.id, p.id, '3x4', { variantName: 'X', doc, files: [{ suffix: '', bytes: PNG }] }), /Misura non valida/);
  await a.deleteLockup(c.id, p.id, '3x4', 'con-scritta');
  const saved = await a.saveLockup(c.id, p.id, '9x16', { variantName: 'Con scritta', doc, files, preview: PNG });
  assert.strictEqual(saved.variant, 'con-scritta');
  assert.deepStrictEqual(saved.exports.map((e) => e.file), ['caffe-rossi-figli_spot-estate-2026_9x16_con-scritta@1x.png', 'caffe-rossi-figli_spot-estate-2026_9x16_con-scritta@2x.png']);
  await a.saveLockup(c.id, p.id, '9x16', { variantName: 'Senza scritta', doc: { ...doc, text: { show: false } }, files: files.slice(0, 1), preview: PNG });
  await a.saveLockup(c.id, p.id, '4x5', { variantName: 'Con scritta', doc, files: files.slice(0, 1) });
  let list = await a.lockups(c.id, p.id);
  assert.deepStrictEqual(list.map((l) => `${l.format}/${l.variant}`), ['4x5/con-scritta', '9x16/con-scritta', '9x16/senza-scritta']);
  // tutti i formati di una variante, per riaprirla nell'editor
  assert.deepStrictEqual(Object.keys(await a.loadVariant(c.id, p.id, 'con-scritta')).sort(), ['4x5', '9x16']);
  await assert.rejects(a.loadVariant(c.id, p.id, 'non-esiste'), /non trovato/);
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
  assert.deepStrictEqual(all[0].projects.map((x) => x.name), ['Spot Estate 2026', 'Vecchio']);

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

  // 4. allineamento e aggancio (src/lib/arrange.js)
  const A = await import(path.join(__dirname, '..', 'src', 'lib', 'arrange.js'));
  const fA = F.formatById('9x16');
  const boxes = { logo: { x: 125, y: 255, w: 200, h: 80 }, text: { x: 600, y: 300, w: 300, h: 100 }, bollini: { x: 140, y: 1500, w: 120, h: 60 } };
  // tra loro: a destra sul bordo più a destra della selezione
  assert.deepStrictEqual(A.align(boxes, ['logo', 'bollini'], 'right', fA), { logo: { x: 125, y: 255 }, bollini: { x: 205, y: 1500 } });
  // in alto: tutti alla y più alta
  assert.deepStrictEqual(A.align(boxes, ['logo', 'text'], 'top', fA), { logo: { x: 125, y: 255 }, text: { x: 600, y: 255 } });
  // centro orizzontale tra logo e scritta
  const hc = A.align(boxes, ['logo', 'text'], 'hcenter', fA);
  assert.strictEqual(hc.logo.x + 100, hc.text.x + 150);
  // un solo elemento: si allinea alla safe area (a destra = 955 - w)
  assert.deepStrictEqual(A.align(boxes, ['text'], 'right', fA), { text: { x: 655, y: 300 } });
  // in basso a destra su un solo elemento: il bordo destro sotto 785 è 830, constrain lo tiene dentro
  const br = A.align({ t: { x: 600, y: 1500, w: 300, h: 100 } }, ['t'], 'right', fA);
  assert.ok(F.inside({ ...br.t, w: 300, h: 100 }, fA.safe), 'resta nella safe area');
  // distribuzione: servono tre elementi, spazi uguali
  assert.strictEqual(A.align(boxes, ['logo', 'text'], 'hdist', fA), null);
  const three = { a: { x: 200, y: 400, w: 50, h: 50 }, b: { x: 300, y: 400, w: 50, h: 50 }, c: { x: 700, y: 400, w: 50, h: 50 } };
  const dist = A.align(three, ['a', 'b', 'c'], 'hdist', fA);
  assert.strictEqual(dist.b.x - (dist.a.x + 50), dist.c.x - (dist.b.x + 50));
  // aggancio: bordo sinistro a 3 px da una guida → sulla guida; oltre la soglia niente
  const t = A.snapTargets(fA, { v: [400], h: [] }, []);
  const s1 = A.snap({ x: 403, y: 700, w: 100, h: 50 }, t, 6);
  assert.strictEqual(s1.x, 400);
  assert.deepStrictEqual(s1.lines.v, [400]);
  assert.strictEqual(A.snap({ x: 420, y: 700, w: 100, h: 50 }, t, 6).x, 420);
  // centro del box sul centro del formato
  assert.strictEqual(A.snap({ x: 488, y: 700, w: 100, h: 50 }, t, 6).x, 490);
  console.log('  ✓ allineamento e aggancio');

  // 5. nomi dei font (per i livelli di testo del PSD): TTF, WOFF e WOFF2 costruiti dallo stesso TTF
  const { fontNames } = require('./fontname.cjs');
  const zlib = require('zlib');
  const ttf = fs.readFileSync('/System/Library/Fonts/Supplemental/Arial Bold.ttf');
  const want = { postscript: 'Arial-BoldMT', family: 'Arial', style: 'Bold', full: 'Arial Bold' };
  assert.deepStrictEqual(fontNames(ttf), want);
  const n = ttf.readUInt16BE(4);
  const tabs = [...Array(n)].map((_, i) => {
    const o = 12 + i * 16;
    return { tag: ttf.toString('latin1', o, o + 4), data: ttf.subarray(ttf.readUInt32BE(o + 8), ttf.readUInt32BE(o + 8) + ttf.readUInt32BE(o + 12)) };
  });
  // WOFF 1: tabelle compresse con zlib
  const parts = [];
  const head = Buffer.alloc(44 + n * 20);
  head.write('wOFF', 0, 'latin1');
  head.writeUInt16BE(n, 12);
  let off = head.length;
  tabs.forEach((t, i) => {
    const z = zlib.deflateSync(t.data);
    const use = z.length < t.data.length ? z : t.data;
    const o = 44 + i * 20;
    head.write(t.tag, o, 'latin1');
    head.writeUInt32BE(off, o + 4);
    head.writeUInt32BE(use.length, o + 8);
    head.writeUInt32BE(t.data.length, o + 12);
    const pad = Buffer.alloc((4 - (use.length % 4)) % 4);
    parts.push(use, pad);
    off += use.length + pad.length;
  });
  assert.deepStrictEqual(fontNames(Buffer.concat([head, ...parts])), want);
  // WOFF2: tutte le tabelle senza trasformazione (glyf/loca con versione 3), un unico blocco brotli
  const TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep'];
  const b128 = (v) => {
    const out = [];
    do out.unshift((v & 0x7f) | (out.length ? 0x80 : 0)); while ((v >>>= 7));
    return Buffer.from(out);
  };
  const dir = Buffer.concat(tabs.map((t) => {
    const k = TAGS.indexOf(t.tag);
    const ver = t.tag === 'glyf' || t.tag === 'loca' ? 3 : 0;
    return Buffer.concat([k >= 0 ? Buffer.from([k | (ver << 6)]) : Buffer.concat([Buffer.from([0x3f]), Buffer.from(t.tag, 'latin1')]), b128(t.data.length)]);
  }));
  const comp = zlib.brotliCompressSync(Buffer.concat(tabs.map((t) => t.data)));
  const h2 = Buffer.alloc(48);
  h2.write('wOF2', 0, 'latin1');
  h2.writeUInt32BE(0x00010000, 4);
  h2.writeUInt16BE(n, 12);
  h2.writeUInt32BE(comp.length, 20);
  assert.deepStrictEqual(fontNames(Buffer.concat([h2, dir, comp])), want);
  assert.throws(() => fontNames(Buffer.from('nope')), /non valido/);
  console.log('  ✓ nomi dei font (TTF, WOFF, WOFF2)');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('✓ Lockup: tutti i controlli superati');
})().catch((err) => {
  console.error(err);
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(1);
});
