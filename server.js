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
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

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

// ---------- Network / QR helpers ----------
app.get('/api/network', (req, res) => {
  res.json({ addresses: getLanAddresses(), port: PORT });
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
  const { answer, ...rest } = q;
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
    settings: db.get('settings').value()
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
    onlineTeamIds: [...onlineTeamIds]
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
  broadcastPublic();
  io.to('game').emit('fx:wrong', { teamId, teamName: team.name, color: team.color, timeout: !!isTimeout });
}

io.on('connection', (socket) => {
  socket.join('game');

  socket.on('hello', ({ role, playerId, name } = {}) => {
    socket.data.role = role;

    if (role === 'admin') socket.join('admins');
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
  socket.on('admin:team:create', ({ name, color } = {}) => {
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

  socket.on('admin:team:delete', ({ teamId } = {}) => {
    db.get('teams').remove({ id: teamId }).write();
    round.buzzOrder = round.buzzOrder.filter(b => b.teamId !== teamId);
    round.excludedTeams = round.excludedTeams.filter(id => id !== teamId);
    broadcastAll();
  });

  socket.on('admin:team:score', ({ teamId, delta } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + Number(delta || 0) }).write();
    broadcastAll();
  });

  socket.on('admin:team:rename', ({ teamId, name } = {}) => {
    name = String(name || '').trim().slice(0, 30);
    if (!name) return;
    db.get('teams').find({ id: teamId }).assign({ name }).write();
    broadcastAll();
  });

  // ---------- Admin: questions ----------
  socket.on('admin:question:add', (q = {}) => {
    const question = {
      id: nanoid(10),
      type: ['classic', 'song', 'image'].includes(q.type) ? q.type : 'classic',
      text: String(q.text || '').slice(0, 500),
      answer: String(q.answer || '').slice(0, 500),
      points: Number.isFinite(q.points) ? q.points : 10,
      imageAssetUrl: q.imageAssetUrl || null,
      audioAssetUrl: q.audioAssetUrl || null,
      createdAt: Date.now()
    };
    db.get('questions').push(question).write();
    broadcastAdmin();
  });

  socket.on('admin:question:update', ({ id, ...fields } = {}) => {
    if (!id) return;
    const allowed = ['type', 'text', 'answer', 'points', 'imageAssetUrl', 'audioAssetUrl'];
    const patch = {};
    for (const k of allowed) if (k in fields) patch[k] = fields[k];
    db.get('questions').find({ id }).assign(patch).write();
    broadcastAdmin();
    if (round.currentQuestionId === id) broadcastPublic();
  });

  socket.on('admin:question:delete', ({ id } = {}) => {
    db.get('questions').remove({ id }).write();
    if (round.currentQuestionId === id) {
      round = freshRound();
      broadcastPublic();
    }
    broadcastAdmin();
  });

  socket.on('admin:question:select', ({ id } = {}) => {
    const q = db.get('questions').find({ id }).value();
    if (!q) return;
    round = freshRound();
    round.phase = 'question';
    round.currentQuestionId = id;
    broadcastAll();
  });

  // ---------- Admin: buzzer / round flow ----------
  socket.on('admin:buzzer:open', () => {
    round.buzzerOpen = true;
    broadcastPublic();
  });
  socket.on('admin:buzzer:close', () => {
    round.buzzerOpen = false;
    broadcastPublic();
  });
  socket.on('admin:buzzer:reset', () => {
    round.buzzOrder = [];
    round.excludedTeams = [];
    round.buzzerOpen = false;
    clearAnswerTimer();
    broadcastPublic();
  });

  socket.on('admin:answer:correct', ({ teamId } = {}) => {
    const q = currentQuestion();
    const team = findTeam(teamId);
    if (!team) return;
    const points = q ? q.points : 10;
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + points }).write();
    round.phase = 'reveal';
    round.revealed = true;
    round.buzzerOpen = false;
    clearAnswerTimer();
    broadcastAll();
    io.to('game').emit('fx:correct', { teamId, teamName: team.name, color: team.color, points });
  });

  socket.on('admin:answer:wrong', ({ teamId } = {}) => {
    markWrong(teamId, false);
  });

  socket.on('admin:answer:reveal', () => {
    clearAnswerTimer();
    round.revealed = true;
    round.phase = 'reveal';
    round.buzzerOpen = false;
    broadcastPublic();
  });

  socket.on('admin:phase:lobby', () => {
    round = freshRound();
    broadcastAll();
  });

  socket.on('admin:image:revealStep', ({ step } = {}) => {
    round.imageRevealStep = Math.max(0, Math.min(5, Number(step) || 0));
    broadcastPublic();
  });

  socket.on('admin:song:play', () => {
    round.songPlaying = true;
    round.songToken = round.songToken || nanoid(6);
    broadcastPublic();
  });
  socket.on('admin:song:pause', () => {
    round.songPlaying = false;
    broadcastPublic();
  });
  socket.on('admin:song:stop', () => {
    round.songPlaying = false;
    round.songToken = nanoid(6);
    broadcastPublic();
  });

  // ---------- Admin: wheel ----------
  socket.on('admin:wheel:update', ({ segments } = {}) => {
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

  socket.on('admin:wheel:spin', () => {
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

  socket.on('admin:wheel:applyPoints', ({ teamId, points } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + Number(points || 0) }).write();
    broadcastAll();
  });

  // ---------- Admin: game ----------
  socket.on('admin:game:resetScores', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({ score: 0 }).write());
    broadcastAll();
  });

  socket.on('admin:settings:update', ({ title, answerTimeLimit } = {}) => {
    if (title) db.set('settings.title', String(title).slice(0, 60)).write();
    if (answerTimeLimit !== undefined) {
      const n = Math.max(0, Math.min(300, Number(answerTimeLimit) || 0));
      db.set('settings.answerTimeLimit', n).write();
    }
    broadcastAll();
  });

  // ---------- Admin: midnight countdown ----------
  socket.on('admin:countdown:start', ({ targetTime } = {}) => {
    const t = Number(targetTime);
    if (!Number.isFinite(t)) return;
    countdown = { active: true, targetTime: t, token: nanoid(6) };
    broadcastPublic();
  });
  socket.on('admin:countdown:stop', () => {
    countdown = { active: false, targetTime: null, token: null };
    broadcastPublic();
  });

  // ---------- Admin: final podium ----------
  socket.on('admin:podium:show', () => {
    podiumVisible = true;
    broadcastPublic();
  });
  socket.on('admin:podium:hide', () => {
    podiumVisible = false;
    broadcastPublic();
  });

  // ---------- Admin: bulk question import ----------
  socket.on('admin:question:bulkAdd', ({ questions } = {}) => {
    if (!Array.isArray(questions) || !questions.length) return;
    const toAdd = questions.slice(0, 200).map(q => ({
      id: nanoid(10),
      type: ['classic', 'song', 'image'].includes(q.type) ? q.type : 'classic',
      text: String(q.text || '').slice(0, 500),
      answer: String(q.answer || '').slice(0, 500),
      points: Number.isFinite(q.points) ? q.points : 10,
      imageAssetUrl: q.imageAssetUrl || null,
      audioAssetUrl: q.audioAssetUrl || null,
      createdAt: Date.now()
    })).filter(q => q.text);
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
  console.log('========================================');
});
