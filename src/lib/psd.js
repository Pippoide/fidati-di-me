/**
 * Esportazione PSD di un lockup (72 dpi, dimensione del formato):
 *   - un livello per elemento (logo, scritta) e un gruppo "Bollini" con un livello per bollino
 *   - "Safe area (riferimento)" in cima, spento: lo accendi in Photoshop quando ti serve
 *   - le guide dell'editor diventano guide di Photoshop
 * I livelli sono pixel (la scritta è già nel font del progetto, non serve averlo installato).
 */
import { writePsdUint8Array } from 'ag-psd';
import { draw, drawElement, drawSafeArea, measure } from './compose';

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};

/** un livello ritagliato sul suo contenuto */
function layer(format, name, box, paint) {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(format.w, Math.ceil(box.x + box.w));
  const y1 = Math.min(format.h, Math.ceil(box.y + box.h));
  const c = canvas(x1 - x0, y1 - y0);
  const ctx = c.getContext('2d');
  ctx.translate(-x0, -y0);
  paint(ctx);
  return { name, left: x0, top: y0, canvas: c };
}

/** names: { logo: 'Positivo', bollini: Map(id → nome) } per dare nomi leggibili ai livelli */
export function buildPsd(format, doc, assets, names = {}) {
  const m = measure(doc, assets);
  const children = [];
  if (m.bollini) {
    children.push({
      name: 'Bollini',
      opened: true,
      children: m.bollini.imgs.map((_, i) =>
        layer(
          format,
          `Bollino · ${names.bollini?.get(m.bollini.ids[i]) || i + 1}`,
          { x: m.bollini.xs[i], y: m.bollini.y, w: m.bollini.ws[i], h: m.bollini.h },
          (ctx) => drawElement(ctx, 'bollini', m, doc, assets, i)
        )
      ),
    });
  }
  if (m.text) {
    const first = m.text.lines.find((l) => l.trim()) || '';
    children.push(layer(format, `Scritta · ${first.slice(0, 40)}`, m.text, (ctx) => drawElement(ctx, 'text', m, doc, assets)));
  }
  if (m.logo) children.push(layer(format, `Logo · ${names.logo || 'logo'}`, m.logo, (ctx) => drawElement(ctx, 'logo', m, doc, assets)));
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
  return { bytes: writePsdUint8Array(psd, { generateThumbnail: true }), width: format.w, height: format.h };
}
