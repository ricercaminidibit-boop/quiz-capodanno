// Banca domande: aggiunta/modifica/eliminazione/selezione di una domanda, duplicazione e
// import/export (anche per singola categoria). La validazione dei campi per ogni tipo di
// domanda vive in un solo posto (buildQuestion) e viene usata sia per l'aggiunta singola sia
// per l'import massivo, così i due percorsi non rischiano più di disallinearsi nel tempo.
const { nanoid } = require('nanoid');

function buildQuestion(gs, q, overrides = {}) {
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
  const requestedCategory = overrides.category !== undefined ? overrides.category : q.category;
  if (type === 'multiple') {
    question.category = gs.CATEGORIES.some(c => c.key === requestedCategory) ? requestedCategory : gs.CATEGORIES[0].key;
    question.options = Array.isArray(q.options) ? q.options.map(o => String(o || '').slice(0, 200)).slice(0, 6).filter(Boolean) : [];
    question.correctIndex = Number.isInteger(q.correctIndex) && q.correctIndex < question.options.length ? q.correctIndex : 0;
  }
  if (type === 'song' || type === 'image' || type === 'circuit') {
    if (gs.CATEGORIES.some(c => c.key === requestedCategory)) question.category = requestedCategory;
  }
  if (type === 'grid') {
    question.category = gs.CATEGORIES.some(c => c.key === requestedCategory) ? requestedCategory : gs.CATEGORIES[0].key;
    question.rows = Array.isArray(q.rows) ? q.rows.map(r => String(r || '').slice(0, 60)).slice(0, 6) : [];
    question.cols = Array.isArray(q.cols) ? q.cols.map(c => String(c || '').slice(0, 60)).slice(0, 6) : [];
  }
  if (type === 'open') {
    question.category = gs.CATEGORIES.some(c => c.key === requestedCategory) ? requestedCategory : gs.CATEGORIES[0].key;
    question.referenceAnswer = String(q.referenceAnswer || '').slice(0, 300);
  }
  if (type === 'match') {
    question.category = gs.CATEGORIES.some(c => c.key === requestedCategory) ? requestedCategory : gs.CATEGORIES[0].key;
    const letters = ['A', 'B', 'C', 'D'];
    question.images = Array.isArray(q.images) ? q.images.slice(0, 4).map((img, i) => ({ letter: letters[i], url: String((img && img.url) || '').slice(0, 500) })) : [];
    question.cities = Array.isArray(q.cities) ? q.cities.slice(0, 4).map(c => String(c || '').slice(0, 100)) : [];
    question.correctLetters = Array.isArray(q.correctLetters) ? q.correctLetters.slice(0, 4).map(l => letters.includes(l) ? l : 'A') : [];
  }
  if (type === 'history') {
    question.category = gs.REVEAL_CATEGORIES.has(requestedCategory) ? requestedCategory : [...gs.REVEAL_CATEGORIES][0];
    question.mapImageUrl = String(q.mapImageUrl || '').slice(0, 500);
    question.characters = Array.isArray(q.characters) ? q.characters.slice(0, 20).map((c, i) => ({
      id: String((c && c.id) || `c${i}`).slice(0, 40),
      name: String((c && c.name) || '').slice(0, 100),
      imageUrl: String((c && c.imageUrl) || '').slice(0, 500),
      x: Number.isFinite(c && c.x) ? c.x : 50,
      y: Number.isFinite(c && c.y) ? c.y : 50
    })) : [];
  }
  return question;
}

module.exports = function registerQuestionSockets(io, socket, gs) {
  const { db, state, broadcastAdmin, broadcastPublic } = gs;
  const onAdmin = gs.makeOnAdmin(socket);

  onAdmin('admin:question:add', (q = {}) => {
    const question = buildQuestion(gs, q);
    db.get('questions').push(question).write();
    broadcastAdmin();
  });

  onAdmin('admin:question:duplicate', ({ id } = {}) => {
    const original = db.get('questions').find({ id }).value();
    if (!original) return;
    const { id: _oldId, createdAt: _oldCreatedAt, ...rest } = original;
    const copy = buildQuestion(gs, { ...rest, text: `${rest.text} (copia)` });
    db.get('questions').push(copy).write();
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

  // ---------- Import massivo domande (anche filtrato per una singola categoria) ----------
  onAdmin('admin:question:bulkAdd', ({ questions, categoryOverride } = {}) => {
    if (!Array.isArray(questions) || !questions.length) return;
    const overrides = {};
    if (categoryOverride && (gs.CATEGORIES.some(c => c.key === categoryOverride) || gs.REVEAL_CATEGORIES.has(categoryOverride))) {
      overrides.category = categoryOverride;
    }
    const toAdd = questions.slice(0, 200)
      .map(q => buildQuestion(gs, q, overrides))
      .filter(q => q.text);
    if (!toAdd.length) return;
    db.get('questions').push(...toAdd).write();
    broadcastAdmin();
  });
};
