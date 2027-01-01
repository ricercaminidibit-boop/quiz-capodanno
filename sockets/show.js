// Conto alla rovescia di mezzanotte, podio finale, reset partita/impostazioni e l'unico
// livello di "Annulla ultima azione".
const { nanoid } = require('nanoid');

module.exports = function registerShowSockets(io, socket, gs) {
  const { db, state, broadcastAll, broadcastPublic } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  onAdmin('admin:undo', () => {
    if (!state.lastSnapshot) return;
    gs.clearAllCatTimers();
    if (state.catRound.historyTimerHandle) clearTimeout(state.catRound.historyTimerHandle);
    db.setState(JSON.parse(JSON.stringify(state.lastSnapshot.db))).write();
    state.round = JSON.parse(JSON.stringify(state.lastSnapshot.round));
    state.catRound = { ...JSON.parse(JSON.stringify(state.lastSnapshot.catRound)), timers: {}, historyTimerHandle: null };
    state.scarsissima = JSON.parse(JSON.stringify(state.lastSnapshot.scarsissima));
    state.podiumVisible = state.lastSnapshot.podiumVisible;
    state.countdown = JSON.parse(JSON.stringify(state.lastSnapshot.countdown));
    state.lastSnapshot = null;
    broadcastAll();
  });

  onAdmin('admin:game:resetScores', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({
      score: 0, correctStreak: 0, wrongStreak: 0, stealBonus: 0, fiftyFiftyBonus: 0, scarsissimaEligible: false
    }).write());
    state.scarsissima = gs.freshScarsissima();
    broadcastAll();
  });

  onAdmin('admin:game:fullReset', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({
      score: 0, correctStreak: 0, wrongStreak: 0, stealBonus: 0, fiftyFiftyBonus: 0, scarsissimaEligible: false
    }).write());
    db.set('categoryGame.usedCategories', []).write();
    db.set('categoryGame.pendingCategory', null).write();
    db.set('categoryGame.pausedSession', null).write();
    gs.clearAllCatTimers();
    state.catRound = gs.freshCatRound();
    state.round = gs.freshRound();
    state.scarsissima = gs.freshScarsissima();
    state.podiumVisible = false;
    state.countdown = { active: false, targetTime: null, token: null };
    broadcastAll();
  });

  onAdmin('admin:settings:update', ({ title, answerTimeLimit } = {}) => {
    if (title) db.set('settings.title', String(title).slice(0, 60)).write();
    if (answerTimeLimit !== undefined) {
      const n = Math.max(0, Math.min(300, Number(answerTimeLimit) || 0));
      db.set('settings.answerTimeLimit', n).write();
    }
    broadcastAll();
  });

  // ---------- Conto alla rovescia di mezzanotte ----------
  onAdmin('admin:countdown:start', ({ targetTime } = {}) => {
    const t = Number(targetTime);
    if (!Number.isFinite(t)) return;
    state.countdown = { active: true, targetTime: t, token: nanoid(6) };
    broadcastPublic();
  });
  onAdmin('admin:countdown:stop', () => {
    state.countdown = { active: false, targetTime: null, token: null };
    broadcastPublic();
  });

  // ---------- Podio finale ----------
  onAdmin('admin:podium:show', () => {
    state.podiumVisible = true;
    broadcastPublic();
  });
  onAdmin('admin:podium:hide', () => {
    state.podiumVisible = false;
    broadcastPublic();
  });
};
