import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../lib/api';
import { FORMATS, formatById } from '../lib/formats';
import LockupEditor from './LockupEditor';

/**
 * Lockup: PNG trasparenti con logo, scritta e bollini, posizionati dentro le safe area
 * dei formati social. Archivio comune a tutte le app Fidati, diviso
 * Cliente › Progetto › Formato › Variante.
 */
const btn = 'rounded-lg border border-line px-3 py-1.5 text-[12px] hover:bg-raised disabled:opacity-50';
const primary = 'rounded-lg bg-safe px-4 py-2 text-[13px] font-semibold text-ink hover:brightness-110 disabled:opacity-50';
const input = 'w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] outline-none focus:border-muted';
const checker = 'bg-[conic-gradient(#2a2a30_25%,#1d1d21_0_50%,#2a2a30_0_75%,#1d1d21_0)] bg-[length:12px_12px]';

const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const mimeOf = (file = '') => MIME[file.split('.').pop().toLowerCase()] || 'image/png';
const urlOf = (bytes, type) => URL.createObjectURL(new Blob([bytes], { type }));

function loadImage(bytes, type) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Immagine non leggibile'));
    im.src = urlOf(bytes, type);
  });
}

/** logo e font del progetto, pronti per il canvas */
async function loadProjectAssets(c, project) {
  const out = { logo: null, fontFamily: null, logoUrl: null };
  if (project.logo?.file) {
    const bytes = await api.lockup.asset(c, project.id, 'logo');
    if (bytes) {
      out.logo = await loadImage(bytes, mimeOf(project.logo.file));
      out.logoUrl = out.logo.src;
    }
  }
  if (project.font?.file) {
    const bytes = await api.lockup.asset(c, project.id, 'font');
    if (bytes) {
      // famiglia con la data di aggiornamento: un font sostituito non resta in cache
      const family = `${project.font.family} ${Date.parse(project.font.updatedAt) || 0}`;
      const face = new FontFace(family, bytes);
      await face.load();
      document.fonts.add(face);
      out.fontFamily = family;
    }
  }
  return out;
}

function Notice({ kind = 'muted', children, onClose }) {
  const cls = {
    error: 'border-protected/40 bg-protected/10 text-protected',
    ok: 'border-safe/30 bg-safe/10 text-safe',
    muted: 'border-line bg-panel text-muted',
  }[kind];
  return (
    <div className={`mb-4 flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-[13px] ${cls}`}>
      <span>{children}</span>
      {onClose && (
        <button className="text-[12px] opacity-70 hover:opacity-100" onClick={onClose} aria-label="Chiudi">
          ✕
        </button>
      )}
    </div>
  );
}

/** campo + pulsante per creare un cliente o un progetto */
function AddInline({ placeholder, cta, onAdd }) {
  const [v, setV] = useState('');
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="w-full rounded-md px-2 py-1 text-left text-[12px] text-muted hover:bg-raised hover:text-text" onClick={() => setOpen(true)}>
        + {cta}
      </button>
    );
  const submit = async (e) => {
    e.preventDefault();
    if (!v.trim()) return;
    if (await onAdd(v.trim())) {
      setV('');
      setOpen(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex gap-1 px-1 py-1">
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 rounded-md border border-line bg-ink px-2 py-1 text-[12px] outline-none focus:border-muted" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      <button className="rounded-md bg-text px-2 text-[12px] font-semibold text-ink">OK</button>
    </form>
  );
}

// ── impostazioni: dove sta l'archivio, libreria bollini ──────────────────────
function Settings({ cfg, onCfg, bollini, onBollini, setError, setOk }) {
  const [kind, setKind] = useState(cfg?.kind || 'folder');
  const [url, setUrl] = useState(cfg?.supabase?.url || '');
  const [bucket, setBucket] = useState(cfg?.supabase?.bucket || 'lockup');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn, ok) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r) ok?.(r);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-8">
      <section>
        <h2 className="font-display text-xl font-semibold">Dove sta l’archivio</h2>
        <p className="mt-1 text-[13px] text-muted">Tutte le app Fidati (anche Fidati BK) leggono e scrivono nello stesso archivio. Su ogni Mac va configurato una volta.</p>
        <div className="mt-4 space-y-2">
          {[
            ['folder', 'Cartella condivisa', 'Una cartella sul Mac, oppure dentro Google Drive o Dropbox sincronizzati (meglio con un account dello studio, non personale): ogni Mac che la sincronizza vede gli stessi lockup.'],
            ['supabase', 'Supabase (gratuito)', 'Lo Storage di un progetto Supabase gratuito, creato con un account dello studio. Funziona da qualsiasi Mac con internet, senza sincronizzare cartelle.'],
          ].map(([id, title, text]) => (
            <label key={id} className={`flex gap-3 rounded-xl border p-3 ${kind === id ? 'border-safe/50 bg-safe/5' : 'border-line'}`}>
              <input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} className="mt-1 accent-[var(--color-safe)]" />
              <span>
                <span className="text-[13px] font-semibold">{title}</span>
                <span className="mt-0.5 block text-[12px] text-muted">{text}</span>
              </span>
            </label>
          ))}
        </div>

        {kind === 'folder' ? (
          <div className="mt-4 rounded-xl border border-line bg-panel p-4">
            <p className="text-[12px] text-muted">Cartella attuale</p>
            <p className="mt-0.5 break-all font-mono text-[12px]">{cfg?.kind === 'folder' ? cfg.folder : '—'}</p>
            <div className="mt-3 flex gap-2">
              <button className={btn} disabled={busy} onClick={() => run(() => api.lockup.pickFolder(), (c) => (onCfg(c), setOk('Archivio collegato.')))}>
                Scegli cartella…
              </button>
              {cfg?.kind !== 'folder' && (
                <button className={btn} disabled={busy} onClick={() => run(() => api.lockup.setConfig({ kind: 'folder' }), (c) => (onCfg(c), setOk('Archivio collegato.')))}>
                  Usa la cartella sul Mac
                </button>
              )}
            </div>
          </div>
        ) : (
          <form
            className="mt-4 space-y-3 rounded-xl border border-line bg-panel p-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api.lockup.setConfig({ kind: 'supabase', supabase: { url, bucket, key } }), (c) => (onCfg(c), setKey(''), setOk('Collegato a Supabase: lettura e scrittura funzionano.')));
            }}
          >
            <label className="block text-[12px] text-muted">
              Project URL
              <input className={`${input} mt-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcdefgh.supabase.co" />
            </label>
            <label className="block text-[12px] text-muted">
              Chiave anon / publishable
              <input className={`${input} mt-1 font-mono`} value={key} onChange={(e) => setKey(e.target.value)} placeholder={cfg?.supabase?.hasKey ? 'salvata · lascia vuoto per tenerla' : 'eyJhbGciOi… oppure sb_publishable_…'} />
            </label>
            <label className="block text-[12px] text-muted">
              Bucket
              <input className={`${input} mt-1`} value={bucket} onChange={(e) => setBucket(e.target.value)} />
            </label>
            <button className={primary} disabled={busy || !url}>
              {busy ? 'Provo il collegamento…' : 'Collega e prova'}
            </button>
            <p className="text-[11px] text-muted">Come creare il progetto e il bucket: README, sezione “Lockup”.</p>
          </form>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold">Bollini</h2>
        <p className="mt-1 text-[13px] text-muted">Libreria comune a tutti i clienti (per esempio i bollini MiC per età e contenuti). Un bollino con lo stesso nome viene sostituito.</p>
        <button className={`${btn} mt-3`} disabled={busy} onClick={() => run(() => api.lockup.importBollini(), (r) => (onBollini(), setOk(`${r.added.length} bollini importati.`)))}>
          Importa bollini…
        </button>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
          {bollini.map((b) => (
            <figure key={b.id} className="group relative rounded-xl border border-line bg-panel p-2">
              <img src={b.url} alt="" className="aspect-square w-full object-contain" />
              <figcaption className="mt-1 truncate text-center text-[11px] text-muted" title={b.name}>
                {b.name}
              </figcaption>
              <button
                className="absolute right-1 top-1 hidden rounded-md bg-ink/80 px-1.5 text-[11px] text-protected group-hover:block"
                aria-label={`Elimina ${b.name}`}
                onClick={() => confirm(`Eliminare il bollino “${b.name}” dall’archivio comune?`) && run(() => api.lockup.removeBollino(b.id), () => onBollini())}
              >
                ✕
              </button>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}

// ── scheda di un progetto: logo, font, testo predefinito, lockup salvati ─────
function LockupCard({ c, p, item, onEdit, onDownload, onDelete }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    let alive = true;
    api.lockup.preview(c, p, item.format, item.variant).then((b) => {
      if (b && alive) setSrc((url = urlOf(b, 'image/png')));
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [c, p, item.format, item.variant, item.updatedAt]);
  const f = formatById(item.format);
  return (
    <div className="w-44 flex-none overflow-hidden rounded-xl border border-line bg-panel">
      <button className={`grid h-52 w-full place-content-center ${checker}`} onClick={onEdit} aria-label={`Modifica ${item.name}`}>
        {src ? <img src={src} alt="" className="max-h-52 max-w-full object-contain" /> : <span className="text-[11px] text-muted">…</span>}
      </button>
      <div className="p-2.5">
        <p className="truncate text-[13px] font-semibold" title={item.name}>
          {item.name}
        </p>
        <p className="truncate text-[11px] text-muted">{item.exports.map((e) => e.label.slice(1)).join(' · ')}</p>
        <p className="truncate text-[11px] text-muted" title={item.updatedAt}>
          {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString('it-IT') : ''} {item.by ? `· ${item.by}` : ''}
        </p>
        <div className="mt-2 flex gap-1">
          <button className="flex-1 rounded-md border border-line py-1 text-[11px] hover:bg-raised" onClick={onDownload}>
            Scarica
          </button>
          <button className="rounded-md border border-line px-2 py-1 text-[11px] hover:bg-raised" onClick={onEdit}>
            Modifica
          </button>
          <button className="rounded-md border border-line px-2 py-1 text-[11px] text-protected hover:bg-raised" aria-label={`Elimina ${item.name} (${f?.label || item.format})`} onClick={onDelete}>
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LockupView() {
  const [cfg, setCfg] = useState(null);
  const [clients, setClients] = useState([]);
  const [open, setOpen] = useState(() => new Set()); // clienti espansi
  const [sel, setSel] = useState(null); // { c, p }
  const [data, setData] = useState(null); // { project, lockups }
  const [assets, setAssets] = useState(null);
  const [bolliniRaw, setBolliniRaw] = useState([]);
  const [view, setView] = useState('project'); // project | editor | settings
  const [editing, setEditing] = useState(null); // { format, initial }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);
  const [loading, setLoading] = useState(true);
  const [textDraft, setTextDraft] = useState('');

  const guard = useCallback(async (fn) => {
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  }, []);

  const refreshClients = useCallback(() => guard(async () => setClients(await api.lockup.clients())), [guard]);
  const refreshBollini = useCallback(
    () =>
      guard(async () => {
        const list = await api.lockup.bollini();
        const withImg = await Promise.all(
          list.filter((b) => b.bytes).map(async (b) => {
            const img = await loadImage(b.bytes, mimeOf(b.file)).catch(() => null);
            return img && { id: b.id, name: b.name, img, url: img.src };
          })
        );
        setBolliniRaw(withImg.filter(Boolean));
      }),
    [guard]
  );

  useEffect(() => {
    (async () => {
      await guard(async () => setCfg(await api.lockup.config()));
      await Promise.all([refreshClients(), refreshBollini()]);
      setLoading(false);
    })();
  }, [guard, refreshClients, refreshBollini]);

  const bolliniMap = useMemo(() => new Map(bolliniRaw.map((b) => [b.id, b.img])), [bolliniRaw]);
  const fullAssets = useMemo(() => assets && { ...assets, bollini: bolliniMap }, [assets, bolliniMap]);

  const loadProject = useCallback(
    async (c, p) => {
      setSel({ c, p });
      setView('project');
      setEditing(null);
      setData(null);
      setAssets(null);
      await guard(async () => {
        const d = await api.lockup.project(c, p);
        setData(d);
        setTextDraft(d.project.text || '');
        setAssets(await loadProjectAssets(c, d.project));
      });
    },
    [guard]
  );

  const reloadProject = async () => {
    if (!sel) return;
    const d = await api.lockup.project(sel.c, sel.p);
    setData(d);
    return d;
  };

  const onCfg = async (c) => {
    setCfg(c);
    setSel(null);
    setData(null);
    await Promise.all([refreshClients(), refreshBollini()]);
  };

  const addClient = (name) =>
    guard(async () => {
      const c = await api.lockup.createClient(name);
      await refreshClients();
      setOpen((s) => new Set(s).add(c.id));
      return true;
    });
  const addProject = (c, name) =>
    guard(async () => {
      const p = await api.lockup.createProject(c, name);
      await refreshClients();
      await loadProject(c, p.id);
      return true;
    });

  const pickAsset = (kind) =>
    guard(async () => {
      const project = await api.lockup.pickAsset(sel.c, sel.p, kind);
      if (!project) return;
      setData((d) => ({ ...d, project }));
      setAssets(await loadProjectAssets(sel.c, project));
      refreshClients();
      setOk(kind === 'font' ? `Font “${project.font.original}” caricato.` : 'Logo caricato.');
    });

  const saveText = (patch) =>
    guard(async () => {
      const project = await api.lockup.updateProject(sel.c, sel.p, patch);
      setData((d) => ({ ...d, project }));
    });

  const openEditor = async (format, item) => {
    setOk(null);
    if (!item) return setEditing({ format, initial: null }), setView('editor');
    await guard(async () => {
      const doc = await api.lockup.load(sel.c, sel.p, format.id, item.variant);
      const { logo, text, bollini } = doc;
      setEditing({ format, initial: { doc: { logo, text, bollini }, name: doc.variantName, scales: (doc.exports || []).map((e) => e.label).filter((l) => /x$/.test(l)) } });
      setView('editor');
    });
  };

  const download = (items) =>
    guard(async () => {
      const r = await api.lockup.download(
        sel.c,
        sel.p,
        items.map((i) => ({ format: i.format, variant: i.variant, formatLabel: formatById(i.format)?.label.replace(/[:·]/g, ' ').replace(/\s+/g, ' ') }))
      );
      if (r) setOk(`${r.count} file salvati in ${r.folder}.`);
    });

  const onSave = async ({ variantName, doc, files, preview, scales }, alsoDownload) => {
    const format = editing.format;
    const clash = data.lockups.find((l) => l.format === format.id && l.name.toLowerCase() !== editing.initial?.name?.toLowerCase() && l.name.toLowerCase() === variantName.trim().toLowerCase());
    if (clash && !confirm(`Esiste già la variante “${clash.name}” per ${format.label}. Sostituirla?`)) return;
    setBusy(true);
    const saved = await guard(() => api.lockup.save(sel.c, sel.p, format.id, { variantName, doc, files, preview }));
    setBusy(false);
    if (!saved) return;
    await reloadProject();
    setEditing((e) => ({ ...e, initial: { doc, name: saved.name, scales } }));
    setOk(`“${saved.name}” salvato nell’archivio (${saved.exports.length} PNG).`);
    if (alsoDownload) await download([saved]);
  };

  const removeLockup = (item) =>
    confirm(`Eliminare “${item.name}” (${formatById(item.format)?.label || item.format}) dall’archivio comune? Sparisce per tutte le app Fidati.`) &&
    guard(async () => {
      await api.lockup.remove(sel.c, sel.p, item.format, item.variant);
      await reloadProject();
    });

  const client = clients.find((c) => c.id === sel?.c);
  const project = data?.project;
  const byFormat = useMemo(() => {
    const m = new Map();
    for (const l of data?.lockups || []) m.set(l.format, [...(m.get(l.format) || []), l]);
    return m;
  }, [data]);

  return (
    <div className="flex min-h-0 flex-1">
      {/* ── colonna: clienti e progetti ── */}
      <aside className="flex w-60 flex-none flex-col border-r border-line bg-panel/40">
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Clienti</p>
          {loading && <p className="px-2 text-[12px] text-muted">Carico l’archivio…</p>}
          {clients.map((c) => (
            <div key={c.id} className="mb-0.5">
              <button
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[13px] hover:bg-raised"
                aria-expanded={open.has(c.id)}
                onClick={() =>
                  setOpen((s) => {
                    const n = new Set(s);
                    n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                    return n;
                  })
                }
              >
                <span className={`w-3 text-[13px] leading-none text-muted transition-transform ${open.has(c.id) ? 'rotate-90' : ''}`}>›</span>
                <span className="truncate font-medium">{c.name}</span>
                <span className="ml-auto text-[11px] text-muted">{c.projects.length}</span>
              </button>
              {open.has(c.id) && (
                <div className="ml-4 border-l border-line pl-1.5">
                  {c.projects.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => loadProject(c.id, p.id)}
                      className={`block w-full truncate rounded-md px-2 py-1 text-left text-[12px] ${sel?.c === c.id && sel?.p === p.id ? 'bg-raised text-text' : 'text-muted hover:bg-raised hover:text-text'}`}
                    >
                      {p.name}
                    </button>
                  ))}
                  <AddInline placeholder="Nome progetto" cta="Progetto" onAdd={(n) => addProject(c.id, n)} />
                </div>
              )}
            </div>
          ))}
          <div className="mt-2">
            <AddInline placeholder="Nome cliente" cta="Nuovo cliente" onAdd={addClient} />
          </div>
        </div>
        <button
          onClick={() => setView('settings')}
          className={`border-t border-line px-5 py-3 text-left text-[12px] hover:bg-raised ${view === 'settings' ? 'text-text' : 'text-muted'}`}
        >
          <span className="block font-semibold">Archivio e bollini</span>
          <span className="block truncate">{cfg ? (cfg.kind === 'supabase' ? `Supabase · ${cfg.supabase?.url?.replace(/^https:\/\//, '')}` : `Cartella · ${cfg.folder?.split('/').slice(-2).join('/')}`) : '—'}</span>
        </button>
      </aside>

      {/* ── contenuto ── */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden px-8 py-6">
        {api.isMock && <Notice kind="muted">Anteprima nel browser: l’archivio è finto e si azzera ricaricando la pagina.</Notice>}
        {error && (
          <Notice kind="error" onClose={() => setError(null)}>
            {error}
          </Notice>
        )}
        {ok && (
          <Notice kind="ok" onClose={() => setOk(null)}>
            {ok}
          </Notice>
        )}

        {view === 'settings' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <button className="mb-4 text-[12px] text-muted hover:text-text" onClick={() => setView('project')}>
              ← Indietro
            </button>
            <Settings cfg={cfg} onCfg={onCfg} bollini={bolliniRaw} onBollini={refreshBollini} setError={setError} setOk={setOk} />
          </div>
        )}

        {view === 'editor' && editing && fullAssets && project && (
          <div className="flex min-h-0 flex-1 flex-col">
            <p className="mb-3 text-[12px] text-muted">
              <button className="hover:text-text" onClick={() => setView('project')}>
                {client?.name} › {project.name}
              </button>{' '}
              › <span className="text-text">{editing.format.label}</span>
            </p>
            <div className="min-h-0 flex-1">
              <LockupEditor
                key={`${editing.format.id}:${editing.initial?.name || 'nuovo'}`}
                format={editing.format}
                project={project}
                assets={fullAssets}
                bollini={bolliniRaw}
                initial={editing.initial}
                busy={busy}
                onSave={onSave}
                onCancel={() => setView('project')}
              />
            </div>
          </div>
        )}

        {view === 'project' && !sel && !loading && (
          <div className="mx-auto mt-14 max-w-lg text-center">
            <p className="font-display text-2xl font-semibold">Lockup</p>
            <p className="mt-3 text-[14px] leading-relaxed text-muted">
              Crea PNG trasparenti con <strong className="text-text">logo</strong>, <strong className="text-text">scritta</strong> nel font del progetto e{' '}
              <strong className="text-text">bollini</strong>, posizionati dentro le safe area di ogni formato social. Li ritrovi in tutte le app Fidati, divisi per cliente, progetto, formato e variante.
            </p>
            <p className="mt-3 text-[13px] text-muted">Inizia scegliendo un progetto a sinistra, oppure crea un nuovo cliente.</p>
          </div>
        )}

        {view === 'project' && sel && !project && !error && <p className="text-[13px] text-muted">Carico il progetto…</p>}

        {view === 'project' && project && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <p className="text-[12px] text-muted">{client?.name}</p>
            <h2 className="font-display text-2xl font-semibold">{project.name}</h2>

            {/* materiali del progetto */}
            <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              <div className="rounded-xl border border-line bg-panel p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Logo</p>
                <div className={`mt-2 grid h-24 place-content-center rounded-lg ${checker}`}>
                  {assets?.logoUrl ? <img src={assets.logoUrl} alt="Logo del progetto" className="max-h-20 max-w-[180px] object-contain" /> : <span className="text-[12px] text-muted">Nessun logo</span>}
                </div>
                <button className={`${btn} mt-3`} onClick={() => pickAsset('logo')}>
                  {project.logo ? 'Sostituisci…' : 'Carica logo…'}
                </button>
                <p className="mt-1 text-[11px] text-muted">PNG con trasparenza o SVG.</p>
              </div>
              <div className="rounded-xl border border-line bg-panel p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Font</p>
                <p className="mt-2 flex h-24 items-center overflow-hidden rounded-lg bg-ink px-3 text-[26px] leading-tight" style={{ fontFamily: assets?.fontFamily ? `"${assets.fontFamily}"` : undefined }}>
                  {assets?.fontFamily ? textDraft || project.name : <span className="text-[12px] text-muted">Font di sistema</span>}
                </p>
                <button className={`${btn} mt-3`} onClick={() => pickAsset('font')}>
                  {project.font ? 'Sostituisci…' : 'Carica font…'}
                </button>
                <p className="mt-1 truncate text-[11px] text-muted">{project.font?.original || 'OTF, TTF, WOFF o WOFF2.'}</p>
              </div>
              <div className="rounded-xl border border-line bg-panel p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Scritta predefinita</p>
                <textarea
                  rows={3}
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  onBlur={() => textDraft !== (project.text || '') && saveText({ text: textDraft })}
                  placeholder="Es. DAL 12 MARZO AL CINEMA"
                  className={`${input} mt-2 resize-none`}
                />
                <label className="mt-2 flex items-center gap-2 text-[12px] text-muted">
                  Colore
                  <input type="color" value={project.color || '#ffffff'} onChange={(e) => saveText({ color: e.target.value })} className="h-6 w-10 cursor-pointer rounded border border-line bg-transparent" />
                </label>
              </div>
            </div>

            {/* nuovo lockup */}
            <h3 className="mt-8 text-[13px] font-semibold uppercase tracking-wider">Nuovo lockup</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {FORMATS.map((f) => (
                <button key={f.id} onClick={() => openEditor(f)} disabled={!assets} className="flex items-center gap-2.5 rounded-xl border border-line bg-panel px-3 py-2 text-left hover:border-muted disabled:opacity-50">
                  <span className="block flex-none rounded-[3px] border border-muted" style={{ width: (f.w / Math.max(f.w, f.h)) * 26, height: (f.h / Math.max(f.w, f.h)) * 26 }} />
                  <span>
                    <span className="block text-[12px] font-medium">{f.label}</span>
                    <span className="block text-[11px] text-muted tabular-nums">
                      {f.w}×{f.h}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            {/* lockup salvati */}
            <div className="mt-8 flex items-baseline justify-between">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider">Nell’archivio</h3>
              {data.lockups.length > 0 && (
                <button className={btn} onClick={() => download(data.lockups)}>
                  Scarica tutto il progetto
                </button>
              )}
            </div>
            {data.lockups.length === 0 && <p className="mt-3 text-[13px] text-muted">Ancora nessun lockup per questo progetto.</p>}
            {FORMATS.filter((f) => byFormat.has(f.id)).map((f) => (
              <section key={f.id} className="mt-5">
                <p className="mb-2 text-[12px] text-muted">
                  <span className="font-semibold text-text">{f.label}</span> · {byFormat.get(f.id).length} variant{byFormat.get(f.id).length === 1 ? 'e' : 'i'}
                </p>
                <div className="flex flex-wrap gap-3">
                  {byFormat.get(f.id).map((item) => (
                    <LockupCard key={item.variant} c={sel.c} p={sel.p} item={item} onEdit={() => openEditor(f, item)} onDownload={() => download([item])} onDelete={() => removeLockup(item)} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
