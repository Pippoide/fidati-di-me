# Fidati

Una piccola app per macOS che analizza le cartelle del tuo Mac, raggruppa i file per tipo e ti aiuta a liberare spazio senza rompere niente.

Gira in una finestra sua, non nel browser, e si aggiorna da sola tramite GitHub. L'interfaccia è scritta in **React** e **Tailwind CSS**, quindi puoi modificarla come un normale progetto front-end.

---

## Installare l'app (senza Terminale)

1. Vai su [Releases](https://github.com/Pippoide/fidati-di-me/releases/latest) e scarica il `.dmg`: **arm64** per i Mac con chip Apple (M1 e successivi), **x64** per i Mac Intel.
2. Apri il `.dmg` e trascina **Fidati** in **Applicazioni**.
3. Al primo avvio macOS la blocca, perché l'app non ha un certificato Apple a pagamento: vai in *Impostazioni di Sistema → Privacy e sicurezza* e premi **Apri comunque**. Si fa una volta sola.
4. Per un'analisi completa: *Privacy e sicurezza → Accesso completo al disco* → attiva **Fidati**.

### Due varianti: Fidati e Fidati BK

Nelle [Releases](https://github.com/Pippoide/fidati-di-me/releases) trovi due app:

- **Fidati** (release `v1.0.N`, dal branch `build`): la versione principale.
- **Fidati BK** (release `v1.0.N-bk`, marcate *Pre-release*, dal branch `Build_BK`): la seconda variante, con in più il **Trasferimento ordinato**. File `Fidati-BK-….dmg`.

Sono due app separate (nome e identificativo diversi): puoi installarle entrambe in **Applicazioni**. Ognuna ha le sue impostazioni e si aggiorna solo con le proprie release. Nell'intestazione di Fidati BK compare l'etichetta **BK**.

### Aggiornamenti

All'avvio Fidati controlla se su GitHub c'è una versione più nuova. Se c'è, compare un avviso con il pulsante **Aggiorna e riavvia**: l'app scarica la nuova versione, sostituisce sé stessa e si riapre.

- L'app deve stare in **Applicazioni** (non va aperta direttamente dal `.dmg`).
- Dopo un aggiornamento macOS può chiedere di riattivare "Accesso completo al disco": senza certificato Apple vede la nuova versione come un'app diversa.

---

## Pubblicare una nuova versione

| Branch | A cosa serve |
| --- | --- |
| `dev` | Dove si lavora. I push qui non producono nulla. |
| `build` | Rilascio. Ogni push qui fa partire la build su GitHub. |
| `Dev_BK` | Dove si lavora sulla variante **Fidati BK**. I push qui non producono nulla. |
| `Build_BK` | Rilascio di **Fidati BK**. Ogni push pubblica una release `v1.0.N-bk`. |

Quando `dev` è pronto, portalo in `build` (pull request `dev → build` su GitHub, oppure `git checkout build && git merge dev && git push`). GitHub Actions (`.github/workflows/build.yml`) allora:

1. accende un Mac, installa le dipendenze ed esegue i test;
2. assegna la versione `1.0.N`, dove N cresce da solo a ogni build;
3. compila `Fidati.app` per Apple Silicon e Intel;
4. pubblica una release con i `.dmg` (per installare) e gli `.zip` (per l'updater).

Dopo qualche minuto chi ha Fidati installata trova l'avviso di aggiornamento al prossimo avvio. L'avanzamento si vede nella scheda **Actions** della repo.

---

## Avvio per sviluppo (`fidati.command`)

Per lavorare sul codice senza passare dalla build:

1. Clona la repo.
2. Fai doppio clic su **`fidati.command`**.
3. Al primo avvio lo script installa le dipendenze (un paio di minuti, serve internet). Dal secondo in poi l'app si apre subito.

**Serve Node.js** 20.19 o successivo (oppure 22.12+). Se manca, lo script apre la pagina di download di nodejs.org.

### Se macOS blocca il file

Il file arriva da internet, quindi al primo doppio clic macOS può dire che "non può essere aperto". Due soluzioni:

- **Clic destro** su `fidati.command` → **Apri** → **Apri**. Su macOS 15 o successivi: prova ad aprirlo, poi vai in *Impostazioni di Sistema → Privacy e sicurezza* e premi **Apri comunque**.
- Oppure, da Terminale, dentro la cartella `fidati`:

  ```bash
  xattr -d com.apple.quarantine fidati.command
  chmod +x fidati.command
  ```

### Accesso completo al disco (consigliato)

macOS non lascia leggere alcune cartelle (Cestino, Mail, parte di `~/Library`) senza permesso. Per un'analisi completa:

*Impostazioni di Sistema → Privacy e sicurezza → Accesso completo al disco* → attiva **Fidati** (o **Terminale**, se la avvii da `fidati.command`).

Senza questo permesso l'app funziona lo stesso: salta semplicemente ciò che non può leggere.

---

## Come funziona

### Scegli il disco

Nella colonna a sinistra trovi il **disco di sistema** (di solito *Macintosh HD*) e i **dischi esterni** collegati. Fidati lavora **su un disco alla volta**: l'analisi, "Fidati di me" e ogni eliminazione restano sul disco scelto, e nulla di ciò che sta su un altro disco viene toccato, nemmeno un disco montato dentro una cartella.

- **Disco di sistema**: si analizzano la tua cartella Inizio, `~/Library`, le applicazioni e i file temporanei.
- **Disco esterno**: si analizza tutto il disco, tranne le cartelle di sistema nascoste (Spotlight, `.fseventsd`, ecc.).
- **Non selezionabili**: dischi di backup Time Machine, dischi con un'installazione di macOS e dischi di sola lettura (per esempio un `.dmg` aperto).

L'elenco si aggiorna da solo quando colleghi o espelli un disco e torni sulla finestra di Fidati. Se espelli il disco analizzato, i risultati vengono azzerati.

### Escludi cartelle

Sotto il disco ci sono le sue cartelle principali (per il disco di sistema: Documenti, Download, Scrivania… più Dropbox, iCloud Drive, Google Drive e OneDrive). **Togli la spunta** a una cartella per escluderla: non viene analizzata e non viene toccata, nemmeno da "Fidati di me". Con **+ Escludi un'altra cartella…** puoi escluderne una qualsiasi, anche in profondità.

- Le cartelle sincronizzate con un cloud partono **escluse**: eliminare un file lì lo toglie anche dal cloud e dagli altri dispositivi. Se le includi, i loro file sono segnati con l'etichetta *cloud* e la conferma te lo ricorda.
- Le esclusioni vengono salvate e restano valide ai riavvii (in `~/Library/Application Support/Fidati/settings.json`).
- Se cambi le esclusioni dopo un'analisi, i risultati vengono azzerati: rifai l'analisi. In ogni caso l'eliminazione ricontrolla le esclusioni attuali.

### Analizza

Esamina il disco scelto, poi mostra tutto diviso in gruppi, su tre livelli:

| Livello | Cosa contiene | Cosa puoi fare |
| --- | --- | --- |
| 🟢 **Si può eliminare** | Cache Adobe, cache delle app, cache dei browser, cache di sviluppo, log | Selezionare ed eliminare liberamente |
| 🟠 **Controlla prima** | Cestino, `node_modules`, backup iPhone/iPad, archivi e installer, video, immagini, audio, progetti creativi, documenti, codice, altri file | Selezionare ed eliminare dopo una conferma |
| 🔴 **Meglio non toccare** | Sistema macOS, applicazioni, dati e impostazioni delle app | Solo guardare: non sono selezionabili |

Ogni gruppo si apre per vedere le singole voci, selezionarle una a una e mostrarle nel Finder. Per ogni gruppo sono elencate le 300 voci più grandi; quelle più piccole vengono conteggiate ma non toccate.

**Come vengono eliminati i file:**

- **Cache e log** → eliminati direttamente (delle cartelle si svuota il contenuto, la cartella resta al suo posto).
- **I tuoi file personali** (documenti, foto, video, archivi…) → spostati nel **Cestino**, quindi recuperabili.
- **`node_modules`, backup iOS, svuotamento del Cestino** → definitivi, e la finestra di conferma lo dice. Il Cestino svuotato è solo quello del disco scelto.

### Fidati di me

Un solo pulsante: seleziona **tutti e soli i gruppi verdi** e li pulisce, dopo averti mostrato il riepilogo con lo spazio che recupererai. È la pulizia di ciò che macOS chiama "Dati di sistema" nello spazio di archiviazione: cache, log e file temporanei che le app ricreano da sole.

Non tocca mai documenti, preferenze, licenze, password, cronologia dei browser, file del sistema operativo. Non svuota nemmeno il Cestino: quello resta una tua scelta.

Su un **disco esterno** "Fidati di me" pulisce solo le cache multimediali Adobe che trova (cartelle `Media Cache Files` e `Peak Files`, per chi ha spostato la cache di Premiere o After Effects su un disco di lavoro).

Dopo la pulizia le app possono essere un po' più lente al primo avvio, perché ricostruiscono la cache. È normale.

### Attenzione particolare ad Adobe

Fidati cerca e pulisce:

- `~/Library/Application Support/Adobe/Common/Media Cache Files`, `Media Cache` e `Peak Files` (Premiere Pro, After Effects, Media Encoder, Audition: di solito il grosso dello spazio)
- `~/Library/Caches/Adobe/…` (cache disco di After Effects, Lightroom, Bridge, Photoshop, ecc.)
- `~/Library/Caches/Adobe Camera Raw…`, `com.adobe.*`, `CSXS`
- i file `Photoshop Temp…` rimasti nella cartella temporanea dopo un crash
- i log di Creative Cloud in `~/Library/Logs`

**Non tocca**: font Adobe, licenze, preferenze, preset, plugin, salvataggi automatici dei progetti, file sincronizzati di Creative Cloud.

Se un'app Adobe è aperta, la sua cache è in uso: Fidati se ne accorge, **salta la cache Adobe** e ti chiede di chiudere l'app e riprovare. Nota: dopo la pulizia Premiere e After Effects rigenerano le anteprime dei progetti alla prima apertura.

### Trasferimento ordinato

Dalla scheda **Trasferimento ordinato** in alto copi i progetti da un disco (o cartella) di partenza a uno di arrivo, mettendo ognuno al suo posto nella gerarchia che c'è già all'arrivo. **È solo una copia**: la partenza non viene spostata né modificata, e un file che esiste già all'arrivo non viene mai sovrascritto.

1. **Partenza e arrivo**: scegli un disco collegato o una cartella qualsiasi per ciascuno. Come partenza va bene anche un disco di **sola lettura**, compresi i dischi virtuali di **Disk Drill** (*Mount found items as disk*, di solito chiamato `Recoverable`, o un'immagine aperta da Disk Drill): Fidati li trova anche se sono montati fuori da `/Volumes` e li segna con l'etichetta *Disk Drill · sola lettura*. Al primo accesso macOS può chiedere il permesso di leggere un "volume di rete" o un "volume rimovibile": rispondi **Consenti**. Come arrivo servono invece un disco o una cartella scrivibili.

   **Disco che il Finder non mostra** (lo legge solo Disk Drill): vuol dire che macOS non è riuscito ad aprirlo, per un formato che non supporta (es. Linux ext4) o perché danneggiato. Fidati lo elenca sotto *Collegati ma non aperti da macOS* e prova ad aprirlo **in sola lettura** (`diskutil mount readOnly`, non scrive nulla sul disco). Se macOS non ci riesce, la strada è Disk Drill: scansione → *Mount found items as disk* (Disk Drill PRO) → il disco "Recoverable" compare in Fidati come partenza.
2. **Struttura**: Fidati legge le cartelle e propone la gerarchia, ad esempio `Cliente / Anno / Progetto / Sottoprogetto`, con gli esempi trovati a ogni livello. Riconosce gli anni (`2024`, `2025`…) e capisce dove inizia il contenuto (cartelle come `Assets`, `Export`, `Links` o che contengono file `.prproj`, `.aep`, `.psd`, `.ai`, `.indd`…). Correggi le etichette o il numero di livelli e **conferma l'ordine**.
3. **Piano**: scende livello per livello. Se la cartella esiste già all'arrivo ci entra; la prima che non esiste viene copiata lì dentro, intera. Se esiste anche l'ultimo livello, aggiunge solo i file mancanti. Esempio:

   ```
   HD A                                  HD B
   Rossi/2025/Spot Estate/               Rossi/2025/Spot Estate/
       Sottoprogetto 1A/Assets, Export       Sottoprogetto 1B
       Sottoprogetto 2                   Rossi/2025/Progetto 2
   ```

   `Spot Estate` esiste in entrambi, quindi `Sottoprogetto 1A` e `Sottoprogetto 2` vengono copiati dentro `HD B/Rossi/2025/Spot Estate`, accanto a `Sottoprogetto 1B`, che resta com'è.

   Ogni voce dice dove andrebbe e perché: *corrispondenza esatta* (stesso nome, a meno di maiuscole, accenti, `_` e `-`), *nome simile* (es. `SpotEstate` ↔ `Spot Estate`, da verificare), *stesso nome in un altro punto dell'arrivo* (te lo propone come alternativa). Le voci dubbie partono **non selezionate**. Nomi che differiscono per numeri o sigle (`Sottoprogetto 1A` e `1B`) non vengono mai considerati la stessa cartella.
4. **Selezione e copia**: spunta cosa copiare e conferma. Con **Scegli dove…** mandi una voce nella cartella che preferisci (dentro l'arrivo). Quello che non selezioni resta alla partenza e lo ritrovi in *Non selezionati* anche dopo la copia, per sistemarlo a mano.

Ogni copia viene annotata in `~/Library/Application Support/Fidati/trasferimenti.log`. Prima di iniziare Fidati controlla che all'arrivo ci sia abbastanza spazio; puoi interrompere in qualsiasi momento (quanto già copiato resta).


### Lockup

Dalla scheda **Lockup** crei PNG con trasparenza che contengono **logo**, **scritta** (nel font del progetto) e **bollini**, posizionati dentro le *safe area* dei formati social. I lockup finiscono in un **archivio comune a tutte le app Fidati** (anche Fidati BK), diviso per **Cliente › Progetto › Formato › Variante**.

1. **Cliente e progetto**: nella colonna a sinistra, *+ Nuovo cliente* e poi *+ Progetto*.
2. **Materiali del progetto**: carica il **logo** (PNG con trasparenza o SVG) e il **font** (OTF, TTF, WOFF, WOFF2), scrivi la **scritta predefinita** e il suo colore. Valgono per tutti i lockup del progetto.
3. **Nuovo lockup**: scegli un formato. L'editor applica le regole:
   - **logo** in alto a sinistra, **scritta** in alto a destra, **bollini** in basso a sinistra, ognuno attaccato al suo angolo della safe area;
   - le dimensioni partono proporzionate al formato; se due elementi si sovrappongono o uno non ci sta, si rimpiccioliscono da soli;
   - poi sei libero: trascini gli elementi, cambi dimensione del logo, dimensione, spaziatura, interlinea, colore e allineamento della scritta, scegli i bollini (nell'ordine in cui li selezioni) e un altro angolo per ciascun elemento. **Nessun elemento può uscire dalla safe area**: trascinato fuori si ferma al bordo, ingrandito troppo non cresce più.
   - in rosso le zone vietate, in giallo quelle in cui la piattaforma può coprire l'immagine (consentite ma segnalate).
4. **Variante**: ogni formato può avere più varianti (es. *Con scritta*, *Senza scritta*, *VM14*). Salvando con un nome nuovo ne crei un'altra.
5. **Esporta**: PNG trasparente in più misure (@0.5x, @1x, @2x, @3x e una larghezza su misura). *Salva nell'archivio* lo rende disponibile a tutti; *Scarica* salva i PNG in una cartella, divisi `Cliente/Progetto/Formato/Variante`.

I **bollini** sono una libreria comune a tutti i clienti: si importano da *Archivio e bollini* (in basso a sinistra), per esempio dalla cartella `Documenti/Bollini`.

**Formati e safe area** sono in `src/lib/formats.js`, misurati al pixel sulle immagini di riferimento (`Documenti/Social Safe Area`): 9:16 (TikTok/Snapchat/IG, IG Reels D+, TikTok D+), copertina Reels, 4:5, 3:4, copertina YouTube. Per aggiungere un formato basta un oggetto in più con i rettangoli della zona libera.

#### Dove sta l'archivio

Si sceglie in *Archivio e bollini*. La scelta vale per tutte le app Fidati di quel Mac (è salvata in `~/Library/Application Support/Fidati Lockup/config.json`).

- **Cartella condivisa** (predefinita: `~/Library/Application Support/Fidati Lockup/Archivio`). Puoi indicare una cartella dentro **Google Drive** o **Dropbox** per Mac: ogni Mac che la sincronizza vede gli stessi lockup. Usa un account dello studio, non personale.
- **Supabase** (gratuito, nessuna sincronizzazione di cartelle). Una volta sola:
  1. crea un account su [supabase.com](https://supabase.com) con l'email dello studio e un nuovo progetto (piano *Free*);
  2. in *SQL Editor* esegui:

     ```sql
     insert into storage.buckets (id, name, public) values ('lockup', 'lockup', false) on conflict do nothing;
     create policy "fidati lockup lettura"  on storage.objects for select to anon using (bucket_id = 'lockup');
     create policy "fidati lockup scrittura" on storage.objects for insert to anon with check (bucket_id = 'lockup');
     create policy "fidati lockup modifica" on storage.objects for update to anon using (bucket_id = 'lockup');
     create policy "fidati lockup elimina"  on storage.objects for delete to anon using (bucket_id = 'lockup');
     ```
  3. in *Project Settings → API* copia **Project URL** e la chiave **anon / publishable**;
  4. in Fidati: *Archivio e bollini → Supabase*, incolla URL e chiave, **Collega e prova**. Fidati salva la configurazione solo se riesce davvero a scrivere, rileggere e cancellare un file di prova.

  Da sapere: con queste regole chiunque abbia URL e chiave può leggere e scrivere nel bucket, quindi la chiave va tenuta dentro lo studio. Il piano gratuito ha 1 GB di spazio (un lockup @1x+@2x pesa in genere poche centinaia di KB) e mette in pausa i progetti inattivi da una settimana. Per evitarlo:
  - ogni app Fidati collegata a Supabase manda un piccolo "battito" all'avvio e poi una volta al giorno (scrive `keepalive/app.json` nel bucket);
  - il workflow `.github/workflows/supabase-keepalive.yml` fa lo stesso ogni 2 giorni da GitHub, anche se nessun Mac ha Fidati aperta. Basta aggiungere i secrets `SUPABASE_URL` e `SUPABASE_KEY` in *GitHub → Settings → Secrets and variables → Actions*. GitHub esegue i workflow programmati solo dal branch predefinito (`main`) e li sospende se il repository resta 60 giorni senza commit: in quel caso si riattivano dalla scheda *Actions*.

  Se il progetto finisse comunque in pausa, si riattiva dalla dashboard di Supabase.

L'archivio è fatto di file semplici (`clienti/<cliente>/<progetto>/lockup/<formato>/<variante>/…` con un `lockup.json` che descrive la composizione), quindi resta leggibile anche senza Fidati.

---

## Sicurezza

- L'interfaccia non manda mai percorsi al sistema, solo l'identificativo di una voce trovata dall'ultima analisi.
- Prima di ogni eliminazione c'è un ultimo controllo (`assertDeletable` in `electron/scanner.cjs`): rifiuta tutto ciò che è fuori dal disco scelto, le cartelle escluse (anche quelle aggiunte dopo l'analisi), le cartelle principali (`Documenti`, `Scrivania`, `Download`, `Library`…), la radice delle cartelle cloud e, dentro `~/Library`, qualunque cosa non sia in un elenco ristretto di cartelle di cache e log. Su un disco esterno rifiuta le cartelle di sistema del disco.
- Ogni file viene ricontrollato al momento dell'eliminazione: se non sta più sul disco analizzato (o il disco è stato scollegato), non si tocca.
- I link simbolici non vengono mai seguiti, e l'analisi non entra in altri dischi montati dentro una cartella.
- Il trasferimento ordinato legge soltanto la partenza; all'arrivo crea file con copia esclusiva (`COPYFILE_EXCL`), quindi un file esistente non si sovrascrive. Rifiuta destinazioni fuori dall'arrivo o dentro la partenza, e partenza e arrivo annidati l'una nell'altra.
- Lockup: l'interfaccia manda solo identificativi (cliente, progetto, formato, variante) che vengono controllati prima di diventare un percorso o una chiave dell'archivio; nessuno può scrivere fuori dalla cartella dell'archivio. La chiave Supabase resta nel processo di sistema e non torna mai all'interfaccia.
- L'app non chiede la password di amministratore. Si collega a internet solo per gli aggiornamenti e, se lo scegli, per l'archivio lockup su Supabase.

Puoi verificare la logica su file finti, senza toccare nulla di reale:

```bash
./fidati.command test
```

---

## Modificare l'app

```
fidati/
├── fidati.command          launcher (doppio clic)
├── README.md
├── index.html
├── vite.config.js
├── package.json
├── src/                    ── INTERFACCIA (React + Tailwind) ──
│   ├── main.jsx
│   ├── App.jsx             schermata, stato, flusso "Fidati di me"
│   ├── index.css           colori e font (blocco @theme di Tailwind 4)
│   ├── components/
│   │   ├── GroupCard.jsx   un gruppo con l'elenco delle voci
│   │   ├── ConfirmDialog.jsx
│   │   ├── Sidebar.jsx     scelta del disco e cartelle escluse
│   │   ├── LockupView.jsx  lockup: clienti, progetti, archivio, impostazioni
│   │   ├── LockupEditor.jsx editor di un lockup ed esportazione PNG
│   │   └── UpdateBanner.jsx
│   └── lib/
│       ├── api.js          ponte verso il sistema + dati di esempio
│       ├── formats.js      formati, safe area e regole di posizionamento
│       ├── compose.js      misura e disegno dei lockup (anteprima = PNG)
│       └── format.js       formattazione di byte e percorsi
└── electron/               ── SISTEMA (Node) ──
    ├── main.cjs            finestra e comunicazione con l'interfaccia
    ├── preload.cjs         funzioni esposte a React (window.fidati)
    ├── scanner.cjs         analisi ed eliminazione (un disco alla volta)
    ├── disks.cjs           dischi collegati e cartelle proposte
    ├── updater.cjs         aggiornamento da GitHub Releases
    ├── categories.cjs      gruppi, estensioni, regole Adobe
    ├── lockup.cjs          archivio lockup (cartella o Supabase)
    └── selftest.cjs        test su file finti
```

### Lavorare sull'interfaccia

```bash
./fidati.command dev
```

Apre l'app con ricaricamento automatico: salvi un file in `src/` e la finestra si aggiorna.

In alternativa `npm run dev` e apri `http://localhost:5173` nel browser: lì l'interfaccia usa **dati di esempio** (vedi `src/lib/api.js`), così puoi lavorare su layout e stile senza analizzare né cancellare niente.

### Modifiche frequenti

| Voglio… | Dove |
| --- | --- |
| Cambiare colori e font | `src/index.css`, blocco `@theme` |
| Cambiare testi e layout | `src/App.jsx` e `src/components/` |
| Aggiungere un gruppo o un'estensione | `electron/categories.cjs` (`GROUPS`, `EXT_GROUP`) |
| Spostare un gruppo tra verde / arancione / rosso | campo `level` in `GROUPS` |
| Aggiungere una cartella da pulire | `electron/scanner.cjs`: aggiungila all'analisi **e** a `LIBRARY_ALLOWED`, altrimenti il controllo di sicurezza la rifiuta |
| Riconoscere altre cache Adobe | `ADOBE_RE`, `ADOBE_LOG_RE` e `ADOBE_CACHE_DIRS` in `electron/categories.cjs` |
| Riconoscere altre cartelle cloud | `CLOUD_NAME_RE` in `electron/categories.cjs` |
| Cambiare quando un disco non è selezionabile | `whyNot` in `electron/disks.cjs` |

Dopo ogni modifica a `electron/scanner.cjs` lancia `./fidati.command test`.

---

## Compatibilità e limiti

- Funziona su Mac **Intel e Apple Silicon**. La versione di macOS minima dipende da Electron: quella indicata in `package.json` richiede un macOS recente. Per un Mac più vecchio abbassa la versione di `electron` in `package.json` (per esempio `^32` per macOS 10.15), elimina `node_modules` e riapri `fidati.command`.
- Avviata da `fidati.command`, la finestra del Terminale resta aperta mentre l'app gira: chiudendola si chiude anche l'app. L'app installata dal `.dmg` non ha questo limite.
- Le cache di sistema in `/Library/Caches` e `/System` richiedono privilegi di amministratore e sono volutamente escluse.
- Si analizza un disco alla volta. Sul disco di sistema si guarda solo la tua cartella Inizio: gli altri utenti del Mac non vengono analizzati.
- I dischi esterni formattati NTFS (Windows) sono di sola lettura su macOS, quindi non selezionabili. I dischi di rete compaiono nell'elenco ma l'analisi può essere lenta.
- I file solo nel cloud (non scaricati) contano 0 byte, perché non occupano spazio sul disco. Eliminare un file in una cartella sincronizzata lo toglie anche dal cloud (resta comunque nel Cestino): per questo quelle cartelle partono escluse.
- La prima analisi di un disco molto pieno può durare qualche minuto.
