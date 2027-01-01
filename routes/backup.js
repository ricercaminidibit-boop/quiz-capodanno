// Backup/restore completo della partita (squadre, domande, roster, asset inclusi):
// la rete di sicurezza contro un host con disco non persistente (es. piano gratuito Render).
const path = require('path');
const fs = require('fs');

// ctx: { gs, UPLOAD_DIR, ADMIN_PASSWORD }
module.exports = function createBackupRouter(express, ctx) {
  const { gs, UPLOAD_DIR, ADMIN_PASSWORD } = ctx;
  const { db, broadcastAll } = gs;
  const router = express.Router();

  function checkAdminAuth(req, res) {
    if (!ADMIN_PASSWORD) return true;
    const supplied = req.get('x-admin-password') || req.query.password || '';
    if (supplied === ADMIN_PASSWORD) return true;
    res.status(401).json({ error: 'Password conduttore non valida' });
    return false;
  }

  router.get('/api/backup', (req, res) => {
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

  router.post('/api/restore', express.json({ limit: '60mb' }), (req, res) => {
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
      gs.state.round = gs.freshRound();
      gs.clearAllCatTimers();
      gs.state.catRound = gs.freshCatRound();
      res.json({ ok: true });
      broadcastAll();
    } catch (e) {
      res.status(400).json({ error: 'Backup non valido: ' + e.message });
    }
  });

  return router;
};
