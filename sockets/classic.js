// Round classico a buzzer (singola domanda alla volta, una squadra buzza, il conduttore
// giudica) e la vecchia ruota punti generica (prototipo non più usato dalla modalità
// categorie, ma tenuto per compatibilità con backup più vecchi).
const { nanoid } = require('nanoid');

module.exports = function registerClassicSockets(io, socket, gs) {
  const { db, state, findTeam, broadcastPublic, broadcastAll, clearAnswerTimer, currentQuestion, markWrong } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  socket.on('player:buzz', () => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    if (!state.round.buzzerOpen) return;
    if (state.round.excludedTeams.includes(info.teamId)) return;
    if (state.round.buzzOrder.some(b => b.teamId === info.teamId)) return;

    const team = findTeam(info.teamId);
    if (!team) return;
    const player = db.get('players').find({ id: info.playerId }).value();

    state.round.buzzOrder.push({
      teamId: team.id,
      teamName: team.name,
      color: team.color,
      playerName: player ? player.name : '',
      time: Date.now()
    });
    state.round.buzzerOpen = false;

    const limitSeconds = Number(db.get('settings.answerTimeLimit').value()) || 0;
    if (limitSeconds > 0) {
      const token = nanoid(6);
      state.round.timerToken = token;
      state.round.answerDeadline = Date.now() + limitSeconds * 1000;
      setTimeout(() => {
        if (state.round.timerToken !== token) return; // superseded or already resolved
        if (!state.round.buzzOrder[0] || state.round.buzzOrder[0].teamId !== team.id) return;
        markWrong(team.id, true);
      }, limitSeconds * 1000);
    } else {
      state.round.answerDeadline = null;
      state.round.timerToken = null;
    }

    broadcastPublic();
    io.to('game').emit('fx:buzz', { teamId: team.id, teamName: team.name, color: team.color });
  });

  onAdmin('admin:question:select', ({ id } = {}) => {
    const q = db.get('questions').find({ id }).value();
    if (!q) return;
    state.round = gs.freshRound();
    state.round.phase = 'question';
    state.round.currentQuestionId = id;
    broadcastAll();
  });

  onAdmin('admin:buzzer:open', () => {
    state.round.buzzerOpen = true;
    broadcastPublic();
  });
  onAdmin('admin:buzzer:close', () => {
    state.round.buzzerOpen = false;
    broadcastPublic();
  });
  onAdmin('admin:buzzer:reset', () => {
    state.round.buzzOrder = [];
    state.round.excludedTeams = [];
    state.round.buzzerOpen = false;
    clearAnswerTimer();
    broadcastPublic();
  });

  onAdmin('admin:answer:correct', ({ teamId } = {}) => {
    const q = currentQuestion();
    const team = findTeam(teamId);
    if (!team) return;
    const points = q ? q.points : 10;
    gs.awardPoints(teamId, points, `Risposta corretta al buzzer: "${q && q.text ? q.text.slice(0, 80) : ''}"`);
    state.round.phase = 'reveal';
    state.round.revealed = true;
    state.round.buzzerOpen = false;
    clearAnswerTimer();
    gs.applyStreakUpdate(teamId, true);
    broadcastAll();
    io.to('game').emit('fx:correct', { teamId, teamName: team.name, color: team.color, points });
  });

  onAdmin('admin:answer:wrong', ({ teamId } = {}) => {
    markWrong(teamId, false);
  });

  // Annulla il buzz di una squadra senza contarlo giusto o sbagliato (nessun punto,
  // nessuno streak): il buzzer si riapre subito per tutti.
  onAdmin('admin:answer:void', ({ teamId } = {}) => {
    state.round.buzzOrder = state.round.buzzOrder.filter(b => b.teamId !== teamId);
    state.round.buzzerOpen = true;
    clearAnswerTimer();
    broadcastPublic();
  });

  onAdmin('admin:answer:reveal', () => {
    clearAnswerTimer();
    state.round.revealed = true;
    state.round.phase = 'reveal';
    state.round.buzzerOpen = false;
    broadcastPublic();
  });

  onAdmin('admin:phase:lobby', () => {
    state.round = gs.freshRound();
    broadcastAll();
  });

  onAdmin('admin:image:revealStep', ({ step } = {}) => {
    state.round.imageRevealStep = Math.max(0, Math.min(5, Number(step) || 0));
    broadcastPublic();
  });

  onAdmin('admin:song:play', () => {
    state.round.songPlaying = true;
    state.round.songToken = state.round.songToken || nanoid(6);
    broadcastPublic();
  });
  onAdmin('admin:song:pause', () => {
    state.round.songPlaying = false;
    broadcastPublic();
  });
  onAdmin('admin:song:stop', () => {
    state.round.songPlaying = false;
    state.round.songToken = nanoid(6);
    broadcastPublic();
  });

  // ---------- Vecchia ruota punti (prototipo, non più usato dalla modalità categorie) ----------
  onAdmin('admin:wheel:update', ({ segments } = {}) => {
    if (!Array.isArray(segments) || !segments.length) return;
    const clean = segments.slice(0, 16).map((s, i) => ({
      id: s.id || nanoid(6),
      label: String(s.label || '').slice(0, 40) || `Spicchio ${i + 1}`,
      color: /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : gs.COLORS[i % gs.COLORS.length],
      points: Number.isFinite(s.points) ? s.points : 0
    }));
    db.set('wheel.segments', clean).write();
    broadcastAll();
  });

  onAdmin('admin:wheel:spin', () => {
    const segments = db.get('wheel.segments').value();
    if (!segments.length) return;
    const resultIndex = Math.floor(Math.random() * segments.length);
    state.round.wheel = { spinning: true, resultIndex, spinToken: nanoid(6) };
    broadcastPublic();
    setTimeout(() => {
      state.round.wheel.spinning = false;
      broadcastPublic();
      io.to('game').emit('fx:wheelResult', { segment: segments[resultIndex] });
    }, 5200);
  });

  onAdmin('admin:wheel:applyPoints', ({ teamId, points } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    gs.awardPoints(teamId, Number(points || 0), 'Ruota punti');
    broadcastAll();
  });
};
