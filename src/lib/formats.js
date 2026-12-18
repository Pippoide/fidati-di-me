/**
 * Formati dei lockup e loro safe area, misurate al pixel sulle immagini di riferimento
 * (~/Documents/Social Safe Area).
 *
 *   safe     rettangoli [x0, y0, x1, y1] dove gli elementi possono stare (la loro unione).
 *            Fuori da qui gli elementi non entrano mai.
 *   caution  zone dentro la safe area dove la piattaforma può coprire l'immagine
 *            (consentite, ma segnalate in giallo).
 *
 * Per aggiungere un formato basta un oggetto in più qui sotto. I rettangoli di "safe"
 * non devono sovrapporsi.
 */
export const FORMATS = [
  {
    id: '9x16',
    label: '9:16 · TikTok, Snapchat, IG',
    group: 'Verticale 9:16',
    w: 1080,
    h: 1920,
    safe: [
      [125, 255, 955, 785],
      [125, 785, 830, 1640], // a destra, da 785 in giù, ci sono i pulsanti dell'interfaccia
    ],
    caution: [[125, 1120, 830, 1640]], // feed area: l'immagine può essere coperta
    ref: 'Vertical_9x16_TikTok_Snapchat_IG_SafetyGrid.png',
  },
  {
    id: '9x16-reels-dplus',
    label: '9:16 · IG Reels (D+)',
    group: 'Verticale 9:16',
    w: 1080,
    h: 1920,
    safe: [
      [95, 280, 985, 1178],
      [95, 1178, 910, 1432],
    ],
    ref: 'D+_IG Reels_SafeZone.png',
  },
  {
    id: '9x16-tiktok-dplus',
    label: '9:16 · TikTok (D+)',
    group: 'Verticale 9:16',
    w: 1080,
    h: 1920,
    safe: [
      [120, 252, 960, 360],
      [120, 360, 841, 1056],
    ],
    ref: 'D+_TikTok_SafeZone.png',
  },
  {
    id: 'reels-cover',
    label: 'Copertina Reels',
    group: 'Verticale 9:16',
    w: 1308,
    h: 2326,
    safe: [[0, 291, 1308, 2035]],
    ref: 'IG Reels_Thumbail_SafeZone.png',
  },
  {
    id: '4x5',
    label: '4:5 · Post',
    group: 'Post',
    w: 1080,
    h: 1350,
    safe: [[50, 52, 1028, 1295]],
    ref: 'Safe Area_4x5.png',
  },
  {
    id: '3x4',
    label: '3:4 · Post Instagram',
    group: 'Post',
    w: 1080,
    h: 1440,
    safe: [
      [64, 64, 940, 141], // in alto a destra c'è il contatore "1/4" del carosello
      [64, 141, 1017, 1173],
    ],
    ref: 'SAFE_AREA_Post_Instagram_3x4.png',
  },
  {
    id: 'yt-cover',
    label: 'Copertina YouTube',
    group: 'YouTube',
    w: 3000,
    h: 1688,
    safe: [[594, 601, 2406, 1094]],
    ref: 'YouTubeCover_Area.psd',
  },
];

export const formatById = (id) => FORMATS.find((f) => f.id === id) || null;

// ── geometria ────────────────────────────────────────────────────────────────
// box = { x, y, w, h } in pixel del formato

const overlap = (b, [x0, y0, x1, y1]) => Math.max(0, Math.min(b.x + b.w, x1) - Math.max(b.x, x0)) * Math.max(0, Math.min(b.y + b.h, y1) - Math.max(b.y, y0));

/** il box sta tutto dentro la safe area? (i rettangoli sono disgiunti: basta sommare le intersezioni) */
export function inside(b, safe) {
  if (b.w <= 0 || b.h <= 0) return true;
  const covered = safe.reduce((s, r) => s + overlap(b, r), 0);
  return covered >= b.w * b.h - 0.5;
}

/** tocca una zona "attenzione"? */
export const inCaution = (b, caution = []) => caution.some((r) => overlap(b, r) > 0);

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** posizioni candidate per un box di w×h: allineato a ogni bordo di ogni rettangolo */
function candidates(w, h, safe) {
  const xs = new Set();
  const ys = new Set();
  for (const [x0, y0, x1, y1] of safe) {
    xs.add(x0).add(x1 - w);
    ys.add(y0).add(y1 - h);
  }
  const out = [];
  for (const x of xs) for (const y of ys) out.push({ x, y, w, h });
  return out.filter((b) => inside(b, safe));
}

/**
 * la posizione valida più vicina a quella voluta, o null se il box è troppo grande per entrarci.
 * Se la posizione voluta è già valida la restituisce così com'è.
 */
export function constrain(b, safe) {
  if (inside(b, safe)) return b;
  const opts = [];
  // dentro ciascun rettangolo, e combinando la x di uno con la y di un altro (forme a L)
  for (const r of safe)
    for (const q of safe) {
      const x = clamp(b.x, r[0], r[2] - b.w);
      const y = clamp(b.y, q[1], q[3] - b.h);
      opts.push({ ...b, x, y });
    }
  opts.push(...candidates(b.w, b.h, safe).map((c) => ({ ...b, x: c.x, y: c.y })));
  let best = null;
  let bestD = Infinity;
  for (const o of opts) {
    if (!inside(o, safe)) continue;
    const d = (o.x - b.x) ** 2 + (o.y - b.y) ** 2;
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

/**
 * posizione d'angolo secondo le regole: il box più vicino possibile all'angolo indicato,
 * dentro la safe area.  corner: 'tl' | 'tr' | 'bl' | 'br'
 */
export function placeAt(corner, w, h, safe) {
  const list = candidates(w, h, safe);
  if (!list.length) return null;
  const top = corner[0] === 't';
  const left = corner[1] === 'l';
  // prima il verticale (alto/basso), poi l'orizzontale
  list.sort((a, b) => (top ? a.y - b.y : b.y + b.h - (a.y + a.h)) || (left ? a.x - b.x : b.x + b.w - (a.x + a.w)));
  return list[0];
}

/** il rettangolo che contiene tutta la safe area */
export function safeBounds(safe) {
  return {
    x: Math.min(...safe.map((r) => r[0])),
    y: Math.min(...safe.map((r) => r[1])),
    x1: Math.max(...safe.map((r) => r[2])),
    y1: Math.max(...safe.map((r) => r[3])),
  };
}

/** il più grande fattore (≤ 1) per cui un box w×h entra nella safe area */
export function fitScale(w, h, safe) {
  if (candidates(w, h, safe).length) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2;
    if (candidates(w * m, h * m, safe).length) lo = m;
    else hi = m;
  }
  return lo;
}
