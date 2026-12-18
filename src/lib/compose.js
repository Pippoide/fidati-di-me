/**
 * Composizione di un lockup: misura e disegna gli elementi su un canvas trasparente.
 * Lo stesso codice serve per l'anteprima nell'editor e per i PNG esportati, così
 * quello che vedi è esattamente quello che esce.
 *
 * doc = {
 *   logo:    { show, corner, id, x, y, w }     id = variante di logo del progetto; h dal rapporto dell'immagine
 *   text:    { show, corner, content, size, color, align, lineHeight, tracking, x, y }
 *   bollini: { show, corner, ids: [], size, gap, x, y }
 * }
 *   guides:  { v: [x…], h: [y…] }                              guide (solo nell'editor e nel PSD)
 * }
 * Coordinate in pixel del formato (x, y = angolo in alto a sinistra del box).
 * Un lockup ha un doc per ogni formato; il contenuto (testo, logo scelto, bollini…) è lo stesso.
 */
import { placeAt, safeBounds, inside, constrain } from './formats';

export const FALLBACK_FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
const fontCss = (size, family) => `${size}px ${family ? `"${family}", ` : ''}${FALLBACK_FONT}`;

/** l'immagine del logo scelto (o la prima variante, se quella scelta non c'è più) */
export const logoImage = (doc, assets) => assets.logos?.get(doc.logo?.id) || assets.logos?.values().next().value || null;

let measureCtx = null;
const mctx = () => (measureCtx ??= document.createElement('canvas').getContext('2d'));

/** box di ogni elemento visibile: { logo, text, bollini } (assente se nascosto o vuoto) */
export function measure(doc, assets, ctx = mctx()) {
  const out = {};
  const { logo, text, bollini } = doc;
  const img = logo?.show && logoImage(doc, assets);
  if (img) {
    const ar = img.naturalHeight / img.naturalWidth || 1;
    out.logo = { x: logo.x, y: logo.y, w: logo.w, h: logo.w * ar, img };
  }
  const lines = (text?.content || '').split('\n');
  if (text?.show && lines.some((l) => l.trim())) {
    ctx.save();
    ctx.font = fontCss(text.size, assets.fontFamily);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${(text.tracking || 0) * text.size / 1000}px`;
    const ms = lines.map((l) => ctx.measureText(l || ' '));
    ctx.restore();
    const ascent = Math.max(...ms.map((m) => m.fontBoundingBoxAscent ?? text.size * 0.8));
    const descent = Math.max(...ms.map((m) => m.fontBoundingBoxDescent ?? text.size * 0.2));
    const step = text.size * (text.lineHeight || 1.1);
    // il box comprende anche l'"inchiostro" che sporge oltre la larghezza tipografica
    // (grazie, corsivi): così nemmeno un pixel esce dalla safe area
    const adv = Math.max(...ms.map((m) => m.width));
    const offs = ms.map((m) => (text.align === 'right' ? adv - m.width : text.align === 'center' ? (adv - m.width) / 2 : 0));
    const left = Math.min(0, ...ms.map((m, i) => offs[i] - (m.actualBoundingBoxLeft || 0)));
    const right = Math.max(adv, ...ms.map((m, i) => offs[i] + (m.actualBoundingBoxRight || 0)));
    const offsets = offs.map((o) => o - left);
    out.text = { x: text.x, y: text.y, w: Math.ceil(right - left), h: Math.ceil((lines.length - 1) * step + ascent + descent), lines, offsets, ascent, step, adv, inkLeft: left };
  }
  const imgs = (bollini?.ids || []).map((id) => assets.bollini?.get(id)).filter(Boolean);
  if (bollini?.show && imgs.length) {
    const ws = imgs.map((im) => (bollini.size * im.naturalWidth) / im.naturalHeight || bollini.size);
    const xs = ws.map((_, i) => bollini.x + ws.slice(0, i).reduce((s, w) => s + w + bollini.gap, 0));
    out.bollini = { x: bollini.x, y: bollini.y, w: ws.reduce((s, w) => s + w, 0) + bollini.gap * (imgs.length - 1), h: bollini.size, imgs, ws, xs, ids: (bollini.ids || []).filter((id) => assets.bollini?.get(id)) };
  }
  return out;
}

/**
 * disegna un solo elemento (coordinate del formato): serve anche per i livelli del PSD.
 * part: per i bollini, l'indice di un singolo bollino (altrimenti tutti).
 */
export function drawElement(ctx, key, m, doc, assets, part = null) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (key === 'logo' && m.logo) ctx.drawImage(m.logo.img, m.logo.x, m.logo.y, m.logo.w, m.logo.h);
  if (key === 'text' && m.text) {
    const t = doc.text;
    ctx.font = fontCss(t.size, assets.fontFamily);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${(t.tracking || 0) * t.size / 1000}px`;
    ctx.fillStyle = t.color || '#ffffff';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    m.text.lines.forEach((line, i) => ctx.fillText(line, m.text.x + m.text.offsets[i], m.text.y + m.text.ascent + i * m.text.step));
  }
  if (key === 'bollini' && m.bollini)
    m.bollini.imgs.forEach((im, i) => (part == null || part === i) && ctx.drawImage(im, m.bollini.xs[i], m.bollini.y, m.bollini.ws[i], m.bollini.h));
}

/** zone vietate in rosso e zone "attenzione" in giallo (riferimento, mai esportato nei PNG) */
export function drawSafeArea(ctx, format) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, format.w, format.h);
  for (const [x0, y0, x1, y1] of format.safe) ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = 'rgba(240, 80, 80, 0.28)';
  ctx.fill('evenodd');
  ctx.fillStyle = 'rgba(245, 220, 90, 0.18)';
  for (const [x0, y0, x1, y1] of format.caution || []) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

/** disegna il lockup; il canvas deve essere format.w*scale × format.h*scale e trasparente */
export function draw(ctx, doc, assets, scale = 1) {
  const m = measure(doc, assets, ctx);
  ctx.save();
  ctx.scale(scale, scale);
  for (const k of ['logo', 'text', 'bollini']) drawElement(ctx, k, m, doc, assets);
  ctx.restore();
  return m;
}

/** PNG con trasparenza a una certa scala → Uint8Array */
export async function renderPng(format, doc, assets, scale = 1) {
  const c = document.createElement('canvas');
  c.width = Math.round(format.w * scale);
  c.height = Math.round(format.h * scale);
  draw(c.getContext('2d'), doc, assets, c.width / format.w);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height };
}

// ── regole di posizionamento ─────────────────────────────────────────────────

const ELEMENTS = ['logo', 'text', 'bollini'];
const boxesOverlap = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** un lockup nuovo per un formato: dimensioni proporzionate alla safe area, ogni elemento nel suo angolo */
export function defaultDoc(format, project = {}) {
  const sb = safeBounds(format.safe);
  const sw = sb.x1 - sb.x;
  return {
    logo: { show: true, corner: 'tl', id: project.logos?.[0]?.id ?? null, x: sb.x, y: sb.y, w: Math.round(sw * 0.3) },
    text: {
      show: !!project.text,
      corner: 'tr',
      content: project.text || '',
      size: Math.max(24, Math.round(Math.min(format.w, format.h) * 0.045)),
      color: project.color || '#ffffff',
      align: 'right',
      lineHeight: 1.1,
      tracking: 0,
      x: sb.x1,
      y: sb.y,
    },
    bollini: { show: false, corner: 'bl', ids: [], size: Math.round(Math.min(format.w, format.h) * 0.1), gap: Math.round(Math.min(format.w, format.h) * 0.015), x: sb.x, y: sb.y1 },
    guides: { v: [], h: [] },
  };
}

/**
 * applica le regole: ogni elemento va nel suo angolo della safe area; se due elementi
 * si sovrappongono o uno non ci sta, si rimpiccioliscono (logo e bollini prima del testo).
 * only: rimette a posto solo quell'elemento.
 */
export function autoLayout(format, doc, assets, only = null) {
  let next = structuredClone(doc);
  for (let round = 0; round < 24; round++) {
    const m = measure(next, assets);
    for (const k of ELEMENTS) {
      if (!m[k] || (only && k !== only)) continue;
      const p = placeAt(next[k].corner || 'tl', m[k].w, m[k].h, format.safe);
      if (p) {
        next[k] = { ...next[k], x: p.x, y: p.y };
        m[k] = { ...m[k], x: p.x, y: p.y };
      }
    }
    const tooBig = ELEMENTS.filter((k) => m[k] && !inside(m[k], format.safe));
    const clash = only ? [] : ELEMENTS.filter((k) => ELEMENTS.some((o) => o !== k && boxesOverlap(m[k], m[o])));
    const shrink = new Set(tooBig);
    if (clash.length) for (const k of ['logo', 'bollini', 'text']) if (clash.includes(k)) {
      shrink.add(k);
      break;
    }
    if (!shrink.size) return next;
    for (const k of shrink) {
      if (k === 'logo') next.logo.w = Math.max(20, Math.round(next.logo.w * 0.9));
      if (k === 'text') next.text.size = Math.max(10, Math.round(next.text.size * 0.92));
      if (k === 'bollini') {
        next.bollini.size = Math.max(16, Math.round(next.bollini.size * 0.9));
        next.bollini.gap = Math.round(next.bollini.gap * 0.9);
      }
    }
  }
  return next;
}

/**
 * dopo una modifica (dimensione, testo, allineamento) l'elemento resta ancorato al suo angolo
 * — il testo allineato a destra cresce verso sinistra, i bollini in basso crescono verso l'alto —
 * e viene riportato dentro la safe area. Restituisce { doc, ok }.
 */
export function settle(format, before, after, assets, key) {
  const m0 = measure(before, assets)[key];
  let m1 = measure(after, assets)[key];
  if (!m1) return { doc: after, ok: true };
  const el = { ...after[key] };
  if (m0) {
    const c = el.corner || 'tl';
    const anchorRight = key === 'text' ? el.align === 'right' : c[1] === 'r';
    const anchorCenter = key === 'text' && el.align === 'center';
    if (anchorRight) el.x = m0.x + m0.w - m1.w;
    else if (anchorCenter) el.x = m0.x + (m0.w - m1.w) / 2;
    if (c[0] === 'b') el.y = m0.y + m0.h - m1.h;
  }
  const fixed = constrain({ x: el.x, y: el.y, w: m1.w, h: m1.h }, format.safe);
  if (!fixed) return { doc: before, ok: false };
  el.x = Math.round(fixed.x);
  el.y = Math.round(fixed.y);
  return { doc: { ...after, [key]: el }, ok: true };
}

/** problemi che bloccano l'esportazione, in italiano */
export function problems(format, doc, assets) {
  const m = measure(doc, assets);
  const names = { logo: 'Il logo', text: 'La scritta', bollini: 'I bollini' };
  const out = [];
  for (const k of ELEMENTS) if (m[k] && !inside(m[k], format.safe)) out.push(`${names[k]} esce dalla safe area`);
  if (!m.logo && !m.text && !m.bollini) out.push('Il lockup è vuoto: mostra almeno un elemento');
  return out;
}

/** avvisi che non bloccano: sovrapposizioni e zone in cui la piattaforma può coprire */
export function warnings(format, doc, assets) {
  const m = measure(doc, assets);
  const names = { logo: 'logo', text: 'scritta', bollini: 'bollini' };
  const out = [];
  for (let i = 0; i < ELEMENTS.length; i++)
    for (let j = i + 1; j < ELEMENTS.length; j++)
      if (boxesOverlap(m[ELEMENTS[i]], m[ELEMENTS[j]])) out.push(`${names[ELEMENTS[i]]} e ${names[ELEMENTS[j]]} si sovrappongono`);
  for (const k of ELEMENTS)
    if (m[k] && (format.caution || []).some((r) => boxesOverlap(m[k], { x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1] })))
      out.push(`${names[k]} in una zona che la piattaforma può coprire`);
  return out;
}

// ── più formati per un lockup ────────────────────────────────────────────────

/** campi di contenuto: uguali in tutti i formati di un lockup (posizioni e dimensioni no) */
export const CONTENT = {
  logo: ['show', 'id'],
  text: ['show', 'content', 'color', 'align', 'lineHeight', 'tracking'],
  bollini: ['show', 'ids'],
};

/**
 * il lockup in un altro formato: dimensioni in proporzione al lato corto,
 * poi ogni elemento torna al suo angolo secondo le regole (e si rimpicciolisce se non ci sta)
 */
export function deriveDoc(from, fromDoc, to, assets) {
  const k = Math.min(to.w, to.h) / Math.min(from.w, from.h);
  const d = structuredClone(fromDoc);
  d.logo.w = Math.max(20, Math.round(d.logo.w * k));
  d.text.size = Math.max(8, Math.round(d.text.size * k));
  d.bollini.size = Math.max(16, Math.round(d.bollini.size * k));
  d.bollini.gap = Math.round(d.bollini.gap * k);
  d.guides = { v: [], h: [] };
  return autoLayout(to, d, assets);
}

/**
 * porta in doc il contenuto di src (es. testo cambiato in un altro formato) e rimette
 * a posto gli elementi toccati: ancorati al loro angolo, dentro la safe area
 */
export function withContent(format, doc, src, assets) {
  let next = structuredClone(doc);
  for (const [k, fields] of Object.entries(CONTENT)) {
    const before = next;
    const el = { ...next[k] };
    let changed = false;
    for (const f of fields)
      if (JSON.stringify(el[f]) !== JSON.stringify(src[k][f])) {
        el[f] = structuredClone(src[k][f]);
        changed = true;
      }
    if (!changed) continue;
    next = { ...next, [k]: el };
    if (el.show && !before[k].show) next = autoLayout(format, next, assets, k);
    else {
      const r = settle(format, before, next, assets, k);
      next = r.ok ? r.doc : autoLayout(format, next, assets, k);
    }
  }
  return next;
}
