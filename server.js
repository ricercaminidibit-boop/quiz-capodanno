const path = require('path');
const fs = require('fs');
const express = require('express');
const http = require('http');

const gs = require('./lib/gameState');
const { db } = gs;
const { getLanAddresses } = require('./lib/network');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
const server = http.createServer(app);
const { Server } = require('socket.io');
const io = new Server(server, { maxHttpBufferSize: 1e6 });
gs.init(io);

app.use(express.json());
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d' }));
app.use(express.static(PUBLIC_DIR));

app.use(require('./routes/misc')(express, { PUBLIC_DIR, getLanAddresses, PORT, PUBLIC_URL }));
app.use(require('./routes/uploads')(express, { gs, UPLOAD_DIR }));
app.use(require('./routes/backup')(express, { gs, UPLOAD_DIR, ADMIN_PASSWORD }));

io.on('connection', (socket) => {
  socket.join('game');

  socket.on('hello', ({ role, playerId, adminPassword } = {}) => {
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
        gs.state.connectedPlayers.set(socket.id, { playerId: player.id, teamId: player.teamId });
        socket.data.playerId = player.id;
        socket.emit('player:session', { playerId: player.id, name: player.name, teamId: player.teamId });
      }
    }

    socket.emit('state:public', gs.publicState());
    if (role === 'admin') socket.emit('state:admin', gs.adminState());
  });

  require('./sockets/teams')(io, socket, gs);
  require('./sockets/classic')(io, socket, gs);
  require('./sockets/category')(io, socket, gs);
  require('./sockets/bonuses')(io, socket, gs);
  require('./sockets/questions')(io, socket, gs);
  require('./sockets/show')(io, socket, gs);
  require('./sockets/practice')(io, socket, gs);

  socket.on('disconnect', () => {
    gs.state.connectedPlayers.delete(socket.id);
    gs.broadcastAdmin();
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
