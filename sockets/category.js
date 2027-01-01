// Modalità "ruota delle categorie": spin, scelta del risponditore, risposta multipla/
// aperta/abbinamento, domande a buzzer (canzone/immagine/circuito), griglia "Chi è chi?"
// e il gioco a mappa di Storia e Geografia.
const { nanoid } = require('nanoid');

module.exports = function registerCategorySockets(io, socket, gs) {
  const { db, state, findTeam, broadcastPublic, broadcastAll } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  onAdmin('admin:category:start', () => {
    state.catRound.active = true;
    state.catRound.phase = 'wheelReady';
    broadcastAll();
  });

  onAdmin('admin:category:stop', () => {
    gs.clearAllCatTimers();
    state.catRound = gs.freshCatRound();
    broadcastAll();
  });

  onAdmin('admin:category:spin', () => {
    const remaining = gs.remainingCategories();
    if (!remaining.length) return;
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    state.catRound.categoryKey = pick.key;
    state.catRound.wheelResultIndex = remaining.findIndex(c => c.key === pick.key);
    state.catRound.wheelSpinToken = nanoid(6);
    state.catRound.phase = 'intro';
    state.catRound.responders = {};
    state.catRound.visibility = {};
    state.catRound.queue = gs.shuffleArray(
      db.get('questions').value().filter(q => {
        if (!['multiple', 'open', 'match', 'song', 'grid', 'image', 'circuit'].includes(q.type)) return false;
        const effectiveCategory = q.category || gs.FALLBACK_CATEGORY_BY_TYPE[q.type] || null;
        return effectiveCategory === pick.key;
      }).map(q => q.id)
    );
    state.catRound.currentQuestionId = null;
    state.catRound.teamDeadlines = {};
    state.catRound.submissions = {};
    state.catRound.fiftyFifty = {};
    broadcastAll();
  });

  onAdmin('admin:category:nextQuestion', () => {
    if (state.catRound.phase === 'buzzQuestion' && !state.catRound.buzzDone) return;
    if (!['claiming', 'reveal', 'intro', 'buzzQuestion'].includes(state.catRound.phase)) return;
    gs.advanceCategoryQueue();
  });

  onAdmin('admin:category:revealOptions', () => {
    if (state.catRound.phase !== 'questionTextOnly') return;
    const limitMs = gs.categoryTimeLimitMs(state.catRound.categoryKey);
    const now = Date.now();
    db.get('teams').value().forEach(t => {
      state.catRound.teamDeadlines[t.id] = now + limitMs;
      gs.scheduleCatTimeout(t.id);
    });
    state.catRound.phase = 'question';
    broadcastAll();
  });

  socket.on('player:category:buzz', () => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    if (state.catRound.phase !== 'buzzQuestion' || !state.catRound.buzzerOpen) return;
    if (!state.catRound.openToAll && state.catRound.responders[info.teamId] !== info.playerId) return;
    if (state.catRound.buzzExcluded.includes(info.teamId)) return;
    if (state.catRound.buzzOrder.some(b => b.teamId === info.teamId)) return;
    const team = findTeam(info.teamId);
    if (!team) return;
    state.catRound.buzzOrder.push({ teamId: team.id, teamName: team.name, color: team.color, time: Date.now() });
    state.catRound.buzzerOpen = false;
    state.catRound.songPlaying = false;
    io.to('game').emit('fx:buzz', { teamId: team.id });
    broadcastAll();
  });

  onAdmin('admin:category:buzzJudge', ({ teamId, correct } = {}) => {
    if (state.catRound.phase !== 'buzzQuestion') return;
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (!q) return;
    const team = findTeam(teamId);
    if (!team) return;
    if (correct) {
      gs.awardPoints(teamId, q.points || 10, `Risposta corretta al buzzer: "${q.text ? q.text.slice(0, 80) : ''}"`);
      gs.applyStreakUpdate(teamId, true);
      state.catRound.buzzDone = true;
      state.catRound.buzzerOpen = false;
      state.catRound.songPlaying = false;
      io.to('game').emit('fx:category:answered', { teamId, teamName: team.name, color: team.color, correct: true, halved: false, points: q.points || 10 });
    } else {
      gs.applyStreakUpdate(teamId, false);
      if (!state.catRound.buzzExcluded.includes(teamId)) state.catRound.buzzExcluded.push(teamId);
      state.catRound.buzzOrder = state.catRound.buzzOrder.filter(b => b.teamId !== teamId);
      io.to('game').emit('fx:category:answered', { teamId, teamName: team.name, color: team.color, correct: false, halved: false, points: 0 });
      const remainingTeams = db.get('teams').value().filter(t => !state.catRound.buzzExcluded.includes(t.id));
      if (!remainingTeams.length) {
        state.catRound.buzzDone = true;
        state.catRound.buzzerOpen = false;
        state.catRound.songPlaying = false;
      } else if (q.type === 'song') {
        state.catRound.buzzerOpen = false;
        state.catRound.songPlaying = false;
        state.catRound.songToken = nanoid(6);
      } else {
        state.catRound.buzzerOpen = true;
      }
    }
    broadcastAll();
  });

  // Annulla il buzz di una squadra senza contarlo giusto o sbagliato (nessun punto,
  // nessuno streak, non viene esclusa): il buzzer si riapre subito.
  onAdmin('admin:category:buzzVoid', ({ teamId } = {}) => {
    if (state.catRound.phase !== 'buzzQuestion') return;
    state.catRound.buzzOrder = state.catRound.buzzOrder.filter(b => b.teamId !== teamId);
    state.catRound.buzzerOpen = true;
    broadcastAll();
  });

  // Il conduttore rinuncia: nessuna squadra ha indovinato (o non ha mai buzzato). Rivela la
  // risposta e permette di avanzare, senza assegnare punti a nessuno.
  onAdmin('admin:category:buzzForceReveal', () => {
    if (state.catRound.phase !== 'buzzQuestion' || state.catRound.buzzDone) return;
    // Nessuna squadra ha indovinato: conta come risposta sbagliata (ai fini di "squadra
    // scarsissima") per tutte le squadre che non hanno già sbagliato su questa domanda.
    db.get('teams').value().forEach(t => {
      if (!state.catRound.buzzExcluded.includes(t.id)) gs.applyStreakUpdate(t.id, false);
    });
    state.catRound.buzzDone = true;
    state.catRound.buzzerOpen = false;
    state.catRound.songPlaying = false;
    state.catRound.buzzOrder = [];
    broadcastAll();
  });

  onAdmin('admin:category:gridPlace', ({ r, c, teamId } = {}) => {
    if (state.catRound.phase !== 'grid') return;
    const key = `${r}-${c}`;
    if (state.catRound.gridCells[key]) return;
    const team = findTeam(teamId);
    if (!team) return;
    state.catRound.gridCells[key] = teamId;
    gs.awardPoints(teamId, 1, 'Segnalino piazzato nella griglia "Chi è chi?" (Spettacolo)');
    broadcastAll();
  });

  onAdmin('admin:category:gridClear', ({ r, c } = {}) => {
    if (state.catRound.phase !== 'grid') return;
    const key = `${r}-${c}`;
    const teamId = state.catRound.gridCells[key];
    if (!teamId) return;
    delete state.catRound.gridCells[key];
    gs.awardPoints(teamId, -1, 'Rimozione segnalino griglia (correzione conduttore)');
    broadcastAll();
  });

  onAdmin('admin:category:gridBonus', () => {
    if (state.catRound.phase !== 'grid') return;
    const teams = db.get('teams').value();
    if (!teams.length) return;
    const top = teams.reduce((best, t) => (t.score || 0) > (best.score || 0) ? t : best, teams[0]);
    gs.awardPoints(top.id, 3, 'Bonus finale griglia (+3 alla squadra con più segnalini)');
    io.to('game').emit('fx:category:answered', { teamId: top.id, teamName: top.name, color: top.color, correct: true, halved: false, points: 3 });
    broadcastAll();
  });

  onAdmin('admin:category:gridFinish', () => {
    if (state.catRound.phase !== 'grid') return;
    state.catRound.gridQuestionId = null;
    state.catRound.gridCells = {};
    gs.advanceCategoryQueue();
  });

  onAdmin('admin:category:historyStart', () => {
    if (state.catRound.phase !== 'intro' || !gs.REVEAL_CATEGORIES.has(state.catRound.categoryKey)) return;
    const q = db.get('questions').find(x => x.type === 'history' && x.category === state.catRound.categoryKey).value();
    if (!q) return;
    if (state.catRound.historyTimerHandle) clearTimeout(state.catRound.historyTimerHandle);
    state.catRound.historyQuestionId = q.id;
    state.catRound.historyRevealed = [];
    state.catRound.historyTimerDeadline = null;
    state.catRound.historyTimerRunning = false;
    state.catRound.historyTimerHandle = null;
    state.catRound.phase = 'historyGame';
    broadcastAll();
  });

  onAdmin('admin:category:historyTimerStart', () => {
    if (state.catRound.phase !== 'historyGame' || state.catRound.historyTimerRunning) return;
    const durationMs = 90000;
    state.catRound.historyTimerDeadline = Date.now() + durationMs;
    state.catRound.historyTimerRunning = true;
    if (state.catRound.historyTimerHandle) clearTimeout(state.catRound.historyTimerHandle);
    state.catRound.historyTimerHandle = setTimeout(() => {
      state.catRound.historyTimerRunning = false;
      broadcastAll();
    }, durationMs);
    broadcastAll();
  });

  onAdmin('admin:category:historyReveal', ({ characterId } = {}) => {
    if (state.catRound.phase !== 'historyGame' || !characterId) return;
    const q = state.catRound.historyQuestionId ? db.get('questions').find({ id: state.catRound.historyQuestionId }).value() : null;
    if (!q) return;
    const character = (q.characters || []).find(c => c.id === characterId);
    if (!character || state.catRound.historyRevealed.includes(characterId)) return;
    state.catRound.historyRevealed.push(characterId);
    io.to('game').emit('fx:history:reveal', { name: character.name, imageUrl: character.imageUrl, x: character.x, y: character.y });
    broadcastAll();
  });

  onAdmin('admin:category:historyFinish', () => {
    if (state.catRound.phase !== 'historyGame') return;
    if (state.catRound.historyTimerHandle) clearTimeout(state.catRound.historyTimerHandle);
    state.catRound.historyTimerHandle = null;
    state.catRound.historyTimerRunning = false;
    state.catRound.phase = 'historyScoring';
    broadcastAll();
  });

  onAdmin('admin:category:historyAwardPoints', ({ points } = {}) => {
    if (state.catRound.phase !== 'historyScoring') return;
    const awarded = [];
    const entries = points && typeof points === 'object' ? Object.entries(points) : [];
    entries.forEach(([teamId, n]) => {
      const num = Number(n);
      if (!Number.isFinite(num) || num <= 0) return;
      const team = findTeam(teamId);
      if (!team) return;
      gs.awardPoints(teamId, num, `Storia e Geografia: ${num} personaggio/i indovinato/i`);
      awarded.push({ teamId, teamName: team.name, color: team.color, points: num });
    });
    if (awarded.length) io.to('game').emit('fx:history:pointsAwarded', { awarded });
    gs.advanceCategoryQueue();
  });

  onAdmin('admin:category:forceReveal', () => {
    if (state.catRound.phase !== 'question') return;
    gs.clearAllCatTimers();
    state.catRound.phase = 'reveal';
    broadcastAll();
  });

  onAdmin('admin:category:backToWheel', () => {
    gs.clearAllCatTimers();
    const used = db.get('categoryGame.usedCategories').value() || [];
    if (state.catRound.categoryKey && !used.includes(state.catRound.categoryKey)) {
      db.set('categoryGame.usedCategories', [...used, state.catRound.categoryKey]).write();
    }
    state.catRound.phase = 'wheelReady';
    state.catRound.categoryKey = null;
    state.catRound.currentQuestionId = null;
    state.catRound.queue = [];
    state.catRound.responders = {};
    state.catRound.visibility = {};
    state.catRound.teamDeadlines = {};
    state.catRound.submissions = {};
    broadcastAll();
  });

  onAdmin('admin:category:resetUsed', () => {
    db.set('categoryGame.usedCategories', []).write();
    broadcastAll();
  });

  socket.on('player:category:claim', () => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    if (gs.REVEAL_CATEGORIES.has(state.catRound.categoryKey)) return; // Storia è un gioco di gruppo: nessun "risponditore" da scegliere
    if (state.catRound.openToAll) return; // nessun risponditore da scegliere: risponde chiunque
    if (state.catRound.phase !== 'claiming' && state.catRound.phase !== 'intro') return;
    if (state.catRound.responders[info.teamId]) return;
    state.catRound.responders[info.teamId] = info.playerId;
    if (state.catRound.phase === 'intro') state.catRound.phase = 'claiming';
    broadcastAll();
  });

  socket.on('player:category:answer', ({ optionIndex, answerText, matchOrder } = {}) => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    if (state.catRound.phase !== 'question') return;
    if (!state.catRound.openToAll && state.catRound.responders[info.teamId] !== info.playerId) return;
    if (state.catRound.submissions[info.teamId]) return;
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (!q) return;
    const now = Date.now();
    if (q.type === 'open') {
      const text = String(answerText || '').trim().slice(0, 300);
      if (!text) return;
      state.catRound.submissions[info.teamId] = { answerText: text, correct: null, pointsAwarded: 0, timedOut: false, submittedAt: now, streakApplied: false };
    } else if (q.type === 'match') {
      const order = Array.isArray(matchOrder) ? matchOrder.map(l => String(l || '')) : null;
      if (!order || order.length !== (q.cities || []).length) return;
      const correct = order.length > 0 && order.every((letter, i) => letter === q.correctLetters[i]);
      // Il punteggio, lo sblocco bonus e l'annuncio a schermo si applicano tutti insieme alla
      // rivelazione finale (quando tutte le squadre hanno risposto), non qui: altrimenti chi
      // risponde dopo saprebbe già chi ha indovinato prima che finisca la manche.
      state.catRound.submissions[info.teamId] = { order, correct, timedOut: false, submittedAt: now, resolved: false };
    } else {
      const correct = Number(optionIndex) === q.correctIndex;
      state.catRound.submissions[info.teamId] = { optionIndex: Number(optionIndex), correct, timedOut: false, submittedAt: now, resolved: false };
    }
    if (state.catRound.timers[info.teamId]) { clearTimeout(state.catRound.timers[info.teamId]); delete state.catRound.timers[info.teamId]; }
    let halved = false;
    db.get('teams').value().forEach(t => {
      if (t.id === info.teamId) return;
      if (state.catRound.submissions[t.id]) return;
      const remaining = state.catRound.teamDeadlines[t.id] - now;
      if (remaining > 0) {
        state.catRound.teamDeadlines[t.id] = now + Math.max(500, remaining / 2);
        gs.scheduleCatTimeout(t.id);
        halved = true;
      }
    });
    if (halved) io.to('game').emit('fx:category:halved', {});
    gs.finishCatQuestionIfComplete();
    broadcastAll();
  });

  socket.on('player:category:visibility', ({ hidden } = {}) => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    if (!state.catRound.openToAll && state.catRound.responders[info.teamId] !== info.playerId) return;
    state.catRound.visibility[info.teamId] = { hidden: !!hidden, since: Date.now() };
    broadcastAll();
  });

  // Decide se, in questa (e nelle prossime) manche, rispondere è riservato al dispositivo
  // scelto a inizio manche (comportamento di sempre) oppure aperto a tutti i dispositivi
  // della squadra: conta comunque solo il primo invio/buzz di ciascuna squadra.
  onAdmin('admin:category:setOpenToAll', ({ openToAll } = {}) => {
    state.catRound.openToAll = !!openToAll;
    broadcastAll();
  });

  onAdmin('admin:category:song:play', () => {
    state.catRound.songPlaying = true;
    if (state.catRound.phase === 'buzzQuestion' && !state.catRound.buzzDone) state.catRound.buzzerOpen = true;
    broadcastPublic();
  });

  onAdmin('admin:category:song:pause', () => {
    state.catRound.songPlaying = false;
    broadcastPublic();
  });

  onAdmin('admin:category:song:stop', () => {
    state.catRound.songPlaying = false;
    state.catRound.songToken = nanoid(6);
    broadcastPublic();
  });

  onAdmin('admin:category:judgeOpen', ({ teamId, correct } = {}) => {
    if (state.catRound.phase !== 'reveal') return;
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (!q || q.type !== 'open') return;
    const sub = state.catRound.submissions[teamId];
    if (!sub) return;
    const team = findTeam(teamId);
    if (!team) return;
    const prevAwarded = sub.pointsAwarded || 0;
    const newAwarded = correct ? (q.points || 10) : 0;
    if (newAwarded !== prevAwarded) {
      gs.awardPoints(teamId, newAwarded - prevAwarded, `Domanda aperta giudicata ${correct ? 'corretta' : 'sbagliata'}: "${q.text ? q.text.slice(0, 80) : ''}"`);
    }
    sub.correct = !!correct;
    sub.pointsAwarded = newAwarded;
    if (!sub.streakApplied) {
      sub.streakApplied = true;
      gs.applyStreakUpdate(teamId, !!correct);
    }
    io.to('game').emit('fx:category:answered', {
      teamId, teamName: team.name, color: team.color,
      correct: !!correct, halved: false, points: newAwarded
    });
    broadcastAll();
  });
};
