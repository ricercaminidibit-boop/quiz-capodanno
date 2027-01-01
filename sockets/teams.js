// Squadre, partecipanti ed estrazione a sorpresa (roster): creazione/eliminazione/rinomina
// squadre, join libero di un giocatore, ed estrarre-un-nome-dalla-lista-preimpostata.
const { nanoid } = require('nanoid');

module.exports = function registerTeamSockets(io, socket, gs) {
  const { db, state, findTeam, broadcastAll } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  socket.on('player:join', ({ name, teamId, newTeamName, color, playerId } = {}) => {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return;

    let team = teamId ? findTeam(teamId) : null;
    if (!team && newTeamName) {
      const teamName = String(newTeamName).trim().slice(0, 30);
      if (!teamName) return;
      team = {
        id: nanoid(8),
        name: teamName,
        color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : gs.COLORS[db.get('teams').size().value() % gs.COLORS.length],
        score: 0,
        createdAt: Date.now()
      };
      db.get('teams').push(team).write();
    }
    if (!team) return;

    let player = playerId ? db.get('players').find({ id: playerId }).value() : null;
    if (player) {
      db.get('players').find({ id: player.id }).assign({ name, teamId: team.id }).write();
      player = db.get('players').find({ id: player.id }).value();
    } else {
      player = { id: nanoid(10), name, teamId: team.id, createdAt: Date.now() };
      db.get('players').push(player).write();
    }

    state.connectedPlayers.set(socket.id, { playerId: player.id, teamId: team.id });
    socket.data.playerId = player.id;
    socket.join('players');

    socket.emit('player:session', { playerId: player.id, name: player.name, teamId: team.id });
    broadcastAll();
  });

  onAdmin('admin:team:create', ({ name, color } = {}) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    const team = {
      id: nanoid(8),
      name,
      color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : gs.COLORS[db.get('teams').size().value() % gs.COLORS.length],
      score: 0,
      createdAt: Date.now()
    };
    db.get('teams').push(team).write();
    broadcastAll();
  });

  onAdmin('admin:team:delete', ({ teamId } = {}) => {
    db.get('teams').remove({ id: teamId }).write();
    db.get('players').remove({ teamId }).write();
    db.get('roster').remove({ teamId }).write();
    state.round.buzzOrder = state.round.buzzOrder.filter(b => b.teamId !== teamId);
    state.round.excludedTeams = state.round.excludedTeams.filter(id => id !== teamId);
    broadcastAll();
  });

  onAdmin('admin:player:delete', ({ playerId } = {}) => {
    db.get('players').remove({ id: playerId }).write();
    const roster = db.get('roster').value();
    const entry = roster.find(r => r.claimedPlayerId === playerId);
    if (entry) entry.claimedPlayerId = null;
    db.set('roster', roster).write();
    broadcastAll();
  });

  onAdmin('admin:team:score', ({ teamId, delta } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    gs.awardPoints(teamId, Number(delta || 0), 'Modifica manuale del conduttore');
    broadcastAll();
  });

  onAdmin('admin:team:rename', ({ teamId, name } = {}) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    db.get('teams').find({ id: teamId }).assign({ name }).write();
    broadcastAll();
  });

  // ---------- Estrazione a sorpresa (elenco nomi preimpostato) ----------
  // Due modalità:
  // - 'fixed' (pilotata): il conduttore decide in anticipo la squadra di ogni nome; l'unica
  //   sorpresa è l'ordine (mischiato) in cui i nomi appaiono nella lista.
  // - 'random' (davvero casuale): il conduttore scrive solo i nomi, senza squadra. La squadra
  //   viene estratta per davvero nel momento in cui la persona sceglie il proprio nome,
  //   scegliendo a sorte tra le squadre con meno persone finora assegnate (per restare
  //   equilibrate, come mazzi di carte distribuiti uno a testa, ma senza nessuna scelta umana).
  onAdmin('admin:roster:set', ({ entries, mode } = {}) => {
    if (!Array.isArray(entries)) return;
    const rosterMode = mode === 'random' ? 'random' : 'fixed';
    const existing = db.get('roster').value();
    let next;
    if (rosterMode === 'fixed') {
      const existingByKey = new Map(existing.map(r => [r.name + '::' + r.teamId, r]));
      next = entries.map(({ name, teamId }) => {
        name = String(name || '').trim().slice(0, 40);
        if (!name || !teamId || !findTeam(teamId)) return null;
        const key = name + '::' + teamId;
        return existingByKey.get(key) || { id: nanoid(8), name, teamId, claimedPlayerId: null };
      }).filter(Boolean);
    } else {
      // In modalità casuale non c'è una chiave team a cui agganciarsi: si riusa una voce
      // esistente con lo stesso nome (se c'era) così chi ha già scelto non perde la squadra
      // già estratta risalvando l'elenco (es. aggiungendo altri nomi a serata iniziata).
      const existingByName = new Map(existing.map(r => [r.name, r]));
      next = entries.map(({ name }) => {
        name = String(name || '').trim().slice(0, 40);
        if (!name) return null;
        return existingByName.get(name) || { id: nanoid(8), name, teamId: null, claimedPlayerId: null };
      }).filter(Boolean);
    }
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    db.set('roster', next).write();
    db.set('settings.rosterEnabled', true).write();
    db.set('settings.rosterMode', rosterMode).write();
    broadcastAll();
  });

  onAdmin('admin:roster:clear', () => {
    db.set('settings.rosterEnabled', false).write();
    broadcastAll();
  });

  // Riattiva l'elenco già salvato senza doverlo riscrivere: utile per passare avanti e
  // indietro tra "ingresso libero" ed "elenco pronto" più volte nella stessa serata.
  onAdmin('admin:roster:enable', () => {
    db.set('settings.rosterEnabled', true).write();
    broadcastAll();
  });

  // Tra le squadre con il minor numero di persone già estratte (in modalità casuale), ne
  // sceglie una a caso: così il risultato resta imprevedibile ma le squadre restano bilanciate.
  function pickBalancedTeam() {
    const teams = db.get('teams').value();
    if (!teams.length) return null;
    const roster = db.get('roster').value();
    const counts = new Map(teams.map(t => [t.id, 0]));
    roster.forEach(r => { if (r.teamId && counts.has(r.teamId)) counts.set(r.teamId, counts.get(r.teamId) + 1); });
    const minCount = Math.min(...teams.map(t => counts.get(t.id)));
    const candidates = teams.filter(t => counts.get(t.id) === minCount);
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  socket.on('player:claimRoster', ({ rosterId } = {}) => {
    const entry = db.get('roster').find({ id: rosterId }).value();
    if (!entry) { socket.emit('player:claimError', { message: 'Nome non disponibile: qualcuno potrebbe averlo appena scelto.' }); return; }
    if (entry.claimedPlayerId) { socket.emit('player:claimError', { message: 'Questo nome è già stato scelto da qualcun altro.' }); return; }
    const team = entry.teamId ? findTeam(entry.teamId) : pickBalancedTeam();
    if (!team) { socket.emit('player:claimError', { message: 'Squadra non trovata.' }); return; }

    const player = { id: nanoid(10), name: entry.name, teamId: team.id, createdAt: Date.now() };
    db.get('players').push(player).write();
    db.get('roster').find({ id: rosterId }).assign({ teamId: team.id, claimedPlayerId: player.id }).write();

    state.connectedPlayers.set(socket.id, { playerId: player.id, teamId: team.id });
    socket.data.playerId = player.id;
    socket.join('players');
    socket.emit('player:session', { playerId: player.id, name: player.name, teamId: team.id });

    io.to('game').emit('fx:teamReveal', { playerName: player.name, teamId: team.id, teamName: team.name, teamColor: team.color });
    broadcastAll();
  });

  socket.on('player:team:rename', ({ name } = {}) => {
    const info = state.connectedPlayers.get(socket.id);
    if (!info) return;
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    db.get('teams').find({ id: info.teamId }).assign({ name }).write();
    broadcastAll();
  });
};
