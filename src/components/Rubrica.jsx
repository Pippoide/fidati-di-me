import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../lib/api';

const EMPTY = { id: null, cliente: '', codice: '', serie: '', parole: '' };
const ORIGIN = { legenda: 'legenda', imparato: 'imparato', tu: '' };

/**
 * Rubrica di "Riorganizza": clienti con la loro sigla (dalla legenda della nomenclatura)
 * e film/serie con i modi in cui compaiono nei nomi dei file (es. OMITB).
 * Si arricchisce da sola a ogni riorganizzazione confermata.
 */
export default function Rubrica({ disabled }) {
  const [voci, setVoci] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .rubList()
      .then(setVoci)
      .catch((e) => setError(errorText(e)));
  }, []);

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const m = new Map();
    for (const v of voci) {
      const hay = [v.cliente, v.codice, v.serie, ...(v.parole || [])].join(' ').toLowerCase();
      if (f && !hay.includes(f)) continue;
      if (!m.has(v.cliente)) m.set(v.cliente, { client: null, series: [] });
      const g = m.get(v.cliente);
      if (v.serie) g.series.push(v);
      else g.client = g.client || v;
    }
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'it'));
  }, [voci, filter]);

  const save = async () => {
    setError(null);
    try {
      setVoci(await api.rubPut({ ...form, id: form.id || undefined, parole: form.parole }));
      setForm(EMPTY);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const remove = async (id) => {
    try {
      setVoci(await api.rubRemove(id));
      if (form.id === id) setForm(EMPTY);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const edit = (v) => setForm({ ...v, parole: (v.parole || []).join(', ') });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const input = 'rounded-md border border-line bg-raised px-2 py-1 text-[12px] placeholder:text-muted/70 focus:border-text/60 focus:outline-none';

  return (
    <details className="rounded-xl border border-line">
      <summary className="cursor-default px-4 py-3 text-[13px]">
        <span className="font-semibold">Rubrica · {voci.length}</span>
        <span className="text-muted"> — clienti, sigle e film/serie che riconosco nei nomi dei file</span>
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-[12px] text-muted">
          Ci sono già le sigle della legenda (Dplus → Disney+, DisneyIT → Disney…). Aggiungi un film o una serie con i modi in cui lo
          scrivete (es. “OMITB”): da lì in poi lo riconosco. Quando confermi una riorganizzazione, imparo da solo clienti e serie nuovi.
        </p>
        {error && <p className="text-[12px] text-protected">{error}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <input className={`${input} w-32`} placeholder="Cliente" value={form.cliente} onChange={set('cliente')} disabled={disabled} aria-label="Cliente" />
          <input className={`${input} w-24`} placeholder="Sigla" value={form.codice} onChange={set('codice')} disabled={disabled} aria-label="Sigla del cliente" />
          <span className="text-muted">›</span>
          <input className={`${input} w-40`} placeholder="Film/serie (facoltativo)" value={form.serie} onChange={set('serie')} disabled={disabled} aria-label="Film o serie" />
          <input
            className={`${input} min-w-40 flex-1`}
            placeholder="Altri modi di scriverlo, separati da virgole"
            value={form.parole}
            onChange={set('parole')}
            disabled={disabled}
            aria-label="Altri modi di scriverlo"
          />
          <button
            className="rounded-md bg-text px-3 py-1 text-[12px] font-semibold text-ink hover:brightness-90 disabled:opacity-40"
            onClick={save}
            disabled={disabled || !form.cliente.trim()}
          >
            {form.id ? 'Salva' : 'Aggiungi'}
          </button>
          {form.id && (
            <button className="text-[12px] text-muted hover:text-text" onClick={() => setForm(EMPTY)}>
              Annulla
            </button>
          )}
        </div>

        <input className={`${input} w-56`} placeholder="Cerca nella rubrica" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Cerca" />

        <ul className="max-h-72 space-y-2 overflow-y-auto text-[12px]">
          {groups.map(([cliente, g]) => (
            <li key={cliente}>
              <div className="flex items-center gap-2">
                <span className="font-medium">{cliente}</span>
                {g.client?.codice && <span className="rounded bg-raised px-1.5 font-mono text-[11px] text-muted">{g.client.codice}</span>}
                {g.client && <Actions v={g.client} onEdit={edit} onRemove={remove} disabled={disabled} />}
              </div>
              {g.series.length > 0 && (
                <ul className="ml-3 mt-1 space-y-0.5 border-l border-line pl-3">
                  {g.series.map((v) => (
                    <li key={v.id} className="flex items-center gap-2">
                      <span>{v.serie}</span>
                      <span className="truncate text-muted">
                        {(v.parole || []).filter((p) => p.toLowerCase() !== v.serie.toLowerCase()).join(' · ')}
                      </span>
                      <Actions v={v} onEdit={edit} onRemove={remove} disabled={disabled} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {!groups.length && <li className="text-muted">Nessuna voce.</li>}
        </ul>
      </div>
    </details>
  );
}

function Actions({ v, onEdit, onRemove, disabled }) {
  return (
    <span className="ml-auto flex flex-none items-center gap-2">
      {ORIGIN[v.origine] && <span className="text-[10px] uppercase tracking-wider text-muted">{ORIGIN[v.origine]}</span>}
      <button className="text-muted hover:text-text disabled:opacity-40" onClick={() => onEdit(v)} disabled={disabled}>
        Modifica
      </button>
      <button className="text-muted hover:text-protected disabled:opacity-40" onClick={() => onRemove(v.id)} disabled={disabled}>
        Togli
      </button>
    </span>
  );
}
