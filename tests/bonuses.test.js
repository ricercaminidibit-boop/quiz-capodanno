const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle, wait } = require('./helpers/client');

// Fa rispondere correttamente/scorrettamente una squadra N volte di fila nel round
// classico, usando una nuova domanda ogni volta (serve solo a far scorrere lo streak).
async function answerNTimes(admin, teamId, n, correct) {
  for (let i = 0; i < n; i++) {
    // points: 0 per isolare l'effetto sullo streak/bonus da quello sul punteggio.
    await emitAndSettle(admin, 'admin:question:add', { type: 'classic', text: `d${i}`, answer: 'a', points: 0 });
    const q = admin.adm.questions[admin.adm.questions.length - 1];
    await emitAndSettle(admin, 'admin:question:select', { id: q.id });
    await emitAndSettle(admin, 'admin:buzzer:open');
    await emitAndSettle(admin, correct ? 'admin:answer:correct' : 'admin:answer:wrong', { teamId });
    await emitAndSettle(admin, 'admin:buzzer:reset');
  }
}

test('streak: 2 corrette di fila sbloccano il 50:50, 3 sbloccano "ruba un punto"', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  const [rossi] = admin.pub.teams;

  await answerNTimes(admin, rossi.id, 1, true);
  let team = admin.pub.teams.find((x) => x.id === rossi.id);
  assert.equal(team.fiftyFiftyBonus || 0, 0);
  assert.equal(team.stealBonus || 0, 0);

  await answerNTimes(admin, rossi.id, 1, true); // 2a corretta di fila
  team = admin.pub.teams.find((x) => x.id === rossi.id);
  assert.equal(team.fiftyFiftyBonus, 1, 'alla 2a risposta corretta di fila si sblocca il 50:50');
  assert.equal(team.correctStreak, 2);

  await answerNTimes(admin, rossi.id, 1, true); // 3a corretta di fila
  team = admin.pub.teams.find((x) => x.id === rossi.id);
  assert.equal(team.stealBonus, 1, 'alla 3a risposta corretta di fila si sblocca "ruba un punto"');
  assert.equal(team.correctStreak, 0, 'lo streak si azzera dopo aver sbloccato il furto');
  assert.equal(team.fiftyFiftyBonus, 1, 'il 50:50 già ottenuto resta accumulato');

  admin.socket.close();
});

test('streak: 5 sbagliate di fila rendono la squadra eleggibile per "scarsissima"', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' }); // serve una 2a squadra per far ripartire il buzzer
  const [rossi] = admin.pub.teams;

  await answerNTimes(admin, rossi.id, 4, false);
  let team = admin.pub.teams.find((x) => x.id === rossi.id);
  assert.ok(!team.scarsissimaEligible);
  assert.equal(team.wrongStreak, 4);

  await answerNTimes(admin, rossi.id, 1, false);
  team = admin.pub.teams.find((x) => x.id === rossi.id);
  assert.equal(team.scarsissimaEligible, true);

  admin.socket.close();
});

test('bonus "ruba un punto": colpisce sempre automaticamente la squadra in testa', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Verdi' });
  const [rossi, blu, verdi] = admin.pub.teams;

  await emitAndSettle(admin, 'admin:team:score', { teamId: blu.id, delta: 20 });
  await emitAndSettle(admin, 'admin:team:score', { teamId: verdi.id, delta: 5 });

  await answerNTimes(admin, rossi.id, 3, true); // sblocca il furto
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).stealBonus, 1);

  await emitAndSettle(admin, 'admin:bonus:steal', { teamId: rossi.id });

  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 1, 'Rossi guadagna 1 punto usando il bonus');
  assert.equal(admin.pub.teams.find((x) => x.id === blu.id).score, 19, 'Blu (la squadra in testa) perde il punto rubato');
  assert.equal(admin.pub.teams.find((x) => x.id === verdi.id).score, 5, 'Verdi non è la squadra in testa: non viene toccata');
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).stealBonus, 0);

  admin.socket.close();
});

test('bonus: può essere scartato senza usarlo, senza toccare il punteggio', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  const [rossi] = admin.pub.teams;

  await answerNTimes(admin, rossi.id, 3, true);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).stealBonus, 1);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).fiftyFiftyBonus, 1);

  await emitAndSettle(admin, 'admin:bonus:discard', { teamId: rossi.id, bonusType: 'steal' });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).stealBonus, 0);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).score, 0, 'scartare non deve dare né togliere punti');

  await emitAndSettle(admin, 'admin:bonus:discard', { teamId: rossi.id, bonusType: 'fiftyfifty' });
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).fiftyFiftyBonus, 0);

  admin.socket.close();
});

test('squadra scarsissima: il conduttore avvia la ruota, esito bonus o malus di +-2 punti', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);
  await emitAndSettle(admin, 'admin:team:create', { name: 'Rossi' });
  await emitAndSettle(admin, 'admin:team:create', { name: 'Blu' });
  const [rossi, blu] = admin.pub.teams;
  await emitAndSettle(admin, 'admin:team:score', { teamId: blu.id, delta: 10 });

  await answerNTimes(admin, rossi.id, 5, false);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).scarsissimaEligible, true);

  await emitAndSettle(admin, 'admin:scarsissima:start', { teamId: rossi.id });
  assert.equal(admin.pub.scarsissima.active, true);
  assert.equal(admin.pub.teams.find((x) => x.id === rossi.id).scarsissimaEligible, false, 'il flag si azzera subito all\'avvio');

  await wait(5800); // la ruota decide l'esito dopo 5s
  const afterSpin = admin.pub.teams.find((x) => x.id === rossi.id).score;
  assert.ok(afterSpin === 2 || afterSpin === -2, `atteso +2 o -2, ricevuto ${afterSpin}`);
  assert.ok(admin.pub.scarsissima.outcome === 'bonus' || admin.pub.scarsissima.outcome === 'malus');

  await wait(8300); // l'overlay si chiude da solo dopo altri 8s
  assert.equal(admin.pub.scarsissima.active, false);

  admin.socket.close();
});
