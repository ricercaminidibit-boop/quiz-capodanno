const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle } = require('./helpers/client');

test('prova generale: tutto quello che succede durante la prova sparisce all\'uscita', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  assert.equal(admin.pub.practiceMode, false);

  // Stato "vero" prima di entrare in prova: una squadra reale con un punteggio reale.
  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra Vera' });
  await emitAndSettle(admin, 'admin:team:score', { teamId: admin.pub.teams[0].id, delta: 5 });
  assert.equal(admin.pub.teams.length, 1);
  assert.equal(admin.pub.teams[0].score, 5);

  await emitAndSettle(admin, 'admin:practice:enter');
  assert.equal(admin.pub.practiceMode, true);
  assert.equal(admin.adm.undoStackSize, 0, 'entrando in prova, la pila di annulla si svuota');

  // Durante la prova: nuova squadra di test, punteggi falsi, modifica della squadra vera.
  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra di Prova' });
  assert.equal(admin.pub.teams.length, 2);
  await emitAndSettle(admin, 'admin:team:score', { teamId: admin.pub.teams[0].id, delta: 100 });
  await emitAndSettle(admin, 'admin:stats:show');
  assert.ok(admin.pub.stats);

  await emitAndSettle(admin, 'admin:practice:exit');
  assert.equal(admin.pub.practiceMode, false);
  assert.equal(admin.pub.teams.length, 1, 'la squadra di prova è sparita');
  assert.equal(admin.pub.teams[0].name, 'Squadra Vera');
  assert.equal(admin.pub.teams[0].score, 5, 'il punteggio vero è tornato quello di prima della prova');
  assert.equal(admin.pub.stats, null, 'anche le statistiche mostrate durante la prova sono tornate nascoste');
  assert.equal(admin.adm.undoStackSize, 0, 'uscendo dalla prova, la pila di annulla si svuota di nuovo');

  admin.socket.close();
});

test('prova generale: entrare di nuovo mentre si è già in prova non perde lo snapshot originale', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra Vera' });
  await emitAndSettle(admin, 'admin:practice:enter');
  await emitAndSettle(admin, 'admin:team:create', { name: 'Intrusa' });
  assert.equal(admin.pub.teams.length, 2);

  // Un secondo "entra in prova" mentre si è già dentro non deve ricatturare lo stato
  // corrente (con "Intrusa" già presente) come nuovo punto di ripristino.
  await emitAndSettle(admin, 'admin:practice:enter');
  await emitAndSettle(admin, 'admin:practice:exit');

  assert.equal(admin.pub.teams.length, 1, 'torna allo stato di prima del PRIMO ingresso, non del secondo');
  assert.equal(admin.pub.teams[0].name, 'Squadra Vera');

  admin.socket.close();
});

test('prova generale: uscire senza essere mai entrati non fa nulla', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:team:create', { name: 'Squadra Vera' });
  await emitAndSettle(admin, 'admin:practice:exit');

  assert.equal(admin.pub.practiceMode, false);
  assert.equal(admin.pub.teams.length, 1, 'nessun effetto collaterale su uno stato normale');

  admin.socket.close();
});
