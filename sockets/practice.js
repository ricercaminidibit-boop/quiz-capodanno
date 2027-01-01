// Modalità "Prova generale": il conduttore può fare una prova completa (punteggi finti,
// domande di test, reset) sullo stesso sito vero, senza nessun rischio per i dati reali.
// All'ingresso si cattura un unico snapshot di tutto lo stato; all'uscita si ripristina
// esattamente quello snapshot, cancellando ogni traccia della prova. Mentre la prova è
// attiva, schermo grande / telefoni / pannello mostrano un avviso ben visibile, così
// nessuno scambia la prova per il gioco vero.

module.exports = function registerPracticeSockets(io, socket, gs) {
  const { state, broadcastAll } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  onAdmin('admin:practice:enter', () => {
    if (state.practiceMode) return; // già in prova: non sovrascrivere lo snapshot del gioco vero
    state.practiceSnapshot = gs.captureSnapshot();
    state.practiceMode = true;
    // Niente annulla che possa "uscire" dalla prova alla cieca: l'uscita esplicita è l'unica via.
    state.undoStack = [];
    broadcastAll();
  });

  onAdmin('admin:practice:exit', () => {
    if (!state.practiceMode || !state.practiceSnapshot) return;
    gs.applySnapshot(state.practiceSnapshot);
    state.practiceMode = false;
    state.practiceSnapshot = null;
    state.undoStack = [];
    broadcastAll();
  });
};
