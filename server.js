const path = require('path');
const fs = require('fs');
const express = require('express');
const http = require('http');
const multer = require('multer');
const { nanoid } = require('nanoid');
const qrcode = require('qrcode');

const db = require('./lib/db');
const { getLanAddresses } = require('./lib/network');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function checkAdminAuth(req, res) {
  if (!ADMIN_PASSWORD) return true;
  const supplied = req.get('x-admin-password') || req.query.password || '';
  if (supplied === ADMIN_PASSWORD) return true;
  res.status(401).json({ error: 'Password conduttore non valida' });
  return false;
}

const app = express();
const server = http.createServer(app);
const { Server } = require('socket.io');
const io = new Server(server, { maxHttpBufferSize: 1e6 });

app.use(express.json());
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/player', (req, res) => res.sendFile(path.join(__dirname, 'public', 'player.html')));
app.get('/display', (req, res) => res.sendFile(path.join(__dirname, 'public', 'display.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// ---------- Upload handling ----------
const ALLOWED_MIME = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'audio/mpeg': 'audio',
  'audio/mp3': 'audio',
  'audio/wav': 'audio',
  'audio/x-wav': 'audio',
  'audio/ogg': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'audio/aac': 'audio'
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${nanoid(12)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME[file.mimetype]) cb(null, true);
    else cb(new Error('Tipo di file non supportato: ' + file.mimetype));
  }
});

app.post('/api/upload', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Nessun file ricevuto' });
    const kind = ALLOWED_MIME[req.file.mimetype] || 'file';
    const asset = {
      id: nanoid(10),
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimetype: req.file.mimetype,
      kind,
      url: `/uploads/${req.file.filename}`,
      createdAt: Date.now()
    };
    db.get('assets').push(asset).write();
    res.json(asset);
    broadcastAdmin();
  });
});

app.get('/api/assets', (req, res) => {
  res.json(db.get('assets').value());
});

app.delete('/api/assets/:id', (req, res) => {
  const asset = db.get('assets').find({ id: req.params.id }).value();
  if (!asset) return res.status(404).json({ error: 'not found' });
  const filePath = path.join(UPLOAD_DIR, asset.filename);
  fs.unlink(filePath, () => {});
  db.get('assets').remove({ id: req.params.id }).write();
  res.json({ ok: true });
  broadcastAdmin();
});

// ---------- Full backup / restore (safety net for hosts with ephemeral disks) ----------
app.get('/api/backup', (req, res) => {
  if (!checkAdminAuth(req, res)) return;
  const assets = db.get('assets').value();
  const assetsWithData = assets.map(a => {
    const filePath = path.join(UPLOAD_DIR, a.filename);
    let dataBase64 = null;
    try { dataBase64 = fs.readFileSync(filePath).toString('base64'); } catch (e) {}
    return { ...a, dataBase64 };
  });
  res.json({
    version: 1,
    exportedAt: Date.now(),
    teams: db.get('teams').value(),
    players: db.get('players').value(),
    roster: db.get('roster').value(),
    questions: db.get('questions').value(),
    wheel: db.get('wheel').value(),
    settings: db.get('settings').value(),
    categoryGame: db.get('categoryGame').value(),
    assets: assetsWithData
  });
});

app.post('/api/restore', express.json({ limit: '60mb' }), (req, res) => {
  if (!checkAdminAuth(req, res)) return;
  const b = req.body || {};
  try {
    if (Array.isArray(b.assets)) {
      for (const a of b.assets) {
        if (!a.filename || !a.dataBase64) continue;
        fs.writeFileSync(path.join(UPLOAD_DIR, a.filename), Buffer.from(a.dataBase64, 'base64'));
      }
      db.set('assets', b.assets.map(({ dataBase64, ...rest }) => rest)).write();
    }
    if (Array.isArray(b.teams)) db.set('teams', b.teams).write();
    if (Array.isArray(b.players)) db.set('players', b.players).write();
    if (Array.isArray(b.roster)) db.set('roster', b.roster).write();
    if (Array.isArray(b.questions)) db.set('questions', b.questions).write();
    if (b.wheel && Array.isArray(b.wheel.segments)) db.set('wheel', b.wheel).write();
    if (b.settings) db.set('settings', b.settings).write();
    if (b.categoryGame) db.set('categoryGame', b.categoryGame).write();
    round = freshRound();
    clearAllCatTimers();
    catRound = freshCatRound();
    res.json({ ok: true });
    broadcastAll();
  } catch (e) {
    res.status(400).json({ error: 'Backup non valido: ' + e.message });
  }
});

// ---------- Network / QR helpers ----------
app.get('/api/network', (req, res) => {
  res.json({ addresses: getLanAddresses(), port: PORT, publicUrl: PUBLIC_URL || null });
});

app.get('/api/keepalive', (req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.get('/api/qrcode', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text) return res.status(400).end();
  try {
    const buf = await qrcode.toBuffer(text, { width: 280, margin: 1 });
    res.set('Content-Type', 'image/png');
    res.send(buf);
  } catch (e) {
    res.status(500).end();
  }
});

// ---------- Game state ----------
const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#d81b60'];

// ---------- Category quiz mode (ruota categorie + risposta multipla simultanea) ----------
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
    buzzDone: false
  };
}
let catRound = freshCatRound();

function remainingCategories() {
  const used = db.get('categoryGame.usedCategories').value() || [];
  return CATEGORIES.filter(c => !used.includes(c.key) || c.key === catRound.categoryKey);
}

function clearAllCatTimers() {
  Object.values(catRound.timers).forEach(t => clearTimeout(t));
  catRound.timers = {};
}

function checkCatAllSubmitted() {
  const teams = db.get('teams').value();
  if (!teams.length) return false;
  return teams.every(t => catRound.submissions[t.id]);
}

function finishCatQuestionIfComplete() {
  if (checkCatAllSubmitted()) {
    clearAllCatTimers();
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (q && (q.type === 'multiple' || q.type === 'match')) resolveCatRoundReveal(q);
    catRound.phase = 'reveal';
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
    const sub = catRound.submissions[t.id];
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
        io.to('game').emit('fx:category:answered', {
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
  if (catRound.timers[teamId]) clearTimeout(catRound.timers[teamId]);
  const delay = Math.max(50, catRound.teamDeadlines[teamId] - Date.now());
  catRound.timers[teamId] = setTimeout(() => {
    if (catRound.submissions[teamId]) return;
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (q && q.type === 'open') {
      // Le domande aperte sono giudicate a mano dal conduttore alla rivelazione: qui lo
      // streak va già fissato su "sbagliato" per chi non ha risposto in tempo.
      catRound.submissions[teamId] = { optionIndex: null, answerText: '', correct: false, pointsAwarded: 0, timedOut: true, submittedAt: Date.now(), streakApplied: true };
      applyStreakUpdate(teamId, false);
    } else {
      // Risposta multipla / abbinamento: il tempo scaduto conta come sbagliato, ma punteggio,
      // streak e annuncio a schermo restano in sospeso fino alla rivelazione di fine manche.
      catRound.submissions[teamId] = { optionIndex: null, order: null, correct: false, timedOut: true, submittedAt: Date.now(), resolved: false };
    }
    finishCatQuestionIfComplete();
    if (catRound.phase === 'question') broadcastAll();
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
  if (catRound.phase !== 'grid') return null;
  const q = catRound.gridQuestionId ? db.get('questions').find({ id: catRound.gridQuestionId }).value() : null;
  if (!q) return null;
  return {
    text: q.text,
    rows: q.rows || [],
    cols: q.cols || [],
    cells: catRound.gridCells
  };
}

function catPublicState() {
  const q = catRound.currentQuestionId ? db.get('questions').find({ id: catRound.currentQuestionId }).value() : null;
  const revealed = catRound.phase === 'reveal';
  return {
    active: catRound.active,
    phase: catRound.phase,
    categoryKey: catRound.categoryKey,
    wheelSegments: remainingCategories(),
    wheelResultIndex: catRound.wheelResultIndex,
    wheelSpinToken: catRound.wheelSpinToken,
    question: publicCategoryQuestion(q, catRound.phase, catRound.phase === 'buzzQuestion' && catRound.buzzDone),
    responders: Object.fromEntries(Object.entries(catRound.responders).map(([teamId, playerId]) => {
      const p = db.get('players').find({ id: playerId }).value();
      return [teamId, { playerId, playerName: p ? p.name : '?' }];
    })),
    teamDeadlines: catRound.teamDeadlines,
    submissions: Object.fromEntries(Object.entries(catRound.submissions).map(([tid, s]) => [
      tid, revealed ? s : { submitted: true, timedOut: !!s.timedOut }
    ])),
    correctIndex: revealed && q && q.type === 'multiple' ? q.correctIndex : null,
    referenceAnswer: revealed && q && q.type === 'open' ? (q.referenceAnswer || null) : null,
    correctLetters: revealed && q && q.type === 'match' ? q.correctLetters : null,
    questionsLeftInCategory: catRound.queue.length,
    timeLimitMs: catRound.categoryKey ? categoryTimeLimitMs(catRound.categoryKey) : null,
    songPlaying: catRound.songPlaying,
    songToken: catRound.songToken,
    fiftyFifty: catRound.fiftyFifty,
    isRevealCategory: REVEAL_CATEGORIES.has(catRound.categoryKey),
    buzzOrder: catRound.buzzOrder,
    buzzExcluded: catRound.buzzExcluded,
    buzzerOpen: catRound.buzzerOpen,
    buzzDone: catRound.buzzDone,
    visibility: catRound.visibility,
    historyGame: publicHistoryGame(),
    gridGame: publicGridGame()
  };
}

function publicHistoryGame() {
  if (!['historyGame', 'historyScoring'].includes(catRound.phase)) return null;
  const hq = catRound.historyQuestionId ? db.get('questions').find({ id: catRound.historyQuestionId }).value() : null;
  if (!hq) return null;
  return {
    mapImageUrl: hq.mapImageUrl,
    text: hq.text,
    scoring: catRound.phase === 'historyScoring',
    timerDeadline: catRound.historyTimerDeadline,
    timerRunning: catRound.historyTimerRunning,
    characters: (hq.characters || []).map(c => {
      const isRevealed = catRound.historyRevealed.includes(c.id);
      return isRevealed
        ? { id: c.id, x: c.x, y: c.y, name: c.name, imageUrl: c.imageUrl, revealed: true }
        : { id: c.id, x: c.x, y: c.y, revealed: false };
    })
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
let round = freshRound();
let countdown = { active: false, targetTime: null, token: null };
let podiumVisible = false;
let scarsissima = { active: false, teamId: null, teamName: null, color: null, token: null, outcome: null, targetTeamId: null, targetTeamName: null };
let lastSnapshot = null; // per il pulsante "Annulla ultima azione" (un solo livello)

function snapshotForUndo() {
  const { timers, historyTimerHandle, ...catRoundSafe } = catRound;
  lastSnapshot = {
    db: JSON.parse(JSON.stringify(db.getState())),
    round: JSON.parse(JSON.stringify(round)),
    catRound: JSON.parse(JSON.stringify(catRoundSafe)),
    scarsissima: JSON.parse(JSON.stringify(scarsissima)),
    podiumVisible,
    countdown: JSON.parse(JSON.stringify(countdown))
  };
}

function clearAnswerTimer() {
  round.answerDeadline = null;
  round.timerToken = null;
}

// socket.id -> { playerId, teamId }
const connectedPlayers = new Map();

function currentQuestion() {
  if (!round.currentQuestionId) return null;
  return db.get('questions').find({ id: round.currentQuestionId }).value() || null;
}

function publicQuestion(q) {
  if (!q) return null;
  const { answer, correctIndex, ...rest } = q;
  return rest;
}

function publicState() {
  const q = currentQuestion();
  return {
    phase: round.phase,
    question: publicQuestion(q),
    buzzerOpen: round.buzzerOpen,
    buzzOrder: round.buzzOrder,
    excludedTeams: round.excludedTeams,
    revealed: round.revealed,
    answer: round.revealed && q ? q.answer : null,
    imageRevealStep: round.imageRevealStep,
    songPlaying: round.songPlaying,
    songToken: round.songToken,
    wheel: {
      spinning: round.wheel.spinning,
      resultIndex: round.wheel.resultIndex,
      spinToken: round.wheel.spinToken,
      segments: db.get('wheel.segments').value()
    },
    answerDeadline: round.answerDeadline,
    countdown,
    podium: podiumVisible,
    teams: db.get('teams').value(),
    settings: db.get('settings').value(),
    rosterActive: !!db.get('settings.rosterEnabled').value() && db.get('roster').value().length > 0,
    rosterAvailable: db.get('roster').value()
      .filter(r => !r.claimedPlayerId)
      .map(r => ({ id: r.id, name: r.name })),
    category: catPublicState(),
    scarsissima
  };
}

function adminState() {
  const onlineTeamIds = new Set([...connectedPlayers.values()].map(p => p.teamId));
  return {
    currentQuestion: currentQuestion(),
    questions: db.get('questions').value(),
    assets: db.get('assets').value(),
    players: db.get('players').value().map(p => ({
      ...p,
      online: [...connectedPlayers.values()].some(c => c.playerId === p.id)
    })),
    onlineTeamIds: [...onlineTeamIds],
    roster: db.get('roster').value(),
    categoryVisibility: catRound.visibility,
    categoryCurrentQuestion: catRound.currentQuestionId ? db.get('questions').find({ id: catRound.currentQuestionId }).value() : null,
    categoryHistoryQuestion: catRound.historyQuestionId ? db.get('questions').find({ id: catRound.historyQuestionId }).value() : null,
    pointsLog: [...(db.get('pointsLog').value() || [])].reverse()
  };
}

function broadcastPublic() {
  io.to('game').emit('state:public', publicState());
}
function broadcastAdmin() {
  io.to('admins').emit('state:admin', adminState());
}
function broadcastAll() {
  broadcastPublic();
  broadcastAdmin();
}

function findTeam(teamId) {
  return db.get('teams').find({ id: teamId }).value();
}

function markWrong(teamId, isTimeout) {
  const team = findTeam(teamId);
  if (!team) return;
  if (!round.excludedTeams.includes(teamId)) round.excludedTeams.push(teamId);
  round.buzzOrder = [];
  round.buzzerOpen = true;
  clearAnswerTimer();
  applyStreakUpdate(teamId, false);
  broadcastPublic();
  io.to('game').emit('fx:wrong', { teamId, teamName: team.name, color: team.color, timeout: !!isTimeout });
}

// ---------- Bonus streak system (2 di fila = furto, 3 di fila = 50:50, 5 sbagliate = ruota scarsissima) ----------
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
    if (newStreak === 2) io.to('game').emit('fx:bonusUnlocked', { teamId, teamName: team.name, color: team.color, bonusType: 'fiftyfifty' });
    if (newStreak === 3) io.to('game').emit('fx:bonusUnlocked', { teamId, teamName: team.name, color: team.color, bonusType: 'steal' });
  } else {
    const newWrongStreak = (team.wrongStreak || 0) + 1;
    const patch = { wrongStreak: newWrongStreak, correctStreak: 0 };
    if (newWrongStreak >= 5 && !team.scarsissimaEligible) {
      patch.scarsissimaEligible = true;
      io.to('game').emit('fx:scarsissimaEligible', { teamId, teamName: team.name, color: team.color });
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
  scarsissima = { active: true, teamId, teamName: team.name, color: team.color, token: nanoid(6), outcome: null, targetTeamId: null, targetTeamName: null };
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
        scarsissima.targetTeamId = target.id;
        scarsissima.targetTeamName = target.name;
      }
      scarsissima.outcome = 'bonus';
    } else {
      awardPoints(teamId, -2, 'Punizione all\'ignoranza (Squadra scarsissima)');
      scarsissima.outcome = 'malus';
    }
    broadcastAll();
    setTimeout(() => { scarsissima.active = false; broadcastPublic(); }, 8000);
  }, 5000);
}

io.on('connection', (socket) => {
  socket.join('game');

  function onAdmin(event, handler) {
    socket.on(event, (payload) => {
      if (!socket.data.isAdmin) return;
      if (event !== 'admin:undo') snapshotForUndo();
      handler(payload);
    });
  }

  onAdmin('admin:undo', () => {
    if (!lastSnapshot) return;
    clearAllCatTimers();
    if (catRound.historyTimerHandle) clearTimeout(catRound.historyTimerHandle);
    db.setState(JSON.parse(JSON.stringify(lastSnapshot.db))).write();
    round = JSON.parse(JSON.stringify(lastSnapshot.round));
    catRound = { ...JSON.parse(JSON.stringify(lastSnapshot.catRound)), timers: {}, historyTimerHandle: null };
    scarsissima = JSON.parse(JSON.stringify(lastSnapshot.scarsissima));
    podiumVisible = lastSnapshot.podiumVisible;
    countdown = JSON.parse(JSON.stringify(lastSnapshot.countdown));
    lastSnapshot = null;
    broadcastAll();
  });

  socket.on('hello', ({ role, playerId, name, adminPassword } = {}) => {
    socket.data.role = role;

    if (role === 'admin') {
      if (ADMIN_PASSWORD && adminPassword !== ADMIN_PASSWORD) {
        socket.emit('admin:authError');
        return;
      }
      socket.data.isAdmin = true;
      socket.join('admins');
    }
    if (role === 'display') socket.join('displays');

    if (role === 'player') {
      socket.join('players');
      let player = playerId ? db.get('players').find({ id: playerId }).value() : null;
      if (player) {
        connectedPlayers.set(socket.id, { playerId: player.id, teamId: player.teamId });
        socket.data.playerId = player.id;
        socket.emit('player:session', { playerId: player.id, name: player.name, teamId: player.teamId });
      }
    }

    socket.emit('state:public', publicState());
    if (role === 'admin') socket.emit('state:admin', adminState());
  });

  socket.on('player:join', ({ name, teamId, newTeamName, color, playerId } = {}) => {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return;

    let team = teamId ? findTeam(teamId) : null;
    if (!team && newTeamName) {
      const teamName = String(newTeamName).trim().slice(0, 30);
      if (!teamName) return;
      team = {
        id: nanoid(8),
        name: teamName,
        color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : COLORS[db.get('teams').size().value() % COLORS.length],
        score: 0,
        createdAt: Date.now()
      };
      db.get('teams').push(team).write();
    }
    if (!team) return;

    let player = playerId ? db.get('players').find({ id: playerId }).value() : null;
    if (player) {
      db.get('players').find({ id: player.id }).assign({ name, teamId: team.id }).write();
      player = db.get('players').find({ id: player.id }).value();
    } else {
      player = { id: nanoid(10), name, teamId: team.id, createdAt: Date.now() };
      db.get('players').push(player).write();
    }

    connectedPlayers.set(socket.id, { playerId: player.id, teamId: team.id });
    socket.data.playerId = player.id;
    socket.join('players');

    socket.emit('player:session', { playerId: player.id, name: player.name, teamId: team.id });
    broadcastAll();
  });

  socket.on('player:buzz', () => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    if (!round.buzzerOpen) return;
    if (round.excludedTeams.includes(info.teamId)) return;
    if (round.buzzOrder.some(b => b.teamId === info.teamId)) return;

    const team = findTeam(info.teamId);
    if (!team) return;
    const player = db.get('players').find({ id: info.playerId }).value();

    round.buzzOrder.push({
      teamId: team.id,
      teamName: team.name,
      color: team.color,
      playerName: player ? player.name : '',
      time: Date.now()
    });
    round.buzzerOpen = false;

    const limitSeconds = Number(db.get('settings.answerTimeLimit').value()) || 0;
    if (limitSeconds > 0) {
      const token = nanoid(6);
      round.timerToken = token;
      round.answerDeadline = Date.now() + limitSeconds * 1000;
      setTimeout(() => {
        if (round.timerToken !== token) return; // superseded or already resolved
        if (!round.buzzOrder[0] || round.buzzOrder[0].teamId !== team.id) return;
        markWrong(team.id, true);
      }, limitSeconds * 1000);
    } else {
      round.answerDeadline = null;
      round.timerToken = null;
    }

    broadcastPublic();
    io.to('game').emit('fx:buzz', { teamId: team.id, teamName: team.name, color: team.color });
  });

  // ---------- Admin: teams ----------
  onAdmin('admin:team:create', ({ name, color } = {}) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    const team = {
      id: nanoid(8),
      name,
      color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : COLORS[db.get('teams').size().value() % COLORS.length],
      score: 0,
      createdAt: Date.now()
    };
    db.get('teams').push(team).write();
    broadcastAll();
  });

  onAdmin('admin:team:delete', ({ teamId } = {}) => {
    db.get('teams').remove({ id: teamId }).write();
    db.get('players').remove({ teamId }).write();
    db.get('roster').remove({ teamId }).write();
    round.buzzOrder = round.buzzOrder.filter(b => b.teamId !== teamId);
    round.excludedTeams = round.excludedTeams.filter(id => id !== teamId);
    broadcastAll();
  });

  onAdmin('admin:player:delete', ({ playerId } = {}) => {
    db.get('players').remove({ id: playerId }).write();
    const roster = db.get('roster').value();
    const entry = roster.find(r => r.claimedPlayerId === playerId);
    if (entry) entry.claimedPlayerId = null;
    db.set('roster', roster).write();
    broadcastAll();
  });

  // ---------- Estrazione a sorpresa (elenco nomi preimpostato) ----------
  onAdmin('admin:roster:set', ({ entries } = {}) => {
    if (!Array.isArray(entries)) return;
    const existing = db.get('roster').value();
    const existingByKey = new Map(existing.map(r => [r.name + '::' + r.teamId, r]));
    const next = entries.map(({ name, teamId }) => {
      name = String(name || '').trim().slice(0, 40);
      if (!name || !teamId || !findTeam(teamId)) return null;
      const key = name + '::' + teamId;
      return existingByKey.get(key) || { id: nanoid(8), name, teamId, claimedPlayerId: null };
    }).filter(Boolean);
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    db.set('roster', next).write();
    db.set('settings.rosterEnabled', true).write();
    broadcastAll();
  });

  onAdmin('admin:roster:clear', () => {
    db.set('settings.rosterEnabled', false).write();
    broadcastAll();
  });

  socket.on('player:claimRoster', ({ rosterId } = {}) => {
    const entry = db.get('roster').find({ id: rosterId }).value();
    if (!entry) { socket.emit('player:claimError', { message: 'Nome non disponibile: qualcuno potrebbe averlo appena scelto.' }); return; }
    if (entry.claimedPlayerId) { socket.emit('player:claimError', { message: 'Questo nome è già stato scelto da qualcun altro.' }); return; }
    const team = findTeam(entry.teamId);
    if (!team) { socket.emit('player:claimError', { message: 'Squadra non trovata.' }); return; }

    const player = { id: nanoid(10), name: entry.name, teamId: team.id, createdAt: Date.now() };
    db.get('players').push(player).write();
    db.get('roster').find({ id: rosterId }).assign({ claimedPlayerId: player.id }).write();

    connectedPlayers.set(socket.id, { playerId: player.id, teamId: team.id });
    socket.data.playerId = player.id;
    socket.join('players');
    socket.emit('player:session', { playerId: player.id, name: player.name, teamId: team.id });

    io.to('game').emit('fx:teamReveal', { playerName: player.name, teamId: team.id, teamName: team.name, teamColor: team.color });
    broadcastAll();
  });

  socket.on('player:team:rename', ({ name } = {}) => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    db.get('teams').find({ id: info.teamId }).assign({ name }).write();
    broadcastAll();
  });

  // ---------- Category quiz mode ----------
  onAdmin('admin:category:start', () => {
    catRound.active = true;
    catRound.phase = 'wheelReady';
    broadcastAll();
  });

  onAdmin('admin:category:stop', () => {
    clearAllCatTimers();
    catRound = freshCatRound();
    broadcastAll();
  });

  onAdmin('admin:category:spin', () => {
    const remaining = remainingCategories();
    if (!remaining.length) return;
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    catRound.categoryKey = pick.key;
    catRound.wheelResultIndex = remaining.findIndex(c => c.key === pick.key);
    catRound.wheelSpinToken = nanoid(6);
    catRound.phase = 'intro';
    catRound.responders = {};
    catRound.visibility = {};
    catRound.queue = shuffleArray(
      db.get('questions').value().filter(q => {
        if (!['multiple', 'open', 'match', 'song', 'grid', 'image', 'circuit'].includes(q.type)) return false;
        const effectiveCategory = q.category || FALLBACK_CATEGORY_BY_TYPE[q.type] || null;
        return effectiveCategory === pick.key;
      }).map(q => q.id)
    );
    catRound.currentQuestionId = null;
    catRound.teamDeadlines = {};
    catRound.submissions = {};
    catRound.fiftyFifty = {};
    broadcastAll();
  });

  // Avanza alla prossima domanda della coda, o segna la categoria come esaurita.
  // Condivisa da ogni modo in cui una domanda può concludersi (MC/open/match, buzzer, griglia, storia),
  // così l'uscita da una categoria è sempre la stessa, qualunque sia il tipo di domanda appena giocata.
  function advanceCategoryQueue() {
    clearAllCatTimers();
    if (!catRound.queue.length) {
      const used = db.get('categoryGame.usedCategories').value() || [];
      if (catRound.categoryKey && !used.includes(catRound.categoryKey)) {
        db.set('categoryGame.usedCategories', [...used, catRound.categoryKey]).write();
      }
      catRound.phase = 'exhausted';
      catRound.currentQuestionId = null;
      broadcastAll();
      return;
    }
    const qId = catRound.queue.shift();
    const q = db.get('questions').find({ id: qId }).value();

    if (q && ['song', 'image', 'circuit'].includes(q.type)) {
      catRound.currentQuestionId = qId;
      catRound.buzzOrder = [];
      catRound.buzzExcluded = [];
      catRound.buzzerOpen = true;
      catRound.buzzDone = false;
      catRound.songPlaying = false;
      catRound.songToken = nanoid(6);
      catRound.phase = 'buzzQuestion';
      broadcastAll();
      return;
    }

    if (q && q.type === 'grid') {
      catRound.currentQuestionId = qId;
      catRound.gridQuestionId = qId;
      catRound.gridCells = {};
      catRound.phase = 'grid';
      broadcastAll();
      return;
    }

    catRound.currentQuestionId = qId;
    catRound.submissions = {};
    catRound.fiftyFifty = {};
    catRound.songPlaying = false;
    catRound.songToken = nanoid(6);

    if (q && q.type === 'multiple') {
      catRound.phase = 'questionTextOnly';
      broadcastAll();
      return;
    }

    const limitMs = categoryTimeLimitMs(catRound.categoryKey);
    const now = Date.now();
    db.get('teams').value().forEach(t => {
      catRound.teamDeadlines[t.id] = now + limitMs;
      scheduleCatTimeout(t.id);
    });
    catRound.phase = 'question';
    broadcastAll();
  }

  onAdmin('admin:category:nextQuestion', () => {
    if (catRound.phase === 'buzzQuestion' && !catRound.buzzDone) return;
    if (!['claiming', 'reveal', 'intro', 'buzzQuestion'].includes(catRound.phase)) return;
    advanceCategoryQueue();
  });

  onAdmin('admin:category:revealOptions', () => {
    if (catRound.phase !== 'questionTextOnly') return;
    const limitMs = categoryTimeLimitMs(catRound.categoryKey);
    const now = Date.now();
    db.get('teams').value().forEach(t => {
      catRound.teamDeadlines[t.id] = now + limitMs;
      scheduleCatTimeout(t.id);
    });
    catRound.phase = 'question';
    broadcastAll();
  });

  socket.on('player:category:buzz', () => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    if (catRound.phase !== 'buzzQuestion' || !catRound.buzzerOpen) return;
    if (catRound.responders[info.teamId] !== info.playerId) return;
    if (catRound.buzzExcluded.includes(info.teamId)) return;
    if (catRound.buzzOrder.some(b => b.teamId === info.teamId)) return;
    const team = findTeam(info.teamId);
    if (!team) return;
    catRound.buzzOrder.push({ teamId: team.id, teamName: team.name, color: team.color, time: Date.now() });
    catRound.buzzerOpen = false;
    catRound.songPlaying = false;
    io.to('game').emit('fx:buzz', { teamId: team.id });
    broadcastAll();
  });

  onAdmin('admin:category:buzzJudge', ({ teamId, correct } = {}) => {
    if (catRound.phase !== 'buzzQuestion') return;
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (!q) return;
    const team = findTeam(teamId);
    if (!team) return;
    if (correct) {
      awardPoints(teamId, q.points || 10, `Risposta corretta al buzzer: "${q.text ? q.text.slice(0, 80) : ''}"`);
      applyStreakUpdate(teamId, true);
      catRound.buzzDone = true;
      catRound.buzzerOpen = false;
      catRound.songPlaying = false;
      io.to('game').emit('fx:category:answered', { teamId, teamName: team.name, color: team.color, correct: true, halved: false, points: q.points || 10 });
    } else {
      applyStreakUpdate(teamId, false);
      if (!catRound.buzzExcluded.includes(teamId)) catRound.buzzExcluded.push(teamId);
      catRound.buzzOrder = catRound.buzzOrder.filter(b => b.teamId !== teamId);
      io.to('game').emit('fx:category:answered', { teamId, teamName: team.name, color: team.color, correct: false, halved: false, points: 0 });
      const remainingTeams = db.get('teams').value().filter(t => !catRound.buzzExcluded.includes(t.id));
      if (!remainingTeams.length) {
        catRound.buzzDone = true;
        catRound.buzzerOpen = false;
        catRound.songPlaying = false;
      } else if (q.type === 'song') {
        catRound.buzzerOpen = false;
        catRound.songPlaying = false;
        catRound.songToken = nanoid(6);
      } else {
        catRound.buzzerOpen = true;
      }
    }
    broadcastAll();
  });

  // Annulla il buzz di una squadra senza contarlo giusto o sbagliato (nessun punto,
  // nessuno streak, non viene esclusa): il buzzer si riapre subito.
  onAdmin('admin:category:buzzVoid', ({ teamId } = {}) => {
    if (catRound.phase !== 'buzzQuestion') return;
    catRound.buzzOrder = catRound.buzzOrder.filter(b => b.teamId !== teamId);
    catRound.buzzerOpen = true;
    broadcastAll();
  });

  // Il conduttore rinuncia: nessuna squadra ha indovinato (o non ha mai buzzato). Rivela la
  // risposta e permette di avanzare, senza assegnare punti a nessuno.
  onAdmin('admin:category:buzzForceReveal', () => {
    if (catRound.phase !== 'buzzQuestion' || catRound.buzzDone) return;
    // Nessuna squadra ha indovinato: conta come risposta sbagliata (ai fini di "squadra
    // scarsissima") per tutte le squadre che non hanno già sbagliato su questa domanda.
    db.get('teams').value().forEach(t => {
      if (!catRound.buzzExcluded.includes(t.id)) applyStreakUpdate(t.id, false);
    });
    catRound.buzzDone = true;
    catRound.buzzerOpen = false;
    catRound.songPlaying = false;
    catRound.buzzOrder = [];
    broadcastAll();
  });

  onAdmin('admin:category:gridPlace', ({ r, c, teamId } = {}) => {
    if (catRound.phase !== 'grid') return;
    const key = `${r}-${c}`;
    if (catRound.gridCells[key]) return;
    const team = findTeam(teamId);
    if (!team) return;
    catRound.gridCells[key] = teamId;
    awardPoints(teamId, 1, 'Segnalino piazzato nella griglia "Chi è chi?" (Spettacolo)');
    broadcastAll();
  });

  onAdmin('admin:category:gridClear', ({ r, c } = {}) => {
    if (catRound.phase !== 'grid') return;
    const key = `${r}-${c}`;
    const teamId = catRound.gridCells[key];
    if (!teamId) return;
    delete catRound.gridCells[key];
    awardPoints(teamId, -1, 'Rimozione segnalino griglia (correzione conduttore)');
    broadcastAll();
  });

  onAdmin('admin:category:gridBonus', () => {
    if (catRound.phase !== 'grid') return;
    const teams = db.get('teams').value();
    if (!teams.length) return;
    const top = teams.reduce((best, t) => (t.score || 0) > (best.score || 0) ? t : best, teams[0]);
    awardPoints(top.id, 3, 'Bonus finale griglia (+3 alla squadra con più segnalini)');
    io.to('game').emit('fx:category:answered', { teamId: top.id, teamName: top.name, color: top.color, correct: true, halved: false, points: 3 });
    broadcastAll();
  });

  onAdmin('admin:category:gridFinish', () => {
    if (catRound.phase !== 'grid') return;
    catRound.gridQuestionId = null;
    catRound.gridCells = {};
    advanceCategoryQueue();
  });

  onAdmin('admin:category:historyStart', () => {
    if (catRound.phase !== 'intro' || !REVEAL_CATEGORIES.has(catRound.categoryKey)) return;
    const q = db.get('questions').find(x => x.type === 'history' && x.category === catRound.categoryKey).value();
    if (!q) return;
    if (catRound.historyTimerHandle) clearTimeout(catRound.historyTimerHandle);
    catRound.historyQuestionId = q.id;
    catRound.historyRevealed = [];
    catRound.historyTimerDeadline = null;
    catRound.historyTimerRunning = false;
    catRound.historyTimerHandle = null;
    catRound.phase = 'historyGame';
    broadcastAll();
  });

  onAdmin('admin:category:historyTimerStart', () => {
    if (catRound.phase !== 'historyGame' || catRound.historyTimerRunning) return;
    const durationMs = 90000;
    catRound.historyTimerDeadline = Date.now() + durationMs;
    catRound.historyTimerRunning = true;
    if (catRound.historyTimerHandle) clearTimeout(catRound.historyTimerHandle);
    catRound.historyTimerHandle = setTimeout(() => {
      catRound.historyTimerRunning = false;
      broadcastAll();
    }, durationMs);
    broadcastAll();
  });

  onAdmin('admin:category:historyReveal', ({ characterId } = {}) => {
    if (catRound.phase !== 'historyGame' || !characterId) return;
    const q = catRound.historyQuestionId ? db.get('questions').find({ id: catRound.historyQuestionId }).value() : null;
    if (!q) return;
    const character = (q.characters || []).find(c => c.id === characterId);
    if (!character || catRound.historyRevealed.includes(characterId)) return;
    catRound.historyRevealed.push(characterId);
    io.to('game').emit('fx:history:reveal', { name: character.name, imageUrl: character.imageUrl, x: character.x, y: character.y });
    broadcastAll();
  });

  onAdmin('admin:category:historyFinish', () => {
    if (catRound.phase !== 'historyGame') return;
    if (catRound.historyTimerHandle) clearTimeout(catRound.historyTimerHandle);
    catRound.historyTimerHandle = null;
    catRound.historyTimerRunning = false;
    catRound.phase = 'historyScoring';
    broadcastAll();
  });

  onAdmin('admin:category:historyAwardPoints', ({ points } = {}) => {
    if (catRound.phase !== 'historyScoring') return;
    const awarded = [];
    const entries = points && typeof points === 'object' ? Object.entries(points) : [];
    entries.forEach(([teamId, n]) => {
      const num = Number(n);
      if (!Number.isFinite(num) || num <= 0) return;
      const team = findTeam(teamId);
      if (!team) return;
      awardPoints(teamId, num, `Storia e Geografia: ${num} personaggio/i indovinato/i`);
      awarded.push({ teamId, teamName: team.name, color: team.color, points: num });
    });
    if (awarded.length) io.to('game').emit('fx:history:pointsAwarded', { awarded });
    advanceCategoryQueue();
  });

  onAdmin('admin:category:forceReveal', () => {
    if (catRound.phase !== 'question') return;
    clearAllCatTimers();
    catRound.phase = 'reveal';
    broadcastAll();
  });

  onAdmin('admin:category:backToWheel', () => {
    clearAllCatTimers();
    const used = db.get('categoryGame.usedCategories').value() || [];
    if (catRound.categoryKey && !used.includes(catRound.categoryKey)) {
      db.set('categoryGame.usedCategories', [...used, catRound.categoryKey]).write();
    }
    catRound.phase = 'wheelReady';
    catRound.categoryKey = null;
    catRound.currentQuestionId = null;
    catRound.queue = [];
    catRound.responders = {};
    catRound.visibility = {};
    catRound.teamDeadlines = {};
    catRound.submissions = {};
    broadcastAll();
  });

  onAdmin('admin:category:resetUsed', () => {
    db.set('categoryGame.usedCategories', []).write();
    broadcastAll();
  });

  socket.on('player:category:claim', () => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    if (REVEAL_CATEGORIES.has(catRound.categoryKey)) return; // Storia è un gioco di gruppo: nessun "risponditore" da scegliere
    if (catRound.phase !== 'claiming' && catRound.phase !== 'intro') return;
    if (catRound.responders[info.teamId]) return;
    catRound.responders[info.teamId] = info.playerId;
    if (catRound.phase === 'intro') catRound.phase = 'claiming';
    broadcastAll();
  });

  socket.on('player:category:answer', ({ optionIndex, answerText, matchOrder } = {}) => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    if (catRound.phase !== 'question') return;
    if (catRound.responders[info.teamId] !== info.playerId) return;
    if (catRound.submissions[info.teamId]) return;
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (!q) return;
    const now = Date.now();
    let correct = null;
    let catPointsAwarded = 0;
    if (q.type === 'open') {
      const text = String(answerText || '').trim().slice(0, 300);
      if (!text) return;
      catRound.submissions[info.teamId] = { answerText: text, correct: null, pointsAwarded: 0, timedOut: false, submittedAt: now, streakApplied: false };
    } else if (q.type === 'match') {
      const order = Array.isArray(matchOrder) ? matchOrder.map(l => String(l || '')) : null;
      if (!order || order.length !== (q.cities || []).length) return;
      correct = order.length > 0 && order.every((letter, i) => letter === q.correctLetters[i]);
      // Il punteggio, lo sblocco bonus e l'annuncio a schermo si applicano tutti insieme alla
      // rivelazione finale (quando tutte le squadre hanno risposto), non qui: altrimenti chi
      // risponde dopo saprebbe già chi ha indovinato prima che finisca la manche.
      catRound.submissions[info.teamId] = { order, correct, timedOut: false, submittedAt: now, resolved: false };
    } else {
      correct = Number(optionIndex) === q.correctIndex;
      catRound.submissions[info.teamId] = { optionIndex: Number(optionIndex), correct, timedOut: false, submittedAt: now, resolved: false };
    }
    if (catRound.timers[info.teamId]) { clearTimeout(catRound.timers[info.teamId]); delete catRound.timers[info.teamId]; }
    let halved = false;
    db.get('teams').value().forEach(t => {
      if (t.id === info.teamId) return;
      if (catRound.submissions[t.id]) return;
      const remaining = catRound.teamDeadlines[t.id] - now;
      if (remaining > 0) {
        catRound.teamDeadlines[t.id] = now + Math.max(500, remaining / 2);
        scheduleCatTimeout(t.id);
        halved = true;
      }
    });
    if (halved) io.to('game').emit('fx:category:halved', {});
    finishCatQuestionIfComplete();
    broadcastAll();
  });

  socket.on('player:category:visibility', ({ hidden } = {}) => {
    const info = connectedPlayers.get(socket.id);
    if (!info) return;
    if (catRound.responders[info.teamId] !== info.playerId) return;
    catRound.visibility[info.teamId] = { hidden: !!hidden, since: Date.now() };
    broadcastAll();
  });

  onAdmin('admin:category:song:play', () => {
    catRound.songPlaying = true;
    if (catRound.phase === 'buzzQuestion' && !catRound.buzzDone) catRound.buzzerOpen = true;
    broadcastPublic();
  });

  onAdmin('admin:category:song:pause', () => {
    catRound.songPlaying = false;
    broadcastPublic();
  });

  onAdmin('admin:category:song:stop', () => {
    catRound.songPlaying = false;
    catRound.songToken = nanoid(6);
    broadcastPublic();
  });

  onAdmin('admin:category:judgeOpen', ({ teamId, correct } = {}) => {
    if (catRound.phase !== 'reveal') return;
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (!q || q.type !== 'open') return;
    const sub = catRound.submissions[teamId];
    if (!sub) return;
    const team = findTeam(teamId);
    if (!team) return;
    const prevAwarded = sub.pointsAwarded || 0;
    const newAwarded = correct ? (q.points || 10) : 0;
    if (newAwarded !== prevAwarded) {
      awardPoints(teamId, newAwarded - prevAwarded, `Domanda aperta giudicata ${correct ? 'corretta' : 'sbagliata'}: "${q.text ? q.text.slice(0, 80) : ''}"`);
    }
    sub.correct = !!correct;
    sub.pointsAwarded = newAwarded;
    if (!sub.streakApplied) {
      sub.streakApplied = true;
      applyStreakUpdate(teamId, !!correct);
    }
    io.to('game').emit('fx:category:answered', {
      teamId, teamName: team.name, color: team.color,
      correct: !!correct, halved: false, points: newAwarded
    });
    broadcastAll();
  });

  onAdmin('admin:scarsissima:start', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !team.scarsissimaEligible || scarsissima.active) return;
    triggerScarsissima(teamId);
  });

  onAdmin('admin:bonus:steal', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !(team.stealBonus > 0)) return;
    // Il furto colpisce sempre la squadra in testa alla classifica (mai una scelta manuale).
    const target = leaderOtherThan(teamId);
    if (!target) return;
    db.get('teams').find({ id: team.id }).assign({ stealBonus: team.stealBonus - 1 }).write();
    awardPoints(team.id, 1, 'Bonus "Ruba un punto" usato');
    awardPoints(target.id, -1, `Punto rubato da ${team.name} (bonus "Ruba un punto")`);
    io.to('game').emit('fx:bonusUsed', { type: 'steal', teamId: team.id, teamName: team.name, color: team.color, targetTeamId: target.id, targetTeamName: target.name });
    broadcastAll();
  });

  onAdmin('admin:bonus:discard', ({ teamId, bonusType } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    if (bonusType === 'steal' && team.stealBonus > 0) {
      db.get('teams').find({ id: teamId }).assign({ stealBonus: team.stealBonus - 1 }).write();
      broadcastAll();
    } else if (bonusType === 'fiftyfifty' && team.fiftyFiftyBonus > 0) {
      db.get('teams').find({ id: teamId }).assign({ fiftyFiftyBonus: team.fiftyFiftyBonus - 1 }).write();
      broadcastAll();
    }
  });

  onAdmin('admin:bonus:fiftyFifty', ({ teamId } = {}) => {
    const team = findTeam(teamId);
    if (!team || !(team.fiftyFiftyBonus > 0)) return;
    if (catRound.phase !== 'question') return;
    const q = db.get('questions').find({ id: catRound.currentQuestionId }).value();
    if (!q || q.type !== 'multiple' || !Array.isArray(q.options)) return;
    if (catRound.submissions[teamId]) return;
    if (catRound.fiftyFifty[teamId]) return;
    const wrongIndices = q.options.map((_, i) => i).filter(i => i !== q.correctIndex);
    const eliminated = shuffleArray(wrongIndices).slice(0, 2);
    catRound.fiftyFifty[teamId] = eliminated;
    db.get('teams').find({ id: teamId }).assign({ fiftyFiftyBonus: team.fiftyFiftyBonus - 1 }).write();
    io.to('game').emit('fx:bonusUsed', { type: 'fiftyfifty', teamId: team.id, teamName: team.name, color: team.color });
    broadcastAll();
  });

  onAdmin('admin:team:score', ({ teamId, delta } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    awardPoints(teamId, Number(delta || 0), 'Modifica manuale del conduttore');
    broadcastAll();
  });

  onAdmin('admin:team:rename', ({ teamId, name } = {}) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    db.get('teams').find({ id: teamId }).assign({ name }).write();
    broadcastAll();
  });

  // ---------- Admin: questions ----------
  onAdmin('admin:question:add', (q = {}) => {
    const type = ['classic', 'song', 'image', 'circuit', 'multiple', 'open', 'match', 'history', 'grid'].includes(q.type) ? q.type : 'classic';
    const question = {
      id: nanoid(10),
      type,
      text: String(q.text || '').slice(0, 500),
      answer: String(q.answer || '').slice(0, 500),
      points: Number.isFinite(q.points) ? q.points : 10,
      imageAssetUrl: q.imageAssetUrl || null,
      audioAssetUrl: q.audioAssetUrl || null,
      createdAt: Date.now()
    };
    if (type === 'multiple') {
      question.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
      question.options = Array.isArray(q.options) ? q.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean) : [];
      question.correctIndex = Number.isInteger(q.correctIndex) && q.correctIndex < question.options.length ? q.correctIndex : 0;
    }
    if (type === 'song' || type === 'image' || type === 'circuit') {
      if (CATEGORIES.some(c => c.key === q.category)) question.category = q.category;
    }
    if (type === 'grid') {
      question.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
      question.rows = Array.isArray(q.rows) ? q.rows.map(r => String(r || '').slice(0, 60)).slice(0, 6) : [];
      question.cols = Array.isArray(q.cols) ? q.cols.map(c => String(c || '').slice(0, 60)).slice(0, 6) : [];
    }
    if (type === 'open') {
      question.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
      question.referenceAnswer = String(q.referenceAnswer || '').slice(0, 300);
    }
    if (type === 'match') {
      question.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
      const letters = ['A', 'B', 'C', 'D'];
      question.images = Array.isArray(q.images) ? q.images.slice(0, 4).map((img, i) => ({ letter: letters[i], url: String((img && img.url) || '').slice(0, 500) })) : [];
      question.cities = Array.isArray(q.cities) ? q.cities.slice(0, 4).map(c => String(c || '').slice(0, 100)) : [];
      question.correctLetters = Array.isArray(q.correctLetters) ? q.correctLetters.slice(0, 4).map(l => letters.includes(l) ? l : 'A') : [];
    }
    if (type === 'history') {
      question.category = REVEAL_CATEGORIES.has(q.category) ? q.category : [...REVEAL_CATEGORIES][0];
      question.mapImageUrl = String(q.mapImageUrl || '').slice(0, 500);
      question.characters = Array.isArray(q.characters) ? q.characters.slice(0, 20).map((c, i) => ({
        id: String((c && c.id) || `c${i}`).slice(0, 40),
        name: String((c && c.name) || '').slice(0, 100),
        imageUrl: String((c && c.imageUrl) || '').slice(0, 500),
        x: Number.isFinite(c && c.x) ? c.x : 50,
        y: Number.isFinite(c && c.y) ? c.y : 50
      })) : [];
    }
    db.get('questions').push(question).write();
    broadcastAdmin();
  });

  onAdmin('admin:question:update', ({ id, ...fields } = {}) => {
    if (!id) return;
    const allowed = ['type', 'text', 'answer', 'points', 'imageAssetUrl', 'audioAssetUrl', 'category', 'options', 'correctIndex', 'referenceAnswer', 'images', 'cities', 'correctLetters', 'mapImageUrl', 'characters', 'rows', 'cols'];
    const patch = {};
    for (const k of allowed) if (k in fields) patch[k] = fields[k];
    if (patch.options) patch.options = patch.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean);
    db.get('questions').find({ id }).assign(patch).write();
    broadcastAdmin();
    if (round.currentQuestionId === id) broadcastPublic();
    if (catRound.currentQuestionId === id) broadcastPublic();
  });

  onAdmin('admin:question:delete', ({ id } = {}) => {
    db.get('questions').remove({ id }).write();
    if (round.currentQuestionId === id) {
      round = freshRound();
      broadcastPublic();
    }
    broadcastAdmin();
  });

  onAdmin('admin:question:select', ({ id } = {}) => {
    const q = db.get('questions').find({ id }).value();
    if (!q) return;
    round = freshRound();
    round.phase = 'question';
    round.currentQuestionId = id;
    broadcastAll();
  });

  // ---------- Admin: buzzer / round flow ----------
  onAdmin('admin:buzzer:open', () => {
    round.buzzerOpen = true;
    broadcastPublic();
  });
  onAdmin('admin:buzzer:close', () => {
    round.buzzerOpen = false;
    broadcastPublic();
  });
  onAdmin('admin:buzzer:reset', () => {
    round.buzzOrder = [];
    round.excludedTeams = [];
    round.buzzerOpen = false;
    clearAnswerTimer();
    broadcastPublic();
  });

  onAdmin('admin:answer:correct', ({ teamId } = {}) => {
    const q = currentQuestion();
    const team = findTeam(teamId);
    if (!team) return;
    const points = q ? q.points : 10;
    awardPoints(teamId, points, `Risposta corretta al buzzer: "${q && q.text ? q.text.slice(0, 80) : ''}"`);
    round.phase = 'reveal';
    round.revealed = true;
    round.buzzerOpen = false;
    clearAnswerTimer();
    applyStreakUpdate(teamId, true);
    broadcastAll();
    io.to('game').emit('fx:correct', { teamId, teamName: team.name, color: team.color, points });
  });

  onAdmin('admin:answer:wrong', ({ teamId } = {}) => {
    markWrong(teamId, false);
  });

  // Annulla il buzz di una squadra senza contarlo giusto o sbagliato (nessun punto,
  // nessuno streak): il buzzer si riapre subito per tutti.
  onAdmin('admin:answer:void', ({ teamId } = {}) => {
    round.buzzOrder = round.buzzOrder.filter(b => b.teamId !== teamId);
    round.buzzerOpen = true;
    clearAnswerTimer();
    broadcastPublic();
  });

  onAdmin('admin:answer:reveal', () => {
    clearAnswerTimer();
    round.revealed = true;
    round.phase = 'reveal';
    round.buzzerOpen = false;
    broadcastPublic();
  });

  onAdmin('admin:phase:lobby', () => {
    round = freshRound();
    broadcastAll();
  });

  onAdmin('admin:image:revealStep', ({ step } = {}) => {
    round.imageRevealStep = Math.max(0, Math.min(5, Number(step) || 0));
    broadcastPublic();
  });

  onAdmin('admin:song:play', () => {
    round.songPlaying = true;
    round.songToken = round.songToken || nanoid(6);
    broadcastPublic();
  });
  onAdmin('admin:song:pause', () => {
    round.songPlaying = false;
    broadcastPublic();
  });
  onAdmin('admin:song:stop', () => {
    round.songPlaying = false;
    round.songToken = nanoid(6);
    broadcastPublic();
  });

  // ---------- Admin: wheel ----------
  onAdmin('admin:wheel:update', ({ segments } = {}) => {
    if (!Array.isArray(segments) || !segments.length) return;
    const clean = segments.slice(0, 16).map((s, i) => ({
      id: s.id || nanoid(6),
      label: String(s.label || '').slice(0, 40) || `Spicchio ${i + 1}`,
      color: /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : COLORS[i % COLORS.length],
      points: Number.isFinite(s.points) ? s.points : 0
    }));
    db.set('wheel.segments', clean).write();
    broadcastAll();
  });

  onAdmin('admin:wheel:spin', () => {
    const segments = db.get('wheel.segments').value();
    if (!segments.length) return;
    const resultIndex = Math.floor(Math.random() * segments.length);
    round.wheel = { spinning: true, resultIndex, spinToken: nanoid(6) };
    broadcastPublic();
    setTimeout(() => {
      round.wheel.spinning = false;
      broadcastPublic();
      io.to('game').emit('fx:wheelResult', { segment: segments[resultIndex] });
    }, 5200);
  });

  onAdmin('admin:wheel:applyPoints', ({ teamId, points } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    awardPoints(teamId, Number(points || 0), 'Ruota punti');
    broadcastAll();
  });

  // ---------- Admin: game ----------
  onAdmin('admin:game:resetScores', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({
      score: 0, correctStreak: 0, wrongStreak: 0, stealBonus: 0, fiftyFiftyBonus: 0, scarsissimaEligible: false
    }).write());
    scarsissima = { active: false, teamId: null, teamName: null, color: null, token: null, outcome: null, targetTeamId: null, targetTeamName: null };
    broadcastAll();
  });

  onAdmin('admin:game:fullReset', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({
      score: 0, correctStreak: 0, wrongStreak: 0, stealBonus: 0, fiftyFiftyBonus: 0, scarsissimaEligible: false
    }).write());
    db.set('categoryGame.usedCategories', []).write();
    db.set('categoryGame.pendingCategory', null).write();
    db.set('categoryGame.pausedSession', null).write();
    clearAllCatTimers();
    catRound = freshCatRound();
    round = freshRound();
    scarsissima = { active: false, teamId: null, teamName: null, color: null, token: null, outcome: null, targetTeamId: null, targetTeamName: null };
    podiumVisible = false;
    countdown = { active: false, targetTime: null, token: null };
    broadcastAll();
  });

  onAdmin('admin:settings:update', ({ title, answerTimeLimit } = {}) => {
    if (title) db.set('settings.title', String(title).slice(0, 60)).write();
    if (answerTimeLimit !== undefined) {
      const n = Math.max(0, Math.min(300, Number(answerTimeLimit) || 0));
      db.set('settings.answerTimeLimit', n).write();
    }
    broadcastAll();
  });

  // ---------- Admin: midnight countdown ----------
  onAdmin('admin:countdown:start', ({ targetTime } = {}) => {
    const t = Number(targetTime);
    if (!Number.isFinite(t)) return;
    countdown = { active: true, targetTime: t, token: nanoid(6) };
    broadcastPublic();
  });
  onAdmin('admin:countdown:stop', () => {
    countdown = { active: false, targetTime: null, token: null };
    broadcastPublic();
  });

  // ---------- Admin: final podium ----------
  onAdmin('admin:podium:show', () => {
    podiumVisible = true;
    broadcastPublic();
  });
  onAdmin('admin:podium:hide', () => {
    podiumVisible = false;
    broadcastPublic();
  });

  // ---------- Admin: bulk question import ----------
  onAdmin('admin:question:bulkAdd', ({ questions } = {}) => {
    if (!Array.isArray(questions) || !questions.length) return;
    const toAdd = questions.slice(0, 200).map(q => {
      const type = ['classic', 'song', 'image', 'circuit', 'multiple', 'open'].includes(q.type) ? q.type : 'classic';
      const out = {
        id: nanoid(10),
        type,
        text: String(q.text || '').slice(0, 500),
        answer: String(q.answer || '').slice(0, 500),
        points: Number.isFinite(q.points) ? q.points : 10,
        imageAssetUrl: q.imageAssetUrl || null,
        audioAssetUrl: q.audioAssetUrl || null,
        createdAt: Date.now()
      };
      if (type === 'multiple') {
        out.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
        out.options = Array.isArray(q.options) ? q.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean) : [];
        out.correctIndex = Number.isInteger(q.correctIndex) && q.correctIndex < out.options.length ? q.correctIndex : 0;
      }
      if (type === 'open') {
        out.category = CATEGORIES.some(c => c.key === q.category) ? q.category : CATEGORIES[0].key;
        out.referenceAnswer = String(q.referenceAnswer || '').slice(0, 300);
      }
      return out;
    }).filter(q => q.text);
    if (!toAdd.length) return;
    db.get('questions').push(...toAdd).write();
    broadcastAdmin();
  });

  socket.on('disconnect', () => {
    connectedPlayers.delete(socket.id);
    broadcastAdmin();
  });
});

server.listen(PORT, () => {
  const addrs = getLanAddresses();
  console.log('========================================');
  console.log(' Quiz di Capodanno - server avviato');
  console.log(' Porta:', PORT);
  if (addrs.length) {
    addrs.forEach(a => console.log(` Apri da altri dispositivi: http://${a}:${PORT}`));
  } else {
    console.log(' Nessun indirizzo di rete locale trovato: controlla la connessione WiFi.');
  }
  console.log(` Su questo computer: http://localhost:${PORT}`);
  if (PUBLIC_URL) console.log(` URL pubblico: ${PUBLIC_URL}`);
  console.log(ADMIN_PASSWORD ? ' Pannello conduttore protetto da password.' : ' ATTENZIONE: pannello conduttore SENZA password (imposta ADMIN_PASSWORD se il sito è pubblico).');
  console.log('========================================');
});
