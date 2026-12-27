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
    round = freshRound();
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
    settings: db.get('settings').value(),
    rosterActive: !!db.get('settings.rosterEnabled').value() && db.get('roster').value().length > 0,
    rosterAvailable: db.get('roster').value()
      .filter(r => !r.claimedPlayerId)
      .map(r => ({ id: r.id, name: r.name }))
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
    roster: db.get('roster').value()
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

  function onAdmin(event, handler) {
    socket.on(event, (payload) => {
      if (!socket.data.isAdmin) return;
      handler(payload);
    });
  }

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

  onAdmin('admin:team:score', ({ teamId, delta } = {}) => {
    const team = findTeam(teamId);
    if (!team) return;
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + Number(delta || 0) }).write();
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

  onAdmin('admin:question:update', ({ id, ...fields } = {}) => {
    if (!id) return;
    const allowed = ['type', 'text', 'answer', 'points', 'imageAssetUrl', 'audioAssetUrl'];
    const patch = {};
    for (const k of allowed) if (k in fields) patch[k] = fields[k];
    db.get('questions').find({ id }).assign(patch).write();
    broadcastAdmin();
    if (round.currentQuestionId === id) broadcastPublic();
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
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + points }).write();
    round.phase = 'reveal';
    round.revealed = true;
    round.buzzerOpen = false;
    clearAnswerTimer();
    broadcastAll();
    io.to('game').emit('fx:correct', { teamId, teamName: team.name, color: team.color, points });
  });

  onAdmin('admin:answer:wrong', ({ teamId } = {}) => {
    markWrong(teamId, false);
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
    db.get('teams').find({ id: teamId }).assign({ score: (team.score || 0) + Number(points || 0) }).write();
    broadcastAll();
  });

  // ---------- Admin: game ----------
  onAdmin('admin:game:resetScores', () => {
    db.get('teams').value().forEach(t => db.get('teams').find({ id: t.id }).assign({ score: 0 }).write());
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
  if (PUBLIC_URL) console.log(` URL pubblico: ${PUBLIC_URL}`);
  console.log(ADMIN_PASSWORD ? ' Pannello conduttore protetto da password.' : ' ATTENZIONE: pannello conduttore SENZA password (imposta ADMIN_PASSWORD se il sito è pubblico).');
  console.log('========================================');
});
