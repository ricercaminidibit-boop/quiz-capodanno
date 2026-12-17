// Test di carico: simula N partecipanti connessi insieme più un round di buzzer in corsa.
// Uso: node load-test.js <url-sito> <admin-password> [numero-giocatori]
const { io } = require('socket.io-client');

const TARGET = process.argv[2] || 'http://localhost:3000';
const ADMIN_PW = process.argv[3] || '';
const N_PLAYERS = Number(process.argv[4]) || 40;
const N_TEAMS = 8;

function now() { return Date.now(); }
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function connect(role, extra = {}) {
  return new Promise((resolve, reject) => {
    const s = io(TARGET, { transports: ['websocket'], reconnection: false, timeout: 15000 });
    const t0 = now();
    s.on('connect', () => {
      s.emit('hello', { role, ...extra });
      resolve({ socket: s, connectMs: now() - t0 });
    });
    s.on('connect_error', (err) => reject(err));
  });
}

(async () => {
  console.log(`\n=== Test di carico su ${TARGET} ===`);
  console.log(`Simulo ${N_PLAYERS} partecipanti su ${N_TEAMS} squadre...\n`);

  const errors = [];

  // 1. Admin + display connect
  const adminConn = await connect('admin', { adminPassword: ADMIN_PW });
  const admin = adminConn.socket;
  admin.on('error', (e) => errors.push('admin error: ' + e));
  const authOk = await new Promise((resolve) => {
    admin.once('state:admin', () => resolve(true));
    admin.once('admin:authError', () => resolve(false));
    setTimeout(() => resolve(null), 4000);
  });
  if (authOk !== true) {
    console.error('✗ Autenticazione admin fallita: controlla la password passata come secondo argomento.');
    process.exit(1);
  }
  console.log('✓ Admin autenticato correttamente.');

  const displayConn = await connect('display');
  const display = displayConn.socket;

  // 2. Create teams
  const teamNames = Array.from({ length: N_TEAMS }, (_, i) => `TestCarico-${i + 1}-${Date.now()}`);
  for (const name of teamNames) admin.emit('admin:team:create', { name });
  await wait(800);

  const pubAfterTeams = await new Promise((resolve) => {
    admin.emit('hello', { role: 'admin', adminPassword: ADMIN_PW });
    admin.once('state:public', resolve);
  });
  const createdTeams = pubAfterTeams.teams.filter(t => teamNames.includes(t.name));
  console.log(`✓ ${createdTeams.length}/${N_TEAMS} squadre create.`);
  if (createdTeams.length !== N_TEAMS) errors.push('Non tutte le squadre di test sono state create.');

  // 3. Connect N players concurrently, each joining a team round-robin
  const t0 = now();
  const playerResults = await Promise.allSettled(
    Array.from({ length: N_PLAYERS }, (_, i) => (async () => {
      const team = createdTeams[i % createdTeams.length];
      const { socket, connectMs } = await connect('player');
      const joinStart = now();
      socket.emit('player:join', { name: `Ospite${i + 1}`, teamId: team.id });
      await new Promise((resolve, reject) => {
        socket.once('player:session', resolve);
        setTimeout(() => reject(new Error('timeout join')), 10000);
      });
      return { socket, connectMs, joinMs: now() - joinStart, teamId: team.id };
    })())
  );
  const totalJoinMs = now() - t0;

  const okPlayers = playerResults.filter(r => r.status === 'fulfilled').map(r => r.value);
  const failedPlayers = playerResults.filter(r => r.status === 'rejected');
  console.log(`✓ ${okPlayers.length}/${N_PLAYERS} partecipanti connessi e iscritti in ${totalJoinMs} ms totali.`);
  if (failedPlayers.length) {
    console.log(`✗ ${failedPlayers.length} partecipanti NON si sono collegati:`);
    failedPlayers.slice(0, 5).forEach(f => console.log('   -', f.reason.message));
    errors.push(`${failedPlayers.length} partecipanti non si sono collegati.`);
  }
  if (okPlayers.length) {
    const connectTimes = okPlayers.map(p => p.connectMs).sort((a, b) => a - b);
    const joinTimes = okPlayers.map(p => p.joinMs).sort((a, b) => a - b);
    const median = (arr) => arr[Math.floor(arr.length / 2)] || 0;
    console.log(`   Tempo di connessione: min ${connectTimes[0]}ms, mediana ${median(connectTimes)}ms, max ${connectTimes[connectTimes.length - 1]}ms`);
    console.log(`   Tempo di iscrizione:  min ${joinTimes[0]}ms, mediana ${median(joinTimes)}ms, max ${joinTimes[joinTimes.length - 1]}ms`);
    if (connectTimes[connectTimes.length - 1] > 5000) errors.push('Alcune connessioni hanno impiegato più di 5 secondi (probabile "risveglio" del piano gratuito Render: normale alla PRIMA richiesta dopo un periodo di inattività, ma tienilo acceso prima che arrivino gli ospiti).');
  }

  // 4. Add a test question and open the buzzer
  admin.emit('admin:question:add', { type: 'classic', text: '[TEST CARICO] Domanda di prova', answer: 'X', points: 10 });
  await wait(600);
  let adm = await new Promise((resolve) => {
    admin.emit('hello', { role: 'admin', adminPassword: ADMIN_PW });
    admin.once('state:admin', resolve);
  });
  const testQ = adm.questions.find(q => q.text.includes('[TEST CARICO]'));
  if (!testQ) {
    errors.push('La domanda di test non è stata creata correttamente: salto il test del buzzer.');
  } else {
    admin.emit('admin:question:select', { id: testQ.id });
    await wait(400);
    admin.emit('admin:buzzer:open');
    await wait(400);

    // 5. Everyone buzzes at (almost) the same instant
    const buzzStart = now();
    okPlayers.forEach(p => p.socket.emit('player:buzz'));
    const fxBuzz = await new Promise((resolve) => {
      display.once('fx:buzz', (d) => resolve({ d, ms: now() - buzzStart }));
      setTimeout(() => resolve(null), 6000);
    });
    if (fxBuzz) {
      console.log(`✓ Il server ha riconosciuto il primo buzz in ${fxBuzz.ms} ms dall'invio simultaneo di ${okPlayers.length} buzzer.`);
    } else {
      errors.push('Nessun segnale di buzz ricevuto entro 6s: possibile sovraccarico o blocco del server.');
    }
    await wait(600);
    const pubAfterBuzz = await new Promise((resolve) => {
      admin.emit('hello', { role: 'admin', adminPassword: ADMIN_PW });
      admin.once('state:public', resolve);
    });
    console.log(`   Squadre in coda al buzzer (atteso 1): ${pubAfterBuzz.buzzOrder.length}`);
    if (pubAfterBuzz.buzzOrder.length !== 1) errors.push('Il buzzer non ha riconosciuto esattamente 1 squadra dopo la pressione simultanea.');
  }

  // 6. Cleanup: remove test teams (cascades to their players) and the test question
  console.log('\nPulizia dei dati di test dal sito reale...');
  admin.emit('admin:buzzer:reset');
  if (testQ) admin.emit('admin:question:delete', { id: testQ.id });
  for (const t of createdTeams) admin.emit('admin:team:delete', { teamId: t.id });
  await wait(800);
  okPlayers.forEach(p => p.socket.disconnect());
  admin.disconnect();
  display.disconnect();
  console.log('✓ Squadre, partecipanti e domanda di prova rimossi.');

  console.log('\n=== RISULTATO ===');
  if (errors.length === 0 && okPlayers.length === N_PLAYERS) {
    console.log(`✅ Tutto ok: ${N_PLAYERS} partecipanti simultanei gestiti correttamente dal sito online, buzzer in corsa risolto senza problemi.`);
  } else {
    console.log(`⚠️ Problemi rilevati:`);
    errors.forEach(e => console.log('  -', e));
  }
  process.exit(errors.length ? 1 : 0);
})().catch((err) => {
  console.error('\n✗ Errore durante il test:', err.message);
  process.exit(1);
});
