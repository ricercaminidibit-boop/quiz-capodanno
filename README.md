# 🎉 Quiz di Capodanno

Un gioco a quiz in stile "Sarabanda" per la serata di Capodanno: buzzer in tempo reale dal telefono, schermo grande con domande e animazioni, ruota della fortuna, domande con immagini e canzoni, punteggi di squadra in diretta.

Gira interamente **in locale sul tuo computer**, senza bisogno di internet durante la festa (basta la rete WiFi di casa) e senza che nessuno debba creare un account.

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

## 6. Consigli pratici

- **Prova tutto qualche giorno prima**: crea qualche domanda di prova, collega un telefono, verifica che il buzzer funzioni e che l'audio delle canzoni parta bene.
- Se un telefono si blocca o il browser si ricarica, il partecipante ritrova automaticamente la sua squadra e il punteggio: basta riaprire lo stesso link.
- Se il gioco rallenta con molti ospiti connessi, chiudi altre app pesanti sul computer che fa da server.
- I punteggi e le domande vengono salvati automaticamente in `data/db.json`: anche se riavvii il server a metà serata, non perdi nulla.
- Se uno smartphone non si collega, controlla che sia sulla **stessa rete WiFi** del computer (non 4G/5G) e riprova a scansionare il QR.

Buon Capodanno! 🥂🎆
