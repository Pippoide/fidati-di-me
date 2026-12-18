/**
 * Esportazione PSD di un lockup (72 dpi, dimensione del formato), pensata per lavorarci in Photoshop:
 *   - logo e bollini sono OGGETTI AVANZATI con dentro il file originale (SVG, PNG…):
 *     niente rasterizzazione, si possono ridimensionare senza perdere qualità
 *   - la scritta è un LIVELLO DI TESTO modificabile, nel font del progetto (nome PostScript),
 *     con corpo, interlinea, spaziatura, colore e allineamento dell'editor
 *   - i bollini sono in un gruppo, uno per livello
 *   - "Safe area (riferimento)" in cima, spento; le guide dell'editor diventano guide di Photoshop
 * Ogni livello porta anche la sua anteprima in pixel, così il file si vede subito ovunque.
 * Photoshop all'apertura chiede di aggiornare i livelli di testo: rispondere "Aggiorna".
 */
import { writePsdUint8Array } from 'ag-psd';
import { draw, drawElement, drawSafeArea, measure } from './compose';

/** codici dei tipi di file incorporati, come li scrive Photoshop */
const FILE_TYPE = { png: 'png ', svg: 'SVG ', jpg: 'JPEG', jpeg: 'JPEG', webp: 'WEBP' };

/** font di ripiego per il livello di testo quando il progetto non ha un font */
const FALLBACK_PS = 'ArialMT';

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};
const uuid = () => crypto.randomUUID();
const rgb = (hex = '#ffffff') => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};

/** anteprima in pixel di un elemento, ritagliata sul suo box */
function pixels(format, box, paint) {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(format.w, Math.ceil(box.x + box.w));
  const y1 = Math.min(format.h, Math.ceil(box.y + box.h));
  const c = canvas(x1 - x0, y1 - y0);
  const ctx = c.getContext('2d');
  ctx.translate(-x0, -y0);
  paint(ctx);
  return { left: x0, top: y0, canvas: c };
}

/**
 * oggetto avanzato con il file originale incorporato.
 * file = { bytes, name } ; img = immagine caricata (per le dimensioni originali)
 */
function smartObject(format, name, box, img, file, linkedFiles, paint) {
  const layer = { name, ...pixels(format, box, paint) };
  if (!file?.bytes) return layer; // senza originale resta un livello di pixel
  const fileId = uuid();
  const ext = (file.name || '').split('.').pop().toLowerCase();
  const vector = ext === 'svg';
  // come li scrive Photoshop: tipo del file e descrittore di composizione
  linkedFiles.push({
    id: fileId,
    name: file.name || `${name}.png`,
    type: FILE_TYPE[ext] || 'png ',
    descriptor: { compInfo: { compID: -1, originalCompID: -1 } },
    data: new Uint8Array(file.bytes),
  });
  const { x, y, w, h } = box;
  layer.placedLayer = {
    // l'id del livello è quello del file incorporato (Photoshop rifiuta il PSD altrimenti)
    id: fileId,
    placed: uuid(),
    type: vector ? 'vector' : 'raster',
    // angoli: in alto a sinistra, in alto a destra, in basso a destra, in basso a sinistra
    transform: [x, y, x + w, y, x + w, y + h, x, y + h],
    width: img.naturalWidth || w,
    height: img.naturalHeight || h,
  };
  return layer;
}

/** livello di testo modificabile; l'origine è sulla linea di base della prima riga */
function textLayer(format, m, doc, assets) {
  const t = doc.text;
  const mt = m.text;
  const originX = mt.x - mt.inkLeft + (t.align === 'right' ? mt.adv : t.align === 'center' ? mt.adv / 2 : 0);
  const originY = mt.y + mt.ascent;
  const first = mt.lines.find((l) => l.trim()) || '';
  return {
    name: `Scritta · ${first.slice(0, 40)}`,
    ...pixels(format, mt, (ctx) => drawElement(ctx, 'text', m, doc, assets)),
    text: {
      text: mt.lines.join('\n'),
      transform: [1, 0, 0, 1, originX, originY],
      antiAlias: 'smooth',
      style: {
        font: { name: assets.fontPostScript || FALLBACK_PS },
        fontSize: t.size,
        autoLeading: false,
        leading: mt.step,
        tracking: Math.round(t.tracking || 0), // millesimi di em, come nell'editor
        fillColor: rgb(t.color),
      },
      paragraphStyle: { justification: t.align === 'right' ? 'right' : t.align === 'center' ? 'center' : 'left' },
    },
  };
}

/**
 * names: { logo: 'Marchio', bollini: Map(id → nome) } per nomi leggibili.
 * assets.sources: { logos: Map(id → {bytes, name}), bollini: Map(id → {bytes, name}) } — i file originali.
 */
export function buildPsd(format, doc, assets, names = {}) {
  const m = measure(doc, assets);
  const linkedFiles = [];
  const children = [];
  if (m.bollini) {
    children.push({
      name: 'Bollini',
      opened: true,
      children: m.bollini.imgs.map((img, i) => {
        const id = m.bollini.ids[i];
        const box = { x: m.bollini.xs[i], y: m.bollini.y, w: m.bollini.ws[i], h: m.bollini.h };
        return smartObject(format, `Bollino · ${names.bollini?.get(id) || i + 1}`, box, img, assets.sources?.bollini?.get(id), linkedFiles, (ctx) => drawElement(ctx, 'bollini', m, doc, assets, i));
      }),
    });
  }
  if (m.text) children.push(textLayer(format, m, doc, assets));
  if (m.logo) {
    const id = doc.logo.id && assets.logos?.has(doc.logo.id) ? doc.logo.id : assets.logos?.keys().next().value;
    children.push(smartObject(format, `Logo · ${names.logo || 'logo'}`, m.logo, m.logo.img, assets.sources?.logos?.get(id), linkedFiles, (ctx) => drawElement(ctx, 'logo', m, doc, assets)));
  }
  // in cima, spento
  const safe = canvas(format.w, format.h);
  drawSafeArea(safe.getContext('2d'), format);
  children.push({ name: 'Safe area (riferimento)', hidden: true, left: 0, top: 0, canvas: safe });

  const composite = canvas(format.w, format.h);
  draw(composite.getContext('2d'), doc, assets, 1);

  const psd = {
    width: format.w,
    height: format.h,
    canvas: composite,
    children,
    linkedFiles,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: 72,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: 72,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
      gridAndGuidesInformation: {
        guides: [
          ...(doc.guides?.v || []).map((location) => ({ location, direction: 'vertical' })),
          ...(doc.guides?.h || []).map((location) => ({ location, direction: 'horizontal' })),
        ],
      },
    },
  };
  return { bytes: writePsdUint8Array(psd, { generateThumbnail: true, invalidateTextLayers: true }), width: format.w, height: format.h };
}
