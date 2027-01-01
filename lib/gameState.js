// Stato di gioco condiviso e le funzioni che lo leggono/modificano: prima viveva tutto
// dentro server.js, qui è isolato così i moduli in sockets/ e routes/ possono usarlo senza
// doversi passare a vicenda decine di variabili. C'è una sola istanza di questo modulo per
// processo (require lo mette in cache), quindi `state` è davvero condiviso con server.js e
// con ogni modulo socket/route, esattamente come le variabili di modulo di un tempo.
const { nanoid } = require('nanoid');
const db = require('./db');

const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#d81b60'];

// ---------- Categorie della ruota ----------
const CATEGORIES = [
  { key: 'lingue', label: 'Lingue', color: '#f4a6a6', emoji: '🗣️' },
  { key: 'cg', label: 'Cultura Generale', color: '#ffcf9e', emoji: '🧠' },
  { key: 'musica', label: 'Sarabanda', color: '#f6b4d6', emoji: '🎵' },
  { key: 'logica', label: 'Logica', color: '#c9aef0', emoji: '🧩' },
  { key: 'scienza', label: 'Scienza', color: '#a3c9f2', emoji: '🔬' },
  { key: 'opera', label: "Riconosci l'opera", color: '#9fe0c7', emoji: '🖼️' },
  { key: 'storia', label: 'Storia', color: '#d9c9a3', emoji: '🗺️' },
  { key: 'spettacolo', label: 'Spettacolo', color: '#f5e39e', emoji: '🎬' }
];
// Categoria di riferimento per i tipi domanda a buzzer quando non hanno un campo category esplicito
const FALLBACK_CATEGORY_BY_TYPE = { song: 'musica', image: 'opera', circuit: 'logica' };
// Categorie giocate col "gioco mappa" (rivelazione personaggi su un'immagine, timer condiviso, punti assegnati manualmente)
const REVEAL_CATEGORIES = new Set(['storia']);
const CATEGORY_TIME_LIMIT_SEC = { logica: 180 };
const DEFAULT_CATEGORY_TIME_SEC = 90;

function categoryTimeLimitMs(key) {
  return (CATEGORY_TIME_LIMIT_SEC[key] || DEFAULT_CATEGORY_TIME_SEC) * 1000;
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function freshCatRound() {
  return {
    active: false,
    phase: 'idle', // idle | wheelReady | intro | claiming | question | reveal | exhausted | historyGame | historyScoring
    categoryKey: null,
    wheelResultIndex: null,
    wheelSpinToken: null,
    responders: {}, // teamId -> playerId
    visibility: {}, // teamId -> { hidden, since }
    queue: [],
    currentQuestionId: null,
    teamDeadlines: {}, // teamId -> timestamp ms
    submissions: {}, // teamId -> { optionIndex, correct, timedOut, submittedAt }
    timers: {}, // teamId -> Timeout (not broadcast)
    songPlaying: false,
    songToken: null,
    fiftyFifty: {}, // teamId -> [eliminatedIndex1, eliminatedIndex2]
    historyQuestionId: null,
    historyRevealed: [], // character ids already rivelati
    historyTimerDeadline: null, // ms epoch, null se non avviato
    historyTimerRunning: false,
    historyTimerHandle: null, // Timeout (not broadcast)
    gridQuestionId: null,
    gridCells: {}, // "r-c" -> teamId
    buzzOrder: [], // [{teamId, teamName, color, time}] chi ha buzzato, in ordine
    buzzExcluded: [], // teamId esclusi perché hanno già risposto male
    buzzerOpen: false,
    buzzDone: false,
    // false (default): un solo dispositivo per squadra, scelto all'inizio della manche, può
    // rispondere/buzzare per tutta la categoria. true: ogni dispositivo della squadra può
    // rispondere a ogni domanda, senza dover scegliere nessuno in anticipo (conta solo il
    // primo invio/buzz della squadra, come già succede quando c'è un risponditore unico).
    openToAll: false
  };
}

function freshRound() {
  return {
    phase: 'lobby', // lobby | question | reveal
    currentQuestionId: null,
    buzzerOpen: false,
    buzzOrder: [], // [{teamId, teamName, color, playerName, time}]
    excludedTeams: [],
    revealed: false,
    imageRevealStep: 0,
    songPlaying: false,
    songToken: null,
    wheel: { spinning: false, resultIndex: null, spinToken: null },
    answerDeadline: null,
    timerToken: null
  };
}

function freshScarsissima() {
  return { active: false, teamId: null, teamName: null, color: null, token: null, outcome: null, targetTeamId: null, targetTeamName: null };
}

// L'intero stato mutabile del gioco, condiviso per riferimento da ogni modulo che fa
// `require('../lib/gameState').state`. Le letture/scritture vanno sempre fatte come
// `state.round`, mai distrutte in una variabile locale (altrimenti una riassegnazione come
// `state.round = freshRound()` non sarebbe vista dagli altri moduli).
const state = {
  io: null,
  round: freshRound(),
  catRound: freshCatRound(),
  countdown: { active: false, targetTime: null, token: null },
  podiumVisible: false,
  statsVisible: false,
  scarsissima: freshScarsissima(),
  // Pila per "Annulla ultima azione": ogni azione admin accoda uno snapshot, l'undo
  // (ripetibile) ne toglie uno alla volta tornando indietro passo per passo.
  undoStack: [],
  // Modalità "Prova generale": uno snapshot unico preso all'ingresso, ripristinato
  // esattamente all'uscita, così qualunque prova (punteggi finti, domande di test,
  // reset) sparisce senza lasciare traccia sul gioco vero.
  practiceMode: false,
  practiceSnapshot: null,
  connectedPlayers: new Map() // socket.id -> { playerId, teamId }
};

const UNDO_STACK_LIMIT = 20;

function init(io) {
  state.io = io;
}

function captureSnapshot() {
  const { timers, historyTimerHandle, ...catRoundSafe } = state.catRound;
  return {
    db: JSON.parse(JSON.stringify(db.getState())),
    round: JSON.parse(JSON.stringify(state.round)),
    catRound: JSON.parse(JSON.stringify(catRoundSafe)),
    scarsissima: JSON.parse(JSON.stringify(state.scarsissima)),
    podiumVisible: state.podiumVisible,
    statsVisible: state.statsVisible,
    countdown: JSON.parse(JSON.stringify(state.countdown))
  };
}

function applySnapshot(snapshot) {
  clearAllCatTimers();
  if (state.catRound.historyTimerHandle) clearTimeout(state.catRound.historyTimerHandle);
  db.setState(JSON.parse(JSON.stringify(snapshot.db))).write();
  state.round = JSON.parse(JSON.stringify(snapshot.round));
  state.catRound = { ...JSON.parse(JSON.stringify(snapshot.catRound)), timers: {}, historyTimerHandle: null };
  state.scarsissima = JSON.parse(JSON.stringify(snapshot.scarsissima));
  state.podiumVisible = snapshot.podiumVisible;
  state.statsVisible = !!snapshot.statsVisible;
  state.countdown = JSON.parse(JSON.stringify(snapshot.countdown));
}

function snapshotForUndo() {
  state.undoStack.push(captureSnapshot());
  if (state.undoStack.length > UNDO_STACK_LIMIT) state.undoStack.shift();
}

function clearAnswerTimer() {
  state.round.answerDeadline = null;
  state.round.timerToken = null;
}

function findTeam(teamId) {
  return db.get('teams').find({ id: teamId }).value();
}

function currentQuestion() {
  if (!state.round.currentQuestionId) return null;
  return db.get('questions').find({ id: state.round.currentQuestionId }).value() || null;
}

function publicQuestion(q) {
  if (!q) return null;
  const { answer, correctIndex, ...rest } = q;
  return rest;
}

// ---------- Modalità categorie ----------
function remainingCategories() {
  const used = db.get('categoryGame.usedCategories').value() || [];
  return CATEGORIES.filter(c => !used.includes(c.key) || c.key === state.catRound.categoryKey);
}

function clearAllCatTimers() {
  Object.values(state.catRound.timers).forEach(t => clearTimeout(t));
  state.catRound.timers = {};
}

function checkCatAllSubmitted() {
  const teams = db.get('teams').value();
  if (!teams.length) return false;
  return teams.every(t => state.catRound.submissions[t.id]);
}

function finishCatQuestionIfComplete() {
  if (checkCatAllSubmitted()) {
    clearAllCatTimers();
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (q && (q.type === 'multiple' || q.type === 'match')) resolveCatRoundReveal(q);
    state.catRound.phase = 'reveal';
    broadcastAll();
  }
}

// Alla rivelazione di fine manche (risposta multipla / abbinamento): assegna punteggio,
// aggiorna gli streak di bonus/malus e annuncia il risultato di ogni squadra a schermo,
// una dopo l'altra con un piccolo ritardo, invece che man mano che rispondevano durante
// la domanda. Così nessuno scopre chi ha indovinato prima che la manche sia conclusa.
function resolveCatRoundReveal(q) {
  const teams = db.get('teams').value();
  let delay = 0;
  teams.forEach(t => {
    const sub = state.catRound.submissions[t.id];
    if (!sub || sub.resolved) return;
    sub.resolved = true;
    const pts = sub.correct ? (q.points || 10) : 0;
    setTimeout(() => {
      if (pts > 0) {
        awardPoints(t.id, pts, `Risposta corretta: "${q && q.text ? q.text.slice(0, 80) : 'domanda'}"`);
      }
      applyStreakUpdate(t.id, !!sub.correct);
      const team2 = findTeam(t.id);
      if (team2) {
        state.io.to('game').emit('fx:category:answered', {
          teamId: t.id, teamName: team2.name, color: team2.color,
          correct: !!sub.correct, points: pts
        });
      }
      broadcastAll();
    }, delay);
    delay += 350;
  });
}

function scheduleCatTimeout(teamId) {
  if (state.catRound.timers[teamId]) clearTimeout(state.catRound.timers[teamId]);
  const delay = Math.max(50, state.catRound.teamDeadlines[teamId] - Date.now());
  state.catRound.timers[teamId] = setTimeout(() => {
    if (state.catRound.submissions[teamId]) return;
    const q = db.get('questions').find({ id: state.catRound.currentQuestionId }).value();
    if (q && q.type === 'open') {
      // Le domande aperte sono giudicate a mano dal conduttore alla rivelazione: qui lo
      // streak va già fissato su "sbagliato" per chi non ha risposto in tempo.
      state.catRound.submissions[teamId] = { optionIndex: null, answerText: '', correct: false, pointsAwarded: 0, timedOut: true, submittedAt: Date.now(), streakApplied: true };
      applyStreakUpdate(teamId, false);
    } else {
      // Risposta multipla / abbinamento: il tempo scaduto conta come sbagliato, ma punteggio,
      // streak e annuncio a schermo restano in sospeso fino alla rivelazione di fine manche.
      state.catRound.submissions[teamId] = { optionIndex: null, order: null, correct: false, timedOut: true, submittedAt: Date.now(), resolved: false };
    }
    finishCatQuestionIfComplete();
    if (state.catRound.phase === 'question') broadcastAll();
  }, delay);
}

function publicCategoryQuestion(q, phase, revealAnswer) {
  if (!q) return null;
  const { correctIndex, referenceAnswer, correctLetters, answer, ...rest } = q;
  if (revealAnswer) rest.answer = answer;
  if (phase === 'questionTextOnly' && rest.options) {
    const { options, ...withoutOptions } = rest;
    return withoutOptions;
  }
  return rest;
}

function publicGridGame() {
  if (state.catRound.phase !== 'grid') return null;
  const q = state.catRound.gridQuestionId ? db.get('questions').find({ id: state.catRound.gridQuestionId }).value() : null;
  if (!q) return null;
  return {
    text: q.text,
    rows: q.rows || [],
    cols: q.cols || [],
    cells: state.catRound.gridCells
  };
}

function publicHistoryGame() {
  if (!['historyGame', 'historyScoring'].includes(state.catRound.phase)) return null;
  const hq = state.catRound.historyQuestionId ? db.get('questions').find({ id: state.catRound.historyQuestionId }).value() : null;
  if (!hq) return null;
  return {
    mapImageUrl: hq.mapImageUrl,
    text: hq.text,
    scoring: state.catRound.phase === 'historyScoring',
    timerDeadline: state.catRound.historyTimerDeadline,
    timerRunning: state.catRound.historyTimerRunning,
    characters: (hq.characters || []).map(c => {
      const isRevealed = state.catRound.historyRevealed.includes(c.id);
      return isRevealed
        ? { id: c.id, x: c.x, y: c.y, name: c.name, imageUrl: c.imageUrl, revealed: true }
        : { id: c.id, x: c.x, y: c.y, revealed: false };
    })
  };
}

function catPublicState() {
  const q = state.catRound.currentQuestionId ? db.get('questions').find({ id: state.catRound.currentQuestionId }).value() : null;
  const revealed = state.catRound.phase === 'reveal';
  return {
    active: state.catRound.active,
    phase: state.catRound.phase,
    categoryKey: state.catRound.categoryKey,
    wheelSegments: remainingCategories(),
    wheelResultIndex: state.catRound.wheelResultIndex,
    wheelSpinToken: state.catRound.wheelSpinToken,
    question: publicCategoryQuestion(q, state.catRound.phase, state.catRound.phase === 'buzzQuestion' && state.catRound.buzzDone),
    responders: Object.fromEntries(Object.entries(state.catRound.responders).map(([teamId, playerId]) => {
      const p = db.get('players').find({ id: playerId }).value();
      return [teamId, { playerId, playerName: p ? p.name : '?' }];
    })),
    teamDeadlines: state.catRound.teamDeadlines,
    submissions: Object.fromEntries(Object.entries(state.catRound.submissions).map(([tid, s]) => [
      tid, revealed ? s : { submitted: true, timedOut: !!s.timedOut }
    ])),
    correctIndex: revealed && q && q.type === 'multiple' ? q.correctIndex : null,
    referenceAnswer: revealed && q && q.type === 'open' ? (q.referenceAnswer || null) : null,
    correctLetters: revealed && q && q.type === 'match' ? q.correctLetters : null,
    questionsLeftInCategory: state.catRound.queue.length,
    timeLimitMs: state.catRound.categoryKey ? categoryTimeLimitMs(state.catRound.categoryKey) : null,
    songPlaying: state.catRound.songPlaying,
    songToken: state.catRound.songToken,
    fiftyFifty: state.catRound.fiftyFifty,
    isRevealCategory: REVEAL_CATEGORIES.has(state.catRound.categoryKey),
    buzzOrder: state.catRound.buzzOrder,
    buzzExcluded: state.catRound.buzzExcluded,
    buzzerOpen: state.catRound.buzzerOpen,
    buzzDone: state.catRound.buzzDone,
    visibility: state.catRound.visibility,
    openToAll: state.catRound.openToAll,
    historyGame: publicHistoryGame(),
    gridGame: publicGridGame()
  };
}

// Avanza alla prossima domanda della coda, o segna la categoria come esaurita.
// Condivisa da ogni modo in cui una domanda può concludersi (MC/open/match, buzzer, griglia, storia),
// così l'uscita da una categoria è sempre la stessa, qualunque sia il tipo di domanda appena giocata.
function advanceCategoryQueue() {
  clearAllCatTimers();
  if (!state.catRound.queue.length) {
    const used = db.get('categoryGame.usedCategories').value() || [];
    if (state.catRound.categoryKey && !used.includes(state.catRound.categoryKey)) {
      db.set('categoryGame.usedCategories', [...used, state.catRound.categoryKey]).write();
    }
    state.catRound.phase = 'exhausted';
    state.catRound.currentQuestionId = null;
    broadcastAll();
    return;
  }
  const qId = state.catRound.queue.shift();
  const q = db.get('questions').find({ id: qId }).value();

  if (q && ['song', 'image', 'circuit'].includes(q.type)) {
    state.catRound.currentQuestionId = qId;
    state.catRound.buzzOrder = [];
    state.catRound.buzzExcluded = [];
    state.catRound.buzzerOpen = true;
    state.catRound.buzzDone = false;
    state.catRound.songPlaying = false;
    state.catRound.songToken = nanoid(6);
    state.catRound.phase = 'buzzQuestion';
    broadcastAll();
    return;
  }

  if (q && q.type === 'grid') {
    state.catRound.currentQuestionId = qId;
    state.catRound.gridQuestionId = qId;
    state.catRound.gridCells = {};
    state.catRound.phase = 'grid';
    broadcastAll();
    return;
  }

  state.catRound.currentQuestionId = qId;
  state.catRound.submissions = {};
  state.catRound.fiftyFifty = {};
  state.catRound.songPlaying = false;
  state.catRound.songToken = nanoid(6);

  if (q && q.type === 'multiple') {
    state.catRound.phase = 'questionTextOnly';
    broadcastAll();
    return;
  }

  const limitMs = categoryTimeLimitMs(state.catRound.categoryKey);
  const now = Date.now();
  db.get('teams').value().forEach(t => {
    state.catRound.teamDeadlines[t.id] = now + limitMs;
    scheduleCatTimeout(t.id);
  });
  state.catRound.phase = 'question';
  broadcastAll();
}

// ---------- Stato pubblico / admin ----------
function publicState() {
  const q = currentQuestion();
  return {
    phase: state.round.phase,
    question: publicQuestion(q),
    buzzerOpen: state.round.buzzerOpen,
    buzzOrder: state.round.buzzOrder,
    excludedTeams: state.round.excludedTeams,
    revealed: state.round.revealed,
    answer: state.round.revealed && q ? q.answer : null,
    imageRevealStep: state.round.imageRevealStep,
    songPlaying: state.round.songPlaying,
    songToken: state.round.songToken,
    wheel: {
      spinning: state.round.wheel.spinning,
      resultIndex: state.round.wheel.resultIndex,
      spinToken: state.round.wheel.spinToken,
      segments: db.get('wheel.segments').value()
    },
    answerDeadline: state.round.answerDeadline,
    countdown: state.countdown,
    podium: state.podiumVisible,
    stats: state.statsVisible ? endOfNightStats() : null,
    practiceMode: state.practiceMode,
    teams: db.get('teams').value(),
    settings: db.get('settings').value(),
    rosterActive: !!db.get('settings.rosterEnabled').value() && db.get('roster').value().length > 0,
    rosterAvailable: db.get('roster').value()
      .filter(r => !r.claimedPlayerId)
      .map(r => ({ id: r.id, name: r.name })),
    category: catPublicState(),
    scarsissima: state.scarsissima
  };
}

function adminState() {
  const onlineTeamIds = new Set([...state.connectedPlayers.values()].map(p => p.teamId));
  return {
    currentQuestion: currentQuestion(),
    questions: db.get('questions').value(),
    assets: db.get('assets').value(),
    players: db.get('players').value().map(p => ({
      ...p,
      online: [...state.connectedPlayers.values()].some(c => c.playerId === p.id)
    })),
    onlineTeamIds: [...onlineTeamIds],
    roster: db.get('roster').value(),
    categoryVisibility: state.catRound.visibility,
    categoryCurrentQuestion: state.catRound.currentQuestionId ? db.get('questions').find({ id: state.catRound.currentQuestionId }).value() : null,
    categoryHistoryQuestion: state.catRound.historyQuestionId ? db.get('questions').find({ id: state.catRound.historyQuestionId }).value() : null,
    pointsLog: [...(db.get('pointsLog').value() || [])].reverse(),
    undoStackSize: state.undoStack.length
  };
}

function broadcastPublic() {
  state.io.to('game').emit('state:public', publicState());
}
function broadcastAdmin() {
  state.io.to('admins').emit('state:admin', adminState());
}
function broadcastAll() {
  broadcastPublic();
  broadcastAdmin();
}

function markWrong(teamId, isTimeout) {
  const team = findTeam(teamId);
  if (!team) return;
  if (!state.round.excludedTeams.includes(teamId)) state.round.excludedTeams.push(teamId);
  state.round.buzzOrder = [];
  state.round.buzzerOpen = true;
  clearAnswerTimer();
  applyStreakUpdate(teamId, false);
  broadcastPublic();
  state.io.to('game').emit('fx:wrong', { teamId, teamName: team.name, color: team.color, timeout: !!isTimeout });
}

// ---------- Bonus streak system (2 di fila = 50:50, 3 di fila = furto, 5 sbagliate = ruota scarsissima) ----------
function applyStreakUpdate(teamId, correct) {
  const team = findTeam(teamId);
  if (!team) return;
  if (correct) {
    const newStreak = (team.correctStreak || 0) + 1;
    const patch = { correctStreak: newStreak, wrongStreak: 0 };
    if (newStreak === 2) patch.fiftyFiftyBonus = (team.fiftyFiftyBonus || 0) + 1;
    if (newStreak === 3) {
      patch.stealBonus = (team.stealBonus || 0) + 1;
      patch.correctStreak = 0;
    }
    db.get('teams').find({ id: teamId }).assign(patch).write();
    if (newStreak === 2) state.io.to('game').emit('fx:bonusUnlocked', { teamId, teamName: team.name, color: team.color, bonusType: 'fiftyfifty' });
    if (newStreak === 3) state.io.to('game').emit('fx:bonusUnlocked', { teamId, teamName: team.name, color: team.color, bonusType: 'steal' });
  } else {
    const newWrongStreak = (team.wrongStreak || 0) + 1;
    const patch = { wrongStreak: newWrongStreak, correctStreak: 0 };
    if (newWrongStreak >= 5 && !team.scarsissimaEligible) {
      patch.scarsissimaEligible = true;
      state.io.to('game').emit('fx:scarsissimaEligible', { teamId, teamName: team.name, color: team.color });
    }
    db.get('teams').find({ id: teamId }).assign(patch).write();
  }
}

// Applica una variazione di punteggio a una squadra e la registra nella cronologia
// (tab admin "Cronologia punti"), con il motivo in italiano. extraPatch permette di
// scrivere anche altri campi (es. stealBonus) nella stessa operazione.
function awardPoints(teamId, delta, reason, extraPatch = {}) {
  const team = findTeam(teamId);
  if (!team) return;
  delta = Number(delta) || 0;
  const patch = { ...extraPatch };
  if (delta !== 0) patch.score = (team.score || 0) + delta;
  if (Object.keys(patch).length) db.get('teams').find({ id: teamId }).assign(patch).write();
  if (delta !== 0) {
    const entry = {
      id: nanoid(8),
      ts: Date.now(),
      teamId,
      teamName: team.name,
      color: team.color,
      delta,
      reason: String(reason || '').slice(0, 200)
    };
    const log = db.get('pointsLog').value() || [];
    log.push(entry);
    if (log.length > 300) log.shift();
    db.set('pointsLog', log).write();
  }
}

// Riepilogo statistiche di fine serata: calcolato solo dalla cronologia punti e dalle
// squadre attuali, nessuno stato nuovo da tenere aggiornato durante il gioco. Mostrato sullo
// schermo grande solo quando il conduttore lo richiede esplicitamente (state.statsVisible).
function endOfNightStats() {
  const log = db.get('pointsLog').value() || [];
  const teams = db.get('teams').value();
  if (!log.length || !teams.length) return null;

  const perTeam = {};
  teams.forEach(t => { perTeam[t.id] = { teamId: t.id, teamName: t.name, color: t.color, gained: 0, lost: 0, events: 0 }; });

  let biggestGain = null;
  let biggestLoss = null;
  // Per contare i cambi di leadership si riscorre la cronologia in ordine cronologico,
  // ricostruendo il punteggio corrente di ogni squadra passo per passo.
  const runningScore = {};
  teams.forEach(t => { runningScore[t.id] = 0; });
  let currentLeaderId = null;
  let leadChanges = 0;

  [...log].sort((a, b) => a.ts - b.ts).forEach(entry => {
    if (!perTeam[entry.teamId]) return; // squadra nel frattempo eliminata: ignorata nel riepilogo
    perTeam[entry.teamId].events += 1;
    if (entry.delta > 0) perTeam[entry.teamId].gained += entry.delta;
    else perTeam[entry.teamId].lost += -entry.delta;

    if (!biggestGain || entry.delta > biggestGain.delta) biggestGain = entry;
    if (!biggestLoss || entry.delta < biggestLoss.delta) biggestLoss = entry;

    runningScore[entry.teamId] = (runningScore[entry.teamId] || 0) + entry.delta;
    const ranked = Object.entries(runningScore).sort((a, b) => b[1] - a[1]);
    const topScore = ranked[0][1];
    const topTeamIds = ranked.filter(([, s]) => s === topScore).map(([id]) => id);
    // Una "testa" è valida solo se un'unica squadra è al comando (un pareggio non conta
    // come cambio di leadership, né come nuova leadership).
    if (topTeamIds.length === 1 && topTeamIds[0] !== currentLeaderId) {
      if (currentLeaderId !== null) leadChanges += 1;
      currentLeaderId = topTeamIds[0];
    }
  });

  const perTeamList = Object.values(perTeam);
  const mostActiveTeam = perTeamList.reduce((best, t) => (t.events > (best ? best.events : -1) ? t : best), null);
  const topGainer = perTeamList.reduce((best, t) => (t.gained > (best ? best.gained : -1) ? t : best), null);

  return {
    totalEvents: log.length,
    leadChanges,
    biggestGain: biggestGain ? { teamName: biggestGain.teamName, color: biggestGain.color, delta: biggestGain.delta, reason: biggestGain.reason } : null,
    biggestLoss: (biggestLoss && biggestLoss.delta < 0) ? { teamName: biggestLoss.teamName, color: biggestLoss.color, delta: biggestLoss.delta, reason: biggestLoss.reason } : null,
    mostActiveTeam: mostActiveTeam ? { teamName: mostActiveTeam.teamName, color: mostActiveTeam.color, events: mostActiveTeam.events } : null,
    topGainer: topGainer ? { teamName: topGainer.teamName, color: topGainer.color, gained: topGainer.gained } : null,
    perTeam: perTeamList
  };
}

// Trova la squadra con più punti, escludendo una squadra (usata per il bersaglio
// automatico del bonus "Ruba un punto": deve sempre colpire la squadra in testa).
function leaderOtherThan(teamId) {
  const others = db.get('teams').value().filter(t => t.id !== teamId);
  if (!others.length) return null;
  return others.reduce((best, t) => (t.score || 0) > (best.score || 0) ? t : best, others[0]);
}

function triggerScarsissima(teamId) {
  const team = findTeam(teamId);
  if (!team) return;
  db.get('teams').find({ id: teamId }).assign({ wrongStreak: 0, scarsissimaEligible: false }).write();
  state.scarsissima = { active: true, teamId, teamName: team.name, color: team.color, token: nanoid(6), outcome: null, targetTeamId: null, targetTeamName: null };
  broadcastAll();
  setTimeout(() => {
    const current = findTeam(teamId);
    if (!current) return;
    const others = db.get('teams').value().filter(t => t.id !== teamId);
    const isBonus = Math.random() < 0.5;
    if (isBonus) {
      awardPoints(teamId, 2, 'Premio di consolazione (Squadra scarsissima)');
      if (others.length) {
        const target = others[Math.floor(Math.random() * others.length)];
        awardPoints(target.id, -2, `Furto premio di consolazione da ${current.name} (Squadra scarsissima)`);
        state.scarsissima.targetTeamId = target.id;
        state.scarsissima.targetTeamName = target.name;
      }
      state.scarsissima.outcome = 'bonus';
    } else {
      awardPoints(teamId, -2, 'Punizione all\'ignoranza (Squadra scarsissima)');
      state.scarsissima.outcome = 'malus';
    }
    broadcastAll();
    setTimeout(() => { state.scarsissima.active = false; broadcastPublic(); }, 8000);
  }, 5000);
}

// Avvolge un handler socket per farlo eseguire solo da un socket autenticato come admin,
// prendendo uno snapshot per "Annulla ultima azione" prima di ogni azione (tranne l'undo
// stesso). Usata da ogni modulo sockets/*.js per registrare i propri eventi admin:*.
function makeOnAdmin(socket) {
  return function onAdmin(event, handler) {
    socket.on(event, (payload) => {
      if (!socket.data.isAdmin) return;
      if (event !== 'admin:undo') snapshotForUndo();
      handler(payload);
    });
  };
}

module.exports = {
  db,
  state,
  init,
  makeOnAdmin,
  COLORS,
  CATEGORIES,
  FALLBACK_CATEGORY_BY_TYPE,
  REVEAL_CATEGORIES,
  categoryTimeLimitMs,
  shuffleArray,
  freshRound,
  freshCatRound,
  freshScarsissima,
  snapshotForUndo,
  captureSnapshot,
  applySnapshot,
  clearAnswerTimer,
  findTeam,
  currentQuestion,
  publicQuestion,
  remainingCategories,
  clearAllCatTimers,
  checkCatAllSubmitted,
  finishCatQuestionIfComplete,
  resolveCatRoundReveal,
  scheduleCatTimeout,
  publicCategoryQuestion,
  publicGridGame,
  publicHistoryGame,
  catPublicState,
  advanceCategoryQueue,
  publicState,
  adminState,
  broadcastPublic,
  broadcastAdmin,
  broadcastAll,
  markWrong,
  applyStreakUpdate,
  awardPoints,
  leaderOtherThan,
  triggerScarsissima,
  endOfNightStats
};
