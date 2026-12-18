# Fidati

Una piccola app per macOS che analizza le cartelle del tuo Mac, raggruppa i file per tipo e ti aiuta a liberare spazio senza rompere niente. Riordina anche i progetti di lavoro (soprattutto Adobe) in una cartella per cliente, tiene una cronologia di ogni spostamento per poter tornare indietro, copia i progetti tra due dischi e crea i lockup per i social.

L'app ha cinque sezioni (pannelli): **Pulizia**, **Riorganizza**, **Cronologia**, **Trasferimento** e **Lockup**. Ognuna si può spegnere o togliere: vedi [Pannelli](#pannelli-accendere-spegnere-togliere).

Gira in una finestra sua, non nel browser, e si aggiorna da sola tramite GitHub. L'interfaccia è scritta in **React** e **Tailwind CSS**, quindi puoi modificarla come un normale progetto front-end.

---

## Installare l'app (senza Terminale)

1. Vai su [Releases](https://github.com/Pippoide/fidati-di-me/releases/latest) e scarica il `.dmg`: **arm64** per i Mac con chip Apple (M1 e successivi), **x64** per i Mac Intel.
2. Apri il `.dmg` e trascina **Fidati** in **Applicazioni**.
3. Al primo avvio macOS la blocca, perché l'app non ha un certificato Apple a pagamento: vai in *Impostazioni di Sistema → Privacy e sicurezza* e premi **Apri comunque**. Si fa una volta sola.
4. Per un'analisi completa: *Privacy e sicurezza → Accesso completo al disco* → attiva **Fidati**.

### Avevi Fidati BK?

Fidati BK era una seconda variante dell'app. Ora c'è un'unica **Fidati** con tutte le sezioni, quindi Fidati BK non riceve più aggiornamenti: chiudila, trascinala nel Cestino da *Applicazioni* e installa Fidati da [Releases](https://github.com/Pippoide/fidati-di-me/releases/latest). L'archivio dei lockup non cambia: le due app usavano già lo stesso. Le sue vecchie impostazioni restano in `~/Library/Application Support/Fidati BK` e si possono eliminare.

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

### Riorganizza

Legge una cartella (o tutto il disco scelto), riconosce i file di progetto e li **sposta** (non li copia) in questa struttura:

```
Clienti/
└── Cliente/                       es. Disney+
    └── Film o serie/              es. Loki            (facoltativo)
        └── Lavorazione/           es. Promonuovastagione
        ├── 00_Brief/              documenti, brief, preventivi
        ├── 01_Asset/
        │   ├── Immagini/
        │   ├── Loghi/             .svg, .eps, immagini con "logo" nel nome
        │   ├── Font/
        │   └── Video_Audio/
        ├── 02_Lavorazione/        .psd .ai .indd .aep .prproj .xd .fig…
        ├── 03_Export/
        │   ├── Digitale/          png/jpg/mp4/pdf esportati
        │   └── Stampa/            pdf e tif per la tipografia
        └── 99_Archivio/           versioni vecchie (_v1, _old, "copia"), zip
```

Senza film/serie la lavorazione sta direttamente nel cliente, con la data davanti: `Cliente/2026-12_Lavorazione/` (dentro una serie la data non c'è; si cambia con `DATE_PREFIX_IN_SERIES` in `organizer-rules.cjs`).

La cartella `Clienti` di partenza è `~/Documents/Clienti` sul disco di sistema e `Clienti/` nella radice di un disco esterno; si cambia con **Cambia…**. I clienti e i progetti che ci sono già vengono riconosciuti e riempiti, non duplicati.

**Come riconosce un progetto** (ogni progetto riceve un punteggio di sicurezza da 0 a 100):

- **Nomenclatura delle esportazioni**: `Cliente_Titolo_Lavorazione[_PtN][_Formato][_Piattaforma]_VN`, es. `Dplus_Loki_Promonuovastagione_Pt1_9x16_IG_V2` → *Disney+ › Loki › Promonuovastagione*. Parti, formati (1x1, 9x16, 16x9), piattaforme (IG, FB, TT) e versioni dello stesso asset finiscono nello stesso progetto; le versioni vecchie dei file di lavoro vanno in `99_Archivio`. Riconosce anche gli errori più comuni (`D+` → `Dplus`, `Natale_1` → `Pt1`). È il segnale più forte.
- **Rubrica** (nel pannello *Rubrica* di Riorganizza, salvata in `~/Library/Application Support/Fidati/rubrica.json`): contiene già la legenda delle sigle clienti (Dplus → Disney+, DisneyIT → Disney, Uni_Horror → Universal Horror…) e si aggiungono film e serie con i modi in cui li scrivete (es. *OMITB* → Disney+ › Only Murders In The Building, *Vision Quest* → Disney › Marvel). Riconosce le parole anche attaccate o in CamelCase (`VisionQuest`, `Vision_Quest`). A ogni riorganizzazione confermata **impara** da sola clienti e serie nuovi. Niente AI e niente connessione: funziona offline.
- **Metadati dentro i file**: per i nomi anonimi (`IMG_1234.jpg`, `DSC0042.tif`) legge titolo e parole chiave XMP scritti da Photoshop, Illustrator, InDesign, Premiere, Lightroom… e il titolo dei PDF.
- **Cartelle già ordinate**: `Cliente/Serie/Progetto` sul disco o nella cartella Clienti; le serie esistenti si riusano.

- **File collegati**: legge i `.indd`, `.ai`, `.aep`, `.aet` e `.prproj` e trova le immagini, i video e gli altri file che usano.
- **Cartelle pacchetto** (create da "Pacchetto" di InDesign/Illustrator o da "Raccogli file" di After Effects: `Links`, `Document fonts`, `(Footage)`): si spostano intere, senza toccare niente dentro.
- **Cartella di progetto**: la cartella con un nome "vero" più vicina al file (cartelle come `Export`, `Links`, `Immagini`, `Def` vengono saltate). La cartella sopra diventa il cliente.
- **Nome dei file**: `cliente_progetto_….ai`; i file sparsi con lo stesso inizio finiscono insieme.
- **Clienti già presenti** nella cartella Clienti (basta una parola lunga del nome: "arianne" trova *Arianne e Bea*).

**Regola dei file collegati (mista)**: un file di lavoro e i suoi collegamenti restano insieme, nella stessa disposizione, in `02_Lavorazione/<nome>/`; il resto viene smistato nelle sottocartelle.

**Rinomina** (attivabile): secondo la nomenclatura, `Sigla_Titolo_Lavorazione[_Descrizione][_PtN][_Formato][_Piattaforma]_VN.ext`, senza spazi né caratteri speciali e con la versione sempre presente (`_V1` se mancava). Se i file usavano una sigla del titolo (es. OMITB) la mantiene. Se un gruppo di file collegati viene rinominato o spostato, accanto c'è `Fidati - collegamenti e nomi cambiati.txt` con vecchi e nuovi nomi e percorsi, per ricollegarli in InDesign/After Effects/Premiere con "Ricollega".

**Soglia di sicurezza** (predefinita 70%, si cambia con il cursore e viene ricordata): sotto la soglia un progetto non si sposta. Prima di spostare c'è sempre un'**anteprima** dove puoi correggere cliente e progetto, togliere un progetto o aggiungerne uno sotto soglia scrivendo tu i nomi. Alla fine trovi la **lista di smistamento**: i file che non ho saputo collocare, rimasti dove erano, con un suggerimento; scrivi cliente e progetto e premi **Sposta**.

Non vengono mai toccati: progetti di codice (cartelle con `.git`, `package.json`, `node_modules`…), librerie (Foto, Final Cut, Logic…), app, installer, `~/Library`, cartelle nascoste, cartelle escluse e la cartella Clienti stessa. Le cartelle d'origine rimaste vuote vengono tolte (il ripristino le ricrea).

> Se un'app Adobe è aperta te lo segnalo: chiudi i documenti prima di spostarli.

### Cronologia

Ogni spostamento viene registrato **prima** di essere fatto, in due registri separati che restano anche dopo la chiusura dell'app:

- `~/Library/Application Support/Fidati/log/riorganizzazione.jsonl` → ogni file spostato da Riorganizza (e da "Sposta" nella lista di smistamento)
- `~/Library/Application Support/Fidati/log/pulizia.jsonl` → solo i file **scelti a mano** e mandati nel Cestino. Cache e dati di sistema eliminati subito non vengono registrati.

Dalla sezione **Cronologia** rimetti i file nella posizione originale: **uno alla volta**, **selezionati**, **una sessione intera** o **tutto**. Per la pulizia, il file viene ripreso dal Cestino (anche se il Finder l'ha rinominato) e torna nella sua cartella.

Prima di ripristinare ti avviso se il file è stato modificato dopo lo spostamento, se al suo posto c'è già un altro file (viene rimesso con "(ripristinato)" nel nome) o se non si trova più (per esempio Cestino svuotato). Quando una sessione è tutta ripristinata, le cartelle e i `.txt` creati da Fidati vengono tolti. Se l'app si chiude a metà di uno spostamento, al riavvio il registro controlla il disco e si rimette in pari.

> Per riprendere file dal Cestino del disco di sistema serve "Accesso completo al disco".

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

Dalla scheda **Lockup** crei PNG con trasparenza che contengono **logo**, **scritta** (nel font del progetto) e **bollini**, posizionati dentro le *safe area* dei formati social. I lockup finiscono in un **archivio comune a tutti i Mac con Fidati**, diviso per **Cliente › Progetto › Formato › Variante**.

1. **Cliente e progetto**: nella colonna a sinistra, *+ Nuovo cliente* e poi *+ Progetto*.
2. **Materiali del progetto**: carica uno o più **loghi** (PNG con trasparenza o SVG; si possono scegliere più file insieme): sono le varianti del logo, per esempio positivo, negativo, orizzontale, marchio. Il nome viene dal file e si cambia con un clic. Poi il **font** (OTF, TTF, WOFF, WOFF2), la **scritta predefinita** e il suo colore. Valgono per tutti i lockup del progetto.
3. **Nuovo lockup**: l'editor si apre sul 9:16; **il formato si sceglie e si cambia nell'editor**, nella colonna *Formati*. Un lockup ha una versione per ogni formato: testo, logo scelto, bollini e colori sono gli stessi ovunque (cambiati in un formato, cambiano in tutti), posizioni e dimensioni no. Un formato aperto per la prima volta parte dalle regole:
   - **logo** in alto a sinistra, **scritta** in alto a destra, **bollini** in basso a sinistra, ognuno attaccato al suo angolo della safe area;
   - le dimensioni seguono quelle del formato da cui arrivi, in proporzione; se due elementi si sovrappongono o uno non ci sta, si rimpiccioliscono da soli;
   - poi sei libero: scegli quale logo usare, trascini gli elementi, cambi dimensione del logo, dimensione, spaziatura, interlinea, colore e allineamento della scritta, scegli i bollini (nell'ordine in cui li selezioni) e un altro angolo per ciascun elemento. **Nessun elemento può uscire dalla safe area**: trascinato fuori si ferma al bordo, ingrandito troppo non cresce più;
   - in rosso le zone vietate, in giallo quelle in cui la piattaforma può coprire l'immagine (consentite ma segnalate).
4. **Zoom**: pizzico sul trackpad, ⌘ (o ⌥) + rotella, oppure ⌘+ e ⌘−, sempre attorno al puntatore; ⌘0 adatta alla finestra, ⌘1 dimensione reale (100%). I pulsanti sono sopra il disegno. Da ingrandito, **spazio + trascina** (o il tasto centrale del mouse) sposta la vista; i righelli restano fissi ai bordi e seguono zoom e scorrimento.
5. **Allineamento**: clic su un elemento per selezionarlo, ⇧ + clic per selezionarne altri. La barra sopra il disegno allinea a sinistra, al centro, a destra, in alto, al centro, in basso, e distribuisce (con tre elementi). Con un solo elemento selezionato si allinea alla safe area. Le frecce spostano di 1 px (⇧: 10 px).
6. **Righelli e guide**: trascina dal righello in alto o a sinistra per creare una guida; trascinala fuori dal disegno per toglierla. Gli elementi si **agganciano** a guide, bordi della safe area, centro del formato e agli altri elementi (⌥ mentre trascini per non agganciare; si può anche spegnere). Le guide sono di ogni formato e finiscono nel PSD.
7. **Variante**: un lockup ha un nome (es. *Con scritta*, *Senza scritta*, *VM14*). Salvando con un nome nuovo ne crei un altro.
8. **Esporta**: spunta i **formati** da esportare (quelli che apri si spuntano da soli) e scegli cosa: PNG trasparente in più misure (@0.5x, @1x, @2x, @3x e una larghezza su misura) e/o **PSD a 72 dpi**. Il PSD è fatto per lavorarci in Photoshop, **senza nulla di rasterizzato**:
   - **logo e bollini sono oggetti avanzati** con dentro il file originale (SVG come oggetto vettoriale, PNG alla sua risoluzione piena): si ridimensionano senza perdere qualità;
   - **la scritta è un livello di testo modificabile**, nel font del progetto (riconosciuto dal file del font, anche WOFF/WOFF2), con corpo, interlinea, spaziatura, colore e allineamento dell'editor. Per vederla nel font giusto il font va installato sul Mac; all'apertura Photoshop può chiedere di aggiornare i livelli di testo: rispondi *Aggiorna*;
   - i bollini sono in un gruppo, uno per livello; le guide dell'editor diventano guide di Photoshop; in cima c'è il livello *Safe area (riferimento)*, **spento**. *Salva nell'archivio* salva tutti i formati spuntati in una volta; *Scarica* salva i file in una cartella, divisi `Cliente/Progetto/Formato/Variante`.

Nella scheda del progetto ogni lockup è una scheda con tutti i suoi formati: clic sul nome di un formato per vederne l'anteprima, *Modifica* per riaprirlo nell'editor con tutti i formati, *Scarica tutto* per i file di tutti i formati.

I **bollini** sono una libreria comune a tutti i clienti: si importano da *Archivio e bollini* (in basso a sinistra), per esempio dalla cartella `Documenti/Bollini`.

**Formati e safe area** sono in `src/lib/formats.js`, misurati al pixel sulle immagini di riferimento (`Documenti/Social Safe Area`): 9:16 (TikTok/Snapchat/IG, IG Reels D+, TikTok D+), copertina Reels, 4:5, 3:4, copertina YouTube. Per aggiungere un formato basta un oggetto in più con i rettangoli della zona libera.

#### Dove sta l'archivio

Si sceglie in *Archivio e bollini*. La scelta vale per quel Mac (è salvata in `~/Library/Application Support/Fidati Lockup/config.json`).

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
- Riorganizza sposta solo file del disco scelto, fuori da `~/Library`, dalle app, dalle cartelle nascoste ed escluse (`assertMovable` in `electron/organizer.cjs`), e ricontrolla ogni file prima di spostarlo: se è cambiato dopo l'analisi non lo tocca.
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
├── features.json           quali pannelli sono accesi
├── README.md
├── index.html
├── vite.config.js
├── package.json
├── src/                    ── INTERFACCIA (React + Tailwind) ──
│   ├── main.jsx
│   ├── App.jsx             guscio: intestazione, schede, colonna dei dischi
│   ├── index.css           colori e font (blocco @theme di Tailwind 4)
│   ├── panels/             un file per pannello
│   │   ├── index.js        registro dei pannelli (titolo, sottotitolo, colonna dischi…)
│   │   ├── Pulizia.jsx     analisi, gruppi, “Fidati di me”
│   │   ├── Riorganizza.jsx
│   │   ├── Cronologia.jsx
│   │   └── Trasferimento.jsx
│   ├── components/
│   │   ├── GroupCard.jsx   Pulizia: un gruppo con l'elenco delle voci
│   │   ├── ConfirmDialog.jsx
│   │   ├── Sidebar.jsx     scelta del disco e cartelle escluse (comune)
│   │   ├── Organizer.jsx   Riorganizza: impostazioni, anteprima, smistamento
│   │   ├── ProjectCard.jsx Riorganizza: un progetto proposto
│   │   ├── Rubrica.jsx     Riorganizza: clienti, sigle e film/serie
│   │   ├── History.jsx     Cronologia e ripristino
│   │   ├── TransferView.jsx Trasferimento ordinato
│   │   ├── LockupView.jsx  Lockup: clienti, progetti, archivio, impostazioni
│   │   ├── LockupEditor.jsx Lockup: editor, righelli, allineamento, esportazione
│   │   └── UpdateBanner.jsx
│   └── lib/
│       ├── api.js          ponte verso il sistema + dati di esempio
│       ├── formats.js      Lockup: formati, safe area e regole di posizionamento
│       ├── compose.js      Lockup: misura e disegno (anteprima = PNG), più formati
│       ├── arrange.js      Lockup: allineamento e aggancio
│       ├── psd.js          Lockup: PSD con oggetti avanzati e testo modificabile
│       └── format.js       formattazione di byte e percorsi
└── electron/               ── SISTEMA (Node) ──
    ├── main.cjs            finestra, comandi comuni (dischi, cartelle), aggiornamenti
    ├── core.cjs            servizi condivisi: impostazioni, finestra, Cronologia, operazioni in corso
    ├── preload.cjs         funzioni esposte a React (window.fidati)
    ├── features/           un modulo per pannello: registra solo i suoi comandi
    │   ├── index.cjs       elenco dei moduli e lettura di features.json
    │   ├── pulizia.cjs
    │   ├── riorganizza.cjs (con la Rubrica)
    │   ├── cronologia.cjs
    │   ├── trasferimento.cjs
    │   └── lockup.cjs
    ├── scanner.cjs         Pulizia: analisi ed eliminazione (un disco alla volta)
    ├── categories.cjs      Pulizia: gruppi, estensioni, regole Adobe
    ├── disks.cjs           dischi collegati e cartelle proposte
    ├── updater.cjs         aggiornamento da GitHub Releases
    ├── organizer.cjs       Riorganizza: riconoscimento progetti e spostamenti
    ├── organizer-rules.cjs Riorganizza: struttura delle cartelle, estensioni e parole chiave
    ├── rubrica.cjs         Riorganizza: rubrica, sigle e nomenclatura
    ├── metadata.cjs        Riorganizza: titolo e parole chiave XMP, titolo dei PDF
    ├── journal.cjs         Cronologia: registro persistente e ripristino
    ├── transfer.cjs        Trasferimento: struttura, piano e copia
    ├── lockup.cjs          Lockup: archivio (cartella o Supabase)
    ├── fontname.cjs        Lockup: nome PostScript del font (per il testo nel PSD)
    ├── selftest.cjs        test su file finti
    ├── lockup-selftest.cjs test dell'archivio lockup e delle regole
    └── panels-selftest.cjs test dell'architettura a pannelli
```

### Pannelli: accendere, spegnere, togliere

Ogni sezione dell'app è un **pannello** indipendente, con due metà:

- **interfaccia**: una voce in `src/panels/index.js` e i suoi componenti;
- **sistema**: un modulo in `electron/features/<nome>.cjs` che registra solo i suoi comandi.

Quello che serve a più pannelli (dischi, cartelle escluse, impostazioni, registri della Cronologia, il blocco "operazione in corso") sta nel nucleo: `src/App.jsx` ed `electron/core.cjs`. Nessun pannello importa un altro pannello: si coordinano solo per nome (es. la Pulizia non parte mentre è in corso `riorganizza`), quindi uno spento non dà fastidio agli altri.

**Spegnere** un pannello: in `features.json` metti `false`, poi rifai la build (`./fidati.command` lo fa da solo, oppure push su `build`).

```json
{ "pulizia": true, "riorganizza": true, "cronologia": true, "trasferimento": true, "lockup": false }
```

La scheda sparisce e il suo modulo di sistema non viene nemmeno caricato: i suoi comandi non esistono (per Lockup, anche nessun collegamento a Supabase). Un nome assente da `features.json` vale "acceso". I dati restano dove sono: riaccendendolo li ritrovi.

**Togliere del tutto** un pannello: spegnilo, poi cancella la sua voce in `src/panels/index.js` e in `electron/features/index.cjs`, il suo modulo in `electron/features/`, i suoi componenti e la sua chiave in `features.json`. Le funzioni corrispondenti in `electron/preload.cjs` puoi lasciarle o toglierle. `npm test` (in `panels-selftest.cjs`) controlla che i due registri e `features.json` restino allineati.

**Aggiungere** un pannello: una voce in `src/panels/index.js`, un modulo in `electron/features/`, una riga in `electron/features/index.cjs`, una chiave in `features.json`. Ogni pannello riceve dal guscio `active`, `disk`, `disks`, `excludedKey`, `setBusy`, `go(id)` e due punti (`headerSlot`, `footerSlot`) in cui mostrare pulsanti nell'intestazione o una barra in fondo.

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
| Cambiare testi e layout | `src/App.jsx`, `src/panels/` e `src/components/` |
| Spegnere o riaccendere una sezione | `features.json` (vedi [Pannelli](#pannelli-accendere-spegnere-togliere)) |
| Aggiungere un gruppo o un'estensione | `electron/categories.cjs` (`GROUPS`, `EXT_GROUP`) |
| Spostare un gruppo tra verde / arancione / rosso | campo `level` in `GROUPS` |
| Aggiungere una cartella da pulire | `electron/scanner.cjs`: aggiungila all'analisi **e** a `LIBRARY_ALLOWED`, altrimenti il controllo di sicurezza la rifiuta |
| Riconoscere altre cache Adobe | `ADOBE_RE`, `ADOBE_LOG_RE` e `ADOBE_CACHE_DIRS` in `electron/categories.cjs` |
| Riconoscere altre cartelle cloud | `CLOUD_NAME_RE` in `electron/categories.cjs` |
| Cambiare quando un disco non è selezionabile | `whyNot` in `electron/disks.cjs` |
| Cambiare le cartelle di un progetto (00_Brief, 01_Asset…) | `DIRS` in `electron/organizer-rules.cjs` |
| Decidere dove va un tipo di file | `EXT` e `WORDS` in `electron/organizer-rules.cjs`, funzione `subfolderFor` in `electron/organizer.cjs` |
| Cambiare la soglia predefinita | `DEFAULT_THRESHOLD` in `electron/organizer-rules.cjs` |
| Cambiare il formato dei nomi | `newName` dentro `materialize` in `electron/organizer.cjs` |

Dopo ogni modifica a `electron/scanner.cjs`, `organizer.cjs` o `journal.cjs` lancia `./fidati.command test`.

---

## Compatibilità e limiti

- Funziona su Mac **Intel e Apple Silicon**. La versione di macOS minima dipende da Electron: quella indicata in `package.json` richiede un macOS recente. Per un Mac più vecchio abbassa la versione di `electron` in `package.json` (per esempio `^32` per macOS 10.15), elimina `node_modules` e riapri `fidati.command`.
- Avviata da `fidati.command`, la finestra del Terminale resta aperta mentre l'app gira: chiudendola si chiude anche l'app. L'app installata dal `.dmg` non ha questo limite.
- Le cache di sistema in `/Library/Caches` e `/System` richiedono privilegi di amministratore e sono volutamente escluse.
- Si analizza un disco alla volta. Sul disco di sistema si guarda solo la tua cartella Inizio: gli altri utenti del Mac non vengono analizzati.
- I dischi esterni formattati NTFS (Windows) sono di sola lettura su macOS, quindi non selezionabili. I dischi di rete compaiono nell'elenco ma l'analisi può essere lenta.
- I file solo nel cloud (non scaricati) contano 0 byte, perché non occupano spazio sul disco. Eliminare un file in una cartella sincronizzata lo toglie anche dal cloud (resta comunque nel Cestino): per questo quelle cartelle partono escluse.
- La prima analisi di un disco molto pieno può durare qualche minuto.
