/**
 * Allineamento e aggancio degli elementi di un lockup (coordinate del formato).
 * box = { x, y, w, h }.  Tutto passa poi da constrain(): nessun elemento esce dalla safe area.
 */
import { constrain, safeBounds } from './formats.js';

export const ALIGN = [
  ['left', 'Allinea a sinistra'],
  ['hcenter', 'Centra in orizzontale'],
  ['right', 'Allinea a destra'],
  ['top', 'Allinea in alto'],
  ['vcenter', 'Centra in verticale'],
  ['bottom', 'Allinea in basso'],
  ['hdist', 'Distribuisci in orizzontale'],
  ['vdist', 'Distribuisci in verticale'],
];

const union = (bs) => {
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};

/**
 * nuove posizioni { chiave: {x, y} } per gli elementi scelti.
 * Con due o più elementi si allineano tra loro; con uno solo, alla safe area.
 * Restituisce null se il risultato farebbe uscire qualcosa dalla safe area.
 */
export function align(boxes, keys, how, format) {
  const list = keys.filter((k) => boxes[k]);
  if (!list.length) return null;
  const sb = safeBounds(format.safe);
  const ref = list.length > 1 ? union(list.map((k) => boxes[k])) : { x: sb.x, y: sb.y, w: sb.x1 - sb.x, h: sb.y1 - sb.y };
  const out = {};
  if (how === 'hdist' || how === 'vdist') {
    if (list.length < 3) return null;
    const hz = how === 'hdist';
    const sorted = [...list].sort((a, b) => (hz ? boxes[a].x - boxes[b].x : boxes[a].y - boxes[b].y));
    const total = sorted.reduce((s, k) => s + (hz ? boxes[k].w : boxes[k].h), 0);
    const gap = ((hz ? ref.w : ref.h) - total) / (sorted.length - 1);
    let pos = hz ? ref.x : ref.y;
    for (const k of sorted) {
      out[k] = hz ? { x: pos, y: boxes[k].y } : { x: boxes[k].x, y: pos };
      pos += (hz ? boxes[k].w : boxes[k].h) + gap;
    }
  } else
    for (const k of list) {
      const b = boxes[k];
      const x = how === 'left' ? ref.x : how === 'right' ? ref.x + ref.w - b.w : how === 'hcenter' ? ref.x + (ref.w - b.w) / 2 : b.x;
      const y = how === 'top' ? ref.y : how === 'bottom' ? ref.y + ref.h - b.h : how === 'vcenter' ? ref.y + (ref.h - b.h) / 2 : b.y;
      out[k] = { x, y };
    }
  for (const k of Object.keys(out)) {
    const ok = constrain({ ...boxes[k], ...out[k] }, format.safe);
    if (!ok) return null;
    out[k] = { x: Math.round(ok.x), y: Math.round(ok.y) };
  }
  return out;
}

/** linee a cui agganciarsi: guide, bordi della safe area, centro del formato, altri elementi */
export function snapTargets(format, guides, others) {
  const v = new Set([...(guides?.v || []), format.w / 2]);
  const h = new Set([...(guides?.h || []), format.h / 2]);
  for (const [x0, y0, x1, y1] of format.safe) {
    v.add(x0).add(x1);
    h.add(y0).add(y1);
  }
  for (const b of others) {
    v.add(b.x).add(b.x + b.w / 2).add(b.x + b.w);
    h.add(b.y).add(b.y + b.h / 2).add(b.y + b.h);
  }
  return { v: [...v], h: [...h] };
}

/** aggancia bordi e centro del box alla linea più vicina entro la soglia; lines = linee usate */
export function snap(box, targets, threshold) {
  const pick = (edges, lines) => {
    let best = null;
    for (const e of edges)
      for (const l of lines) {
        const d = l - e;
        if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, l };
      }
    return best;
  };
  const sx = pick([box.x, box.x + box.w / 2, box.x + box.w], targets.v);
  const sy = pick([box.y, box.y + box.h / 2, box.y + box.h], targets.h);
  return { x: box.x + (sx?.d || 0), y: box.y + (sy?.d || 0), lines: { v: sx ? [sx.l] : [], h: sy ? [sy.l] : [] } };
}
