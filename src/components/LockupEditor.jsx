import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { autoLayout, defaultDoc, deriveDoc, draw, drawSafeArea, measure, problems, renderPng, settle, warnings, withContent } from '../lib/compose';
import { FORMATS, constrain, formatById, inside } from '../lib/formats';
import { ALIGN, align, snap, snapTargets } from '../lib/arrange';
import { buildPsd } from '../lib/psd';

/**
 * Editor di un lockup.
 *   - un lockup ha una versione per ogni formato: il formato si cambia qui, quando vuoi;
 *     un formato nuovo parte dalle regole, poi lo ritocchi. Testo, logo, bollini e colori
 *     sono gli stessi in tutti i formati; posizioni e dimensioni no.
 *   - clic per selezionare, ⇧ + clic per selezionarne più di uno; allineamento dalla barra
 *   - righelli: trascina dal righello per creare una guida, trascinala fuori per toglierla
 *   - gli elementi si agganciano a guide, safe area, centro e agli altri elementi (⌥ per non agganciare)
 *   - esportazione di più formati insieme, in PNG a più misure e in PSD a 72 dpi
 */
const SCALES = [
  ['@0.5x', 0.5],
  ['@1x', 1],
  ['@2x', 2],
  ['@3x', 3],
];
const CORNERS = [
  ['tl', '↖', 'In alto a sinistra'],
  ['tr', '↗', 'In alto a destra'],
  ['bl', '↙', 'In basso a sinistra'],
  ['br', '↘', 'In basso a destra'],
];
const BACKGROUNDS = [
  ['checker', 'Trasparente'],
  ['dark', 'Scuro'],
  ['light', 'Chiaro'],
];
const KEYS = ['logo', 'text', 'bollini'];
const NAMES = { logo: 'Logo', text: 'Scritta', bollini: 'Bollini' };
const RULER = 20; // spessore dei righelli, px schermo
const GUIDE_HIT = 4; // px schermo per prendere una guida
const SNAP_PX = 6; // px schermo di aggancio
const PAD = 24; // margine attorno al disegno, px schermo
const ZOOM_MAX = 8; // 800%: un pixel del formato = 8 px schermo
const MAX_BACKING = 36e6; // pixel massimi del canvas dell'anteprima (oltre, l'anteprima si ingrandisce a blocchi)

const btn = 'rounded-lg border border-line px-3 py-1.5 text-[12px] hover:bg-raised disabled:opacity-50';
const primary = 'rounded-lg bg-safe px-5 py-2 text-[13px] font-semibold text-ink hover:brightness-110 disabled:opacity-50';
const label = 'text-[11px] font-semibold uppercase tracking-wider text-muted';

function Section({ title, on, onToggle, children, disabled }) {
  return (
    <section className="border-b border-line py-4">
      <label className="mb-3 flex items-center gap-2">
        {onToggle && <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onToggle(e.target.checked)} />}
        <span className="text-[13px] font-semibold">{title}</span>
      </label>
      {(on || !onToggle) && <div className="space-y-3">{children}</div>}
    </section>
  );
}

function Range({ name, value, min, max, step = 1, unit = 'px', onChange }) {
  return (
    <label className="block">
      <span className="flex justify-between text-[12px] text-muted">
        {name}
        <span className="tabular-nums text-text">
          {Math.round(value * 100) / 100}
          {unit}
        </span>
      </span>
      <input type="range" className="mt-1 w-full accent-[var(--color-safe)]" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Corner({ value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[12px] text-muted">Angolo</span>
      <div className="flex rounded-lg border border-line p-0.5">
        {CORNERS.map(([id, icon, title]) => (
          <button key={id} title={title} aria-label={title} onClick={() => onChange(id)} className={`h-6 w-7 rounded-md text-[13px] ${value === id ? 'bg-text text-ink' : 'text-muted hover:text-text'}`}>
            {icon}
          </button>
        ))}
      </div>
    </div>
  );
}

/** icone della barra di allineamento */
function AlignIcon({ how }) {
  const bar = 'currentColor';
  const r = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx="0.8" fill={bar} />;
  const line = (x1, y1, x2, y2) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={bar} strokeWidth="1.2" />;
  const shapes = {
    left: [line(2, 1, 2, 15), r(4, 3, 9, 3.5), r(4, 9.5, 6, 3.5)],
    hcenter: [line(8, 1, 8, 15), r(3, 3, 10, 3.5), r(5, 9.5, 6, 3.5)],
    right: [line(14, 1, 14, 15), r(3, 3, 9, 3.5), r(6, 9.5, 6, 3.5)],
    top: [line(1, 2, 15, 2), r(3, 4, 3.5, 9), r(9.5, 4, 3.5, 6)],
    vcenter: [line(1, 8, 15, 8), r(3, 3, 3.5, 10), r(9.5, 5, 3.5, 6)],
    bottom: [line(1, 14, 15, 14), r(3, 3, 3.5, 9), r(9.5, 6, 3.5, 6)],
    hdist: [r(1, 4, 3, 8), r(6.5, 4, 3, 8), r(12, 4, 3, 8)],
    vdist: [r(4, 1, 8, 3), r(4, 6.5, 8, 3), r(4, 12, 8, 3)],
  };
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      {shapes[how]}
    </svg>
  );
}

/** passo dei righelli: la tacca principale almeno ogni ~70 px schermo */
const rulerStep = (k) => [10, 20, 50, 100, 200, 250, 500, 1000, 2000].find((s) => s * k >= 70) || 5000;

/** righello lungo `length` px schermo; `offset` = dove cade lo 0 del formato, in px dal suo inizio */
function drawRuler(c, horizontal, length, k, dpr, offset) {
  if (!c || length <= 0) return;
  c.width = Math.round((horizontal ? length : RULER) * dpr);
  c.height = Math.round((horizontal ? RULER : length) * dpr);
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#151518';
  ctx.fillRect(0, 0, horizontal ? length : RULER, horizontal ? RULER : length);
  ctx.strokeStyle = '#4a4a54';
  ctx.fillStyle = '#8b8b95';
  ctx.font = '9px -apple-system, sans-serif';
  const major = rulerStep(k);
  const minor = major / 5;
  const from = Math.floor(-offset / k / minor) * minor;
  const to = (length - offset) / k;
  ctx.beginPath();
  for (let v = from; v <= to + minor; v += minor) {
    const p = Math.round(offset + v * k) + 0.5;
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const len = isMajor ? RULER : 5;
    if (horizontal) {
      ctx.moveTo(p, RULER);
      ctx.lineTo(p, RULER - len);
    } else {
      ctx.moveTo(RULER, p);
      ctx.lineTo(RULER - len, p);
    }
    if (isMajor) {
      if (horizontal) ctx.fillText(String(Math.round(v)), p + 3, 10);
      else {
        ctx.save();
        ctx.translate(10, p + 3);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.round(v)), 0, 0);
        ctx.restore();
      }
    }
  }
  ctx.stroke();
}

export default function LockupEditor({ project, assets, bollini, logos, initial, onSave, onCancel, busy }) {
  const firstFormat = initial?.formatId || initial?.lastFormat || FORMATS[0].id;
  const [formatId, setFormatId] = useState(firstFormat);
  const format = formatById(formatId);
  const [docs, setDocs] = useState(() => {
    if (initial?.docs && Object.keys(initial.docs).length) return initial.docs;
    const f = formatById(firstFormat);
    return { [firstFormat]: autoLayout(f, defaultDoc(f, project), assets) };
  });
  const doc = docs[formatId];
  const [exportSet, setExportSet] = useState(() => new Set(initial?.docs ? Object.keys(initial.docs) : [firstFormat]));
  const [variantName, setVariantName] = useState(initial?.name || (project.text ? 'Con scritta' : 'Principale'));
  const [selection, setSelection] = useState([]);
  const [showSafe, setShowSafe] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [bg, setBg] = useState('checker');
  const [scales, setScales] = useState(() => new Set(initial?.scales?.length ? initial.scales : ['@1x', '@2x']));
  const [customW, setCustomW] = useState('');
  const [psd, setPsd] = useState(initial?.psd ?? false);
  const [hint, setHint] = useState(null);
  const [snapLines, setSnapLines] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [, redraw] = useState(0);
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const topRulerRef = useRef(null);
  const leftRulerRef = useRef(null);
  const drag = useRef(null);
  const [box, setBox] = useState({ w: 400, h: 600 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // zoom: null = adatta alla finestra; altrimenti px schermo per px del formato (1 = 100%)
  const [zoom, setZoom] = useState(null);
  const fitK = Math.max(0.01, Math.min((box.w - PAD * 2) / format.w, (box.h - PAD * 2) / format.h)) || 0.1;
  const minK = Math.min(fitK, 0.1);
  const k = zoom ?? fitK; // px schermo per px del formato
  const viewW = Math.floor(format.w * k);
  const viewH = Math.floor(format.h * k);
  const anchor = useRef(null);
  /** zoom attorno a un punto dello schermo (di solito il puntatore; senza, il centro della vista) */
  const zoomTo = (next, clientX, clientY) => {
    const el = wrapRef.current;
    const c = canvasRef.current;
    if (!el || !c) return;
    const nk = Math.min(ZOOM_MAX, Math.max(minK, next));
    const vr = el.getBoundingClientRect();
    const cx = clientX ?? vr.left + vr.width / 2;
    const cy = clientY ?? vr.top + vr.height / 2;
    const r = c.getBoundingClientRect();
    anchor.current = { fx: (cx - r.left) / k, fy: (cy - r.top) / k, cx, cy };
    setZoom(Math.abs(nk - fitK) < 1e-3 ? null : nk);
  };
  const fit = () => {
    anchor.current = null;
    setZoom(null);
  };
  // dopo lo zoom: il punto sotto il puntatore resta sotto il puntatore
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const el = wrapRef.current;
    const c = canvasRef.current;
    if (!a || !el || !c) return;
    const r = c.getBoundingClientRect();
    el.scrollLeft += r.left + a.fx * k - a.cx;
    el.scrollTop += r.top + a.fy * k - a.cy;
  }, [k]);
  const zoomStep = (dir, x, y) => zoomTo(dir > 0 ? k * 1.25 : k / 1.25, x, y);

  const m = useMemo(() => measure(doc, assets), [doc, assets]);
  const errs = useMemo(() => problems(format, doc, assets), [format, doc, assets]);
  const warns = useMemo(() => warnings(format, doc, assets), [format, doc, assets]);
  const guides = doc.guides || { v: [], h: [] };

  /**
   * salva il doc del formato corrente e porta il contenuto (testo, logo, bollini…)
   * negli altri formati già aperti
   */
  const commit = (next) =>
    setDocs((all) => {
      const out = { ...all, [formatId]: next };
      for (const [f, d] of Object.entries(all)) if (f !== formatId) out[f] = withContent(formatById(f), d, next, assets);
      return out;
    });
  const setPositions = (pos) => commit(Object.entries(pos).reduce((d, [key, p]) => ({ ...d, [key]: { ...d[key], ...p } }), doc));
  const setGuides = (g) => setDocs((all) => ({ ...all, [formatId]: { ...all[formatId], guides: g } }));

  // ── cambio di formato ──
  const openFormat = (id) => {
    if (id === formatId) return;
    const to = formatById(id);
    if (!docs[id]) setDocs((all) => ({ ...all, [id]: deriveDoc(format, doc, to, assets) }));
    setExportSet((s) => new Set(s).add(id));
    setFormatId(id);
    setZoom(null);
    setSelection([]);
    setHint(null);
  };
  const toggleExport = (id) =>
    setExportSet((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  // ── disegno ──
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    // ingrandito molto, il canvas non può crescere all'infinito: si limita la risoluzione interna
    const r = Math.min(dpr, Math.sqrt(MAX_BACKING / Math.max(1, viewW * viewH)));
    c.width = Math.max(1, Math.round(viewW * r));
    c.height = Math.max(1, Math.round(viewH * r));
    c.style.imageRendering = k >= 2 ? 'pixelated' : 'auto';
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const s = c.width / format.w;
    draw(ctx, doc, assets, s);
    ctx.save();
    ctx.scale(s, s);
    if (showSafe) drawSafeArea(ctx, format);
    for (const key of KEYS) {
      const b = m[key];
      if (!b) continue;
      const sel = selection.includes(key);
      const bad = !inside(b, format.safe);
      ctx.lineWidth = (sel ? 2 : 1) / s;
      ctx.setLineDash(sel ? [] : [6 / s, 4 / s]);
      ctx.strokeStyle = bad ? '#f0715f' : sel ? '#b6f36a' : 'rgba(255,255,255,0.45)';
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    ctx.setLineDash([]);
    if (showGuides) {
      ctx.strokeStyle = '#3ad1ff';
      ctx.lineWidth = 1 / s;
      for (const x of guides.v) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, format.h);
        ctx.stroke();
      }
      for (const y of guides.h) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(format.w, y);
        ctx.stroke();
      }
    }
    if (snapLines) {
      ctx.strokeStyle = '#ff4fd8';
      ctx.lineWidth = 1 / s;
      for (const x of snapLines.v) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, format.h);
        ctx.stroke();
      }
      for (const y of snapLines.h) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(format.w, y);
        ctx.stroke();
      }
    }
    // guida in creazione dal righello
    const g = drag.current?.kind === 'guide' ? drag.current : null;
    if (g && g.pos != null) {
      ctx.strokeStyle = '#3ad1ff';
      ctx.setLineDash([4 / s, 3 / s]);
      ctx.beginPath();
      if (g.axis === 'v') {
        ctx.moveTo(g.pos, 0);
        ctx.lineTo(g.pos, format.h);
      } else {
        ctx.moveTo(0, g.pos);
        ctx.lineTo(format.w, g.pos);
      }
      ctx.stroke();
    }
    ctx.restore();
  });

  // righelli fissi ai bordi della vista: seguono scorrimento e zoom
  const paintRulers = () => {
    const el = wrapRef.current;
    const c = canvasRef.current;
    if (!el || !c) return;
    const dpr = window.devicePixelRatio || 1;
    const vr = el.getBoundingClientRect();
    const r = c.getBoundingClientRect();
    drawRuler(topRulerRef.current, true, vr.width, k, dpr, r.left - vr.left);
    drawRuler(leftRulerRef.current, false, vr.height, k, dpr, r.top - vr.top);
  };
  useEffect(paintRulers);

  // ── puntatore ──
  const toFormat = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * format.w, y: ((e.clientY - r.top) / r.height) * format.h, inCanvas: e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom };
  };
  const hitElement = (p) => [...KEYS].reverse().find((key) => m[key] && p.x >= m[key].x && p.x <= m[key].x + m[key].w && p.y >= m[key].y && p.y <= m[key].y + m[key].h);
  const hitGuide = (p) => {
    if (!showGuides) return null;
    const tol = GUIDE_HIT / k;
    const v = guides.v.findIndex((x) => Math.abs(x - p.x) <= tol);
    if (v >= 0) return { axis: 'v', index: v };
    const h = guides.h.findIndex((y) => Math.abs(y - p.y) <= tol);
    return h >= 0 ? { axis: 'h', index: h } : null;
  };

  /** guida nuova (dal righello) o esistente (dal disegno) */
  const startGuide = (e, axis, index = null) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: 'guide', axis, index, pos: index != null ? guides[axis][index] : null };
    setShowGuides(true);
  };
  const moveGuide = (e) => {
    const d = drag.current;
    const p = toFormat(e);
    d.pos = Math.round(d.axis === 'v' ? p.x : p.y);
    d.inside = p.inCanvas;
    if (d.index != null) {
      const list = [...guides[d.axis]];
      list[d.index] = d.pos;
      setGuides({ ...guides, [d.axis]: list });
    } else redraw((n) => n + 1); // guida nuova: vive solo in drag finché non la lasci
  };
  const endGuide = () => {
    const d = drag.current;
    drag.current = null;
    const list = [...guides[d.axis]];
    if (d.index != null) {
      // trascinata fuori dal disegno: via
      if (!d.inside) list.splice(d.index, 1);
    } else if (d.inside && d.pos != null) list.push(d.pos);
    setGuides({ ...guides, [d.axis]: list });
  };

  const space = useRef(false);
  /** barra spaziatrice + trascina (o tasto centrale), ovunque nella vista: sposta la vista */
  const startPan = (e) => {
    if (!(space.current || e.button === 1)) return;
    e.stopPropagation();
    e.preventDefault();
    drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, sl: wrapRef.current.scrollLeft, st: wrapRef.current.scrollTop };
  };
  const onDown = (e) => {
    const p = toFormat(e);
    const g = hitGuide(p);
    if (g && !e.shiftKey) return startGuide(e, g.axis, g.index);
    const key = hitElement(p);
    if (!key) {
      if (!e.shiftKey) setSelection([]);
      return;
    }
    let sel = selection;
    if (e.shiftKey) sel = selection.includes(key) ? selection.filter((x) => x !== key) : [...selection, key];
    else if (!selection.includes(key)) sel = [key];
    setSelection(sel);
    if (!sel.includes(key)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = Object.fromEntries(sel.map((s) => [s, { x: m[s].x, y: m[s].y, w: m[s].w, h: m[s].h }]));
    const others = KEYS.filter((s) => m[s] && !sel.includes(s)).map((s) => m[s]);
    drag.current = { kind: 'move', start: p, from, keys: sel, targets: snapTargets(format, guides, others), last: { dx: 0, dy: 0 } };
  };

  /** cursore: sopra una guida diventa una freccia di spostamento */
  const onHover = (e) => {
    if (drag.current || space.current) return;
    const g = hitGuide(toFormat(e));
    canvasRef.current.style.cursor = g ? (g.axis === 'v' ? 'col-resize' : 'row-resize') : '';
  };
  const onMove = (e) => {
    const d = drag.current;
    if (d.kind === 'pan') {
      wrapRef.current.scrollLeft = d.sl - (e.clientX - d.x);
      wrapRef.current.scrollTop = d.st - (e.clientY - d.y);
      return;
    }
    if (d.kind === 'guide') return moveGuide(e);
    const p = toFormat(e);
    let dx = p.x - d.start.x;
    let dy = p.y - d.start.y;
    // aggancio: sul box che contiene tutti gli elementi trascinati
    const bs = d.keys.map((key) => d.from[key]);
    const ux = Math.min(...bs.map((b) => b.x));
    const uy = Math.min(...bs.map((b) => b.y));
    const u = { x: ux + dx, y: uy + dy, w: Math.max(...bs.map((b) => b.x + b.w)) - ux, h: Math.max(...bs.map((b) => b.y + b.h)) - uy };
    let lines = null;
    if (snapOn && !e.altKey) {
      const sn = snap(u, d.targets, SNAP_PX / k);
      dx += sn.x - u.x;
      dy += sn.y - u.y;
      lines = sn.lines.v.length || sn.lines.h.length ? sn.lines : null;
    }
    // un solo elemento: scivola lungo i bordi della safe area; più elementi: si muovono insieme o niente
    let pos = null;
    if (d.keys.length === 1) {
      const key = d.keys[0];
      const ok = constrain({ ...d.from[key], x: d.from[key].x + dx, y: d.from[key].y + dy }, format.safe);
      if (ok) pos = { [key]: { x: Math.round(ok.x), y: Math.round(ok.y) } };
    } else {
      const fits = (ddx, ddy) => d.keys.every((key) => inside({ ...d.from[key], x: d.from[key].x + ddx, y: d.from[key].y + ddy }, format.safe));
      const pick = [[dx, dy], [dx, d.last.dy], [d.last.dx, dy]].find(([a, b]) => fits(a, b));
      if (pick) {
        d.last = { dx: pick[0], dy: pick[1] };
        pos = Object.fromEntries(d.keys.map((key) => [key, { x: Math.round(d.from[key].x + pick[0]), y: Math.round(d.from[key].y + pick[1]) }]));
      }
    }
    setSnapLines(lines);
    if (pos) setPositions(pos);
  };
  const onUp = () => {
    if (drag.current?.kind === 'guide') endGuide();
    drag.current = null;
    setSnapLines(null);
  };

  // rotella: con pizzico sul trackpad, ⌘/ctrl o ⌥ fa zoom; altrimenti scorre
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
      e.preventDefault();
      const f = Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey ? 0.01 : 0.002));
      live.current.zoomTo(live.current.k * f, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // il trascinamento si segue su tutta la finestra: guide e elementi continuano anche fuori dal disegno
  const live = useRef(null);
  live.current = { onMove, onUp, zoomTo, k };
  useEffect(() => {
    const mv = (e) => drag.current && live.current.onMove(e);
    const up = (e) => drag.current && live.current.onUp(e);
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // frecce: spostano la selezione di 1 px (10 con ⇧); Esc deseleziona
  useEffect(() => {
    const onKey = (e) => {
      // zoom: ⌘+ ⌘− ⌘0 (adatta) ⌘1 (100%)
      if (e.metaKey || e.ctrlKey) {
        const z = { '+': 1, '=': 1, '-': -1, '0': 0, 1: 100 }[e.key];
        if (z === undefined) return;
        e.preventDefault();
        if (z === 0) return fit();
        if (z === 100) return zoomTo(1);
        return zoomStep(z);
      }
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (!space.current) {
          space.current = true;
          canvasRef.current.style.cursor = 'grab';
        }
        return;
      }
      if (e.key === 'Escape') return setSelection([]);
      const step = e.shiftKey ? 10 : 1;
      const dd = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      const sel = selection.filter((s) => m[s]);
      if (!dd || !sel.length) return;
      e.preventDefault();
      const moved = sel.map((s) => ({ ...m[s], x: m[s].x + dd[0], y: m[s].y + dd[1] }));
      if (sel.length === 1) {
        const ok = constrain(moved[0], format.safe);
        if (ok) setPositions({ [sel[0]]: { x: Math.round(ok.x), y: Math.round(ok.y) } });
      } else if (moved.every((b) => inside(b, format.safe))) setPositions(Object.fromEntries(sel.map((s, i) => [s, { x: moved[i].x, y: moved[i].y }])));
    };
    const onKeyUp = (e) => {
      if (e.key !== ' ' && e.code !== 'Space') return;
      space.current = false;
      if (canvasRef.current) canvasRef.current.style.cursor = '';
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  const doAlign = (how) => {
    const pos = align(m, selection, how, format);
    if (!pos) return setHint('Così qualcosa uscirebbe dalla safe area: allineamento annullato.');
    setHint(null);
    setPositions(pos);
  };

  /** modifica di un elemento: resta ancorato al suo angolo e dentro la safe area */
  const change = (key, patch) => {
    setHint(null);
    const next = { ...doc, [key]: { ...doc[key], ...patch } };
    if (patch.show && !doc[key].show) return commit(autoLayout(format, next, assets, key));
    const r = settle(format, doc, next, assets, key);
    if (!r.ok) setHint(`${NAMES[key]}: così non entra nella safe area.`);
    commit(r.doc);
  };
  const setCorner = (key, corner) => commit(autoLayout(format, { ...doc, [key]: { ...doc[key], corner } }, assets, key));
  const resetAll = () => {
    setHint(null);
    const base = defaultDoc(format, project);
    const keep = (key, extra) => ({ ...base[key], show: doc[key].show, ...extra(doc[key]) });
    commit(
      autoLayout(
        format,
        {
          logo: keep('logo', (l) => ({ id: l.id })),
          text: keep('text', (t) => ({ content: t.content, color: t.color, align: t.align, tracking: t.tracking, lineHeight: t.lineHeight })),
          bollini: keep('bollini', (b) => ({ ids: b.ids })),
          guides: doc.guides,
        },
        assets
      )
    );
  };
  const toggleBollino = (id) => {
    const ids = doc.bollini.ids.includes(id) ? doc.bollini.ids.filter((x) => x !== id) : [...doc.bollini.ids, id];
    change('bollini', { ids, show: doc.bollini.show || ids.length > 0 });
  };

  // ── esportazione ──
  const sw = Math.max(...format.safe.map((r) => r[2])) - Math.min(...format.safe.map((r) => r[0]));
  const customWidth = Number(customW);
  const pngList = [...SCALES.filter(([s]) => scales.has(s)), ...(customWidth >= 16 && customWidth <= 12000 ? [[`@${Math.round(customWidth)}w`, null]] : [])];
  const outFormats = FORMATS.filter((f) => exportSet.has(f.id));
  const formatErrors = (f) => (docs[f.id] ? problems(f, docs[f.id], assets) : []);
  const blocked = outFormats.filter((f) => formatErrors(f).length);
  const canSave = !busy && !exporting && outFormats.length > 0 && (pngList.length > 0 || psd) && !!variantName.trim() && !blocked.length;

  const save = async (download) => {
    setExporting(true);
    try {
      const outputs = [];
      const docsNow = { ...docs };
      for (const f of outFormats) {
        const d = docsNow[f.id] || (docsNow[f.id] = deriveDoc(format, doc, f, assets));
        const err = problems(f, d, assets);
        if (err.length) throw new Error(`${f.label}: ${err[0]}`);
        const files = [];
        for (const [suffix, scale] of pngList) {
          const s = scale ?? customWidth / f.w;
          files.push({ suffix, ext: 'png', ...(await renderPng(f, d, assets, s)) });
        }
        if (psd) {
          const logoName = logos.find((l) => l.id === d.logo.id)?.name || logos[0]?.name;
          files.push({ suffix: '', ext: 'psd', ...buildPsd(f, d, assets, { logo: logoName, bollini: new Map(bollini.map((b) => [b.id, b.name])) }) });
        }
        const preview = (await renderPng(f, d, assets, Math.min(1, 480 / f.h))).bytes;
        outputs.push({ formatId: f.id, doc: d, files, preview });
      }
      setDocs(docsNow);
      await onSave({ variantName, docs: docsNow, outputs, scales: [...scales], psd, formatId }, download);
    } catch (e) {
      setHint(e.message);
    } finally {
      setExporting(false);
    }
  };

  const bgClass =
    bg === 'dark' ? 'bg-[#111]' : bg === 'light' ? 'bg-[#f2f2f2]' : 'bg-[conic-gradient(#2a2a30_25%,#1d1d21_0_50%,#2a2a30_0_75%,#1d1d21_0)] bg-[length:16px_16px]';
  const nSel = selection.filter((s) => m[s]).length;

  return (
    <div className="flex h-full min-h-0 gap-6">
      {/* ── anteprima ── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px]">
          <span className="font-semibold">{format.label}</span>
          <span className="text-muted tabular-nums">
            {format.w} × {format.h}
          </span>
          <div role="toolbar" aria-label="Allineamento" className="flex rounded-lg border border-line p-0.5" title={nSel === 1 ? 'Un elemento: si allinea alla safe area' : 'Più elementi: si allineano tra loro'}>
            {ALIGN.map(([how, name]) => (
              <button
                key={how}
                title={name}
                aria-label={name}
                disabled={!nSel || ((how === 'hdist' || how === 'vdist') && nSel < 3)}
                onClick={() => doAlign(how)}
                className={`grid h-6 w-7 place-content-center rounded-md text-muted hover:bg-raised hover:text-text disabled:opacity-30 ${how === 'top' || how === 'hdist' ? 'ml-1.5' : ''}`}
              >
                <AlignIcon how={how} />
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-lg border border-line p-0.5 text-muted" role="group" aria-label="Zoom">
            <button className="grid h-6 w-6 place-content-center rounded-md hover:bg-raised hover:text-text" aria-label="Riduci" title="Riduci (⌘−)" onClick={() => zoomStep(-1)}>
              −
            </button>
            <span className="w-12 text-center tabular-nums text-text" aria-live="polite">
              {Math.round(k * 100)}%
            </span>
            <button className="grid h-6 w-6 place-content-center rounded-md hover:bg-raised hover:text-text" aria-label="Ingrandisci" title="Ingrandisci (⌘+)" onClick={() => zoomStep(1)}>
              +
            </button>
            <button className={`ml-1 rounded-md px-2 py-0.5 hover:bg-raised hover:text-text ${zoom == null ? 'text-text' : ''}`} title="Adatta alla finestra (⌘0)" onClick={fit}>
              Adatta
            </button>
            <button className={`rounded-md px-2 py-0.5 hover:bg-raised hover:text-text ${zoom === 1 ? 'text-text' : ''}`} title="Dimensione reale (⌘1)" onClick={() => zoomTo(1)}>
              100%
            </button>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-muted">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={showSafe} onChange={(e) => setShowSafe(e.target.checked)} /> Safe area
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guide
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} /> Aggancia
            </label>
            {guides.v.length + guides.h.length > 0 && (
              <button className="underline-offset-2 hover:text-text hover:underline" onClick={() => setGuides({ v: [], h: [] })}>
                Togli guide
              </button>
            )}
            <div className="flex rounded-lg border border-line p-0.5">
              {BACKGROUNDS.map(([id, name]) => (
                <button key={id} onClick={() => setBg(id)} className={`rounded-md px-2 py-0.5 ${bg === id ? 'bg-raised text-text' : 'hover:text-text'}`}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="relative min-h-0 flex-1">
          {/* righelli fissi ai bordi della vista */}
          <div className="absolute left-0 top-0 z-10 bg-[#151518]" style={{ width: RULER, height: RULER }} />
          <canvas
            ref={topRulerRef}
            aria-label="Righello orizzontale: trascina verso il basso per creare una guida"
            className="absolute top-0 z-10 cursor-row-resize"
            style={{ left: RULER, right: 0, height: RULER, width: `calc(100% - ${RULER}px)` }}
            onPointerDown={(e) => startGuide(e, 'h')}
          />
          <canvas
            ref={leftRulerRef}
            aria-label="Righello verticale: trascina verso destra per creare una guida"
            className="absolute left-0 z-10 cursor-col-resize"
            style={{ top: RULER, bottom: 0, width: RULER, height: `calc(100% - ${RULER}px)` }}
            onPointerDown={(e) => startGuide(e, 'v')}
          />
          <div ref={wrapRef} className="absolute overflow-auto" style={{ left: RULER, top: RULER, right: 0, bottom: 0 }} onScroll={paintRulers} onPointerDownCapture={startPan}>
            <div className="flex items-center justify-center" style={{ width: Math.max(box.w, viewW + PAD * 2), height: Math.max(box.h, viewH + PAD * 2) }}>
              <canvas
                ref={canvasRef}
                role="img"
                aria-label={`Anteprima del lockup ${format.label}`}
                className={`flex-none shadow-[0_0_0_1px_#2a2a30] ${bgClass}`}
                style={{ width: viewW, height: viewH }}
                onPointerDown={onDown}
                onPointerMove={onHover}
              />
            </div>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          Clic per selezionare, ⇧ + clic per più elementi. Trascina dai righelli per creare una guida, trascinala fuori per toglierla. ⌥ mentre trascini: senza aggancio. Frecce: 1 px, ⇧ + frecce: 10 px. Zoom: pizzico, ⌘ + rotella o ⌘+ ⌘−, ⌘0 adatta, ⌘1 100%; spazio + trascina per spostare la vista.
        </p>
      </div>

      {/* ── comandi ── */}
      <aside className="w-80 flex-none overflow-y-auto pr-1">
        <label className="block">
          <span className={label}>Nome della variante</span>
          <input
            value={variantName}
            onChange={(e) => setVariantName(e.target.value)}
            placeholder="Es. Con scritta, Senza scritta, VM14"
            className="mt-1 w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] outline-none focus:border-muted"
          />
        </label>

        <section className="border-b border-line py-4">
          <p className={label}>Formati</p>
          <p className="mt-1 text-[11px] text-muted">Clic sul nome per modificarlo; la spunta decide cosa esportare.</p>
          <ul className="mt-2 space-y-0.5">
            {FORMATS.map((f) => {
              const err = formatErrors(f).length > 0;
              return (
                <li key={f.id} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${f.id === formatId ? 'bg-raised' : ''}`}>
                  <input type="checkbox" aria-label={`Esporta ${f.label}`} checked={exportSet.has(f.id)} onChange={() => toggleExport(f.id)} />
                  <button className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12px]" onClick={() => openFormat(f.id)}>
                    <span className="block flex-none rounded-[2px] border border-muted" style={{ width: (f.w / Math.max(f.w, f.h)) * 14, height: (f.h / Math.max(f.w, f.h)) * 14 }} />
                    <span className={`truncate ${f.id === formatId ? 'font-semibold text-text' : 'text-muted hover:text-text'}`}>{f.label}</span>
                  </button>
                  {err ? (
                    <span className="text-[11px] text-protected" title={formatErrors(f).join(', ')}>
                      ✕
                    </span>
                  ) : docs[f.id] ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-safe" title="Già impaginato" />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <Section title="Logo" on={doc.logo.show && logos.length > 0} onToggle={(v) => change('logo', { show: v })} disabled={!logos.length}>
          {logos.length > 1 && (
            <div className="grid grid-cols-3 gap-1.5">
              {logos.map((l) => {
                const on = (doc.logo.id || logos[0].id) === l.id;
                return (
                  <button key={l.id} title={l.name} aria-pressed={on} onClick={() => change('logo', { id: l.id })} className={`rounded-lg border p-1 ${on ? 'border-safe bg-safe/10' : 'border-line hover:border-muted'}`}>
                    <img src={l.url} alt="" className="h-10 w-full object-contain" />
                    <span className="mt-0.5 block truncate text-[10px] text-muted">{l.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          <Range name="Larghezza" value={doc.logo.w} min={20} max={sw} onChange={(w) => change('logo', { w })} />
          <Corner value={doc.logo.corner} onChange={(c) => setCorner('logo', c)} />
        </Section>
        {!logos.length && <p className="-mt-2 border-b border-line pb-3 text-[12px] text-caution">Il progetto non ha ancora loghi: caricali dalla scheda del progetto.</p>}

        <Section title="Scritta" on={doc.text.show} onToggle={(v) => change('text', { show: v })}>
          <textarea
            value={doc.text.content}
            onChange={(e) => change('text', { content: e.target.value })}
            rows={2}
            placeholder="Testo (a capo con Invio)"
            className="w-full resize-y rounded-lg border border-line bg-panel px-3 py-2 text-[13px] outline-none focus:border-muted"
            style={{ fontFamily: assets.fontFamily ? `"${assets.fontFamily}"` : undefined }}
          />
          {!assets.fontFamily && <p className="text-[12px] text-caution">Nessun font caricato nel progetto: uso quello di sistema.</p>}
          <Range name="Dimensione" value={doc.text.size} min={8} max={Math.round(format.h / 6)} onChange={(size) => change('text', { size })} />
          <Range name="Spaziatura lettere" value={doc.text.tracking || 0} min={-100} max={400} step={5} unit="" onChange={(tracking) => change('text', { tracking })} />
          <Range name="Interlinea" value={doc.text.lineHeight} min={0.7} max={2} step={0.05} unit="" onChange={(lineHeight) => change('text', { lineHeight })} />
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-muted">Allineamento</span>
            <div className="flex rounded-lg border border-line p-0.5 text-[12px]">
              {[
                ['left', 'Sinistra'],
                ['center', 'Centro'],
                ['right', 'Destra'],
              ].map(([a, n]) => (
                <button key={a} onClick={() => change('text', { align: a })} className={`rounded-md px-2 py-0.5 ${doc.text.align === a ? 'bg-text text-ink' : 'text-muted hover:text-text'}`}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-muted">
            Colore
            <input type="color" value={doc.text.color} onChange={(e) => change('text', { color: e.target.value })} className="h-6 w-10 cursor-pointer rounded border border-line bg-transparent" />
            <span className="font-mono text-text">{doc.text.color}</span>
          </label>
          <Corner value={doc.text.corner} onChange={(c) => setCorner('text', c)} />
        </Section>

        <Section title="Bollini" on={doc.bollini.show} onToggle={(v) => change('bollini', { show: v })}>
          {bollini.length === 0 ? (
            <p className="text-[12px] text-caution">Nessun bollino nell’archivio: importali da “Archivio e bollini”.</p>
          ) : (
            <div className="grid grid-cols-5 gap-1.5">
              {bollini.map((b) => {
                const n = doc.bollini.ids.indexOf(b.id);
                return (
                  <button
                    key={b.id}
                    title={b.name}
                    aria-label={b.name}
                    aria-pressed={n >= 0}
                    onClick={() => toggleBollino(b.id)}
                    className={`relative rounded-lg border p-1 ${n >= 0 ? 'border-safe bg-safe/10' : 'border-line hover:border-muted'}`}
                  >
                    <img src={b.url} alt="" className="aspect-square w-full object-contain" />
                    {n >= 0 && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-content-center rounded-full bg-safe text-[10px] font-bold text-ink">{n + 1}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <Range name="Dimensione" value={doc.bollini.size} min={16} max={Math.round(Math.min(format.w, format.h) / 3)} onChange={(size) => change('bollini', { size })} />
          <Range name="Distanza" value={doc.bollini.gap} min={0} max={120} onChange={(gap) => change('bollini', { gap })} />
          <Corner value={doc.bollini.corner} onChange={(c) => setCorner('bollini', c)} />
        </Section>

        <div className="py-4">
          <button className={btn} onClick={resetAll}>
            Rimetti questo formato secondo le regole
          </button>
          {hint && <p className="mt-2 text-[12px] text-caution">{hint}</p>}
          {errs.map((e) => (
            <p key={e} className="mt-2 text-[12px] text-protected">
              ✕ {e}
            </p>
          ))}
          {warns.map((w) => (
            <p key={w} className="mt-2 text-[12px] text-caution">
              ⚠︎ {w[0].toUpperCase() + w.slice(1)}
            </p>
          ))}
        </div>

        <section className="border-t border-line py-4">
          <p className={label}>Esporta {outFormats.length === 1 ? '1 formato' : `${outFormats.length} formati`}</p>
          <p className="mt-1 text-[11px] text-muted">PNG con trasparenza; le misure valgono per ogni formato.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SCALES.map(([s]) => (
              <label key={s} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px] ${scales.has(s) ? 'border-safe/60' : 'border-line'}`}>
                <input
                  type="checkbox"
                  checked={scales.has(s)}
                  onChange={() =>
                    setScales((cur) => {
                      const n = new Set(cur);
                      n.has(s) ? n.delete(s) : n.add(s);
                      return n;
                    })
                  }
                />
                {s.slice(1)}
              </label>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-[12px] text-muted">
            Larghezza su misura
            <input
              value={customW}
              onChange={(e) => setCustomW(e.target.value.replace(/\D/g, ''))}
              placeholder="es. 1920"
              inputMode="numeric"
              className="w-20 rounded-md border border-line bg-panel px-2 py-1 text-text outline-none focus:border-muted"
            />
            px
          </label>
          <label className={`mt-3 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[12px] ${psd ? 'border-safe/60' : 'border-line'}`}>
            <input type="checkbox" className="mt-0.5" checked={psd} onChange={(e) => setPsd(e.target.checked)} />
            <span>
              <span className="font-medium">PSD a 72 dpi</span>
              <span className="block text-[11px] text-muted">Un livello per elemento, bollini in un gruppo, guide, safe area di riferimento come livello spento.</span>
            </span>
          </label>
          {blocked.length > 0 && <p className="mt-2 text-[12px] text-protected">Da sistemare prima: {blocked.map((f) => f.label).join(', ')}.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className={primary} disabled={!canSave} onClick={() => save(false)}>
              {exporting || busy ? 'Salvo…' : 'Salva nell’archivio'}
            </button>
            <button className={btn} disabled={!canSave} onClick={() => save(true)}>
              Salva e scarica
            </button>
            <button className={btn} disabled={busy || exporting} onClick={onCancel}>
              Chiudi
            </button>
          </div>
          {!outFormats.length && <p className="mt-2 text-[12px] text-caution">Spunta almeno un formato.</p>}
          {outFormats.length > 0 && !pngList.length && !psd && <p className="mt-2 text-[12px] text-caution">Scegli almeno una misura o il PSD.</p>}
        </section>
      </aside>
    </div>
  );
}
