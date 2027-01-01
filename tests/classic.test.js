const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, connectPlayer, emitAndSettle, wait } = require('./helpers/client');

async function setupTwoTeams(admin) {
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  return admin.pub.teams;
}

test('round classico: selezione domanda, buzzer, corretto assegna punti', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const [rossi] = await setupTwoTeams(admin);

  await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: 'Quanto fa 2+2?', answer: '4', points: 10 });
  const q = admin.adm.questions[0];

  await emitAndSettle(admin, 'admin:question:select', { id: q.id });
  assert.equal(admin.pub.phase, 'question');
  assert.equal(admin.pub.question.id, q.id);

  await emitAndSettle(admin, 'admin:buzzer:open');
  assert.equal(admin.pub.buzzerOpen, true);

  await emitAndSettle(admin, 'admin:answer:correct', { teamId: rossi.id });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10);
  assert.equal(admin.pub.phase, 'reveal');
  assert.equal(admin.pub.buzzerOpen, false);

  admin.socket.close();
});

test('round classico: sbagliato esclude la squadra e riapre il buzzer, non tocca il punteggio', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const [rossi, blu] = await setupTwoTeams(admin);

  await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: 'Domanda', answer: 'risposta' });
  const q = admin.adm.questions[0];
  await emitAndSettle(admin, 'admin:question:select', { id: q.id });
  await emitAndSettle(admin, 'admin:buzzer:open');

  await emitAndSettle(admin, 'admin:answer:wrong', { teamId: rossi.id });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 0);
  assert.deepEqual(admin.pub.excludedTeams, [rossi.id]);
  assert.equal(admin.pub.buzzerOpen, true, 'il buzzer deve riaprirsi dopo una risposta sbagliata');

  await emitAndSettle(admin, 'admin:answer:correct', { teamId: blu.id });
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 10);

  admin.socket.close();
});

test('round classico: annulla buzz (void) non penalizza né premia e riapre il buzzer', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const [rossi] = await setupTwoTeams(admin);

  await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: 'Domanda', answer: 'risposta' });
  const q = admin.adm.questions[0];
  await emitAndSettle(admin, 'admin:question:select', { id: q.id });
  await emitAndSettle(admin, 'admin:buzzer:open');
  await emitAndSettle(admin, 'admin:buzzer:close');

  const scoreBefore = admin.pub.teams.find((x) => x.id === rossi.id).score;
  await emitAndSettle(admin, 'admin:answer:void', { teamId: rossi.id });
  assert.equal(admin.pub.buzzerOpen, true);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, scoreBefore);
  assert.equal(admin.adm.pointsLog.length, 0, 'il void non deve generare voci nella cronologia punti');

  admin.socket.close();
});

test('un giocatore può premere il buzzer reale e comparire in testa alla fila', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const [rossi] = await setupTwoTeams(admin);

  await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: 'Domanda', answer: 'risposta' });
  const q = admin.adm.questions[0];
  await emitAndSettle(admin, 'admin:question:select', { id: q.id });
  await emitAndSettle(admin, 'admin:buzzer:open');

  const player = await connectPlayer(server.url);
  const sessionPromise = new Promise((resolve) => player.socket.once('player:session', resolve));
  player.socket.emit('player:join', { name: 'Mario', teamId: rossi.id });
  await sessionPromise;
  await wait(100);

  player.socket.emit('player:buzz');
  await wait(150);
  assert.equal(admin.pub.buzzOrder.length, 1);
  assert.equal(admin.pub.buzzOrder[0].teamId, rossi.id);
  assert.equal(admin.pub.buzzerOpen, false);

  admin.socket.close();
  player.socket.close();
});
