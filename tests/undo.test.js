const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle } = require('./helpers/client');

test('annulla: pila multi-livello, ogni click torna indietro di un altro passo', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  assert.equal(admin.adm.undoStackSize, 0, 'nessuna azione ancora fatta: pila vuota');

  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra Rossi' });
  const team = admin.pub.teams[0];
  // Tre azioni distinte in sequenza: ognuna accoda uno snapshot "di prima".
  await emitAndSettle(admin, 'admin:team:score', { teamId: team.id, delta: 1 });
  await emitAndSettle(admin, 'admin:team:score', { teamId: team.id, delta: 1 });
  await emitAndSettle(admin, 'admin:team:score', { teamId: team.id, delta: 1 });
  assert.equal(admin.pub.teams[0].score, 3);
  assert.equal(admin.adm.undoStackSize, 4, 'create + 3 score = 4 snapshot in pila');

  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.teams[0].score, 2, 'primo annulla: torna al punteggio prima del 3° +1');
  assert.equal(admin.adm.undoStackSize, 3);

  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.teams[0].score, 1, 'secondo annulla: un altro passo indietro, non solo l\'ultimo');
  assert.equal(admin.adm.undoStackSize, 2);

  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.teams[0].score, 0);
  assert.equal(admin.adm.undoStackSize, 1);

  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.teams.length, 0, 'quarto annulla: torna a prima che la squadra fosse creata');
  assert.equal(admin.adm.undoStackSize, 0);

  // Pila vuota: un altro annulla non deve fare nulla (nessun errore, nessuna squadra che ricompare).
  await emitAndSettle(admin, 'admin:undo');
  assert.equal(admin.pub.teams.length, 0);
  assert.equal(admin.adm.undoStackSize, 0);

  admin.socket.close();
});

test('annulla: la pila ha un limite massimo (non cresce all\'infinito per tutta la serata)', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra Test' });
  const team = admin.pub.teams[0];
  for (let i = 0; i < 25; i++) {
    await emitAndSettle(admin, 'admin:team:score', { teamId: team.id, delta: 1 }, 20);
  }
  assert.ok(admin.adm.undoStackSize <= 20, `la pila resta limitata, era ${admin.adm.undoStackSize}`);
  assert.equal(admin.pub.teams[0].score, 25);

  admin.socket.close();
});
