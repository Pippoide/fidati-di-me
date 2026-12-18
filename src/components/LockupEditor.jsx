import { useEffect, useMemo, useRef, useState } from 'react';
import { autoLayout, defaultDoc, draw, measure, problems, renderPng, settle, warnings } from '../lib/compose';
import { constrain } from '../lib/formats';

/**
 * Editor di un lockup: anteprima a sinistra (trascini gli elementi, che non escono mai dalla
 * safe area), comandi a destra, esportazione PNG in più misure.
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
const NAMES = { logo: 'Logo', text: 'Scritta', bollini: 'Bollini' };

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

export default function LockupEditor({ format, project, assets, bollini, initial, onSave, onCancel, busy }) {
  const [doc, setDoc] = useState(() => initial?.doc || autoLayout(format, defaultDoc(format, project), assets));
  const [variantName, setVariantName] = useState(initial?.name || (project.text ? 'Con scritta' : 'Principale'));
  const [selected, setSelected] = useState(null);
  const [showSafe, setShowSafe] = useState(true);
  const [bg, setBg] = useState('checker');
  const [scales, setScales] = useState(() => new Set(initial?.scales || ['@1x', '@2x']));
  const [customW, setCustomW] = useState('');
  const [hint, setHint] = useState(null);
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const drag = useRef(null);
  const [box, setBox] = useState({ w: 400, h: 600 });

  // misura lo spazio disponibile e adatta l'anteprima
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = Math.min(box.w / format.w, box.h / format.h) || 0.1; // pixel schermo per pixel del formato
  const viewW = Math.floor(format.w * k);
  const viewH = Math.floor(format.h * k);

  const m = useMemo(() => measure(doc, assets), [doc, assets]);
  const errs = useMemo(() => problems(format, doc, assets), [format, doc, assets]);
  const warns = useMemo(() => warnings(format, doc, assets), [format, doc, assets]);

  // ── disegno dell'anteprima ──
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(viewW * dpr);
    c.height = Math.round(viewH * dpr);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const s = c.width / format.w;
    draw(ctx, doc, assets, s);
    ctx.save();
    ctx.scale(s, s);
    if (showSafe) {
      // fuori dalla safe area: rosso; zone in cui la piattaforma può coprire: giallo
      ctx.beginPath();
      ctx.rect(0, 0, format.w, format.h);
      for (const [x0, y0, x1, y1] of format.safe) ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = 'rgba(240, 80, 80, 0.28)';
      ctx.fill('evenodd');
      ctx.fillStyle = 'rgba(245, 220, 90, 0.18)';
      for (const [x0, y0, x1, y1] of format.caution || []) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    for (const key of ['logo', 'text', 'bollini']) {
      const b = m[key];
      if (!b) continue;
      const bad = errs.some((e) => e.startsWith(key === 'logo' ? 'Il logo' : key === 'text' ? 'La scritta' : 'I bollini'));
      ctx.lineWidth = (selected === key ? 2 : 1) / s;
      ctx.setLineDash(selected === key ? [] : [6 / s, 4 / s]);
      ctx.strokeStyle = bad ? '#f0715f' : selected === key ? '#b6f36a' : 'rgba(255,255,255,0.45)';
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    ctx.restore();
  }, [doc, assets, format, viewW, viewH, showSafe, selected, m, errs]);

  // ── trascinamento ──
  const toFormat = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * format.w, y: ((e.clientY - r.top) / r.height) * format.h };
  };
  const hit = (p) => ['bollini', 'text', 'logo'].find((key) => m[key] && p.x >= m[key].x && p.x <= m[key].x + m[key].w && p.y >= m[key].y && p.y <= m[key].y + m[key].h);
  const onDown = (e) => {
    const p = toFormat(e);
    const key = hit(p);
    setSelected(key || null);
    if (!key) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { key, start: p, from: { x: m[key].x, y: m[key].y } };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const p = toFormat(e);
    const b = m[d.key];
    const want = { x: d.from.x + p.x - d.start.x, y: d.from.y + p.y - d.start.y, w: b.w, h: b.h };
    const ok = constrain(want, format.safe);
    if (!ok) return;
    setDoc((cur) => ({ ...cur, [d.key]: { ...cur[d.key], x: Math.round(ok.x), y: Math.round(ok.y) } }));
  };
  const onUp = () => (drag.current = null);

  // frecce: sposta l'elemento selezionato di 1 px (10 con ⇧)
  useEffect(() => {
    const onKey = (e) => {
      if (!selected || !m[selected] || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d) return;
      e.preventDefault();
      const b = m[selected];
      const ok = constrain({ ...b, x: b.x + d[0], y: b.y + d[1] }, format.safe);
      if (ok) setDoc((cur) => ({ ...cur, [selected]: { ...cur[selected], x: Math.round(ok.x), y: Math.round(ok.y) } }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, m, format]);

  /** modifica di un elemento: resta ancorato al suo angolo e dentro la safe area */
  const change = (key, patch) => {
    setHint(null);
    setDoc((cur) => {
      const next = { ...cur, [key]: { ...cur[key], ...patch } };
      const wasShown = cur[key].show;
      // elemento appena acceso: lo mette al suo angolo secondo le regole
      if (patch.show && !wasShown) return autoLayout(format, next, assets, key);
      const r = settle(format, cur, next, assets, key);
      if (!r.ok) setHint(`${NAMES[key]}: così non entra nella safe area.`);
      return r.doc;
    });
  };
  const setCorner = (key, corner) => setDoc((cur) => autoLayout(format, { ...cur, [key]: { ...cur[key], corner } }, assets, key));
  const resetAll = () => {
    setHint(null);
    setDoc((cur) => {
      const base = defaultDoc(format, project);
      const keep = (k, extra) => ({ ...base[k], show: cur[k].show, corner: base[k].corner, ...extra(cur[k]) });
      return autoLayout(format, {
        logo: keep('logo', () => ({})),
        text: keep('text', (t) => ({ content: t.content, color: t.color, align: t.align, tracking: t.tracking, lineHeight: t.lineHeight })),
        bollini: keep('bollini', (b) => ({ ids: b.ids })),
      }, assets);
    });
  };
  const toggleBollino = (id) => {
    const ids = doc.bollini.ids.includes(id) ? doc.bollini.ids.filter((x) => x !== id) : [...doc.bollini.ids, id];
    change('bollini', { ids, show: doc.bollini.show || ids.length > 0 });
  };

  const sb = { w: Math.max(...format.safe.map((r) => r[2])) - Math.min(...format.safe.map((r) => r[0])) };
  const customWidth = Number(customW);
  const exportList = [
    ...SCALES.filter(([s]) => scales.has(s)),
    ...(customWidth >= 16 && customWidth <= 12000 ? [[`@${Math.round(customWidth)}w`, customWidth / format.w]] : []),
  ];

  const save = async (download) => {
    const files = [];
    for (const [suffix, scale] of exportList) files.push({ suffix, ...(await renderPng(format, doc, assets, scale)) });
    const preview = (await renderPng(format, doc, assets, Math.min(1, 480 / format.h))).bytes;
    onSave({ variantName, doc, files, preview, scales: [...scales] }, download);
  };

  const bgClass =
    bg === 'dark'
      ? 'bg-[#111]'
      : bg === 'light'
        ? 'bg-[#f2f2f2]'
        : 'bg-[conic-gradient(#2a2a30_25%,#1d1d21_0_50%,#2a2a30_0_75%,#1d1d21_0)] bg-[length:16px_16px]';

  return (
    <div className="flex h-full min-h-0 gap-6">
      {/* anteprima */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px]">
          <span className="font-semibold">{format.label}</span>
          <span className="text-muted tabular-nums">
            {format.w} × {format.h}
          </span>
          <label className="ml-auto flex items-center gap-1.5 text-muted">
            <input type="checkbox" checked={showSafe} onChange={(e) => setShowSafe(e.target.checked)} /> Safe area
          </label>
          <div className="flex rounded-lg border border-line p-0.5">
            {BACKGROUNDS.map(([id, name]) => (
              <button key={id} onClick={() => setBg(id)} className={`rounded-md px-2 py-0.5 ${bg === id ? 'bg-raised text-text' : 'text-muted hover:text-text'}`}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <div ref={wrapRef} className="relative min-h-0 flex-1">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Anteprima del lockup ${format.label}`}
            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm shadow-[0_0_0_1px_#2a2a30] ${bgClass} ${drag.current ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ width: viewW, height: viewH }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        </div>
        <p className="mt-2 text-[11px] text-muted">Trascina gli elementi per spostarli: non escono mai dalla zona libera. Frecce per 1 px, ⇧ + frecce per 10 px.</p>
      </div>

      {/* comandi */}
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

        <Section title="Logo" on={doc.logo.show && !!assets.logo} onToggle={(v) => change('logo', { show: v })} disabled={!assets.logo}>
          <Range name="Larghezza" value={doc.logo.w} min={20} max={sb.w} onChange={(w) => change('logo', { w })} />
          <Corner value={doc.logo.corner} onChange={(c) => setCorner('logo', c)} />
        </Section>
        {!assets.logo && <p className="-mt-2 border-b border-line pb-3 text-[12px] text-caution">Il progetto non ha ancora un logo: caricalo dalla scheda del progetto.</p>}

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
            <p className="text-[12px] text-caution">Nessun bollino nell’archivio: importali da Impostazioni.</p>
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
            Rimetti tutto secondo le regole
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
          <p className={label}>Esporta PNG con trasparenza</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SCALES.map(([s, f]) => (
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
                <span className="text-muted tabular-nums">
                  {Math.round(format.w * f)}×{Math.round(format.h * f)}
                </span>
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
          <div className="mt-4 flex flex-wrap gap-2">
            <button className={primary} disabled={busy || errs.length > 0 || !exportList.length || !variantName.trim()} onClick={() => save(false)}>
              {busy ? 'Salvo…' : 'Salva nell’archivio'}
            </button>
            <button className={btn} disabled={busy || errs.length > 0 || !exportList.length || !variantName.trim()} onClick={() => save(true)}>
              Salva e scarica
            </button>
            <button className={btn} disabled={busy} onClick={onCancel}>
              Chiudi
            </button>
          </div>
          {!exportList.length && <p className="mt-2 text-[12px] text-caution">Scegli almeno una misura.</p>}
        </section>
      </aside>
    </div>
  );
}
