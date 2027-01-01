// Piccoli wrapper su socket.io-client per ridurre il boilerplate nei test: tengono
// traccia dell'ultimo stato ricevuto e offrono un modo comodo di aspettare il prossimo
// aggiornamento dopo aver emesso un evento.
const { io } = require('socket.io-client');

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function connect(url) {
  return io(url, { transports: ['websocket'], reconnection: false, timeout: 8000 });
}

async function connectAdmin(url, adminPassword) {
  const socket = connect(url);
  const ctx = { socket, adm: null, pub: null };
  socket.on('state:admin', (s) => { ctx.adm = s; });
  socket.on('state:public', (s) => { ctx.pub = s; });
  await new Promise((resolve, reject) => {
    socket.on('connect', () => socket.emit('hello', { role: 'admin', adminPassword }));
    socket.once('state:admin', () => resolve());
    socket.on('connect_error', reject);
    socket.once('admin:authError', () => reject(new Error('Password admin rifiutata')));
  });
  return ctx;
}

async function connectPlayer(url) {
  const socket = connect(url);
  const ctx = { socket, pub: null, session: null };
  socket.on('state:public', (s) => { ctx.pub = s; });
  socket.on('player:session', (s) => { ctx.session = s; });
  await new Promise((resolve, reject) => {
    socket.on('connect', () => socket.emit('hello', { role: 'player' }));
    socket.once('state:public', () => resolve());
    socket.on('connect_error', reject);
  });
  return ctx;
}

async function connectDisplay(url) {
  const socket = connect(url);
  const ctx = { socket, pub: null };
  socket.on('state:public', (s) => { ctx.pub = s; });
  await new Promise((resolve, reject) => {
    socket.on('connect', () => socket.emit('hello', { role: 'display' }));
    socket.once('state:public', () => resolve());
    socket.on('connect_error', reject);
  });
  return ctx;
}

// Emette un evento e aspetta che arrivi un nuovo state:admin/state:public (o semplicemente
// un tempo fisso se il server non dovesse rispondere con un broadcast, es. input invalido).
// 120ms bastava in locale ma si è visto fallire per un pelo su un runner CI più lento/carico
// (un giro emit → server → broadcast → client non sempre finiva in tempo): un margine più
// ampio costa pochi secondi in più a tutta la suite ma evita falsi negativi intermittenti.
async function emitAndSettle(ctx, event, payload, settleMs = 200) {
  ctx.socket.emit(event, payload);
  await wait(settleMs);
}

// Gira la ruota (categoria casuale) finché non atterra su una categoria non esclusa che ha
// almeno una domanda in coda, e lascia il gioco fermo in fase 'intro' (quella in cui le
// squadre scelgono il risponditore). Per i test conviene aggiungere la stessa domanda a
// TUTTE le categorie non-storia, così qualunque categoria esca dalla ruota la troviamo
// pronta in coda. IMPORTANTE: il "claim" del risponditore va fatto SUBITO DOPO questa
// funzione (fase 'intro'/'claiming'), mai dopo aver chiamato nextQuestion — altrimenti la
// finestra per scegliere il risponditore è già chiusa.
async function spinUntilCategoryReady(admin, { maxAttempts = 40, excludeKeys = ['storia'] } = {}) {
  for (let i = 0; i < maxAttempts; i++) {
    admin.socket.emit('admin:category:spin');
    await wait(250);
    const cat = admin.pub.category;
    if (!excludeKeys.includes(cat.categoryKey) && cat.questionsLeftInCategory > 0) return true;
    admin.socket.emit('admin:category:stop'); await wait(80);
    admin.socket.emit('admin:category:start'); await wait(80);
  }
  throw new Error(`Non ho trovato una categoria pronta (con domande in coda) dopo ${maxAttempts} tentativi`);
}

// Dopo spinUntilCategoryReady + il claim dei risponditori, avanza alla prima domanda della
// coda e aspetta che la fase raggiunga una di quelle attese.
async function advanceToQuestion(admin, expectedPhases) {
  admin.socket.emit('admin:category:nextQuestion');
  await wait(150);
  if (!expectedPhases.includes(admin.pub.category.phase)) {
    throw new Error(`Fase inattesa dopo nextQuestion: ${admin.pub.category.phase} (attese: ${expectedPhases.join(', ')})`);
  }
}

module.exports = { connect, connectAdmin, connectPlayer, connectDisplay, emitAndSettle, wait, spinUntilCategoryReady, advanceToQuestion };
