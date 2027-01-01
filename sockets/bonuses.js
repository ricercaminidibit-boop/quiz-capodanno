// Bonus/malus: "ruba un punto" (bersaglio sempre il leader), 50:50, scartare un bonus
// senza usarlo, e l'avvio della ruota "squadra scarsissima".
module.exports = function registerBonusSockets(io, socket, gs) {
  const { db, state, findTeam, broadcastAll } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  onAdmin('admin:scarsissima:start', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !team.scarsissimaEligible || state.scarsissima.active) return;
    gs.triggerScarsissima(teamId);
  });

  onAdmin('admin:bonus:steal', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !(team.stealBonus > 0)) return;
    // Il furto colpisce sempre la squadra in testa alla classifica (mai una scelta manuale).
    const target = gs.leaderOtherThan(teamId);
    if (!target) return;
    db.get('teams').find({ id: team.id }).assign({ stealBonus: team.stealBonus - 1 }).write();
    gs.awardPoints(team.id, 1, 'Bonus "Ruba un punto" usato');
    gs.awardPoints(target.id, -1, `Punto rubato da ${team.name} (bonus "Ruba un punto")`);
    io.to('game').emit('fx:bonusUsed', { type: 'steal', teamId: team.id, teamName: team.name, color: team.color, targetTeamId: target.id, targetTeamName: target.name });
    broadcastAll();
  });

  onAdmin('admin:bonus:discard', ({ teamId, bonusType } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    if (bonusType === 'steal' && team.stealBonus > 0) {
      db.get('teams').find({ id: teamId }).assign({ stealBonus: team.stealBonus - 1 }).write();
      broadcastAll();
    } else if (bonusType === 'fiftyfifty' && team.fiftyFiftyBonus > 0) {
      db.get('teams').find({ id: teamId }).assign({ fiftyFiftyBonus: team.fiftyFiftyBonus - 1 }).write();
      broadcastAll();
    }
  });

  onAdmin('admin:bonus:fiftyFifty', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !(team.fiftyFiftyBonus > 0)) return;
    if (state.catRound.phase !== 'question') return;
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (!q || q.type !== 'multiple' || !Array.isArray(q.options)) return;
    if (state.catRound.submissions[teamId]) return;
    if (state.catRound.fiftyFifty[teamId]) return;
    const wrongIndices = q.options.map((_, i) => i).filter(i => i !== q.correctIndex);
    const eliminated = gs.shuffleArray(wrongIndices).slice(0, 2);
    state.catRound.fiftyFifty[teamId] = eliminated;
    db.get('teams').find({ id: teamId }).assign({ fiftyFiftyBonus: team.fiftyFiftyBonus - 1 }).write();
    io.to('game').emit('fx:bonusUsed', { type: 'fiftyfifty', teamId: team.id, teamName: team.name, color: team.color });
    broadcastAll();
  });
};
