import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from './lib/api';
import { formatBytes } from './lib/format';
import UpdateBanner from './components/UpdateBanner';
import Sidebar from './components/Sidebar';
import { PANELS } from './panels';

/**
 * Guscio dell'app: intestazione con le schede, colonna dei dischi, avvisi comuni.
 * Le schede sono i pannelli accesi in features.json (registro in src/panels/index.js).
 *
 * Ogni pannello riceve:
 *   active, disks, disk, excludedKey, refreshDisks, onCapacity,
 *   setBusy(bool)  → mentre è occupato le altre schede e il cambio di disco sono bloccati
 *   go(id)         → apre un'altra scheda (se è accesa)
 *   headerSlot, footerSlot → punti dell'intestazione e del fondo in cui può mostrare pulsanti
 */
export default function App() {
  const [view, setView] = useState(PANELS[0]?.id ?? null);
  const [seen, setSeen] = useState(() => new Set(PANELS[0] ? [PANELS[0].id] : []));
  const [busy, setBusyMap] = useState({}); // id pannello → occupato
  const [disks, setDisks] = useState([]);
  const [diskId, setDiskId] = useState(null);
  const [folders, setFolders] = useState([]);
  const [error, setError] = useState(null);
  const [headerSlot, setHeaderSlot] = useState(null);
  const [footerSlot, setFooterSlot] = useState(null);

  const panel = PANELS.find((p) => p.id === view) || null;
  const needsDisks = PANELS.some((p) => p.usesDisk || p.id === 'trasferimento');
  const disk = disks.find((d) => d.id === diskId) || null;
  const locked = Object.values(busy).some(Boolean);
  const excludedKey = folders.filter((f) => f.excluded).map((f) => f.path).join('|');

  const go = useCallback((id) => {
    if (!PANELS.some((p) => p.id === id)) return;
    setView(id);
    setSeen((s) => (s.has(id) ? s : new Set(s).add(id)));
  }, []);

  // un setBusy stabile per ogni pannello
  const busySetters = useMemo(
    () => Object.fromEntries(PANELS.map((p) => [p.id, (on) => setBusyMap((b) => (!!b[p.id] === !!on ? b : { ...b, [p.id]: !!on }))])),
    []
  );

  /** elenco dischi: all'avvio e ogni volta che la finestra torna in primo piano (dischi collegati o espulsi) */
  const refreshDisks = useCallback(async () => {
    try {
      const list = await api.listDisks();
      setDisks(list);
      setDiskId((id) => (list.some((d) => d.id === id && !d.disabled) ? id : (list.find((d) => !d.disabled)?.id ?? null)));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    if (!needsDisks) return;
    refreshDisks();
    window.addEventListener('focus', refreshDisks);
    return () => window.removeEventListener('focus', refreshDisks);
  }, [refreshDisks, needsDisks]);

  // cartelle proposte per il disco scelto
  useEffect(() => {
    if (!diskId) return setFolders([]);
    let alive = true;
    api
      .listFolders(diskId)
      .then((f) => alive && setFolders(f))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [diskId]);

  const onCapacity = useCallback((id, cap) => cap && setDisks((ds) => ds.map((d) => (d.id === id ? { ...d, ...cap } : d))), []);

  const selectDisk = (id) => {
    if (id === diskId || locked) return;
    setDiskId(id);
    setError(null);
  };
  const changeFolders = async (action) => {
    try {
      setFolders(await action());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const toggleFolder = (folder, excluded) => changeFolders(() => api.setExcluded(diskId, folder, excluded));
  const pickFolder = () => changeFolders(() => api.pickExcluded(diskId));

  const used = disk ? disk.total - disk.free : 0;

  if (!PANELS.length)
    return (
      <div className="grid h-full place-content-center p-10 text-center">
        <p className="font-display text-2xl font-semibold">Fidati</p>
        <p className="mt-2 text-[13px] text-muted">Nessun pannello acceso: attivane almeno uno in features.json.</p>
      </div>
    );

  return (
    <div className="flex h-full flex-col">
      {/* ── intestazione ─────────────────────────────────────────────── */}
      <header className="drag flex items-end justify-between gap-6 border-b border-line px-8 pb-5 pt-10">
        <div className="min-w-0">
          <div className="flex items-center gap-5">
            <h1 className="font-display text-3xl font-bold tracking-tight">Fidati</h1>
            {PANELS.length > 1 && (
              <nav role="tablist" aria-label="Sezioni" className="no-drag flex gap-1 rounded-lg border border-line p-1">
                {PANELS.map((p) => (
                  <button
                    key={p.id}
                    role="tab"
                    aria-selected={view === p.id}
                    disabled={locked && view !== p.id}
                    onClick={() => go(p.id)}
                    className={`rounded-md px-3 py-1 text-[13px] disabled:opacity-40 ${view === p.id ? 'bg-raised font-medium' : 'text-muted hover:text-text'}`}
                  >
                    {p.title}
                  </button>
                ))}
              </nav>
            )}
          </div>
          {panel?.subtitle ? (
            <p className="mt-1 text-[13px] text-muted">{panel.subtitle}</p>
          ) : disk?.total ? (
            <div className="mt-2 w-72">
              <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                <div className="h-full rounded-full bg-text" style={{ width: `${Math.min(100, (used / disk.total) * 100)}%` }} />
              </div>
              <p className="mt-1.5 truncate text-[12px] text-muted">
                <span className="text-text">{disk.name}</span> · {formatBytes(disk.free)} liberi su {formatBytes(disk.total)}
              </p>
            </div>
          ) : (
            <p className="mt-1 text-[13px] text-muted">Analizza il Mac e libera spazio senza rompere niente.</p>
          )}
        </div>
        {/* qui il pannello attivo può mettere i suoi pulsanti (es. Analizza, Fidati di me) */}
        <div ref={setHeaderSlot} className="no-drag flex flex-none items-center gap-2" />
      </header>

      <div className="px-8 empty:hidden [&>*]:mt-4 [&>*]:mb-0">
        <UpdateBanner />
        {api.isMock && (
          <p className="rounded-lg border border-caution/40 bg-caution/10 px-3 py-2 text-[12px] text-caution">
            Anteprima nel browser con dati di esempio: qui non viene analizzato, spostato né eliminato nulla.
          </p>
        )}
        {error && <p className="rounded-lg border border-protected/40 bg-protected/10 px-3 py-2 text-[13px] text-protected">{error}</p>}
      </div>

      <div className="flex min-h-0 flex-1">
        {panel?.usesDisk && (
          <Sidebar disks={disks} diskId={diskId} folders={folders} locked={locked} onSelectDisk={selectDisk} onToggleFolder={toggleFolder} onPickFolder={pickFolder} />
        )}

        <Suspense fallback={<p className="px-8 py-6 text-[13px] text-muted">Carico…</p>}>
          {PANELS.map((p) => {
            const isActive = p.id === view;
            // i pannelli "keepAlive" restano montati (nascosti) dopo la prima apertura
            if (!isActive && !(p.keepAlive && seen.has(p.id))) return null;
            const Panel = p.load;
            return (
              <div key={p.id} className={`min-h-0 min-w-0 flex-1 ${isActive ? 'flex' : 'hidden'}`}>
                <Panel
                  active={isActive}
                  disks={disks}
                  disk={disk}
                  excludedKey={excludedKey}
                  refreshDisks={refreshDisks}
                  onCapacity={onCapacity}
                  setBusy={busySetters[p.id]}
                  go={go}
                  headerSlot={headerSlot}
                  footerSlot={footerSlot}
                />
              </div>
            );
          })}
        </Suspense>
      </div>

      {/* qui il pannello attivo può mettere una barra in fondo (es. la selezione della Pulizia) */}
      <div ref={setFooterSlot} className="empty:hidden" />
    </div>
  );
}
