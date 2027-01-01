// Pagine principali (player/display/admin) e piccoli endpoint di supporto: indirizzi di
// rete locale per il QR, keepalive (per i ping esterni anti-sospensione) e generazione QR.
const path = require('path');
const qrcode = require('qrcode');

// ctx: { PUBLIC_DIR, getLanAddresses, PORT, PUBLIC_URL }
module.exports = function createMiscRouter(express, ctx) {
  const { PUBLIC_DIR, getLanAddresses, PORT, PUBLIC_URL } = ctx;
  const router = express.Router();

  router.get('/player', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'player.html')));
  router.get('/display', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'display.html')));
  router.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));

  router.get('/api/network', (req, res) => {
    res.json({ addresses: getLanAddresses(), port: PORT, publicUrl: PUBLIC_URL || null });
  });

  router.get('/api/keepalive', (req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  router.get('/api/qrcode', async (req, res) => {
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

  return router;
};
