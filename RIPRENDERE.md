# Riprendere il lavoro su Fidati

Punto della situazione al 18 dicembre 2026 (ultima release: **v1.0.13**).

## Dove siamo

Fidati è un'unica app Electron (niente più versioni BK) con cinque pannelli, tutti accesi:

| Pannello | Cosa fa |
|---|---|
| Pulizia | Analizza il disco, raggruppa i file, "Fidati di me" pulisce cache/log/temporanei |
| Riorganizza | Riordina una cartella in `Clienti/Cliente/Film/Lavorazione/…` e rinomina secondo la nomenclatura |
| Cronologia | Registro di ogni spostamento, con ripristino |
| Trasferimento | Copia i progetti da un disco all'altro, ognuno al suo posto |
| Lockup | PNG trasparenti (logo + scritta + bollini) dentro le safe area social, più PSD |

### Lockup: stato attuale

- Gerarchia: **Cliente > Progetto > Formati > Varianti**. Un lockup = una variante con un documento per formato.
- Progetto: più loghi (varianti positivo/negativo/orizzontale…), font caricabile (TTF/OTF/WOFF/WOFF2), scritta predefinita e colore.
- Editor: formato scelto durante la creazione, esportazione di più formati insieme, allineamento di più elementi, righelli e guide (con aggancio, ⌥ lo disattiva), zoom (pizzico, ⌘+rotella, ⌘+ ⌘− ⌘0 ⌘1, spazio+trascina).
- Esporta: PNG in più misure + **PSD a 72 dpi** con:
  - testo modificabile (font per nome PostScript, letto dal file del font);
  - loghi e bollini come **oggetti avanzati** con il file originale dentro (SVG = vettoriale, PNG = raster);
  - "Safe area (riferimento)" come livello spento, guide salvate nel PSD.
- Archivio comune: cartella locale (`Fidati Lockup/Archivio`) oppure Supabase, se la build ha le chiavi.

## Architettura in breve

- `features.json`: accende/spegne i pannelli. Spento = né scheda né comandi caricati.
- `src/panels/index.js`: registro delle schede (caricate in lazy).
- `electron/features/*.cjs`: comandi del processo di sistema, uno per pannello.
- `electron/core.cjs`: registro delle operazioni in corso (blocca il cambio scheda).
- Lockup:
  - `electron/lockup.cjs`: archivio, cartella o Supabase;
  - `electron/fontname.cjs`: nome PostScript del font;
  - `src/lib/compose.js`: disegno e regole;
  - `src/lib/arrange.js`: allineamento e aggancio;
  - `src/lib/psd.js`: PSD con ag-psd;
  - `src/components/LockupView.jsx` e `LockupEditor.jsx`: l'interfaccia.
- Palette e font dell'interfaccia: `src/index.css` (`@theme`).

## Come si lavora

- Test: `npm test`. Build: `npx vite build`. Avvio locale: `npm run dev` più `npm start`.
- Flusso Git:
  1. si lavora su un branch;
  2. si fa commit;
  3. `git push origin HEAD:dev` (backup);
  4. subito dopo `git push origin HEAD:build`.
- Il push su `build` lancia GitHub Actions, che pubblica la release `v1.0.<numero>`. Le app installate si aggiornano al prossimo avvio.
- `.github/workflows/supabase-keepalive.yml` tiene sveglio il database Supabase (gratuito) con un ping periodico.

### Trappole già incontrate

- PSD: `placedLayer.id` deve essere **uguale** all'id del file in `linkedFiles`, altrimenti Photoshop rifiuta il file ("opzioni di apertura non corrette").
- Gli import ESM in `src/lib` usati dai test Node vogliono l'estensione (`./formats.js`).
- Il PSD si può verificare aprendolo in Photoshop via `osascript … do javascript file`.

## Regole

- **Mai collegare in automatico l'email aziendale** (dello studio) a servizi, account, secret o configurazioni. Lo fa sempre l'utente a mano.

## Da fare / in sospeso

- [ ] Creare l'account Supabase con la mail dello studio (non personale), **a mano**.
- [ ] Aggiungere su GitHub i secret `SUPABASE_URL` e `SUPABASE_KEY`.
- [ ] Graphic system: la facciata dell'interfaccia (v1.0.13) è su Figma, file **Fidati — UI**, pagina "Facciata · v1.0.13": https://www.figma.com/design/gjhyeyTk9MJlQmpZME0mWJ
  - sette schermate fatte solo di cornici e testi, senza componenti; i colori sono già legati alle variabili `color/*` del file;
  - da lì nascono componenti e stili, poi si riportano in `src/index.css` e nei componenti React;
  - le pagine "Componenti" e "Schermate" del file sono della vecchia versione (solo Pulizia).
