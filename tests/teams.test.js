const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, connectPlayer, emitAndSettle, wait } = require('./helpers/client');

test('squadre: creazione, punteggio manuale, eliminazione', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  assert.equal(admin.adm.questions.length, 0);
  assert.equal(admin.pub === null ? 0 : admin.pub.teams.length, 0);

  await emitAndSettle(admin, 'admin:team:create', { name: 'I Fenomeni' });
  assert.equal(admin.pub.teams.length, 1);
  const team = admin.pub.teams[0];
  assert.equal(team.name, 'I Fenomeni');
  assert.equal(team.score, 0);

  await emitAndSettle(admin, 'admin:team:score', { teamId: team.id, delta: 7 });
  assert.equal(admin.pub.teams[0].score, 7);
  assert.equal(admin.adm.pointsLog.length, 1);
  assert.equal(admin.adm.pointsLog[0].reason, 'Modifica manuale del conduttore');
  assert.equal(admin.adm.pointsLog[0].delta, 7);

  await emitAndSettle(admin, 'admin:team:rename', { teamId: team.id, name: 'I Nuovi Fenomeni' });
  assert.equal(admin.pub.teams[0].name, 'I Nuovi Fenomeni');

  await emitAndSettle(admin, 'admin:team:delete', { teamId: team.id });
  assert.equal(admin.pub.teams.length, 0);

  admin.socket.close();
});

test('roster: estrazione a sorpresa, un partecipante sceglie un nome e si rivela la squadra', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;

  await emitAndSettle(admin, 'admin:roster:set', {
    entries: [
      { name: 'Mario', teamId: rossi.id },
      { name: 'Luigi', teamId: rossi.id },
      { name: 'Peach', teamId: blu.id }
    ]
  });
  assert.equal(admin.pub.rosterActive, true);
  assert.equal(admin.pub.rosterAvailable.length, 3);

  const player = await connectPlayer(server.url);
  assert.equal(player.pub.rosterActive, true);
  const marioEntry = player.pub.rosterAvailable.find((r) => r.name === 'Mario');
  assert.ok(marioEntry, 'Mario deve essere tra i nomi disponibili');

  const revealPromise = new Promise((resolve) => admin.socket.once('fx:teamReveal', resolve));
  player.socket.emit('player:claimRoster', { rosterId: marioEntry.id });
  const reveal = await revealPromise;
  assert.equal(reveal.playerName, 'Mario');
  assert.equal(reveal.teamId, rossi.id);

  await wait(150);
  assert.equal(player.session.name, 'Mario');
  assert.equal(player.session.teamId, rossi.id);
  assert.equal(admin.pub.rosterAvailable.length, 2, 'Mario non deve più comparire come disponibile');

  // Un secondo giocatore non può rubare lo stesso nome già scelto
  const player2 = await connectPlayer(server.url);
  const claimErrorPromise = new Promise((resolve) => player2.socket.once('player:claimError', resolve));
  player2.socket.emit('player:claimRoster', { rosterId: marioEntry.id });
  const err = await claimErrorPromise;
  assert.ok(err.message);

  admin.socket.close();
  player.socket.close();
  player2.socket.close();
});

test('player:join libero (senza roster) crea una nuova squadra al volo', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const player = await connectPlayer(server.url);

  assert.equal(player.pub.rosterActive, false);
  const sessionPromise = new Promise((resolve) => player.socket.once('player:session', resolve));
  player.socket.emit('player:join', { name: 'Anna', newTeamName: 'Squadra Volante' });
  const session = await sessionPromise;
  assert.equal(session.name, 'Anna');

  await wait(150);
  assert.equal(admin.pub.teams.length, 1);
  assert.equal(admin.pub.teams[0].name, 'Squadra Volante');

  admin.socket.close();
  player.socket.close();
});

test('roster casuale: le squadre non sono decise finché non si sceglie il nome', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });

  await emitAndSettle(admin, 'admin:roster:set', { mode: 'random', entries: [{ name: 'Mario' }, { name: 'Luigi' }] });
  assert.equal(admin.pub.settings.rosterMode, 'random');
  assert.equal(admin.pub.rosterActive, true);
  // Nessuna traccia della squadra deve uscire prima della scelta: né nel pubblico...
  assert.ok(admin.pub.rosterAvailable.every(r => !('teamId' in r)));
  // ...né nel pannello admin, dove la voce esiste ma senza squadra assegnata.
  assert.ok(admin.adm.roster.every(r => r.teamId === null));

  const marioEntry = admin.pub.rosterAvailable.find(r => r.name === 'Mario');
  const player = await connectPlayer(server.url);
  const revealPromise = new Promise((resolve) => admin.socket.once('fx:teamReveal', resolve));
  player.socket.emit('player:claimRoster', { rosterId: marioEntry.id });
  const reveal = await revealPromise;

  assert.ok([admin.pub.teams[0].id, admin.pub.teams[1].id].includes(reveal.teamId), 'la squadra estratta deve essere una di quelle esistenti');
  await wait(150);
  assert.equal(player.session.teamId, reveal.teamId);
  assert.equal(admin.adm.roster.find(r => r.name === 'Mario').teamId, reveal.teamId, 'la squadra estratta resta fissata per quella persona');

  admin.socket.close();
  player.socket.close();
});

test('roster casuale: l\'estrazione tiene le squadre bilanciate', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;

  const names = ['A', 'B', 'C', 'D'];
  await emitAndSettle(admin, 'admin:roster:set', { mode: 'random', entries: names.map(name => ({ name })) });

  const players = [];
  for (const name of names) {
    const entry = admin.pub.rosterAvailable.find(r => r.name === name);
    const player = await connectPlayer(server.url);
    player.socket.emit('player:claimRoster', { rosterId: entry.id });
    await wait(120);
    players.push(player);
  }

  const counts = { [rossi.id]: 0, [blu.id]: 0 };
  admin.adm.roster.forEach(r => { counts[r.teamId] = (counts[r.teamId] || 0) + 1; });
  assert.equal(counts[rossi.id], 2, 'con 4 persone e 2 squadre, ognuna deve finire con esattamente 2 persone');
  assert.equal(counts[blu.id], 2);

  admin.socket.close();
  players.forEach(p => p.socket.close());
});

test('roster casuale: risalvando l\'elenco chi ha già scelto non perde la squadra estratta', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });

  await emitAndSettle(admin, 'admin:roster:set', { mode: 'random', entries: [{ name: 'Mario' }] });
  const marioEntry = admin.pub.rosterAvailable.find(r => r.name === 'Mario');
  const player = await connectPlayer(server.url);
  player.socket.emit('player:claimRoster', { rosterId: marioEntry.id });
  await wait(120);
  const assignedTeamId = admin.adm.roster.find(r => r.name === 'Mario').teamId;
  assert.ok(assignedTeamId);

  // Il conduttore aggiunge un nuovo nome e risalva l'intero elenco.
  await emitAndSettle(admin, 'admin:roster:set', { mode: 'random', entries: [{ name: 'Mario' }, { name: 'Luigi' }] });
  assert.equal(admin.adm.roster.find(r => r.name === 'Mario').teamId, assignedTeamId, 'Mario non deve essere rimescolato');
  assert.equal(admin.adm.roster.find(r => r.name === 'Mario').claimedPlayerId, player.session.playerId);
  assert.equal(admin.adm.roster.find(r => r.name === 'Luigi').teamId, null);

  admin.socket.close();
  player.socket.close();
});

test('roster casuale: senza squadre create, la scelta del nome fallisce con un errore chiaro', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:roster:set', { mode: 'random', entries: [{ name: 'Mario' }] });
  const marioEntry = admin.pub.rosterAvailable.find(r => r.name === 'Mario');
  const player = await connectPlayer(server.url);

  const claimErrorPromise = new Promise((resolve) => player.socket.once('player:claimError', resolve));
  player.socket.emit('player:claimRoster', { rosterId: marioEntry.id });
  const err = await claimErrorPromise;
  assert.ok(err.message);

  admin.socket.close();
  player.socket.close();
});

test('modalità di ingresso: riattivare l\'elenco non richiede di riscriverlo', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:roster:set', { mode: 'fixed', entries: [{ name: 'Mario', teamId: admin.pub.teams[0].id }] });
  assert.equal(admin.pub.rosterActive, true);

  await emitAndSettle(admin, 'admin:roster:clear');
  assert.equal(admin.pub.rosterActive, false, 'ingresso libero: il roster resta salvato ma non attivo');
  assert.equal(admin.adm.roster.length, 1, 'i nomi dell\'elenco non vengono persi disattivandolo');

  await emitAndSettle(admin, 'admin:roster:enable');
  assert.equal(admin.pub.rosterActive, true, 'riattivandolo torna subito disponibile, senza doverlo riscrivere');
  assert.equal(admin.pub.rosterAvailable[0].name, 'Mario');

  admin.socket.close();
});
