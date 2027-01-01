const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, connectPlayer, emitAndSettle, wait, spinUntilCategoryReady, advanceToQuestion } = require('./helpers/client');

const NON_STORIA_CATEGORIES = ['lingue', 'cg', 'musica', 'logica', 'scienza', 'opera', 'spettacolo'];

async function addToAllCategories(admin, questionTemplate) {
  for (const category of NON_STORIA_CATEGORIES) {
    await emitAndSettle(admin, 'admin:question:add', { ...questionTemplate, category });
  }
}

async function setupTwoTeamsWithResponders(admin, server) {
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;
  const p1 = await connectPlayer(server.url);
  const p2 = await connectPlayer(server.url);
  await new Promise((resolve) => { p1.socket.once('player:session', resolve); p1.socket.emit('player:join', { name: 'Resp1', teamId: rossi.id }); });
  await new Promise((resolve) => { p2.socket.once('player:session', resolve); p2.socket.emit('player:join', { name: 'Resp2', teamId: blu.id }); });
  await wait(100);
  return { rossi, blu, p1, p2 };
}

// Va chiamata mentre la fase è 'intro'/'claiming' (subito dopo spinUntilCategoryReady),
// mai dopo advanceToQuestion: la finestra per scegliere il risponditore si chiude non appena
// si passa alla domanda vera e propria.
async function claimBoth(admin, p1, p2) {
  p1.socket.emit('player:category:claim');
  await wait(100);
  p2.socket.emit('player:category:claim');
  await wait(100);
}

test('categoria: domanda a risposta multipla, rivelazione differita a fine manche', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi, blu, p1, p2 } = await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, { type: 'multiple', text: 'Quanto fa 2+2?', options: ['3', '4', '5', '6'], correctIndex: 1, points: 10 });

  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await claimBoth(admin, p1, p2);
  await advanceToQuestion(admin, ['questionTextOnly']);

  await emitAndSettle(admin, 'admin:category:revealOptions');
  assert.equal(admin.pub.category.phase, 'question');

  p1.socket.emit('player:category:answer', { optionIndex: 1 }); // corretto
  await wait(120);
  // Rivelazione differita: nessun punto ancora assegnato finché Blu non risponde.
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 0, 'niente punti finché non rispondono tutti');

  p2.socket.emit('player:category:answer', { optionIndex: 0 }); // sbagliato
  await wait(900); // la rivelazione scagliona gli annunci di 350ms per squadra

  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10, 'Rossi doveva ricevere i punti dopo la rivelazione');
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 0);
  const reasons = admin.adm.pointsLog.map((e) => e.reason);
  assert.ok(reasons.some((r) => r.includes('Risposta corretta')));

  admin.socket.close(); p1.socket.close(); p2.socket.close();
});

test('categoria: domanda aperta, il conduttore giudica e assegna punti dopo la rivelazione', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi, p1, p2 } = await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, { type: 'open', text: 'Capitale della Francia?', referenceAnswer: 'Parigi', points: 10 });
  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await claimBoth(admin, p1, p2);
  await advanceToQuestion(admin, ['question']);

  p1.socket.emit('player:category:answer', { answerText: 'Parigi' });
  await wait(120);
  assert.equal(admin.pub.category.phase, 'question', 'si resta in attesa finché non rispondono entrambe le squadre');

  p2.socket.emit('player:category:answer', { answerText: 'boh' });
  await wait(150);
  assert.equal(admin.pub.category.phase, 'reveal', 'tutte le squadre hanno risposto: si passa alla rivelazione');

  await emitAndSettle(admin, 'admin:category:judgeOpen', { teamId: rossi.id, correct: true });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10);

  admin.socket.close(); p1.socket.close(); p2.socket.close();
});

test('categoria: domanda a buzzer (es. canzone), corretto assegna punti, void non conta', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi, p1, p2 } = await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, { type: 'song', text: 'Indovina la canzone', answer: 'Titolo', points: 10 });
  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await claimBoth(admin, p1, p2);
  await advanceToQuestion(admin, ['buzzQuestion']);

  p1.socket.emit('player:category:buzz');
  await wait(150);
  assert.equal(admin.pub.category.buzzOrder.length, 1);
  assert.equal(admin.pub.category.buzzOrder[0].teamId, rossi.id);

  // Annulla: non deve contare
  await emitAndSettle(admin, 'admin:category:buzzVoid', { teamId: rossi.id });
  assert.equal(admin.pub.category.buzzerOpen, true);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 0);

  p1.socket.emit('player:category:buzz');
  await wait(150);
  await emitAndSettle(admin, 'admin:category:buzzJudge', { teamId: rossi.id, correct: true });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10);

  admin.socket.close(); p1.socket.close(); p2.socket.close();
});

test('categoria: buzzer non risposto (nessuno indovina) conta come errore per tutti ai fini scarsissima', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, { type: 'circuit', text: 'Circuito logico', answer: 'risposta', points: 10 });
  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await advanceToQuestion(admin, ['buzzQuestion']);

  const before = admin.pub.teams.map((tm) => ({ id: tm.id, wrongStreak: tm.wrongStreak || 0 }));
  await emitAndSettle(admin, 'admin:category:buzzForceReveal');
  for (const b of before) {
    const after = admin.pub.teams.find((x) => x.id === b.id);
    assert.equal(after.wrongStreak, b.wrongStreak + 1, `la squadra ${b.id} doveva ricevere +1 wrongStreak`);
  }

  admin.socket.close();
});

test('categoria: griglia (Spettacolo) piazzamento, rimozione e bonus al leader', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi, blu } = await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, { type: 'grid', text: 'Chi è chi?', rows: ['Attore A'], cols: ['Regista X'] });
  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await advanceToQuestion(admin, ['grid']);

  await emitAndSettle(admin, 'admin:category:gridPlace', { r: 0, c: 0, teamId: rossi.id });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 1);

  await emitAndSettle(admin, 'admin:category:gridClear', { r: 0, c: 0 });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 0);

  await emitAndSettle(admin, 'admin:team:score', { teamId: blu.id, delta: 5 });
  await emitAndSettle(admin, 'admin:category:gridBonus');
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 8, 'il bonus +3 deve andare alla squadra col punteggio più alto');

  admin.socket.close();
});

test('categoria: 50:50 elimina due opzioni sbagliate su una domanda multipla', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi } = await setupTwoTeamsWithResponders(admin, server);

  // Usiamo due risposte corrette di fila nel round classico per sbloccare il 50:50 (soglia: 2 = 50:50).
  await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: 'd1', answer: 'a' });
  await emitAndSettle(admin, 'admin:question:select', { id: admin.adm.questions[0].id });
  await emitAndSettle(admin, 'admin:buzzer:open');
  await emitAndSettle(admin, 'admin:answer:correct', { teamId: rossi.id });
  await emitAndSettle(admin, 'admin:buzzer:reset');
  await emitAndSettle(admin, 'admin:buzzer:open');
  await emitAndSettle(admin, 'admin:answer:correct', { teamId: rossi.id });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).fiftyFiftyBonus, 1);

  await addToAllCategories(admin, { type: 'multiple', text: 'Quanto fa 3+3?', options: ['5', '6', '7', '8'], correctIndex: 1, points: 10 });
  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await advanceToQuestion(admin, ['questionTextOnly']);
  await emitAndSettle(admin, 'admin:category:revealOptions');

  await emitAndSettle(admin, 'admin:bonus:fiftyFifty', { teamId: rossi.id });
  const cat = admin.pub.category;
  const eliminated = cat.fiftyFifty && cat.fiftyFifty[rossi.id];
  assert.ok(Array.isArray(eliminated) && eliminated.length === 2, 'devono sparire esattamente 2 opzioni sbagliate');
  assert.ok(!eliminated.includes(1), 'la risposta corretta non deve mai essere eliminata');
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).fiftyFiftyBonus, 0);

  admin.socket.close();
});

test('categoria: domanda di abbinamento (match), rivelazione differita come le multiple', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  const { rossi, blu, p1, p2 } = await setupTwoTeamsWithResponders(admin, server);

  await addToAllCategories(admin, {
    type: 'match',
    text: 'Abbina ogni lettera alla città giusta',
    points: 10,
    images: [{ url: '/x/a.png' }, { url: '/x/b.png' }, { url: '/x/c.png' }, { url: '/x/d.png' }],
    cities: ['Roma', 'Milano', 'Napoli', 'Torino'],
    correctLetters: ['A', 'B', 'C', 'D']
  });

  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin);
  await claimBoth(admin, p1, p2);
  await advanceToQuestion(admin, ['question']);

  p1.socket.emit('player:category:answer', { matchOrder: ['A', 'B', 'C', 'D'] }); // corretto
  p2.socket.emit('player:category:answer', { matchOrder: ['D', 'C', 'B', 'A'] }); // sbagliato
  await wait(900);

  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10);
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 0);

  admin.socket.close(); p1.socket.close(); p2.socket.close();
});

test('categoria: "tutti i dispositivi" permette a chiunque di rispondere senza scegliere un risponditore', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;
  // Due dispositivi per squadra, nessuno dei due si "auto-assegna" come risponditore.
  const p1a = await connectPlayer(server.url);
  const p1b = await connectPlayer(server.url);
  const p2 = await connectPlayer(server.url);
  await new Promise((resolve) => { p1a.socket.once('player:session', resolve); p1a.socket.emit('player:join', { name: 'Rossi A', teamId: rossi.id }); });
  await new Promise((resolve) => { p1b.socket.once('player:session', resolve); p1b.socket.emit('player:join', { name: 'Rossi B', teamId: rossi.id }); });
  await new Promise((resolve) => { p2.socket.once('player:session', resolve); p2.socket.emit('player:join', { name: 'Blu A', teamId: blu.id }); });
  await wait(100);

  await addToAllCategories(admin, { type: 'multiple', text: 'Quanto fa 2+2?', options: ['3', '4', '5', '6'], correctIndex: 1, points: 10 });

  await emitAndSettle(admin, 'admin:category:start');
  await spinUntilCategoryReady(admin); // può fare stop/start internamente: l'interruttore va attivato dopo

  await emitAndSettle(admin, 'admin:category:setOpenToAll', { openToAll: true });
  assert.equal(admin.pub.category.openToAll, true);
  assert.equal(Object.keys(admin.pub.category.responders).length, 0, 'nessun risponditore scelto, con openToAll attivo');

  // Niente claim: si passa direttamente alla domanda, proprio come farebbe il conduttore.
  await advanceToQuestion(admin, ['questionTextOnly']);
  await emitAndSettle(admin, 'admin:category:revealOptions');
  assert.equal(admin.pub.category.phase, 'question');

  // Un secondo dispositivo della stessa squadra (mai "risponditore") risponde per primo: deve funzionare.
  p1b.socket.emit('player:category:answer', { optionIndex: 1 }); // corretto
  await wait(120);
  // Un altro dispositivo della stessa squadra che prova a rispondere DOPO non deve contare una seconda volta.
  p1a.socket.emit('player:category:answer', { optionIndex: 0 });
  await wait(120);
  p2.socket.emit('player:category:answer', { optionIndex: 1 }); // corretto
  await wait(900);

  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 10, 'Rossi ha ricevuto i punti dal secondo dispositivo');
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 10);

  await emitAndSettle(admin, 'admin:category:setOpenToAll', { openToAll: false });
  assert.equal(admin.pub.category.openToAll, false);

  admin.socket.close(); p1a.socket.close(); p1b.socket.close(); p2.socket.close();
});
