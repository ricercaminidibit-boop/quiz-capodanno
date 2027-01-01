// Banca domande: aggiunta/modifica/eliminazione/selezione di una domanda, e import massivo.
const { nanoid } = require('nanoid');

module.exports = function registerQuestionSockets(io, socket, gs) {
  const { db, state, broadcastAdmin, broadcastPublic } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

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
      question.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
      question.options = Array.isArray(q.options) ? q.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean) : [];
      question.correctIndex = Number.isInteger(q.correctIndex) && q.correctIndex < question.options.length ? q.correctIndex : 0;
    }
    if (type === 'song' || type === 'image' || type === 'circuit') {
      if (gs.CATEGORIES.some(c => c.key === q.category)) question.category = q.category;
    }
    if (type === 'grid') {
      question.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
      question.rows = Array.isArray(q.rows) ? q.rows.map(r => String(r || '').slice(0, 60)).slice(0, 6) : [];
      question.cols = Array.isArray(q.cols) ? q.cols.map(c => String(c || '').slice(0, 60)).slice(0, 6) : [];
    }
    if (type === 'open') {
      question.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
      question.referenceAnswer = String(q.referenceAnswer || '').slice(0, 300);
    }
    if (type === 'match') {
      question.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
      const letters = ['A', 'B', 'C', 'D'];
      question.images = Array.isArray(q.images) ? q.images.slice(0, 4).map((img, i) => ({ letter: letters[i], url: String((img && img.url) || '').slice(0, 500) })) : [];
      question.cities = Array.isArray(q.cities) ? q.cities.slice(0, 4).map(c => String(c || '').slice(0, 100)) : [];
      question.correctLetters = Array.isArray(q.correctLetters) ? q.correctLetters.slice(0, 4).map(l => letters.includes(l) ? l : 'A') : [];
    }
    if (type === 'history') {
      question.category = gs.REVEAL_CATEGORIES.has(q.category) ? q.category : [...gs.REVEAL_CATEGORIES][0];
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
    if (state.round.currentQuestionId === id) broadcastPublic();
    if (state.catRound.currentQuestionId === id) broadcastPublic();
  });

  onAdmin('admin:question:delete', ({ id } = {}) => {
    db.get('questions').remove({ id }).write();
    if (state.round.currentQuestionId === id) {
      state.round = gs.freshRound();
      broadcastPublic();
    }
    broadcastAdmin();
  });

  // ---------- Import massivo domande ----------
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
        out.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
        out.options = Array.isArray(q.options) ? q.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean) : [];
        out.correctIndex = Number.isInteger(q.correctIndex) && q.correctIndex < out.options.length ? q.correctIndex : 0;
      }
      if (type === 'open') {
        out.category = gs.CATEGORIES.some(c => c.key === q.category) ? q.category : gs.CATEGORIES[0].key;
        out.referenceAnswer = String(q.referenceAnswer || '').slice(0, 300);
      }
      return out;
    }).filter(q => q.text);
    if (!toAdd.length) return;
    db.get('questions').push(...toAdd).write();
    broadcastAdmin();
  });
};
