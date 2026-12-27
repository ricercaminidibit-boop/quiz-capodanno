# 🎉 Quiz di Capodanno

Un gioco a quiz in stile "Sarabanda" per la serata di Capodanno: buzzer in tempo reale dal telefono, schermo grande con domande e animazioni, ruota della fortuna, domande con immagini e canzoni, punteggi di squadra in diretta.

Non serve mai creare un account: né a te né agli ospiti. Puoi usarlo in due modi:
- **In locale sul tuo computer** (capitoli 1-6 qui sotto): nessun bisogno di internet durante la festa, basta la rete WiFi di casa.
- **Online su un hosting gratuito** (capitolo 7): un link vero, raggiungibile da chiunque anche senza essere sulla stessa rete WiFi.

## 1. Requisiti

- Un computer (Windows, Mac o Linux) collegato alla rete WiFi di casa.
- [Node.js](https://nodejs.org/) versione 18 o superiore installato su quel computer (scaricalo dal sito, versione "LTS").

## 2. Installazione (da fare una volta sola, anche giorni prima)

Apri il Terminale (Mac/Linux) o il Prompt dei comandi/PowerShell (Windows), spostati nella cartella del progetto e lancia:

```bash
npm install
```

Questo scarica le librerie necessarie (richiede internet solo questa volta).

## 3. Avvio la sera della festa

Dalla cartella del progetto:

```bash
npm start
```

Il terminale mostrerà qualcosa come:

```
Apri da altri dispositivi: http://192.168.1.23:3000
Su questo computer: http://localhost:3000
```

Tieni il terminale aperto per tutta la durata del gioco: è il "cervello" del quiz.

## 4. Collegare i dispositivi

Tutti i dispositivi (il tuo computer, lo schermo/TV, i telefoni degli ospiti) **devono essere sulla stessa rete WiFi**.

1. Sul computer apri `http://localhost:3000` (o l'indirizzo mostrato nel terminale): è la pagina principale con i link e un QR code.
2. **Schermo grande**: su un computer/TV/proiettore collegato, apri il link "Schermo Grande" (`/display`). Clicca una volta il pulsante "Avvia schermo" per attivare audio e animazioni.
3. **Pannello conduttore**: sul tuo telefono o tablet, apri "Pannello Conduttore" (`/admin`). È la postazione da cui gestisci tutto il gioco.
4. **Partecipanti**: fai scansionare agli ospiti il QR code mostrato nella pagina principale o sullo schermo grande (oppure fagli digitare l'indirizzo `/player`). Ogni ospite inserisce il proprio nome e sceglie/crea una squadra.

### 4.1 Installarlo come app (facoltativo, consigliato)

Ogni pagina può essere "installata" come una vera app, senza passare da App Store/Play Store:

- **Sul telefono di un ospite**, dopo aver aperto la pagina `/player`: su Android, Chrome mostra un banner "Aggiungi a schermata Home" (o menu ⋮ → "Installa app"); su iPhone, dal menu Condividi di Safari scegli "Aggiungi alla schermata Home". Da quel momento hanno un'icona come un'app vera, che si apre a schermo intero.
- **Sul tuo telefono/tablet**, fai lo stesso con `/admin` per avere il pannello conduttore a portata di tocco.
- **Sul computer/TV collegato allo schermo grande**, apri `/display` e installala allo stesso modo (su Chrome desktop: icona di installazione nella barra degli indirizzi), oppure lascia semplicemente la pagina a schermo intero nel browser (F11 su Windows/Linux, Cmd+Ctrl+F su Mac).

Non è obbligatorio: funziona perfettamente anche solo aprendo i link nel browser.

## 5. Come si gioca (dal Pannello Conduttore)

**Tab "Domande"**: prepara in anticipo la tua banca di domande.
- *Classica*: solo testo + risposta.
- *Indovina la canzone*: carica un file audio (mp3/wav/ogg/m4a), parte sullo schermo grande.
- *Indovina l'immagine*: carica una foto, appare sfocata e si rivela gradualmente.

**Tab "Controllo"**: la regia della partita.
1. Scegli una domanda dal menu e premi "Carica".
2. Leggi la domanda ad alta voce, poi premi **"Apri Buzzer"**.
3. Il primo che preme il buzzer sul telefono blocca gli altri e appare in grande sullo schermo.
4. Premi **"Corretto"** (assegna i punti e rivela la risposta) o **"Sbagliato"** (riapre il buzzer per le altre squadre).
5. Per un'immagine, trascina lo slider per rivelarla un po' alla volta. Per una canzone, usa Play/Pausa/Stop.

**Tab "Squadre"**: crea le squadre, assegna punti manualmente, azzera i punteggi, controlla chi è collegato.

**Tab "Ruota"**: personalizza gli spicchi (punti bonus/malus, sorprese) e falla girare sullo schermo in qualsiasi momento, poi assegna il risultato a una squadra.

**Tab "Mezzanotte"**: scegli data e ora esatte della mezzanotte e premi "Avvia conto alla rovescia". Sullo schermo grande parte un countdown enorme che, allo scadere, si trasforma in una scritta "BUON ANNO!" con fuochi d'artificio e confetti a ripetizione. "Ferma" lo interrompe in qualsiasi momento.

**Podio finale**: nel tab "Controllo", il pulsante "🏆 Mostra Podio Finale" mostra sullo schermo grande la classifica finale a podio (oro/argento/bronzo) con le altre squadre a seguire. "Nascondi Podio" torna al gioco normale.

**Timer di risposta**: sempre nel tab "Controllo", puoi impostare un numero di secondi entro cui una squadra deve rispondere dopo aver premuto il buzzer (0 = nessun limite). Allo scadere del tempo la squadra viene automaticamente segnata come "sbagliato" e il buzzer si riapre per le altre, con una barra visibile sullo schermo grande che mostra il tempo rimanente.

**Modifica ed esporta domande**: nel tab "Domande", l'icona ✎ accanto a ogni domanda la carica nel form per modificarla (il pulsante diventa "Salva modifiche"). "Esporta JSON" scarica tutta la banca domande in un file da conservare o condividere; "Importa JSON" la ricarica (utile per prepararla al computer e portarla pronta alla festa, o per condividerla con chi ti aiuta a organizzare).

### 5.1 Modalità Categorie (ruota + risposta multipla a squadre)

Una modalità alternativa al classico buzzer, pensata per round a risposta multipla con tutte le squadre che rispondono insieme.

**Preparare le domande**: nel tab "Domande", scegli il tipo "🧩 Risposta multipla (modalità Categorie)". Scegli la categoria (Lingue, Cultura Generale, Musica, Logica, Scienza — ognuna con un colore pastello dedicato), scrivi 2-6 opzioni e seleziona con il pallino quella corretta.

**Come funziona in gioco**:
1. Nel tab "🧩 Categorie", premi **"Avvia Modalità Categorie"**, poi **"Gira la ruota"**: sullo schermo grande appare una ruota con le categorie non ancora giocate, che gira e si ferma su una a caso.
2. Ogni squadra, su un telefono a scelta, tocca **"Rispondo io!"**: il primo che tocca diventa il "telefono designato" per tutte le domande di quella categoria. Gli altri compagni vedono solo "sta rispondendo per voi".
3. Premi **"Prima domanda"**: la domanda e le opzioni appaiono sullo schermo grande e sul telefono del risponditore (90 secondi per rispondere, 180 per la categoria Logica). Il risponditore sceglie un'opzione e deve premere **"Conferma risposta"**: una volta inviata non si può più cambiare.
4. Appena una squadra invia la risposta, il tempo rimanente delle squadre che non hanno ancora risposto si dimezza (con un effetto sonoro e visivo sullo schermo) — e si dimezza di nuovo a ogni nuovo invio, così le ultime squadre sono sotto pressione crescente.
5. Quando tutte hanno risposto (o il tempo è scaduto), oppure premendo **"Forza rivelazione"**, si vede chi ha risposto giusto. Premi **"Prossima domanda"** per continuare, finché la categoria non è esaurita: si torna alla ruota, con quella categoria rimossa per il resto della partita (a meno di premere "Reset categorie usate" per una nuova partita).

Il pannello mostra anche, solo al conduttore, se il telefono di un risponditore ha lasciato l'app durante una domanda (⚠️), utile per accorgersi di eventuali tentativi di barare — non blocca nulla, è solo un'informazione per te.

## 6. Consigli pratici

- **Prova tutto qualche giorno prima**: crea qualche domanda di prova, collega un telefono, verifica che il buzzer funzioni e che l'audio delle canzoni parta bene.
- Se un telefono si blocca o il browser si ricarica, il partecipante ritrova automaticamente la sua squadra e il punteggio: basta riaprire lo stesso link.
- Se il gioco rallenta con molti ospiti connessi, chiudi altre app pesanti sul computer che fa da server.
- I punteggi e le domande vengono salvati automaticamente in `data/db.json`: anche se riavvii il server a metà serata, non perdi nulla.
- Se uno smartphone non si collega, controlla che sia sulla **stessa rete WiFi** del computer (non 4G/5G) e riprova a scansionare il QR.

## 7. Metterlo online gratis (opzionale)

Se vuoi un link vero, sempre raggiungibile da internet (utile se qualche ospite non è sulla tua rete WiFi, o se vuoi giocare da remoto), puoi ospitarlo gratis su **Render.com**. Serve solo un account GitHub (quello dove ti ho già pubblicato il codice) e un account Render — entrambi gratuiti.

**Avviso sul piano gratuito**: Render può riavviare il servizio da solo se resta inattivo per un po'. Un riavvio pulisce il disco e farebbe perdere punteggi/domande/immagini caricate. Per questo ho aggiunto una funzione di **Backup di sicurezza** (vedi sotto): scarica un backup completo ogni tanto durante la preparazione e tienilo pronto, così in caso di problemi lo ripristini in pochi secondi. Se preferisci zero rischi, l'uso in locale (capitoli 1-6) resta sempre la soluzione più affidabile.

### 7.1 Creare il servizio su Render

1. Vai su [render.com](https://render.com) e crea un account gratuito (puoi registrarti con GitHub).
2. Nella dashboard premi **New +** → **Web Service**.
3. Collega il tuo account GitHub e scegli il repository `quiz-capodanno`.
4. Imposta:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
5. Prima di confermare, apri **Advanced** → **Environment Variables** e aggiungi:
   - `ADMIN_PASSWORD` = una password a tua scelta (es. `Capodanno2027!`) — **protegge il Pannello Conduttore**, così solo tu puoi controllare il gioco anche se il link è pubblico.
6. Premi **Create Web Service** e aspetta che il deploy finisca (qualche minuto). Render ti darà un indirizzo tipo `https://quiz-capodanno-xxxx.onrender.com`.
7. Torna in **Environment Variables**, aggiungi una seconda variabile:
   - `PUBLIC_URL` = l'indirizzo che ti ha dato Render (es. `https://quiz-capodanno-xxxx.onrender.com`, **senza** la barra finale).
8. Salva: Render farà un redeploy automatico. Da questo momento i QR code e i link mostrati nel sito puntano all'indirizzo pubblico invece che alla rete locale.

### 7.2 Usarlo il giorno della festa

- Apri `https://quiz-capodanno-xxxx.onrender.com` da qualunque dispositivo: funziona anche in 4G/5G, non serve più la stessa rete WiFi.
- Il **Pannello Conduttore** (`/admin`) ora chiede la password che hai impostato in `ADMIN_PASSWORD`: inseriscila una volta, resta valida per tutta la sessione del browser.
- **Prima della festa**, apri il Pannello Conduttore, tab "Controllo", e premi **"⬇️ Scarica backup completo"** una volta che hai caricato tutte le domande/immagini/canzoni: tieni il file al sicuro (es. sul telefono).
- **Se qualcosa va storto** durante la festa (punteggi o domande spariti dopo un riavvio), vai sempre nel tab "Controllo" → **"⬆️ Ripristina da backup"**, scegli il file scaricato: tutto torna come prima in pochi secondi.
- Il piano gratuito di Render si "addormenta" dopo 15 minuti senza richieste e il primo accesso successivo può richiedere 30-60 secondi per svegliarsi: aprilo tu qualche minuto prima che arrivino gli ospiti.

### 7.3 Tornare al solo uso locale

Se preferisci evitare del tutto il rischio del piano gratuito, nessun problema: ignora questo capitolo e usa il sito in locale come descritto nei capitoli 1-6. Puoi anche fare entrambe le cose (provarlo online, ma tenere il computer locale pronto come piano B).

### 7.4 Provare il sito online con tanti partecipanti insieme

Prima della festa puoi verificare che il sito regga bene con tanti ospiti connessi insieme. Nella cartella del progetto sul tuo Mac (quella dove hai fatto `git clone`/`npm install`):

```bash
node load-test.js https://quiz-capodanno-xxxx.onrender.com LaTuaAdminPassword 40
```

(sostituisci l'indirizzo con il tuo, la password con quella di `ADMIN_PASSWORD`, e `40` con quante persone vuoi simulare). Lo script crea squadre e partecipanti finti, li fa collegare tutti insieme e premere il buzzer nello stesso istante, controlla che il server risponda bene, poi **cancella da solo** tutto ciò che ha creato: non lascia residui nei tuoi dati veri.

⚠️ **Prima di lanciarlo, scarica comunque un backup** dal Pannello Conduttore (tab Controllo → "⬇️ Scarica backup completo") come rete di sicurezza — lo script pulisce dopo di sé, ma un backup fresco costa 10 secondi e ti mette al riparo da qualunque imprevisto.

## 8. Ricevere aggiornamenti futuri

Se in futuro vengono fatte altre modifiche al codice (pubblicate su GitHub), la tua copia **online su Render** si aggiorna da sola in automatico ad ogni push. La tua copia **in locale sul Mac**, invece, va aggiornata a mano: nella cartella del progetto lancia

```bash
git pull
npm install
```

Il secondo comando serve solo quando cambiano le librerie usate (raro); il primo va sempre dato per scaricare le ultime modifiche. Se il server era avviato, fermalo (`Ctrl+C` nel terminale) e rilancialo con `npm start` dopo l'aggiornamento.

Buon Capodanno! 🥂🎆
