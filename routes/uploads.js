// Upload di immagini/audio (domande, mappe, canzoni...) e gestione della libreria asset.
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { nanoid } = require('nanoid');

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

// ctx: { gs, UPLOAD_DIR }
module.exports = function createUploadsRouter(express, ctx) {
  const { gs, UPLOAD_DIR } = ctx;
  const { db, broadcastAdmin } = gs;
  const router = express.Router();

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

  router.post('/api/upload', (req, res) => {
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

  router.get('/api/assets', (req, res) => {
    res.json(db.get('assets').value());
  });

  router.delete('/api/assets/:id', (req, res) => {
    const asset = db.get('assets').find({ id: req.params.id }).value();
    if (!asset) return res.status(404).json({ error: 'not found' });
    const filePath = path.join(UPLOAD_DIR, asset.filename);
    fs.unlink(filePath, () => {});
    db.get('assets').remove({ id: req.params.id }).write();
    res.json({ ok: true });
    broadcastAdmin();
  });

  return router;
};
