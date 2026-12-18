/**
 * Composizione di un lockup: misura e disegna gli elementi su un canvas trasparente.
 * Lo stesso codice serve per l'anteprima nell'editor e per i PNG esportati, così
 * quello che vedi è esattamente quello che esce.
 *
 * doc = {
 *   logo:    { show, corner, x, y, w }                          (h dal rapporto dell'immagine)
 *   text:    { show, corner, content, size, color, align, lineHeight, tracking, x, y }
 *   bollini: { show, corner, ids: [], size, gap, x, y }
 * }
 * Coordinate in pixel del formato (x, y = angolo in alto a sinistra del box).
 */
import { placeAt, safeBounds, inside, constrain } from './formats';

export const FALLBACK_FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
const fontCss = (size, family) => `${size}px ${family ? `"${family}", ` : ''}${FALLBACK_FONT}`;

let measureCtx = null;
const mctx = () => (measureCtx ??= document.createElement('canvas').getContext('2d'));

/** box di ogni elemento visibile: { logo, text, bollini } (assente se nascosto o vuoto) */
export function measure(doc, assets, ctx = mctx()) {
  const out = {};
  const { logo, text, bollini } = doc;
  if (logo?.show && assets.logo) {
    const ar = assets.logo.naturalHeight / assets.logo.naturalWidth || 1;
    out.logo = { x: logo.x, y: logo.y, w: logo.w, h: logo.w * ar };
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
    out.text = { x: text.x, y: text.y, w: Math.ceil(right - left), h: Math.ceil((lines.length - 1) * step + ascent + descent), lines, offsets, ascent, step };
  }
  const imgs = (bollini?.ids || []).map((id) => assets.bollini?.get(id)).filter(Boolean);
  if (bollini?.show && imgs.length) {
    const ws = imgs.map((im) => (bollini.size * im.naturalWidth) / im.naturalHeight || bollini.size);
    out.bollini = { x: bollini.x, y: bollini.y, w: ws.reduce((s, w) => s + w, 0) + bollini.gap * (imgs.length - 1), h: bollini.size, imgs, ws };
  }
  return out;
}

/** disegna il lockup; il canvas deve essere format.w*scale × format.h*scale e trasparente */
export function draw(ctx, doc, assets, scale = 1) {
  const m = measure(doc, assets, ctx);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (m.logo) ctx.drawImage(assets.logo, m.logo.x, m.logo.y, m.logo.w, m.logo.h);
  if (m.text) {
    const t = doc.text;
    ctx.font = fontCss(t.size, assets.fontFamily);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${(t.tracking || 0) * t.size / 1000}px`;
    ctx.fillStyle = t.color || '#ffffff';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    m.text.lines.forEach((line, i) => ctx.fillText(line, m.text.x + m.text.offsets[i], m.text.y + m.text.ascent + i * m.text.step));
  }
  if (m.bollini) {
    let x = m.bollini.x;
    m.bollini.imgs.forEach((im, i) => {
      ctx.drawImage(im, x, m.bollini.y, m.bollini.ws[i], m.bollini.h);
      x += m.bollini.ws[i] + doc.bollini.gap;
    });
  }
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
    logo: { show: true, corner: 'tl', x: sb.x, y: sb.y, w: Math.round(sw * 0.3) },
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
