/**
 * Ponte verso il sistema. Dentro l'app usa window.fidati (electron/preload.cjs).
 * Aperta in un browser con `npm run dev` usa dati finti, così puoi lavorare
 * sull'interfaccia senza analizzare né cancellare niente.
 */
const GB = 1e9;
const MB = 1e6;
let n = 0;
const item = (name, path, size, extra = {}) => ({ id: `m${++n}`, name, path, size, ...extra });
const group = (id, level, title, description, items) => ({
  id,
  level,
  title,
  description,
  items,
  totalCount: items.length,
  size: items.reduce((s, i) => s + i.size, 0),
});

const mockSystem = () => [
  group('adobe', 'safe', 'Cache Adobe', 'Media Cache, Peak Files, cache di Photoshop, Premiere, After Effects, Lightroom.', [
    item('Adobe Media Cache Files', '/Users/tu/Library/Application Support/Adobe/Common/Media Cache Files', 18.4 * GB),
    item('Adobe', '/Users/tu/Library/Caches/Adobe', 6.2 * GB),
    item('Adobe Camera Raw 2', '/Users/tu/Library/Caches/Adobe Camera Raw 2', 1.1 * GB),
  ]),
  group('app-cache', 'safe', 'Cache delle applicazioni', 'File temporanei in ~/Library/Caches.', [
    item('com.spotify.client', '/Users/tu/Library/Caches/com.spotify.client', 3.3 * GB),
    item('com.figma.Desktop', '/Users/tu/Library/Caches/com.figma.Desktop', 820 * MB),
  ]),
  group('browser-cache', 'safe', 'Cache dei browser', 'Solo la cache: cronologia e password restano.', [
    item('Google', '/Users/tu/Library/Caches/Google', 2.4 * GB),
  ]),
  group('node-modules', 'caution', 'Cartelle node_modules', 'Si rigenerano con npm install.', [
    item('Sites/portfolio', '/Users/tu/Sites/portfolio/node_modules', 640 * MB),
    item('Sites/evolution', '/Users/tu/Sites/evolution/node_modules', 410 * MB),
  ]),
  group('video', 'caution', 'Video', 'I tuoi file video. Finiscono nel Cestino.', [
    item('reel-2026.mov', '/Users/tu/Movies/reel-2026.mov', 4.8 * GB),
    item('presentazione.mp4', '/Users/tu/Library/CloudStorage/Dropbox-Azienda/presentazione.mp4', 1.2 * GB, { cloud: true }),
  ]),
  group('app-data', 'protected', 'Dati e impostazioni delle app', 'Eliminarli rompe le app o fa perdere dati.', [
    item('Library/Application Support', '/Users/tu/Library/Application Support', 22 * GB),
  ]),
  group('system', 'protected', 'Sistema macOS', 'File del sistema operativo.', [
    item('System', '/System', 0, { note: 'Protetto da macOS, non analizzato' }),
  ]),
];

const mockExternal = () => [
  group('adobe', 'safe', 'Cache Adobe', 'Media Cache e Peak Files trovati su questo disco.', [
    item('Adobe Media Cache Files · Premiere', '/Volumes/Lavori/Premiere/Media Cache Files', 42 * GB),
  ]),
  group('trash', 'caution', 'Cestino', 'Solo il Cestino di questo disco. Svuotarlo è definitivo.', [
    item('Cestino di questo disco', '/Volumes/Lavori/.Trashes/501', 7.5 * GB),
  ]),
  group('video', 'caution', 'Video', 'I tuoi file video. Finiscono nel Cestino.', [
    item('girato-A001.mov', '/Volumes/Lavori/Progetti/spot/girato-A001.mov', 31 * GB),
  ]),
];

const mockDisks = [
  { id: 'system', name: 'Macintosh HD', kind: 'system', root: '/Users/tu', total: 494 * GB, free: 41 * GB },
  { id: '/Volumes/Lavori', name: 'Lavori', kind: 'external', root: '/Volumes/Lavori', total: 2000 * GB, free: 312 * GB },
  { id: '/Volumes/Backup', name: 'Backup', kind: 'external', root: '/Volumes/Backup', total: 4000 * GB, free: 900 * GB, disabled: 'Disco di backup Time Machine' },
  { id: '/Volumes/Recoverable', name: 'Recoverable', kind: 'external', root: '/Volumes/Recoverable', total: 0, free: 0, readOnly: true, note: 'Disk Drill', disabled: 'Disco di sola lettura' },
];

const mockUnmounted = [
  { id: 'disk4s2', disk: 'disk4', name: 'ARCHIVIO', size: 2000 * GB, format: 'Linux (ext4 o simili)', supported: false },
];

const mockFolders = {
  system: [
    ['Documenti', '/Users/tu/Documents'],
    ['Download', '/Users/tu/Downloads'],
    ['Filmati', '/Users/tu/Movies'],
    ['Immagini', '/Users/tu/Pictures'],
    ['Scrivania', '/Users/tu/Desktop'],
    ['Sites', '/Users/tu/Sites'],
    ['Dropbox · Azienda', '/Users/tu/Library/CloudStorage/Dropbox-Azienda', true],
    ['iCloud Drive', '/Users/tu/Library/Mobile Documents/com~apple~CloudDocs', true],
  ],
  '/Volumes/Lavori': [
    ['Archivio', '/Volumes/Lavori/Archivio'],
    ['Premiere', '/Volumes/Lavori/Premiere'],
    ['Progetti', '/Volumes/Lavori/Progetti'],
  ],
};
const mockExcluded = new Set(['/Users/tu/Library/CloudStorage/Dropbox-Azienda', '/Users/tu/Library/Mobile Documents/com~apple~CloudDocs']);
const foldersOf = (diskId) =>
  (mockFolders[diskId] || []).map(([name, path, cloud]) => ({ name, path, cloud: !!cloud, custom: false, excluded: mockExcluded.has(path) }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let progressCb = () => {};
let orgProgressCb = () => {};

// ── Riorganizza e Cronologia: dati di esempio ──
const SUB = { work: '02_Lavorazione', images: '01_Asset/Immagini', logos: '01_Asset/Loghi', digital: '03_Export/Digitale', print: '03_Export/Stampa', brief: '00_Brief', archive: '99_Archivio', other: '01_Asset/Altro' };
const mockClusterData = [
  { id: 'c1', client: 'Disney+', series: 'Loki', project: 'Promonuovastagione', code: 'Dplus', confidence: 100, reasons: ['Nome secondo la nomenclatura (Dplus → Disney+)', 'Film/serie “Loki”'],
    files: [['Dplus_Loki_Promonuovastagione_Pt1_V1.png', 'digital'], ['Dplus_Loki_Promonuovastagione_Pt2_V1.png', 'digital'], ['Dplus_Loki_Promonuovastagione_V2.psd', 'work'], ['Dplus_Loki_Promonuovastagione_V1.psd', 'archive']] },
  { id: 'c2', client: 'Disney', series: 'Oceania2', project: 'Thumb', code: 'DisneyIT', confidence: 90, reasons: ['Nome secondo la nomenclatura (DisneyIT → Disney)', 'Film/serie “Oceania2”'],
    files: [['DisneyIT_Oceania2_Thumb_9x16_V1.jpg', 'digital'], ['DisneyIT_Oceania2_Thumb_1x1_V1.jpg', 'digital'], ['DisneyIT_Oceania2_Thumb_16x9_V1.jpg', 'digital']] },
  { id: 'c3', client: 'Disney', series: 'Marvel', project: 'Vision Quest ep03', code: 'DisneyIT', confidence: 80, reasons: ['Rubrica: Marvel → Disney', 'Cartella di progetto “Vision Quest ep03”'],
    files: [['poster.psd', 'work'], ['sfondo.jpg', 'images']] },
  { id: 'c4', client: 'Il Bivio', series: '', project: 'Totebag', code: 'IlBivio', confidence: 100, reasons: ['File collegati fra loro (InDesign, Illustrator, After Effects, Premiere)', 'Cartella di progetto “Totebag”'],
    files: [['totebag_v2.indd', 'work', true], ['foto_piccione.jpg', 'work', true], ['brief cliente.docx', 'brief']] },
  { id: 'c5', client: '', series: '', project: '', confidence: 0, reasons: ['Cliente non riconosciuto', 'Progetto non riconosciuto'], files: [['IMG_1234.jpg', 'images']] },
];
const sq = (t) => (t || '').replace(/[^\p{L}\p{N}]+/gu, '').replace(/^./, (x) => x.toUpperCase());
const mockPreview = (c, client = c.client, series = c.series, project = c.project) => ({
  id: c.id, client, series, project, confidence: c.confidence, reasons: c.reasons,
  size: c.files.length * 4.2 * MB, count: c.files.length, hasLinks: c.files.some((f) => f[2]), hasPackage: !!c.dir, error: null,
  items: c.files.map(([rel, sub, linked]) => {
    const name = rel.split('/').pop();
    const ext = name.slice(name.lastIndexOf('.'));
    const v = (name.match(/_?v(\d+)\./i) || [])[1] || 1;
    const dir = series ? `${client}/${series}/${project.replace(/ /g, '_')}` : `${client}/2026-12_${project.replace(/ /g, '_')}`;
    const newName = [c.code || sq(client), sq(series), sq(project), `V${v}`].filter(Boolean).join('_') + ext;
    return {
      from: `/Users/tu/Desktop/${rel}`, name, kind: c.dir ? 'dir' : 'file', size: 4.2 * MB, sub, linked: !!linked,
      to: client && project ? `${dir}/${SUB[sub]}/${newName}` : null,
      renamed: newName !== name,
    };
  }),
});
let mockRubrica = [
  { id: 'leg-dplus', cliente: 'Disney+', codice: 'Dplus', serie: '', parole: ['Disney+', 'Disney Plus'], origine: 'legenda' },
  { id: 'leg-disneyit', cliente: 'Disney', codice: 'DisneyIT', serie: '', parole: ['Disney', 'Disney Corporate'], origine: 'legenda' },
  { id: 'leg-uni', cliente: 'Universal', codice: 'Uni', serie: '', parole: ['Universal'], origine: 'legenda' },
  { id: 'v1', cliente: 'Disney', codice: '', serie: 'Marvel', parole: ['Marvel', 'Vision Quest'], origine: 'tu' },
  { id: 'v2', cliente: 'Disney+', codice: '', serie: 'Only Murders In The Building', parole: ['OMITB'], origine: 'imparato' },
];
const day = 864e5;
let mockLog = {
  riorganizza: [
    { id: 's1', kind: 'riorganizza', label: 'Riorganizzazione su Macintosh HD', root: '/Users/tu/Desktop', at: Date.now() - 2 * day, entries: [
      { id: 'e1', op: 'move', from: '/Users/tu/Desktop/locandina.indd', to: '/Users/tu/Documents/Clienti/Il Bivio/2026-11_Festival/02_Lavorazione/Il_Bivio_Festival_locandina.indd', size: 12 * MB, state: 'done' },
      { id: 'e2', op: 'move', from: '/Users/tu/Desktop/locandina.pdf', to: '/Users/tu/Documents/Clienti/Il Bivio/2026-11_Festival/03_Export/Stampa/Il_Bivio_Festival_locandina.pdf', size: 3 * MB, state: 'restored', restoredTo: '/Users/tu/Desktop/locandina.pdf' },
    ] },
  ],
  pulizia: [
    { id: 's2', kind: 'pulizia', label: 'Nel Cestino da Macintosh HD', root: '/Users/tu', at: Date.now() - day, entries: [
      { id: 'e3', op: 'trash', from: '/Users/tu/Movies/reel-2026.mov', to: '/Users/tu/.Trash/reel-2026.mov', size: 4.8 * GB, state: 'done' },
      { id: 'e4', op: 'trash', from: '/Users/tu/Downloads/vecchio.zip', to: null, size: 300 * MB, state: 'done' },
    ] },
  ],
};

// ── trasferimento ordinato (dati finti) ──
const level = (depth, role, examples, count) => ({ depth, role, examples, count, yearShare: role === 'Anno' ? 1 : 0, contentShare: 0, projectShare: 0 });
const mockLevels = {
  src: [
    level(0, 'Cliente', ['Bianchi', 'Rossi'], 2),
    level(1, 'Anno', ['2024', '2025'], 3),
    level(2, 'Progetto', ['Catalogo', 'Logo', 'Spot Estate'], 3),
    level(3, 'Sottoprogetto', ['Def', 'Montaggio', 'Social', 'Storyboard'], 5),
    level(4, 'Contenuto', ['Assets', 'Export'], 2),
  ],
  dest: [
    level(0, 'Cliente', ['Rossi'], 1),
    level(1, 'Anno', ['2025'], 1),
    level(2, 'Progetto', ['Progetto 2', 'Spot Estate'], 2),
    level(3, 'Contenuto', ['Montaggio'], 1),
  ],
};
const step = (name, role, dest, match = 'exact') => ({ name, role, dest, match });
const entry = (id, kind, name, role, src, dest, files, size, extra = {}) => ({
  id, kind, name, role, src, dest, files, size, skipped: 0, skippedSize: 0, match: 'exact', custom: false, suggestions: [], via: [],
  selected: kind !== 'present', ...extra,
});
const mockPlan = () => [
  entry('t1', 'new', 'Storyboard', 'Sottoprogetto', 'Rossi/2025/Spot Estate/Storyboard', 'Rossi/2025/Spot Estate/Storyboard', 214, 38 * GB, {
    via: [step('Rossi', 'Cliente', 'Rossi'), step('2025', 'Anno', '2025'), step('Spot Estate', 'Progetto', 'Spot Estate')],
  }),
  entry('t2', 'new', 'Social', 'Sottoprogetto', 'Rossi/2025/Spot Estate/Social', 'Rossi/2025/Spot Estate/Social', 48, 2.1 * GB, {
    via: [step('Rossi', 'Cliente', 'Rossi'), step('2025', 'Anno', '2025'), step('Spot Estate', 'Progetto', 'Spot Estate')],
  }),
  entry('t3', 'merge', 'Montaggio', 'Sottoprogetto', 'Rossi/2025/Spot Estate/Montaggio', 'Rossi/2025/Spot Estate/Montaggio', 12, 6.4 * GB, {
    skipped: 31, skippedSize: 22 * GB,
    via: [step('Rossi', 'Cliente', 'Rossi'), step('2025', 'Anno', '2025'), step('Spot Estate', 'Progetto', 'Spot Estate'), step('Montaggio', 'Sottoprogetto', 'Montaggio')],
  }),
  entry('t4', 'new', '2024', 'Anno', 'Rossi/2024', 'Rossi/2024', 380, 54 * GB, { via: [step('Rossi', 'Cliente', 'Rossi')] }),
  entry('t5', 'new', 'Bianchi', 'Cliente', 'Bianchi', 'Bianchi', 96, 9.3 * GB, {
    match: 'none', selected: false,
    suggestions: [{ index: 0, dest: 'Archivio/Bianchi', why: 'Stesso nome in un altro punto dell’arrivo' }],
  }),
  entry('t6', 'merge', 'Spot_estate', 'Progetto', 'Verdi/2025/Spot_estate', 'Verdi/2025/Spot Estate', 7, 800 * MB, {
    match: 'similar', selected: false,
    via: [step('Verdi', 'Cliente', 'Verdi'), step('2025', 'Anno', '2025'), step('Spot_estate', 'Progetto', 'Spot Estate', 'similar')],
  }),
  entry('t7', 'present', 'Catalogo', 'Progetto', 'Rossi/2023/Catalogo', 'Rossi/2023/Catalogo', 0, 0, { skipped: 120, skippedSize: 12 * GB }),
];
let trPlan = [];
const trPicked = { src: { root: '/Volumes/HD A', name: 'HD A' }, dest: { root: '/Volumes/HD B', name: 'HD B' } };
let trCb = () => {};
const mockTransfer = {
  async pick(which, diskId) {
    const d = mockDisks.find((x) => x.id === diskId) || { root: which === 'src' ? '/Volumes/HD A' : '/Volumes/HD B', name: which === 'src' ? 'HD A' : 'HD B', total: 2000 * GB, free: 700 * GB };
    trPicked[which] = { root: d.root, name: d.name };
    return { root: d.root, name: d.name, total: d.total, free: d.free };
  },
  async analyze() {
    for (let i = 1; i <= 6; i++) {
      await wait(100);
      trCb({ phase: 'read', side: i < 4 ? 'src' : 'dest', folders: i * 340, current: '/Volumes/HD A/Rossi/2025' });
    }
    return {
      src: { ...trPicked.src, folders: 1240, levels: mockLevels.src, suggested: 4 },
      dest: { ...trPicked.dest, folders: 860, levels: mockLevels.dest, suggested: 3 },
    };
  },
  async plan() {
    await wait(400);
    trPlan = mockPlan();
    return { entries: trPlan, dest: { total: 2000 * GB, free: 700 * GB } };
  },
  async chooseDest(id) {
    const e = trPlan.find((x) => x.id === id);
    Object.assign(e, { dest: `Da sistemare/${e.name}`, custom: true, match: 'manual', kind: 'new', selected: true });
    return { ...e };
  },
  async useSuggestion(id, index) {
    const e = trPlan.find((x) => x.id === id);
    Object.assign(e, { dest: e.suggestions[index].dest, custom: true, match: 'elsewhere', kind: 'merge', selected: true });
    return { ...e };
  },
  async resetDest(id) {
    const fresh = mockPlan().find((x) => x.id === id);
    trPlan = trPlan.map((x) => (x.id === id ? fresh : x));
    return fresh;
  },
  async run(ids) {
    const list = trPlan.filter((e) => ids.includes(e.id));
    const total = list.reduce((s, e) => s + e.size, 0);
    for (let i = 1; i <= 20; i++) {
      await wait(90);
      trCb({ phase: 'copy', name: list[Math.min(list.length - 1, Math.floor(i / 7))]?.name, current: '/Volumes/HD A/Rossi/2025/Spot Estate/Storyboard/Export/v3.mov', bytes: (total * i) / 20, total, files: i * 10, totalFiles: 200 });
    }
    const results = list.map((e) => ({ id: e.id, ok: true, copied: e.files, bytes: e.size, skipped: e.skipped, errors: [] }));
    trPlan = trPlan.map((e) => (ids.includes(e.id) ? { ...e, kind: 'present', skipped: e.skipped + e.files, files: 0, size: 0, selected: false } : e));
    return { results, entries: trPlan, dest: { total: 2000 * GB, free: 700 * GB - total } };
  },
  async stop() {},
  reveal() {},
  onProgress(cb) {
    trCb = cb;
    return () => (trCb = () => {});
  },
};


// ── lockup finti: archivio in memoria, si azzera ricaricando la pagina ──
const enc = new TextEncoder();
const svgBytes = (svg) => enc.encode(svg);
const circle = (fill, label) =>
  svgBytes(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="96" fill="${fill}"/><text x="100" y="125" font-family="Arial" font-weight="700" font-size="64" fill="#fff" text-anchor="middle">${label}</text></svg>`);
const lk = {
  cfg: { kind: 'folder', folder: '/Users/tu/Library/Application Support/Fidati Lockup/Archivio' },
  clients: [{ id: 'rossi', name: 'Rossi Distribuzione', projects: [{ id: 'spot-estate', name: 'Spot Estate', text: 'DAL 12 MARZO\nSOLO AL CINEMA', color: '#ffffff', logos: [{ id: 'positivo', name: 'Positivo', file: 'logo-positivo.svg' }, { id: 'negativo', name: 'Negativo', file: 'logo-negativo.svg' }] }] }],
  assets: {
    'rossi/spot-estate/logo/negativo': svgBytes('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="220"><rect width="600" height="220" rx="24" fill="none" stroke="#fff" stroke-width="10"/><text x="300" y="145" font-family="Arial" font-weight="900" font-size="110" fill="#fff" text-anchor="middle">ROSSI</text></svg>'),
    'rossi/spot-estate/logo/positivo': svgBytes('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="220"><rect width="600" height="220" rx="24" fill="#b6f36a"/><text x="300" y="145" font-family="Arial" font-weight="900" font-size="110" fill="#0c0c0e" text-anchor="middle">ROSSI</text></svg>'),
  },
  bollini: [
    { id: 'mic-6', name: 'IC-6+', file: 'mic-6.svg', bytes: circle('#22a44a', '6+') },
    { id: 'mic-14', name: 'Opere14+', file: 'mic-14.svg', bytes: circle('#e8542a', '14+') },
    { id: 'mic-18', name: 'Opere18+', file: 'mic-18.svg', bytes: circle('#d22', '18+') },
    { id: 'violenza', name: 'Violenza', file: 'violenza.svg', bytes: circle('#4f5b66', 'V') },
  ],
  lockups: new Map(), // c/p → Map(f/v → doc)
};
const lkSlug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'senza-nome';
const lkProject = (c, p) => lk.clients.find((x) => x.id === c)?.projects.find((x) => x.id === p);
const lkList = (c, p) => {
  const k = `${c}/${p}`;
  if (!lk.lockups.has(k)) lk.lockups.set(k, new Map());
  return lk.lockups.get(k);
};
const mockLockup = {
  async config() {
    return lk.cfg;
  },
  async setConfig(cfg) {
    await wait(500);
    return (lk.cfg = cfg.kind === 'supabase' ? { kind: 'supabase', supabase: { url: cfg.supabase.url, bucket: cfg.supabase.bucket, hasKey: true } } : { ...lk.cfg, kind: 'folder' });
  },
  async pickFolder() {
    return lk.cfg;
  },
  async clients() {
    return structuredClone(lk.clients.map(({ id, name, projects }) => ({ id, name, projects })));
  },
  async createClient(name) {
    const c = { id: lkSlug(name), name, projects: [] };
    lk.clients.push(c);
    return c;
  },
  async createProject(c, name) {
    const p = { id: lkSlug(name), name, text: '', color: '#ffffff', logos: [] };
    lk.clients.find((x) => x.id === c).projects.push(p);
    return p;
  },
  async project(c, p) {
    const lockups = [...lkList(c, p).values()].map((d) => ({ format: d.format, variant: d.variant, name: d.variantName, updatedAt: d.updatedAt, by: 'tu', exports: d.exports }));
    return { project: structuredClone(lkProject(c, p)), lockups };
  },
  async updateProject(c, p, patch) {
    return structuredClone(Object.assign(lkProject(c, p), patch));
  },
  async pickAsset() {
    return null;
  },
  async asset(c, p, kind, id) {
    return lk.assets[`${c}/${p}/${kind}${id ? `/${id}` : ''}`] || null;
  },
  async fontInfo() {
    return null;
  },
  async renameLogo(c, p, id, name) {
    const pr = lkProject(c, p);
    const l = pr.logos.find((x) => x.id === id);
    if (l && name.trim()) l.name = name.trim();
    return structuredClone(pr);
  },
  async removeLogo(c, p, id) {
    const pr = lkProject(c, p);
    pr.logos = pr.logos.filter((x) => x.id !== id);
    return structuredClone(pr);
  },
  async loadVariant(c, p, v) {
    const out = {};
    for (const d of lkList(c, p).values()) if (d.variant === v) out[d.format] = structuredClone(d);
    return out;
  },
  async bollini() {
    return lk.bollini;
  },
  async importBollini() {
    return { list: lk.bollini, added: [] };
  },
  async removeBollino(id) {
    lk.bollini = lk.bollini.filter((b) => b.id !== id);
    return lk.bollini;
  },
  async load(c, p, f, v) {
    return structuredClone(lkList(c, p).get(`${f}/${v}`));
  },
  async save(c, p, f, { variantName, doc, files, preview }) {
    await wait(300);
    const v = lkSlug(variantName);
    const exports = files.map((x) => ({ file: `${c}_${p}_${f}_${v}${x.suffix}.${x.ext || 'png'}`, width: x.width, height: x.height, label: x.ext === 'psd' ? 'PSD' : x.suffix }));
    const saved = { ...doc, format: f, variant: v, variantName, exports, updatedAt: new Date().toISOString(), preview };
    lkList(c, p).set(`${f}/${v}`, saved);
    return { format: f, variant: v, name: variantName, updatedAt: saved.updatedAt, by: 'tu', exports };
  },
  async remove(c, p, f, v) {
    lkList(c, p).delete(`${f}/${v}`);
  },
  async preview(c, p, f, v) {
    return lkList(c, p).get(`${f}/${v}`)?.preview || null;
  },
  async download(c, p, items) {
    return { count: items.length * 2, folder: '/Users/tu/Desktop' };
  },
};

const mock = {
  isMock: true,
  async listDisks() {
    return mockDisks;
  },
  async listUnmounted() {
    return mockUnmounted;
  },
  async mountReadOnly(id) {
    await wait(700);
    throw new Error(`macOS non riesce ad aprire questo disco (${id}: formato non riconosciuto)`);
  },
  async info() {
    return { name: 'Fidati', version: 'anteprima' };
  },
  async listFolders(diskId) {
    return foldersOf(diskId);
  },
  async setExcluded(diskId, path, excluded) {
    excluded ? mockExcluded.add(path) : mockExcluded.delete(path);
    return foldersOf(diskId);
  },
  async pickExcluded(diskId) {
    return foldersOf(diskId);
  },
  async scan(diskId) {
    const disk = mockDisks.find((d) => d.id === diskId);
    for (let i = 1; i <= 12; i++) {
      await wait(120);
      progressCb({ scanned: i * 9377, current: `${disk.root}/esempio` });
    }
    return { groups: disk.kind === 'system' ? mockSystem() : mockExternal(), scanned: 112524, disk: { total: disk.total, free: disk.free } };
  },
  async remove(ids) {
    await wait(600);
    return { results: ids.map((id) => ({ id, ok: true, freed: 1 * GB })), disk: null };
  },
  reveal() {},
  async adobeRunning() {
    return [];
  },
  openPrivacy() {},
  async checkUpdate() {
    return { current: 'anteprima' };
  },
  async installUpdate() {},
  transfer: mockTransfer,
  lockup: mockLockup,
  onUpdateProgress() {
    return () => {};
  },
  async orgOptions() {
    return { threshold: 70, rename: true, dest: '/Users/tu/Documents/Clienti' };
  },
  async orgSetOptions(o) {
    return o;
  },
  async orgPickSource() {
    return '/Users/tu/Desktop';
  },
  async orgPickDest() {
    return '/Users/tu/Documents/Clienti';
  },
  async orgAnalyze(_diskId, source) {
    for (let i = 1; i <= 8; i++) {
      await wait(110);
      orgProgressCb({ phase: i < 6 ? 'scan' : 'links', done: i, total: 8, current: '/Users/tu/Desktop/esempio' });
    }
    return { source: source || '/Users/tu', dest: '/Users/tu/Documents/Clienti', stats: { files: 13, packages: 0, linkGroups: 1, skipped: 1, truncated: false }, adobeOpen: [], clusters: mockClusterData.map((c) => mockPreview(c)) };
  },
  async orgPreview(id, client, series, project) {
    return mockPreview(mockClusterData.find((c) => c.id === id), client, series, project);
  },
  async rubList() {
    return mockRubrica;
  },
  async rubPut(v) {
    const voce = { codice: '', serie: '', origine: 'tu', ...v, id: v.id || `v${Date.now()}`, parole: Array.isArray(v.parole) ? v.parole : String(v.parole || '').split(',').map((p) => p.trim()).filter(Boolean) };
    mockRubrica = [...mockRubrica.filter((x) => x.id !== voce.id), voce];
    return mockRubrica;
  },
  async rubRemove(id) {
    mockRubrica = mockRubrica.filter((x) => x.id !== id);
    return mockRubrica;
  },
  async orgApply(jobs) {
    await wait(700);
    return { moved: jobs.length * 2, failed: [], applied: jobs.map((j) => j.id) };
  },
  orgReveal() {},
  onOrgProgress(cb) {
    orgProgressCb = cb;
    return () => (orgProgressCb = () => {});
  },
  async logList() {
    return mockLog;
  },
  async logRestore(kind, ids, force) {
    const issues = ids.includes('e4') ? [{ id: 'e4', name: 'vecchio.zip', kind: 'error', message: 'Non è più nel Cestino (svuotato o già ripreso dal Finder)' }] : [];
    if (issues.length && !force) return { needsConfirm: issues, results: [] };
    await wait(400);
    mockLog = { ...mockLog, [kind]: mockLog[kind].map((s) => ({ ...s, entries: s.entries.map((e) => (ids.includes(e.id) && e.id !== 'e4' ? { ...e, state: 'restored', restoredTo: e.from } : e)) })) };
    return { results: ids.map((id) => ({ id, ok: id !== 'e4' })), list: mockLog[kind] };
  },
  async logForget(kind, sessionId) {
    mockLog = { ...mockLog, [kind]: mockLog[kind].filter((s) => s.id !== sessionId) };
    return mockLog[kind];
  },
  logReveal() {},
  onProgress(cb) {
    progressCb = cb;
    return () => (progressCb = () => {});
  },
};

export const api = window.fidati ?? mock;

/** messaggio d'errore leggibile da una chiamata al sistema */
export const errorText = (e) => (e?.message || String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
