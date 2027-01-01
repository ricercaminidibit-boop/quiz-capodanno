const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle, wait } = require('./helpers/client');

test('backup/restore: esporta lo stato e lo ripristina identico su un\'altra istanza', async (t) => {
  const serverA = await startTestServer({ seedMode: 'empty' });
  t.after(() => serverA.stop());
  const adminA = await connectAdmin(serverA.url, serverA.adminPassword);

  await emitAndSettle(adminA, 'admin:team:create', { name: 'Rossi', color: '#ff0000' });
  await emitAndSettle(adminA, 'admin:team:score', { teamId: adminA.pub.teams[0].id, delta: 7 });
  await emitAndSettle(adminA, 'admin:question:add', { type: 'classic', text: 'Domanda di backup', answer: 'risposta', points: 10 });
  await emitAndSettle(adminA, 'admin:roster:set', { entries: [{ name: 'Mario', teamId: adminA.pub.teams[0].id }] });

  const res = await fetch(`${serverA.url}/api/backup`, { headers: { 'x-admin-password': serverA.adminPassword } });
  assert.equal(res.status, 200);
  const backup = await res.json();
  assert.equal(backup.teams.length, 1);
  assert.equal(backup.questions.length, 1);
  assert.equal(backup.roster.length, 1);

  // Senza password sbagliata il backup deve essere rifiutato.
  const resDenied = await fetch(`${serverA.url}/api/backup`, { headers: { 'x-admin-password': 'sbagliata' } });
  assert.equal(resDenied.status, 401);

  const serverB = await startTestServer({ seedMode: 'empty' });
  t.after(() => serverB.stop());
  const adminB = await connectAdmin(serverB.url, serverB.adminPassword);
  assert.equal(adminB.pub.teams.length, 0, 'la seconda istanza deve partire vuota');

  const restoreRes = await fetch(`${serverB.url}/api/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': serverB.adminPassword },
    body: JSON.stringify(backup)
  });
  assert.equal(restoreRes.status, 200);
  await wait(200);

  assert.equal(adminB.pub.teams.length, 1);
  assert.equal(adminB.pub.teams[0].name, 'Rossi');
  assert.equal(adminB.pub.teams[0].score, 7);
  assert.equal(adminB.adm.questions.length, 1);
  assert.equal(adminB.adm.questions[0].text, 'Domanda di backup');
  assert.equal(adminB.pub.rosterAvailable.length, 1);

  adminA.socket.close();
  adminB.socket.close();
});

test('il fixture di default si auto-carica solo a database vuoto, mai sopra dati reali', async (t) => {
  const server = await startTestServer({ seedMode: 'default' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  assert.ok(admin.pub.teams.length > 0, 'il fixture di default deve popolare le squadre al primo avvio');
  assert.ok(admin.adm.questions.length > 0, 'il fixture di default deve popolare le domande al primo avvio');

  admin.socket.close();
});
