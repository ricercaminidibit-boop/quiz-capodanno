const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');
const { connectAdmin, emitAndSettle } = require('./helpers/client');

test('duplica domanda: copia una "multiple" mantenendo categoria/opzioni/risposta corretta', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:add', {
    type: 'multiple', category: 'scienza', text: 'Quanto fa 2+2?',
    options: ['3', '4', '5'], correctIndex: 1, points: 5
  });
  const original = admin.adm.questions[0];

  await emitAndSettle(admin, 'admin:question:duplicate', { id: original.id });
  assert.equal(admin.adm.questions.length, 2);
  const copy = admin.adm.questions.find(q => q.id !== original.id);

  assert.equal(copy.text, 'Quanto fa 2+2? (copia)');
  assert.equal(copy.category, 'scienza');
  assert.deepEqual(copy.options, ['3', '4', '5']);
  assert.equal(copy.correctIndex, 1);
  assert.equal(copy.points, 5);
  assert.notEqual(copy.id, original.id, 'la copia ha un id diverso dall\'originale');

  admin.socket.close();
});

test('duplica domanda: copia una "match" mantenendo immagini/città/lettere corrette', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:add', {
    type: 'match', category: 'cg', text: 'Abbina metro e città',
    images: [{ url: '/a.png' }, { url: '/b.png' }],
    cities: ['Roma', 'Milano'],
    correctLetters: ['B', 'A']
  });
  const original = admin.adm.questions[0];

  await emitAndSettle(admin, 'admin:question:duplicate', { id: original.id });
  const copy = admin.adm.questions.find(q => q.id !== original.id);

  assert.equal(copy.type, 'match');
  assert.deepEqual(copy.cities, ['Roma', 'Milano']);
  assert.deepEqual(copy.correctLetters, ['B', 'A']);
  assert.equal(copy.images.length, 2);
  assert.equal(copy.images[0].letter, 'A');
  assert.equal(copy.images[1].letter, 'B');

  admin.socket.close();
});

test('duplica domanda: id inesistente non fa nulla', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:duplicate', { id: 'non-esiste' });
  assert.equal(admin.adm.questions.length, 0);

  admin.socket.close();
});

test('import massivo: i tipi match/grid/history non vengono più declassati a "classic"', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:bulkAdd', {
    questions: [
      { type: 'match', category: 'cg', text: 'Abbinamento', images: [{ url: '/a.png' }], cities: ['Roma'], correctLetters: ['A'] },
      { type: 'grid', category: 'spettacolo', text: 'Griglia', rows: ['R1', 'R2'], cols: ['C1', 'C2'] },
      { type: 'history', category: 'storia', text: 'Mappa', mapImageUrl: '/mappa.png', characters: [{ id: 'c1', name: 'Freud', imageUrl: '/freud.jpg', x: 10, y: 20 }] }
    ]
  });

  assert.equal(admin.adm.questions.length, 3);
  const match = admin.adm.questions.find(q => q.text === 'Abbinamento');
  const grid = admin.adm.questions.find(q => q.text === 'Griglia');
  const history = admin.adm.questions.find(q => q.text === 'Mappa');

  assert.equal(match.type, 'match');
  assert.deepEqual(match.cities, ['Roma']);
  assert.equal(grid.type, 'grid');
  assert.deepEqual(grid.rows, ['R1', 'R2']);
  assert.equal(history.type, 'history');
  assert.equal(history.characters.length, 1);
  assert.equal(history.characters[0].name, 'Freud');

  admin.socket.close();
});

test('import massivo: categoryOverride riassegna la categoria a tutte le domande importate', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:bulkAdd', {
    categoryOverride: 'lingue',
    questions: [
      { type: 'multiple', category: 'scienza', text: 'D1', options: ['a', 'b'], correctIndex: 0 },
      { type: 'open', category: 'cg', text: 'D2', referenceAnswer: 'x' }
    ]
  });

  assert.equal(admin.adm.questions.length, 2);
  admin.adm.questions.forEach(q => assert.equal(q.category, 'lingue', `${q.text} deve finire in "lingue", non nella categoria originale del file`));

  admin.socket.close();
});

test('import massivo: senza categoryOverride resta il comportamento di sempre (categoria del file)', async (t) => {
  const server = await startTestServer({ seedMode: 'empty' });
  t.after(() => server.stop());
  const admin = await connectAdmin(server.url, server.adminPassword);

  await emitAndSettle(admin, 'admin:question:bulkAdd', {
    questions: [{ type: 'multiple', category: 'scienza', text: 'D1', options: ['a', 'b'], correctIndex: 0 }]
  });

  assert.equal(admin.adm.questions[0].category, 'scienza');

  admin.socket.close();
});
