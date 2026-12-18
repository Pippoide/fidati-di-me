'use strict';
/**
 * Nomi di un font dalla tabella "name": PostScript (quello che Photoshop usa nei livelli
 * di testo), famiglia e stile. Funziona con OTF, TTF, WOFF e WOFF2. Nessuna dipendenza.
 */
const zlib = require('zlib');

const tagOf = (b, o) => b.toString('latin1', o, o + 4);

/** directory di un sfnt (OTF/TTF): { tag: { offset, length } } nel buffer stesso */
function sfntTables(b) {
  const n = b.readUInt16BE(4);
  const out = {};
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    out[tagOf(b, o)] = { data: b.subarray(b.readUInt32BE(o + 8), b.readUInt32BE(o + 8) + b.readUInt32BE(o + 12)) };
  }
  return out;
}

function woffTables(b) {
  const n = b.readUInt16BE(12);
  const out = {};
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const off = b.readUInt32BE(o + 4);
    const comp = b.readUInt32BE(o + 8);
    const orig = b.readUInt32BE(o + 12);
    const raw = b.subarray(off, off + comp);
    out[tagOf(b, o)] = { data: comp < orig ? zlib.inflateSync(raw) : raw };
  }
  return out;
}

const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function woff2Tables(b) {
  const n = b.readUInt16BE(12);
  const compLen = b.readUInt32BE(20);
  let o = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const x = b[o++];
      v = v * 128 + (x & 0x7f);
      if (!(x & 0x80)) return v;
    }
    throw new Error('WOFF2 non valido');
  };
  const dir = [];
  for (let i = 0; i < n; i++) {
    const flags = b[o++];
    let tag;
    if ((flags & 0x3f) === 0x3f) {
      tag = tagOf(b, o);
      o += 4;
    } else tag = WOFF2_TAGS[flags & 0x3f];
    const version = flags >> 6;
    const orig = base128();
    // glyf e loca sono trasformati con la versione 0, le altre tabelle con versioni diverse da 0
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    const len = transformed ? base128() : orig;
    dir.push({ tag, len });
  }
  const flavor = b.readUInt32BE(4);
  if (flavor === 0x74746366) throw new Error('Collezioni di font non supportate');
  const data = zlib.brotliDecompressSync(b.subarray(o, o + compLen));
  const out = {};
  let p = 0;
  for (const t of dir) {
    out[t.tag] = { data: data.subarray(p, p + t.len) };
    p += t.len;
  }
  return out;
}

function decodeName(b, platform, encoding) {
  if (platform === 3 || platform === 0) {
    // UTF-16 BE
    const s = Buffer.alloc(b.length);
    for (let i = 0; i + 1 < b.length; i += 2) s.writeUInt16LE(b.readUInt16BE(i), i);
    return s.toString('utf16le', 0, b.length - (b.length % 2));
  }
  return b.toString('latin1');
}

/** { postscript, family, style } (assenti se il font non li dichiara) */
function fontNames(bytes) {
  const b = Buffer.from(bytes);
  if (b.length < 12) throw new Error('Font non valido');
  const sig = tagOf(b, 0);
  const tables = sig === 'wOFF' ? woffTables(b) : sig === 'wOF2' ? woff2Tables(b) : sig === 'ttcf' ? null : sfntTables(b);
  if (!tables) throw new Error('Collezioni di font non supportate');
  const name = tables.name?.data;
  if (!name) return {};
  const count = name.readUInt16BE(2);
  const strings = name.readUInt16BE(4);
  const found = {};
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    const platform = name.readUInt16BE(o);
    const encoding = name.readUInt16BE(o + 2);
    const lang = name.readUInt16BE(o + 4);
    const id = name.readUInt16BE(o + 6);
    const len = name.readUInt16BE(o + 8);
    const off = name.readUInt16BE(o + 10);
    if (![1, 2, 4, 6, 16, 17].includes(id)) continue;
    // preferisco Windows inglese, poi qualsiasi
    const score = (platform === 3 ? 2 : 0) + (lang === 0x409 || lang === 0 ? 1 : 0);
    if (found[id] && found[id].score >= score) continue;
    const text = decodeName(name.subarray(strings + off, strings + off + len), platform, encoding).replace(/\0/g, '').trim();
    if (text) found[id] = { text, score };
  }
  const get = (id) => found[id]?.text;
  return { postscript: get(6), family: get(16) || get(1), style: get(17) || get(2), full: get(4) };
}

module.exports = { fontNames };
