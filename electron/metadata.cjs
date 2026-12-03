'use strict';
/**
 * Metadati leggibili dentro i file, senza librerie: il pacchetto XMP che Photoshop,
 * Illustrator, InDesign, After Effects, Premiere, Lightroom e molte fotocamere scrivono
 * nel file (titolo, parole chiave, descrizione) e il titolo dei PDF.
 * Si leggono solo l'inizio e la fine del file, mai tutto.
 */
const fsp = require('fs').promises;

const HEAD = 2 * 1024 * 1024;
const TAIL = 1024 * 1024;

/** file in cui di solito c'è un pacchetto XMP */
const XMP_EXT = new Set(
  '.psd .psb .ai .indd .idml .aep .prproj .pdf .eps .svg .jpg .jpeg .png .tif .tiff .heic .dng .cr2 .cr3 .nef .arw .mov .mp4 .m4v .webp'.split(' '),
);

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .trim();

/** valori di un campo XMP, sia come elemento (<dc:title><rdf:Alt><rdf:li>…) sia come attributo (photoshop:Headline="…") */
function field(xmp, name) {
  const out = [];
  const el = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xmp);
  if (el) {
    const lis = [...el[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/gi)].map((m) => decode(m[1]));
    out.push(...(lis.length ? lis : [decode(el[1])]));
  }
  const attr = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(xmp);
  if (attr) out.push(decode(attr[1]));
  return out.filter((v) => v && !/^(untitled|senza titolo|sans titre)$/i.test(v) && v.length <= 200);
}

async function readEnds(file, size) {
  const fh = await fsp.open(file, 'r');
  try {
    const head = Buffer.alloc(Math.min(HEAD, size));
    await fh.read(head, 0, head.length, 0);
    let tail = Buffer.alloc(0);
    if (size > HEAD) {
      tail = Buffer.alloc(Math.min(TAIL, size - HEAD));
      await fh.read(tail, 0, tail.length, size - tail.length);
    }
    return [head, tail];
  } finally {
    await fh.close();
  }
}

/**
 * → { title, keywords:[…], text } oppure null.
 * text: tutto quello che serve per riconoscere cliente e progetto, in una riga.
 */
async function readMeta(file, ext, size) {
  if (!XMP_EXT.has(ext) || !size) return null;
  let parts;
  try {
    parts = await readEnds(file, size);
  } catch {
    return null;
  }
  const titles = [];
  const keywords = [];
  for (const buf of parts) {
    const s = buf.toString('utf8');
    for (const m of s.matchAll(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/g)) {
      const x = m[0];
      titles.push(...field(x, 'dc:title'), ...field(x, 'photoshop:Headline'), ...field(x, 'xmpDM:album'), ...field(x, 'xmpDM:projectName'));
      keywords.push(...field(x, 'dc:subject'), ...field(x, 'pdf:Keywords'));
    }
    if (ext === '.pdf') {
      const t = /\/Title\s*\(((?:\\.|[^\\)]){1,200})\)/.exec(buf.toString('latin1'));
      if (t) titles.push(t[1].replace(/\\(.)/g, '$1'));
    }
  }
  const uniq = (a) => [...new Set(a.map((v) => v.trim()).filter(Boolean))];
  const title = uniq(titles)[0] || '';
  const kw = uniq(keywords).slice(0, 20);
  if (!title && !kw.length) return null;
  return { title, keywords: kw, text: [title, ...kw].join(' ') };
}

module.exports = { readMeta, XMP_EXT };
