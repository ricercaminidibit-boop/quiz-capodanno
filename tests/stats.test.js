const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle } = require('./helpers/client');

test('riepilogo di fine serata: nascosto finché l\'admin non lo chiede, poi dati corretti', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  // Ogni socket entra nella room 'game', admin incluso: admin.pub riceve le stesse
  // trasmissioni state:public che vedrebbe lo schermo grande, niente serve una seconda
  // connessione 'display' per verificare cosa appare in pubblico.
  const admin = await connectAdmin(server.url, server.adminPassword);

  assert.equal(admin.pub.stats, null, 'senza nessuna azione, niente da riassumere');

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;

  // Rossi prende il comando, poi Blu lo supera con una mossa pesante, poi Rossi riprende
  // il comando: ci aspettiamo 2 cambi di leadership (non 3: il primo "nessuno -> Rossi"
  // non conta come cambio).
  await emitAndSettle(admin, 'admin:team:score', { teamId: rossi.id, delta: 2 }); // Rossi 2, Blu 0 -> Rossi leader (primo, non conta)
  await emitAndSettle(admin, 'admin:team:score', { teamId: blu.id, delta: 5 });   // Rossi 2, Blu 5 -> Blu leader (cambio #1), colpo più pesante
  await emitAndSettle(admin, 'admin:team:score', { teamId: rossi.id, delta: -1 }); // Rossi 1, Blu 5 -> nessun cambio leader, batosta peggiore
  await emitAndSettle(admin, 'admin:team:score', { teamId: rossi.id, delta: 10 }); // Rossi 11, Blu 5 -> Rossi leader di nuovo (cambio #2)

  // Ancora nascosto sul pubblico finché l'admin non lo mostra esplicitamente.
  assert.equal(admin.pub.stats, null);
  assert.equal(admin.adm.undoStackSize >= 6, true);

  await emitAndSettle(admin, 'admin:stats:show');
  const stats = admin.pub.stats;
  assert.ok(stats, 'ora visibile sullo schermo grande');
  assert.equal(stats.totalEvents, 4);
  assert.equal(stats.leadChanges, 2);
  assert.equal(stats.biggestGain.teamName, 'Rossi');
  assert.equal(stats.biggestGain.delta, 10);
  assert.equal(stats.biggestLoss.teamName, 'Rossi');
  assert.equal(stats.biggestLoss.delta, -1);
  assert.equal(stats.topGainer.teamName, 'Rossi');
  assert.equal(stats.topGainer.gained, 12); // 2 + 10
  const rossiEntry = stats.perTeam.find(p => p.teamName === 'Rossi');
  const bluEntry = stats.perTeam.find(p => p.teamName === 'Blu');
  assert.equal(rossiEntry.events, 3);
  assert.equal(rossiEntry.lost, 1);
  assert.equal(bluEntry.events, 1);
  assert.equal(bluEntry.gained, 5);

  await emitAndSettle(admin, 'admin:stats:hide');
  assert.equal(admin.pub.stats, null, 'nascosto di nuovo su richiesta');

  admin.socket.close();
});

test('riepilogo di fine serata: annulla ripristina anche la visibilità delle statistiche', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:score', { teamId: admin.pub.teams[0].id, delta: 3 });
  await emitAndSettle(admin, 'admin:stats:show');
  assert.ok(admin.pub.stats);

  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.stats, null, 'annulla riporta anche le statistiche a nascoste');

  admin.socket.close();
});
