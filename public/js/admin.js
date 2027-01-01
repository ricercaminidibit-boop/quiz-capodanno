(function () {
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const TYPE_EMOJI = { classic: '❓', song: '🎵', image: '🖼️', circuit: '🔌', multiple: '🧩', open: '✍️', match: '🗺️', history: '🏛️', grid: '🎬' };
  const CATEGORY_META = {
    lingue: { label: 'Lingue', color: '#f4a6a6', emoji: '🗣️' },
    cg: { label: 'Cultura Generale', color: '#ffcf9e', emoji: '🧠' },
    musica: { label: 'Sarabanda', color: '#f6b4d6', emoji: '🎵' },
    logica: { label: 'Logica', color: '#c9aef0', emoji: '🧩' },
    scienza: { label: 'Scienza', color: '#a3c9f2', emoji: '🔬' },
    opera: { label: "Riconosci l'opera", color: '#9fe0c7', emoji: '🖼️' },
    storia: { label: 'Storia', color: '#d9c9a3', emoji: '🗺️' },
    spettacolo: { label: 'Spettacolo', color: '#f5e39e', emoji: '🎬' }
  };
  // Categoria "storia" è riservata al tipo 'history' (gioco mappa): non va offerta come scelta
  // libera per le altre domande.
  const PICKABLE_CATEGORY_KEYS = Object.keys(CATEGORY_META).filter(k => k !== 'storia');
  // Categoria di ricaduta quando una domanda a buzzer (canzone/immagine/circuito) non ha una
  // categoria esplicita: deve restare in sync col server (FALLBACK_CATEGORY_BY_TYPE).
  const FALLBACK_CATEGORY_BY_TYPE = { song: 'musica', image: 'opera', circuit: 'logica' };

  function categoryOptionsHtml() {
    return PICKABLE_CATEGORY_KEYS.map(k => `<option value="${k}">${CATEGORY_META[k].emoji} ${escapeHtml(CATEGORY_META[k].label)}</option>`).join('');
  }
  function populateCategorySelects() {
    ['q-category', 'q-open-category', 'q-match-category', 'q-grid-category', 'q-buzzcat-category'].forEach(id => {
      const el = $(id);
      if (el) el.innerHTML = categoryOptionsHtml();
    });
    // Qui (a differenza del form domanda) includiamo anche "storia": si può voler esportare o
    // importare anche quelle domande, che restano comunque riservate al tipo 'history'.
    const filterEl = $('export-category-filter');
    if (filterEl) {
      filterEl.innerHTML = '<option value="">Tutte le categorie</option>' +
        Object.keys(CATEGORY_META).map(k => `<option value="${k}">${CATEGORY_META[k].emoji} ${escapeHtml(CATEGORY_META[k].label)}</option>`).join('');
    }
  }
  populateCategorySelects();

  // ---------- Tabs ----------
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
    });
  });
  function goTab(name) {
    document.querySelector(`.tab-btn[data-tab="${name}"]`).click();
  }
  document.querySelector('.tab-btn[data-tab="teams"]').addEventListener('click', () => { renderEntryMode(); renderRosterEditor(); });

  $('undo-btn').addEventListener('click', () => {
    if (confirm('Annullare l\'ultima azione e tornare alla situazione di un attimo fa?')) socket.emit('admin:undo');
  });

  // ---------- Auth ----------
  let adminPassword = sessionStorage.getItem('nye_admin_pw') || '';
  let authAttempted = !!adminPassword;
  function showAuthOverlay(showError) {
    $('auth-overlay').style.display = 'flex';
    $('main-container').style.display = 'none';
    $('auth-error').style.display = showError && authAttempted ? '' : 'none';
    $('auth-password-input').focus();
  }
  function hideAuthOverlay() {
    $('auth-overlay').style.display = 'none';
    $('main-container').style.display = '';
  }
  function submitAuth() {
    authAttempted = true;
    adminPassword = $('auth-password-input').value;
    sessionStorage.setItem('nye_admin_pw', adminPassword);
    socket.emit('hello', { role: 'admin', adminPassword });
  }
  $('auth-submit-btn').addEventListener('click', submitAuth);
  $('auth-password-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAuth(); });
  function adminHeaders(extra) {
    return { ...(adminPassword ? { 'x-admin-password': adminPassword } : {}), ...extra };
  }

  // ---------- Socket ----------
  const socket = io();
  let pub = null;
  let adm = null;
  let uploadedImageUrl = null;
  let uploadedAudioUrl = null;
  let editingQuestionId = null;
  let timeLimitInit = false;

  socket.on('connect', () => {
    socket.emit('hello', { role: 'admin', adminPassword });
    $('conn-dot').textContent = '● online';
    $('conn-dot').style.background = '#1b5e20';
  });
  socket.on('disconnect', () => {
    $('conn-dot').textContent = '● offline';
    $('conn-dot').style.background = '#333';
  });
  socket.on('admin:authError', () => showAuthOverlay(true));

  socket.on('state:public', (state) => {
    pub = state;
    renderAll();
  });
  socket.on('state:admin', (state) => {
    adm = state;
    hideAuthOverlay();
    renderAll();
  });

  // ---------- Upload helper ----------
  async function uploadFile(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Upload fallito');
    }
    return res.json();
  }

  // ---------- Questions form ----------
  let optionsLocal = ['', '', '', ''];
  let correctIndexLocal = 0;

  function renderOptionsEditor() {
    const list = $('q-options-list');
    list.innerHTML = optionsLocal.map((val, i) => `
      <div class="row" style="margin-top:6px;">
        <input type="radio" name="q-correct-opt" data-correct-idx="${i}" ${i === correctIndexLocal ? 'checked' : ''}>
        <input type="text" data-opt-idx="${i}" value="${escapeHtml(val)}" placeholder="Opzione ${i + 1}" style="flex:1;">
        ${optionsLocal.length > 2 ? `<button type="button" class="icon-btn" data-remove-opt="${i}">✕</button>` : ''}
      </div>`).join('');
    list.querySelectorAll('[data-opt-idx]').forEach(inp => {
      inp.addEventListener('input', () => { optionsLocal[Number(inp.dataset.optIdx)] = inp.value; });
    });
    list.querySelectorAll('[data-correct-idx]').forEach(r => {
      r.addEventListener('change', () => { correctIndexLocal = Number(r.dataset.correctIdx); });
    });
    list.querySelectorAll('[data-remove-opt]').forEach(b => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.removeOpt);
        optionsLocal.splice(idx, 1);
        if (correctIndexLocal >= optionsLocal.length) correctIndexLocal = optionsLocal.length - 1;
        else if (correctIndexLocal > idx) correctIndexLocal--;
        renderOptionsEditor();
      });
    });
  }
  renderOptionsEditor();

  $('q-option-add-btn').addEventListener('click', () => {
    if (optionsLocal.length >= 6) return;
    optionsLocal.push('');
    renderOptionsEditor();
  });

  // ---------- Match (abbinamento immagini-elenco) editor ----------
  const MATCH_LETTERS = ['A', 'B', 'C', 'D'];
  let matchLocal = MATCH_LETTERS.map(() => ({ url: null, name: '', city: '', correctLetter: 'A' }));

  function renderMatchEditor() {
    const list = $('q-match-images-list');
    list.innerHTML = matchLocal.map((m, i) => `
      <div class="card" style="margin-top:10px; background:rgba(255,255,255,0.04);">
        <div class="row" style="align-items:center; gap:10px;">
          <strong style="min-width:22px;">${MATCH_LETTERS[i]}</strong>
          <input type="file" accept="image/*" data-match-file="${i}">
        </div>
        <div data-match-preview="${i}" class="preview-row" style="margin-top:6px;">${m.url ? `<img src="${m.url}"><span class="muted">${escapeHtml(m.name || '')}</span>` : ''}</div>
        <div class="row" style="margin-top:8px; gap:10px;">
          <input type="text" data-match-city="${i}" value="${escapeHtml(m.city)}" placeholder="Città/voce da abbinare (es. Roma)" style="flex:1;">
          <select data-match-correct="${i}">
            ${MATCH_LETTERS.map(l => `<option value="${l}" ${m.correctLetter === l ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
      </div>`).join('');
    list.querySelectorAll('[data-match-file]').forEach(inp => {
      inp.addEventListener('change', async (e) => {
        const idx = Number(inp.dataset.matchFile);
        const file = e.target.files[0];
        if (!file) return;
        const preview = list.querySelector(`[data-match-preview="${idx}"]`);
        preview.innerHTML = '<span class="muted">Caricamento...</span>';
        try {
          const asset = await uploadFile(file);
          matchLocal[idx].url = asset.url;
          matchLocal[idx].name = asset.originalName;
          preview.innerHTML = `<img src="${asset.url}"><span class="muted">${escapeHtml(asset.originalName)}</span>`;
        } catch (err) {
          preview.innerHTML = `<span class="muted" style="color:#ff8a8a;">${escapeHtml(err.message)}</span>`;
        }
      });
    });
    list.querySelectorAll('[data-match-city]').forEach(inp => {
      inp.addEventListener('input', () => { matchLocal[Number(inp.dataset.matchCity)].city = inp.value; });
    });
    list.querySelectorAll('[data-match-correct]').forEach(sel => {
      sel.addEventListener('change', () => { matchLocal[Number(sel.dataset.matchCorrect)].correctLetter = sel.value; });
    });
  }
  renderMatchEditor();

  // ---------- History (gioco mappa: rivela personaggi) editor ----------
  let historyLocal = { mapUrl: null, mapName: '', characters: [] };

  function renderHistoryEditor() {
    $('q-history-map-preview').innerHTML = historyLocal.mapUrl
      ? `<img src="${historyLocal.mapUrl}"><span class="muted">${escapeHtml(historyLocal.mapName || '')}</span>` : '';
    const list = $('q-history-characters-list');
    list.innerHTML = historyLocal.characters.map((c, i) => `
      <div class="card" style="margin-top:10px; background:rgba(255,255,255,0.04);">
        <div class="row" style="align-items:center; gap:10px;">
          <input type="file" accept="image/*" data-history-file="${i}">
          <button type="button" class="icon-btn" data-history-remove="${i}">✕</button>
        </div>
        <div data-history-preview="${i}" class="preview-row" style="margin-top:6px;">${c.url ? `<img src="${c.url}"><span class="muted">${escapeHtml(c.name || '')}</span>` : ''}</div>
        <div class="row" style="margin-top:8px; gap:10px;">
          <input type="text" data-history-charname="${i}" value="${escapeHtml(c.charName)}" placeholder="Nome del personaggio (es. Stalin)" style="flex:1;">
        </div>
        <div class="row" style="margin-top:8px; gap:10px;">
          <label style="margin:0;">X % <input type="number" min="0" max="100" data-history-x="${i}" value="${c.x}" style="width:70px;"></label>
          <label style="margin:0;">Y % <input type="number" min="0" max="100" data-history-y="${i}" value="${c.y}" style="width:70px;"></label>
        </div>
      </div>`).join('');
    list.querySelectorAll('[data-history-file]').forEach(inp => {
      inp.addEventListener('change', async (e) => {
        const idx = Number(inp.dataset.historyFile);
        const file = e.target.files[0];
        if (!file) return;
        const preview = list.querySelector(`[data-history-preview="${idx}"]`);
        preview.innerHTML = '<span class="muted">Caricamento...</span>';
        try {
          const asset = await uploadFile(file);
          historyLocal.characters[idx].url = asset.url;
          historyLocal.characters[idx].name = asset.originalName;
          preview.innerHTML = `<img src="${asset.url}"><span class="muted">${escapeHtml(asset.originalName)}</span>`;
        } catch (err) {
          preview.innerHTML = `<span class="muted" style="color:#ff8a8a;">${escapeHtml(err.message)}</span>`;
        }
      });
    });
    list.querySelectorAll('[data-history-charname]').forEach(inp => {
      inp.addEventListener('input', () => { historyLocal.characters[Number(inp.dataset.historyCharname)].charName = inp.value; });
    });
    list.querySelectorAll('[data-history-x]').forEach(inp => {
      inp.addEventListener('input', () => { historyLocal.characters[Number(inp.dataset.historyX)].x = Number(inp.value) || 0; });
    });
    list.querySelectorAll('[data-history-y]').forEach(inp => {
      inp.addEventListener('input', () => { historyLocal.characters[Number(inp.dataset.historyY)].y = Number(inp.value) || 0; });
    });
    list.querySelectorAll('[data-history-remove]').forEach(b => {
      b.addEventListener('click', () => {
        historyLocal.characters.splice(Number(b.dataset.historyRemove), 1);
        renderHistoryEditor();
      });
    });
  }
  renderHistoryEditor();

  $('q-history-map-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('q-history-map-preview').innerHTML = '<span class="muted">Caricamento...</span>';
    try {
      const asset = await uploadFile(file);
      historyLocal.mapUrl = asset.url;
      historyLocal.mapName = asset.originalName;
      $('q-history-map-preview').innerHTML = `<img src="${asset.url}"><span class="muted">${escapeHtml(asset.originalName)}</span>`;
    } catch (err) {
      $('q-history-map-preview').innerHTML = `<span class="muted" style="color:#ff8a8a;">${escapeHtml(err.message)}</span>`;
    }
  });

  $('q-history-add-char-btn').addEventListener('click', () => {
    historyLocal.characters.push({ url: null, name: '', charName: '', x: 50, y: 50 });
    renderHistoryEditor();
  });

  $('q-type').addEventListener('change', () => {
    const t = $('q-type').value;
    $('q-image-field').style.display = (t === 'image' || t === 'open') ? '' : 'none';
    $('q-audio-field').style.display = (t === 'song' || t === 'open') ? '' : 'none';
    $('q-buzzcat-field').style.display = (t === 'song' || t === 'image' || t === 'circuit') ? '' : 'none';
    $('q-multiple-field').style.display = t === 'multiple' ? '' : 'none';
    $('q-open-field').style.display = t === 'open' ? '' : 'none';
    $('q-match-field').style.display = t === 'match' ? '' : 'none';
    $('q-history-field').style.display = t === 'history' ? '' : 'none';
    $('q-grid-field').style.display = t === 'grid' ? '' : 'none';
    $('q-answer-field').style.display = (t === 'multiple' || t === 'open' || t === 'match' || t === 'history' || t === 'grid') ? 'none' : '';
    if (FALLBACK_CATEGORY_BY_TYPE[t]) $('q-buzzcat-category').value = FALLBACK_CATEGORY_BY_TYPE[t];
  });

  $('q-image-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('q-image-preview').innerHTML = '<span class="muted">Caricamento...</span>';
    try {
      const asset = await uploadFile(file);
      uploadedImageUrl = asset.url;
      $('q-image-preview').innerHTML = `<img src="${asset.url}"><span class="muted">${escapeHtml(asset.originalName)}</span>`;
    } catch (err) {
      $('q-image-preview').innerHTML = `<span class="muted" style="color:#ff8a8a;">${escapeHtml(err.message)}</span>`;
    }
  });

  $('q-audio-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('q-audio-preview').innerHTML = '<span class="muted">Caricamento...</span>';
    try {
      const asset = await uploadFile(file);
      uploadedAudioUrl = asset.url;
      $('q-audio-preview').innerHTML = `<audio controls src="${asset.url}" style="height:34px;"></audio><span class="muted">${escapeHtml(asset.originalName)}</span>`;
    } catch (err) {
      $('q-audio-preview').innerHTML = `<span class="muted" style="color:#ff8a8a;">${escapeHtml(err.message)}</span>`;
    }
  });

  function resetQuestionForm() {
    editingQuestionId = null;
    $('q-text').value = '';
    $('q-answer').value = '';
    $('q-points').value = 10;
    $('q-type').value = 'classic';
    $('q-type').dispatchEvent(new Event('change'));
    $('q-image-file').value = '';
    $('q-audio-file').value = '';
    $('q-image-preview').innerHTML = '';
    $('q-audio-preview').innerHTML = '';
    uploadedImageUrl = null;
    uploadedAudioUrl = null;
    $('q-category').value = 'lingue';
    $('q-open-category').value = 'lingue';
    $('q-reference-answer').value = '';
    optionsLocal = ['', '', '', ''];
    correctIndexLocal = 0;
    renderOptionsEditor();
    $('q-match-category').value = 'lingue';
    matchLocal = MATCH_LETTERS.map(() => ({ url: null, name: '', city: '', correctLetter: 'A' }));
    renderMatchEditor();
    historyLocal = { mapUrl: null, mapName: '', characters: [] };
    $('q-history-map-file').value = '';
    renderHistoryEditor();
    $('q-grid-category').value = 'spettacolo';
    $('q-grid-rows').value = '';
    $('q-grid-cols').value = '';
    $('add-question-btn').textContent = 'Aggiungi alla banca domande';
    $('cancel-edit-btn').style.display = 'none';
  }

  function startEditQuestion(q) {
    editingQuestionId = q.id;
    $('q-type').value = q.type;
    $('q-type').dispatchEvent(new Event('change'));
    $('q-text').value = q.text;
    $('q-answer').value = q.answer;
    $('q-points').value = q.points;
    uploadedImageUrl = q.imageAssetUrl || null;
    uploadedAudioUrl = q.audioAssetUrl || null;
    $('q-image-preview').innerHTML = uploadedImageUrl ? `<img src="${uploadedImageUrl}">` : '';
    $('q-audio-preview').innerHTML = uploadedAudioUrl ? `<audio controls src="${uploadedAudioUrl}" style="height:34px;"></audio>` : '';
    if (q.type === 'multiple') {
      $('q-category').value = q.category || 'lingue';
      optionsLocal = (q.options && q.options.length ? [...q.options] : ['', '', '', '']);
      correctIndexLocal = Number.isInteger(q.correctIndex) ? q.correctIndex : 0;
      renderOptionsEditor();
    }
    if (q.type === 'open') {
      $('q-open-category').value = q.category || 'lingue';
      $('q-reference-answer').value = q.referenceAnswer || '';
    }
    if (q.type === 'match') {
      $('q-match-category').value = q.category || 'lingue';
      matchLocal = MATCH_LETTERS.map((letter, i) => {
        const img = (q.images || [])[i] || {};
        return { url: img.url || null, name: '', city: (q.cities || [])[i] || '', correctLetter: (q.correctLetters || [])[i] || 'A' };
      });
      renderMatchEditor();
    }
    if (q.type === 'history') {
      historyLocal = {
        mapUrl: q.mapImageUrl || null,
        mapName: '',
        characters: (q.characters || []).map(c => ({ url: c.imageUrl || null, name: '', charName: c.name || '', x: c.x, y: c.y }))
      };
      renderHistoryEditor();
    }
    if (q.type === 'grid') {
      $('q-grid-category').value = q.category || 'spettacolo';
      $('q-grid-rows').value = (q.rows || []).join('\n');
      $('q-grid-cols').value = (q.cols || []).join('\n');
    }
    if (q.type === 'song' || q.type === 'image' || q.type === 'circuit') {
      $('q-buzzcat-category').value = q.category || FALLBACK_CATEGORY_BY_TYPE[q.type];
    }
    $('add-question-btn').textContent = '💾 Salva modifiche';
    $('cancel-edit-btn').style.display = '';
    goTab('questions');
    $('q-text').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  $('cancel-edit-btn').addEventListener('click', resetQuestionForm);

  $('add-question-btn').addEventListener('click', () => {
    const type = $('q-type').value;
    const text = $('q-text').value.trim();
    const answer = $('q-answer').value.trim();
    const points = Number($('q-points').value) || 10;
    if (!text) return alert('Scrivi il testo della domanda.');
    if (type === 'image' && !uploadedImageUrl) return alert('Carica un\'immagine.');
    if (type === 'song' && !uploadedAudioUrl) return alert('Carica un file audio.');
    if (type === 'multiple') {
      const cleanOptions = optionsLocal.map(o => o.trim()).filter(Boolean);
      if (cleanOptions.length < 2) return alert('Inserisci almeno 2 opzioni.');
      if (correctIndexLocal >= cleanOptions.length) return alert('Seleziona quale opzione è quella corretta.');
    }
    if (type === 'match') {
      if (matchLocal.some(m => !m.url)) return alert('Carica tutte e 4 le immagini.');
      if (matchLocal.some(m => !m.city.trim())) return alert('Scrivi tutte e 4 le città/voci da abbinare.');
    }
    if (type === 'history') {
      if (!historyLocal.mapUrl) return alert('Carica l\'immagine di sfondo (mappa).');
      if (!historyLocal.characters.length) return alert('Aggiungi almeno un personaggio.');
      if (historyLocal.characters.some(c => !c.url || !c.charName.trim())) return alert('Ogni personaggio deve avere foto e nome.');
    }
    const gridRows = $('q-grid-rows').value.split('\n').map(s => s.trim()).filter(Boolean);
    const gridCols = $('q-grid-cols').value.split('\n').map(s => s.trim()).filter(Boolean);
    if (type === 'grid') {
      if (gridRows.length < 2) return alert('Scrivi almeno 2 etichette di riga.');
      if (gridCols.length < 2) return alert('Scrivi almeno 2 etichette di colonna.');
    }

    const payload = {
      type, text, answer, points,
      imageAssetUrl: (type === 'image' || type === 'open') ? uploadedImageUrl : null,
      audioAssetUrl: (type === 'song' || type === 'open') ? uploadedAudioUrl : null,
      category: type === 'multiple' ? $('q-category').value
        : type === 'open' ? $('q-open-category').value
        : type === 'match' ? $('q-match-category').value
        : type === 'history' ? 'storia'
        : type === 'grid' ? $('q-grid-category').value
        : (type === 'song' || type === 'image' || type === 'circuit') ? $('q-buzzcat-category').value
        : undefined,
      options: type === 'multiple' ? optionsLocal.map(o => o.trim()).filter(Boolean) : undefined,
      correctIndex: type === 'multiple' ? correctIndexLocal : undefined,
      referenceAnswer: type === 'open' ? $('q-reference-answer').value.trim() : undefined,
      images: type === 'match' ? matchLocal.map(m => ({ url: m.url })) : undefined,
      cities: type === 'match' ? matchLocal.map(m => m.city.trim()) : undefined,
      correctLetters: type === 'match' ? matchLocal.map(m => m.correctLetter) : undefined,
      mapImageUrl: type === 'history' ? historyLocal.mapUrl : undefined,
      characters: type === 'history' ? historyLocal.characters.map((c, i) => ({ id: `c${i}`, name: c.charName.trim(), imageUrl: c.url, x: c.x, y: c.y })) : undefined,
      rows: type === 'grid' ? gridRows : undefined,
      cols: type === 'grid' ? gridCols : undefined
    };

    if (editingQuestionId) {
      socket.emit('admin:question:update', { id: editingQuestionId, ...payload });
    } else {
      socket.emit('admin:question:add', payload);
    }

    resetQuestionForm();
  });

  // ---------- Export / import question bank (tutta o filtrata per categoria) ----------
  function effectiveCategory(q) {
    if (q.category) return q.category;
    return FALLBACK_CATEGORY_BY_TYPE[q.type] || null;
  }

  $('export-questions-btn').addEventListener('click', () => {
    if (!adm || !adm.questions.length) return alert('Nessuna domanda da esportare.');
    const filter = $('export-category-filter').value;
    const toExport = filter ? adm.questions.filter(q => effectiveCategory(q) === filter) : adm.questions;
    if (!toExport.length) return alert('Nessuna domanda in questa categoria.');
    const blob = new Blob([JSON.stringify(toExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filter ? `domande-${filter}.json` : 'domande-quiz-capodanno.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  $('import-questions-btn').addEventListener('click', () => $('import-questions-file').click());
  $('import-questions-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const questions = Array.isArray(parsed) ? parsed : parsed.questions;
        if (!Array.isArray(questions)) throw new Error('Formato non valido');
        const categoryOverride = $('export-category-filter').value || undefined;
        socket.emit('admin:question:bulkAdd', { questions, categoryOverride });
        alert(`Importate ${questions.length} domande${categoryOverride ? ' nella categoria ' + CATEGORY_META[categoryOverride].label : ''}.`);
      } catch (err) {
        alert('File JSON non valido: ' + err.message);
      }
      $('import-questions-file').value = '';
    };
    reader.readAsText(file);
  });

  function renderQuestionBank() {
    if (!adm) return;
    const list = $('question-bank-list');
    if (!adm.questions.length) {
      list.innerHTML = '<p class="muted">Nessuna domanda ancora. Aggiungine una qui sopra.</p>';
    } else {
      list.innerHTML = adm.questions.map(q => {
        const cat = (q.type === 'multiple' || q.type === 'open' || q.type === 'match' || q.type === 'history' || q.type === 'grid' || q.type === 'song' || q.type === 'image' || q.type === 'circuit')
          ? CATEGORY_META[effectiveCategory(q)] : null;
        const subtitle = q.type === 'multiple'
          ? `${cat ? cat.emoji + ' ' + cat.label : ''} · Corretta: ${escapeHtml((q.options || [])[q.correctIndex] || '?')} · ${q.points} pt`
          : q.type === 'open'
          ? `${cat ? cat.emoji + ' ' + cat.label : ''} · Risposta di riferimento: ${escapeHtml(q.referenceAnswer || '?')} · ${q.points} pt`
          : q.type === 'match'
          ? `${cat ? cat.emoji + ' ' + cat.label : ''} · Abbinamento: ${(q.cities || []).length} voci`
          : q.type === 'history'
          ? `${cat ? cat.emoji + ' ' + cat.label : ''} · Gioco mappa: ${(q.characters || []).length} personaggi`
          : q.type === 'grid'
          ? `${cat ? cat.emoji + ' ' + cat.label : ''} · Griglia ${(q.rows || []).length}×${(q.cols || []).length}`
          : `${cat ? cat.emoji + ' ' + cat.label + ' · ' : ''}Risposta: ${escapeHtml(q.answer)} · ${q.points} pt`;
        return `
        <div class="list-item">
          <span>${TYPE_EMOJI[q.type] || '❓'}</span>
          <div class="grow">
            <div>${escapeHtml(q.text)}</div>
            <div class="muted" style="font-size:0.85rem;">${subtitle}</div>
          </div>
          ${(q.type === 'multiple' || q.type === 'open' || q.type === 'match' || q.type === 'history' || q.type === 'grid') ? '' : `<button class="btn" data-select="${q.id}">Carica ▶️</button>`}
          <button class="icon-btn" data-edit="${q.id}" title="Modifica">✎</button>
          <button class="icon-btn" data-duplicate="${q.id}" title="Duplica">⧉</button>
          <button class="icon-btn" data-delete="${q.id}" title="Elimina">✕</button>
        </div>`;
      }).join('');
      list.querySelectorAll('[data-select]').forEach(b => b.addEventListener('click', () => {
        socket.emit('admin:question:select', { id: b.dataset.select });
        goTab('control');
      }));
      list.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const q = adm.questions.find(qq => qq.id === b.dataset.edit);
        if (q) startEditQuestion(q);
      }));
      list.querySelectorAll('[data-duplicate]').forEach(b => b.addEventListener('click', () => {
        socket.emit('admin:question:duplicate', { id: b.dataset.duplicate });
      }));
      list.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', () => {
        if (confirm('Eliminare questa domanda?')) socket.emit('admin:question:delete', { id: b.dataset.delete });
      }));
    }

    const sel = $('question-select');
    const prev = sel.value;
    sel.innerHTML = adm.questions.filter(q => !['multiple', 'open', 'match', 'history'].includes(q.type)).map(q =>
      `<option value="${q.id}">${TYPE_EMOJI[q.type] || '❓'} ${escapeHtml(q.text.slice(0, 50))}</option>`
    ).join('') || '<option value="">(nessuna domanda)</option>';
    if (prev) sel.value = prev;
  }

  $('load-question-btn').addEventListener('click', () => {
    const id = $('question-select').value;
    if (id) socket.emit('admin:question:select', { id });
  });
  $('lobby-btn').addEventListener('click', () => socket.emit('admin:phase:lobby'));

  // ---------- Control tab ----------
  $('podium-show-btn').addEventListener('click', () => socket.emit('admin:podium:show'));
  $('podium-hide-btn').addEventListener('click', () => socket.emit('admin:podium:hide'));
  $('stats-show-btn').addEventListener('click', () => socket.emit('admin:stats:show'));
  $('stats-hide-btn').addEventListener('click', () => socket.emit('admin:stats:hide'));
  $('practice-enter-btn').addEventListener('click', () => {
    if (confirm('Entra in Prova Generale?\n\nPotrai fare tutto liberamente (punteggi, domande, reset) senza nessun rischio: uscendo, il gioco vero torna esattamente com\'è adesso.')) {
      socket.emit('admin:practice:enter');
    }
  });
  $('practice-exit-btn').addEventListener('click', () => {
    if (confirm('Uscire dalla Prova Generale?\n\nTutto quello che è successo durante la prova (punteggi, domande, reset) verrà cancellato: il gioco torna esattamente com\'era prima di entrare.')) {
      socket.emit('admin:practice:exit');
    }
  });
  $('save-time-limit-btn').addEventListener('click', () => {
    socket.emit('admin:settings:update', { answerTimeLimit: Number($('answer-time-limit').value) || 0 });
  });

  function renderControl() {
    if (!pub) return;
    $('current-phase-label').textContent = 'Fase: ' + pub.phase + (pub.podium ? ' · 🏆 podio in onda' : '');
    if (!timeLimitInit && pub.settings && pub.settings.answerTimeLimit !== undefined) {
      $('answer-time-limit').value = pub.settings.answerTimeLimit;
      timeLimitInit = true;
    }
    const q = pub.question;
    const card = $('current-question-card');
    if (!q) { card.style.display = 'none'; return; }
    card.style.display = '';
    $('cq-text').textContent = q.text;
    $('cq-answer').textContent = adm && adm.currentQuestion ? adm.currentQuestion.answer : '(…)';
    $('cq-points').textContent = q.points;

    $('image-controls').style.display = q.type === 'image' ? '' : 'none';
    $('image-reveal-slider').value = pub.imageRevealStep;
    $('song-controls').style.display = q.type === 'song' ? '' : 'none';

    $('buzzer-open-btn').disabled = pub.buzzerOpen;
    $('buzzer-close-btn').disabled = !pub.buzzerOpen;

    const list = $('buzz-order-list');
    let html = '';
    pub.buzzOrder.forEach((b, i) => {
      html += `<div class="buzz-row ${i === 0 ? 'first' : ''}">
        <span class="team-dot" style="background:${b.color}"></span>
        <strong>${escapeHtml(b.teamName)}</strong>
        <span class="muted">${escapeHtml(b.playerName || '')}</span>
        <span class="spacer"></span>
        <button class="btn btn-green" data-correct="${b.teamId}">✅ Corretto</button>
        <button class="btn btn-red" data-wrong="${b.teamId}">❌ Sbagliato</button>
        <button class="icon-btn" data-void="${b.teamId}" title="Annulla questo buzz: non conta né giusto né sbagliato, riapre il buzzer">↩️</button>
      </div>`;
    });
    if (pub.excludedTeams.length) {
      html += '<p class="muted" style="margin-top:8px;">Già sbagliato: ' +
        pub.excludedTeams.map(id => {
          const t = pub.teams.find(tt => tt.id === id);
          return t ? escapeHtml(t.name) : '';
        }).join(', ') + '</p>';
    }
    html += `<div class="row" style="margin-top:14px; border-top:1px solid var(--card-border); padding-top:12px;">
      <span class="muted">Assegnazione manuale:</span>
      <select id="manual-team-select">${pub.teams.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}</select>
      <button class="btn btn-green" id="manual-correct-btn">✅ Corretto</button>
      <button class="btn btn-red" id="manual-wrong-btn">❌ Sbagliato</button>
    </div>`;
    list.innerHTML = html;

    list.querySelectorAll('[data-correct]').forEach(b => b.addEventListener('click', () => socket.emit('admin:answer:correct', { teamId: b.dataset.correct })));
    list.querySelectorAll('[data-wrong]').forEach(b => b.addEventListener('click', () => socket.emit('admin:answer:wrong', { teamId: b.dataset.wrong })));
    list.querySelectorAll('[data-void]').forEach(b => b.addEventListener('click', () => socket.emit('admin:answer:void', { teamId: b.dataset.void })));
    const mc = $('manual-correct-btn'), mw = $('manual-wrong-btn'), ms = $('manual-team-select');
    if (mc) mc.addEventListener('click', () => socket.emit('admin:answer:correct', { teamId: ms.value }));
    if (mw) mw.addEventListener('click', () => socket.emit('admin:answer:wrong', { teamId: ms.value }));
  }

  $('image-reveal-slider').addEventListener('input', (e) => {
    socket.emit('admin:image:revealStep', { step: Number(e.target.value) });
  });
  $('song-play-btn').addEventListener('click', () => socket.emit('admin:song:play'));
  $('song-pause-btn').addEventListener('click', () => socket.emit('admin:song:pause'));
  $('song-stop-btn').addEventListener('click', () => socket.emit('admin:song:stop'));
  $('buzzer-open-btn').addEventListener('click', () => socket.emit('admin:buzzer:open'));
  $('buzzer-close-btn').addEventListener('click', () => socket.emit('admin:buzzer:close'));
  $('buzzer-reset-btn').addEventListener('click', () => socket.emit('admin:buzzer:reset'));
  $('reveal-answer-btn').addEventListener('click', () => socket.emit('admin:answer:reveal'));

  // ---------- Teams tab ----------
  $('add-team-btn').addEventListener('click', () => {
    const name = $('new-team-name').value.trim();
    if (!name) return;
    socket.emit('admin:team:create', { name });
    $('new-team-name').value = '';
  });

  function renderTeams() {
    if (!pub) return;
    const list = $('teams-list');
    if (!pub.teams.length) { list.innerHTML = '<p class="muted">Nessuna squadra ancora.</p>'; return; }
    const sorted = [...pub.teams].sort((a, b) => b.score - a.score);
    const cat = pub.category;
    const fiftyFiftyAvailableNow = !!(cat && cat.active && cat.phase === 'question' && cat.question && cat.question.type === 'multiple');
    list.innerHTML = sorted.map(t => {
      const steal = t.stealBonus || 0;
      const fifty = t.fiftyFiftyBonus || 0;
      const others = pub.teams.filter(o => o.id !== t.id);
      const leader = others.length ? others.reduce((best, o) => o.score > best.score ? o : best, others[0]) : null;
      const stealRow = steal > 0 ? `
        <div class="row" style="gap:6px; margin-top:4px;">
          <span class="chip" style="background:#5d4037;">🔓 Furto x${steal}</span>
          <button class="btn" data-steal-use="${t.id}" style="padding:4px 10px;" ${leader ? '' : 'disabled'}>Ruba 1 punto a ${leader ? escapeHtml(leader.name) : '(nessuna squadra in testa)'}</button>
          <button class="icon-btn" data-bonus-discard="${t.id}:steal" title="Scarta il bonus senza usarlo">✕</button>
        </div>` : '';
      const fiftyRow = fifty > 0 ? `
        <div class="row" style="gap:6px; margin-top:4px;">
          <span class="chip" style="background:#5d4037;">🎯 50:50 x${fifty}</span>
          <button class="btn" data-fifty-use="${t.id}" ${fiftyFiftyAvailableNow && !(cat.submissions[t.id]) && !(cat.fiftyFifty && cat.fiftyFifty[t.id]) ? '' : 'disabled title="Disponibile solo su una domanda a risposta multipla in corso, non ancora risposta"'}>Usa 50:50</button>
          <button class="icon-btn" data-bonus-discard="${t.id}:fiftyfifty" title="Scarta il bonus senza usarlo">✕</button>
        </div>` : '';
      const scarsissimaRow = t.scarsissimaEligible ? `
        <div class="row" style="gap:6px; margin-top:4px;">
          <span class="chip" style="background:#7a1f1f;">🙈 Squadra scarsissima</span>
          <button class="btn" data-scarsissima-start="${t.id}" ${pub.scarsissima && pub.scarsissima.active ? 'disabled' : ''}>🎲 Avvia estrazione</button>
        </div>` : '';
      return `
      <div class="list-item" style="flex-wrap:wrap;">
        <span class="team-dot" style="background:${t.color}"></span>
        <div class="grow"><strong>${escapeHtml(t.name)}</strong></div>
        <div class="score-controls">
          <button class="icon-btn" data-adj="${t.id}:-10">-10</button>
          <button class="icon-btn" data-adj="${t.id}:-1">-1</button>
          <strong style="min-width:48px; text-align:center;">${t.score}</strong>
          <button class="icon-btn" data-adj="${t.id}:1">+1</button>
          <button class="icon-btn" data-adj="${t.id}:10">+10</button>
        </div>
        <button class="icon-btn" data-del="${t.id}" title="Elimina squadra">✕</button>
        ${stealRow}${fiftyRow}${scarsissimaRow}
      </div>`;
    }).join('');
    list.querySelectorAll('[data-adj]').forEach(b => b.addEventListener('click', () => {
      const [teamId, delta] = b.dataset.adj.split(':');
      socket.emit('admin:team:score', { teamId, delta: Number(delta) });
    }));
    list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (confirm('Eliminare questa squadra?')) socket.emit('admin:team:delete', { teamId: b.dataset.del });
    }));
    list.querySelectorAll('[data-steal-use]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:bonus:steal', { teamId: b.dataset.stealUse });
    }));
    list.querySelectorAll('[data-fifty-use]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:bonus:fiftyFifty', { teamId: b.dataset.fiftyUse });
    }));
    list.querySelectorAll('[data-bonus-discard]').forEach(b => b.addEventListener('click', () => {
      const [teamId, bonusType] = b.dataset.bonusDiscard.split(':');
      if (confirm('Scartare questo bonus senza usarlo?')) socket.emit('admin:bonus:discard', { teamId, bonusType });
    }));
    list.querySelectorAll('[data-scarsissima-start]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:scarsissima:start', { teamId: b.dataset.scarsissimaStart });
    }));
  }

  $('reset-scores-btn').addEventListener('click', () => {
    if (confirm('Azzerare i punteggi di tutte le squadre?')) socket.emit('admin:game:resetScores');
  });

  $('full-reset-btn').addEventListener('click', () => {
    if (confirm('Reset completo: punteggi, categorie già giocate, buzzer, podio e countdown. Squadre, roster e domande restano. Procedere?')) {
      socket.emit('admin:game:fullReset');
    }
  });

  function renderPlayers() {
    if (!adm) return;
    const el = $('players-list');
    if (!adm.players.length) { el.innerHTML = 'Nessun partecipante ancora.'; return; }
    el.innerHTML = adm.players.map(p => {
      const team = pub ? pub.teams.find(t => t.id === p.teamId) : null;
      return `<div class="row" style="padding:4px 0;">
        <span class="${p.online ? 'online-dot' : 'offline-dot'}"></span>
        <strong>${escapeHtml(p.name)}</strong>
        <span class="muted">${team ? '— ' + escapeHtml(team.name) : '— (senza squadra)'}</span>
        <button class="btn btn-red" style="padding:6px 14px;margin-left:auto;" data-del-player="${p.id}">Rimuovi</button>
      </div>`;
    }).join('');
    el.querySelectorAll('[data-del-player]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (confirm('Rimuovere questo partecipante?')) socket.emit('admin:player:delete', { playerId: btn.dataset.delPlayer });
      });
    });
  }

  // ---------- Modalità di ingresso (libera / elenco pronto) ----------
  // Ricorda la scelta anche prima che arrivi la conferma dal server, così il controllo non
  // "salta indietro" per un istante subito dopo il click.
  let entryModeSelected = null;

  function currentEntryMode() {
    if (entryModeSelected) return entryModeSelected;
    return (pub && pub.settings && pub.settings.rosterEnabled) ? 'roster' : 'free';
  }

  function renderEntryMode() {
    if (!pub) return;
    const mode = currentEntryMode();
    $('entry-mode-free').checked = mode === 'free';
    $('entry-mode-roster').checked = mode === 'roster';
    $('entry-mode-hint').textContent = mode === 'roster'
      ? 'I partecipanti scelgono il proprio nome da una lista già pronta, senza scriverlo (preparala qui sotto se non l\'hai ancora fatto).'
      : 'I partecipanti entrano scrivendo il proprio nome, e scelgono una squadra già creata o ne creano una nuova al volo.';
  }

  document.querySelectorAll('input[name="entry-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      entryModeSelected = radio.value;
      renderEntryMode();
      socket.emit(radio.value === 'roster' ? 'admin:roster:enable' : 'admin:roster:clear');
    });
  });

  // ---------- Roster (estrazione a sorpresa) ----------
  // Ricorda la modalità selezionata nel form anche prima di salvare (es. appena aperta la
  // pagina, o passando da pilotata a casuale senza ancora premere "Salva elenco").
  let rosterModeSelected = null;

  function currentRosterMode() {
    if (rosterModeSelected) return rosterModeSelected;
    return (pub && pub.settings && pub.settings.rosterMode === 'random') ? 'random' : 'fixed';
  }

  function renderRosterEditor() {
    if (!pub) return;
    const mode = currentRosterMode();
    $('roster-mode-fixed').checked = mode === 'fixed';
    $('roster-mode-random').checked = mode === 'random';
    $('roster-mode-hint').textContent = mode === 'random'
      ? 'Scrivi solo i nomi, senza squadra: il sito estrae davvero a sorte chi va in quale squadra nel momento in cui la persona sceglie il proprio nome, tenendo le squadre bilanciate.'
      : 'Scrivi i nomi delle persone di ogni squadra (uno per riga): la squadra è già decisa da te, solo l\'ordine dei nomi nell\'elenco è mischiato.';

    const el = $('roster-teams-editor');
    if (!pub.teams.length) {
      el.innerHTML = '<p class="muted">Crea prima le squadre qui sopra.</p>';
      return;
    }
    if (mode === 'random') {
      const names = (adm && adm.roster || []).map(r => r.name).join('\n');
      el.innerHTML = `<textarea id="roster-random-names" rows="8" placeholder="Un nome per riga" style="width:100%; font-family:inherit;">${escapeHtml(names)}</textarea>`;
      return;
    }
    const rosterByTeam = {};
    (adm && adm.roster || []).forEach(r => { (rosterByTeam[r.teamId] = rosterByTeam[r.teamId] || []).push(r); });
    el.innerHTML = pub.teams.map(t => {
      const names = (rosterByTeam[t.id] || []).map(r => r.name).join('\n');
      return `<div style="margin-bottom:14px;">
        <label><span class="team-dot" style="background:${t.color}"></span> ${escapeHtml(t.name)}</label>
        <textarea data-roster-team="${t.id}" rows="6" placeholder="Un nome per riga" style="width:100%; font-family:inherit;">${escapeHtml(names)}</textarea>
      </div>`;
    }).join('');
  }

  function renderRosterProgress() {
    const el = $('roster-progress');
    const roster = (adm && adm.roster) || [];
    if (!roster.length) { el.textContent = 'Nessun elenco impostato: iscrizione libera con nome a scelta.'; return; }
    const claimed = roster.filter(r => r.claimedPlayerId).length;
    let text = `${claimed}/${roster.length} persone hanno già scelto il proprio nome.`;
    if (pub && pub.settings && pub.settings.rosterMode === 'random' && pub.teams.length) {
      const counts = {};
      roster.forEach(r => { if (r.teamId) counts[r.teamId] = (counts[r.teamId] || 0) + 1; });
      text += ' Finora estratte: ' + pub.teams.map(t => `${escapeHtml(t.name)} ${counts[t.id] || 0}`).join(', ') + '.';
    }
    el.textContent = text;
  }

  document.querySelectorAll('input[name="roster-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      rosterModeSelected = radio.value;
      renderRosterEditor();
    });
  });

  $('roster-save-btn').addEventListener('click', () => {
    const mode = currentRosterMode();
    if (mode === 'random') {
      const entries = ($('roster-random-names').value || '').split('\n').map(n => n.trim()).filter(Boolean).map(name => ({ name }));
      socket.emit('admin:roster:set', { mode: 'random', entries });
      return;
    }
    const entries = [];
    document.querySelectorAll('[data-roster-team]').forEach(ta => {
      const teamId = ta.dataset.rosterTeam;
      ta.value.split('\n').map(n => n.trim()).filter(Boolean).forEach(name => entries.push({ name, teamId }));
    });
    socket.emit('admin:roster:set', { mode: 'fixed', entries });
  });

  // ---------- Wheel tab ----------
  // ---------- Full backup / restore ----------
  $('backup-export-btn').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/backup', { headers: adminHeaders() });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || 'Errore nel backup'); }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      a.href = url;
      a.download = `backup-quiz-capodanno-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('Errore: ' + err.message);
    }
  });

  $('backup-import-btn').addEventListener('click', () => $('backup-import-file').click());
  $('backup-import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!confirm('Il ripristino sovrascrive squadre, punteggi, domande, immagini/canzoni e ruota attuali. Continuare?')) {
      $('backup-import-file').value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        const res = await fetch('/api/restore', {
          method: 'POST',
          headers: adminHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(data)
        });
        if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || 'Errore nel ripristino'); }
        alert('Backup ripristinato con successo!');
      } catch (err) {
        alert('Errore: ' + err.message);
      }
      $('backup-import-file').value = '';
    };
    reader.readAsText(file);
  });

  // ---------- Midnight countdown tab ----------
  $('midnight-start-btn').addEventListener('click', () => {
    const val = $('midnight-target').value;
    if (!val) return alert('Scegli data e ora della mezzanotte.');
    const targetTime = new Date(val).getTime();
    if (!Number.isFinite(targetTime)) return alert('Data non valida.');
    socket.emit('admin:countdown:start', { targetTime });
  });
  $('midnight-stop-btn').addEventListener('click', () => socket.emit('admin:countdown:stop'));

  function renderMidnight() {
    if (!pub) return;
    const el = $('midnight-status');
    if (pub.countdown && pub.countdown.active) {
      el.textContent = '🎊 Conto alla rovescia attivo, in onda sullo schermo grande — punta a: ' +
        new Date(pub.countdown.targetTime).toLocaleString('it-IT');
    } else {
      el.textContent = 'Nessun conto alla rovescia attivo.';
    }
  }

  function renderAll() {
    renderQuestionBank();
    renderControl();
    renderTeams();
    renderPlayers();
    renderEntryMode();
    renderRosterProgress();
    renderMidnight();
    renderCategoryPanel();
    renderCategoryBonusBar();
    renderPointsLog();
    renderUndoButton();
    renderPracticeBar();
  }

  // Annulla è ripetibile: ogni click torna indietro di un altro passo (fino a 20), non solo
  // l'ultimo. Il pulsante mostra quanti passi sono disponibili e si disabilita a pila vuota.
  function renderUndoButton() {
    const n = (adm && adm.undoStackSize) || 0;
    const btn = $('undo-btn');
    btn.textContent = n > 0 ? `↩️ Annulla ultima azione (${n})` : '↩️ Annulla ultima azione';
    btn.disabled = n === 0;
  }

  function renderPracticeBar() {
    if (!pub) return;
    const bar = $('practice-bar');
    const label = $('practice-status-label');
    const enterBtn = $('practice-enter-btn');
    const exitBtn = $('practice-exit-btn');
    if (pub.practiceMode) {
      bar.style.background = 'rgba(245, 197, 66, 0.18)';
      bar.style.borderColor = 'var(--gold)';
      label.textContent = '🎬 PROVA GENERALE IN CORSO — non è il gioco vero';
      enterBtn.style.display = 'none';
      exitBtn.style.display = '';
    } else {
      bar.style.background = 'rgba(120,120,120,0.10)';
      bar.style.borderColor = 'var(--card-border)';
      label.textContent = '🟢 Gioco vero';
      enterBtn.style.display = '';
      exitBtn.style.display = 'none';
    }
  }

  function renderPointsLog() {
    const el = $('points-log-list');
    if (!el || !adm) return;
    const log = adm.pointsLog || [];
    if (!log.length) { el.innerHTML = 'Nessuna variazione di punteggio ancora registrata.'; return; }
    el.innerHTML = log.map(e => {
      const sign = e.delta > 0 ? '+' : '';
      const deltaColor = e.delta > 0 ? 'var(--green)' : 'var(--red)';
      const time = new Date(e.ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return `<div class="list-item" style="flex-wrap:wrap;">
        <span class="muted" style="min-width:64px;">${time}</span>
        <span class="team-dot" style="background:${e.color}"></span>
        <strong>${escapeHtml(e.teamName)}</strong>
        <strong style="color:${deltaColor}; min-width:36px;">${sign}${e.delta}</strong>
        <span class="muted">${escapeHtml(e.reason)}</span>
      </div>`;
    }).join('');
  }

  function renderCategoryBonusBar() {
    const el = $('category-bonus-bar');
    if (!el || !pub) return;
    const teams = pub.teams || [];
    const cat = pub.category;
    const fiftyFiftyAvailableNow = !!(cat && cat.active && cat.phase === 'question' && cat.question && cat.question.type === 'multiple');
    const rows = teams.map(t => {
      const steal = t.stealBonus || 0;
      const fifty = t.fiftyFiftyBonus || 0;
      if (!steal && !fifty && !t.scarsissimaEligible) return '';
      const others = teams.filter(o => o.id !== t.id);
      const leader = others.length ? others.reduce((best, o) => o.score > best.score ? o : best, others[0]) : null;
      const stealRow = steal > 0 ? `
        <span class="chip" style="background:#5d4037;">🔓 Furto x${steal}</span>
        <button class="btn" data-bonus-steal-use="${t.id}" style="padding:4px 10px;" ${leader ? '' : 'disabled'}>Ruba 1 punto a ${leader ? escapeHtml(leader.name) : '(nessuna squadra in testa)'}</button>
        <button class="icon-btn" data-bonus-discard="${t.id}:steal" title="Scarta il bonus senza usarlo">✕</button>` : '';
      const fiftyRow = fifty > 0 ? `
        <span class="chip" style="background:#5d4037;">🎯 50:50 x${fifty}</span>
        <button class="btn" data-bonus-fifty-use="${t.id}" ${fiftyFiftyAvailableNow && !(cat.submissions[t.id]) && !(cat.fiftyFifty && cat.fiftyFifty[t.id]) ? '' : 'disabled title="Disponibile solo su una domanda a risposta multipla in corso, non ancora risposta"'}>Usa 50:50</button>
        <button class="icon-btn" data-bonus-discard="${t.id}:fiftyfifty" title="Scarta il bonus senza usarlo">✕</button>` : '';
      const scarsissimaRow = t.scarsissimaEligible ? `
        <span class="chip" style="background:#7a1f1f;">🙈 Scarsissima</span>
        <button class="btn" data-bonus-scarsissima-start="${t.id}" ${pub.scarsissima && pub.scarsissima.active ? 'disabled' : ''}>🎲 Avvia estrazione</button>` : '';
      return `<div class="list-item" style="flex-wrap:wrap; gap:6px;"><span class="team-dot" style="background:${t.color}"></span><strong>${escapeHtml(t.name)}</strong>${stealRow}${fiftyRow}${scarsissimaRow}</div>`;
    }).filter(Boolean).join('');
    if (!rows) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="card"><h4 style="margin:0 0 8px;">🎁 Bonus pronti all'uso</h4>${rows}</div>`;
    el.querySelectorAll('[data-bonus-steal-use]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:bonus:steal', { teamId: b.dataset.bonusStealUse });
    }));
    el.querySelectorAll('[data-bonus-fifty-use]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:bonus:fiftyFifty', { teamId: b.dataset.bonusFiftyUse });
    }));
    el.querySelectorAll('[data-bonus-discard]').forEach(b => b.addEventListener('click', () => {
      const [teamId, bonusType] = b.dataset.bonusDiscard.split(':');
      if (confirm('Scartare questo bonus senza usarlo?')) socket.emit('admin:bonus:discard', { teamId, bonusType });
    }));
    el.querySelectorAll('[data-bonus-scarsissima-start]').forEach(b => b.addEventListener('click', () => {
      socket.emit('admin:scarsissima:start', { teamId: b.dataset.bonusScarsissimaStart });
    }));
  }

  // ---------- Category quiz mode ----------
  $('category-start-btn').addEventListener('click', () => socket.emit('admin:category:start'));
  $('category-stop-btn').addEventListener('click', () => {
    if (confirm('Uscire dalla modalità categorie e tornare al gioco classico?')) socket.emit('admin:category:stop');
  });
  $('category-reset-used-btn').addEventListener('click', () => {
    if (confirm('Rimettere in gioco tutte le categorie già giocate (nuova partita)?')) socket.emit('admin:category:resetUsed');
  });

  document.querySelectorAll('input[name="cat-openall"]').forEach(radio => {
    radio.addEventListener('change', () => {
      socket.emit('admin:category:setOpenToAll', { openToAll: radio.value === 'all' });
    });
  });

  function renderCatOpenToAll() {
    const openToAll = !!(pub.category && pub.category.openToAll);
    $('cat-openall-claimed').checked = !openToAll;
    $('cat-openall-all').checked = openToAll;
  }

  function fmtSecs(ms) {
    return Math.max(0, Math.ceil(ms / 1000)) + 's';
  }

  function renderCategoryPanel() {
    const panel = $('category-panel');
    if (!pub || !adm) return;
    renderCatOpenToAll();
    const cat = pub.category;
    if (!cat || !cat.active) {
      panel.innerHTML = '<p class="muted">Modalità categorie non attiva. Premi "Avvia Modalità Categorie" per iniziare.</p>';
      return;
    }
    const teams = pub.teams || [];

    if (cat.phase === 'wheelReady') {
      panel.innerHTML = `
        <div class="card" style="text-align:center;">
          <h3>🎡 Pronta a girare</h3>
          <p class="muted">Categorie rimaste: ${cat.wheelSegments.map(c => `${c.emoji} ${c.label}`).join(' · ') || 'nessuna, sono state giocate tutte!'}</p>
          <button id="category-spin-btn" class="btn btn-gold btn-lg" ${cat.wheelSegments.length ? '' : 'disabled'}>🎡 Gira la ruota sullo schermo!</button>
        </div>`;
      $('category-spin-btn').addEventListener('click', (e) => {
        if (e.currentTarget.disabled) return;
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = '🎡 In corso...';
        socket.emit('admin:category:spin');
      });
      return;
    }

    if (cat.phase === 'intro' && cat.isRevealCategory) {
      const meta = CATEGORY_META[cat.categoryKey] || {};
      panel.innerHTML = `
        <div class="card" style="text-align:center; background:${meta.color || '#333'};">
          <h2 style="margin:0; color:#1a1a1a;">${meta.emoji || ''} ${meta.label || cat.categoryKey}</h2>
          <p style="color:#1a1a1a; opacity:0.8;">Gioco mappa: quando sei pronto avvia la rivelazione dei personaggi.</p>
          <button id="category-history-start-btn" class="btn btn-gold btn-lg">🗺️ Inizia il gioco</button>
        </div>`;
      $('category-history-start-btn').addEventListener('click', () => socket.emit('admin:category:historyStart'));
      return;
    }

    if (cat.phase === 'historyGame') {
      const meta = CATEGORY_META[cat.categoryKey] || {};
      const hq = adm.categoryHistoryQuestion;
      const hg = cat.historyGame;
      const characters = hq ? hq.characters : [];
      const revealedIds = new Set((hg ? hg.characters : []).filter(c => c.revealed).map(c => c.id));
      const charButtons = characters.map(c => `
        <button class="btn" data-history-char="${c.id}" ${revealedIds.has(c.id) ? 'disabled style="opacity:0.5;"' : ''}>
          ${revealedIds.has(c.id) ? '✅' : '🙈'} ${escapeHtml(c.name)}
        </button>`).join('');
      const timerLabel = hg && hg.timerRunning
        ? `⏱️ <span id="history-timer-display">${Math.ceil(Math.max(0, hg.timerDeadline - Date.now()) / 1000)}s</span>`
        : (hg && hg.timerDeadline ? '⏱️ Tempo scaduto' : 'Timer non ancora avviato');
      panel.innerHTML = `
        <div class="card" style="text-align:center; background:${meta.color || '#333'};">
          <h2 style="margin:0; color:#1a1a1a;">${meta.emoji || ''} ${meta.label || cat.categoryKey}</h2>
          <p style="color:#1a1a1a;">${escapeHtml(hq ? hq.text : '')}</p>
        </div>
        <div class="card" style="margin-top:12px; text-align:center;">
          <p style="font-size:1.4rem; font-weight:800;">${timerLabel}</p>
          <button id="history-timer-start-btn" class="btn btn-gold" ${hg && hg.timerRunning ? 'disabled' : ''}>▶️ Avvia timer (90s)</button>
        </div>
        <div class="card" style="margin-top:12px;">
          <h3>Personaggi (tocca quando lo nominano)</h3>
          <div class="grid" style="grid-template-columns: repeat(auto-fill, minmax(160px,1fr)); gap:8px; margin-top:8px;">${charButtons}</div>
          <button id="history-finish-btn" class="btn btn-gold btn-block" style="margin-top:16px;">✅ Fine turno, assegna punti</button>
        </div>`;
      $('history-timer-start-btn').addEventListener('click', () => socket.emit('admin:category:historyTimerStart'));
      $('history-finish-btn').addEventListener('click', () => socket.emit('admin:category:historyFinish'));
      panel.querySelectorAll('[data-history-char]').forEach(b => {
        b.addEventListener('click', () => socket.emit('admin:category:historyReveal', { characterId: b.dataset.historyChar }));
      });
      return;
    }

    if (cat.phase === 'historyScoring') {
      const meta = CATEGORY_META[cat.categoryKey] || {};
      const rows = teams.map(t => `
        <div class="row" style="align-items:center; gap:10px; margin-top:8px;">
          <span class="team-dot" style="background:${t.color}; width:14px; height:14px; border-radius:50%; display:inline-block;"></span>
          <strong style="flex:1;">${escapeHtml(t.name)}</strong>
          <input type="number" min="0" data-history-points="${t.id}" value="0" style="width:80px;">
        </div>`).join('');
      panel.innerHTML = `
        <div class="card" style="text-align:center; background:${meta.color || '#333'};">
          <h2 style="margin:0; color:#1a1a1a;">${meta.emoji || ''} ${meta.label || cat.categoryKey}: assegna i punti</h2>
          <p style="color:#1a1a1a; opacity:0.8;">1 punto per personaggio indovinato: scrivi quanti punti ha fatto ciascuna squadra.</p>
        </div>
        <div class="card" style="margin-top:12px;">
          ${rows || '<p class="muted">Nessuna squadra.</p>'}
          <button id="history-award-btn" class="btn btn-gold btn-block" style="margin-top:16px;">💾 Conferma punti e concludi categoria</button>
        </div>`;
      $('history-award-btn').addEventListener('click', () => {
        const points = {};
        panel.querySelectorAll('[data-history-points]').forEach(inp => { points[inp.dataset.historyPoints] = Number(inp.value) || 0; });
        socket.emit('admin:category:historyAwardPoints', { points });
      });
      return;
    }

    if (cat.phase === 'intro' || cat.phase === 'claiming') {
      const meta = CATEGORY_META[cat.categoryKey] || {};
      const responderRows = teams.map(t => {
        const r = cat.responders[t.id];
        return `<div class="list-item"><span>${r ? '✅' : '⏳'}</span><div class="grow">${escapeHtml(t.name)}: ${r ? escapeHtml(r.playerName) : 'in attesa che qualcuno tocchi "Rispondo io"'}</div></div>`;
      }).join('');
      panel.innerHTML = `
        <div class="card" style="text-align:center; background:${meta.color || '#333'}; color:#1a1a1a;">
          <h2 style="margin:0;">${meta.emoji || ''} ${meta.label || cat.categoryKey}</h2>
          <p style="color:#1a1a1a; opacity:0.75;">Domande in questa categoria: ${cat.questionsLeftInCategory}</p>
        </div>
        <div class="card" style="margin-top:12px;">
          <h3>Chi risponde per ogni squadra</h3>
          ${responderRows || '<p class="muted">Nessuna squadra.</p>'}
          <button id="category-next-btn" class="btn btn-gold btn-block" style="margin-top:12px;">▶️ ${cat.phase === 'claiming' ? 'Prima domanda' : 'Inizia (vai alla prima domanda)'}</button>
        </div>`;
      $('category-next-btn').addEventListener('click', () => socket.emit('admin:category:nextQuestion'));
      return;
    }

    if (cat.phase === 'questionTextOnly') {
      const q = adm.categoryCurrentQuestion;
      panel.innerHTML = `
        <div class="card">
          <h3>${q ? escapeHtml(q.text) : '(domanda non trovata)'}</h3>
          <p class="muted">Le opzioni sono nascoste: i telefoni e la TV mostrano solo il testo. Quando vuoi, mostra le opzioni e fai partire il timer.</p>
          <button id="category-reveal-options-btn" class="btn btn-gold btn-block">👁️ Mostra opzioni e avvia timer</button>
        </div>`;
      $('category-reveal-options-btn').addEventListener('click', () => socket.emit('admin:category:revealOptions'));
      return;
    }

    if (cat.phase === 'grid') {
      const q = adm.categoryCurrentQuestion;
      const rows = (q && q.rows) || [];
      const cols = (q && q.cols) || [];
      const shapes = ['⬛', '🔺', '⚪', '⭐', '💠'];
      const shapeFor = (teamId) => {
        const idx = teams.findIndex(t => t.id === teamId);
        return idx >= 0 ? shapes[idx % shapes.length] : '?';
      };
      const legend = teams.map((t, i) => `<span class="list-item" style="display:inline-flex; gap:6px; align-items:center; background:${t.color};">${shapes[i % shapes.length]} ${escapeHtml(t.name)}</span>`).join(' ');
      let headerRow = '<div class="grid-row"><div class="grid-cell grid-corner"></div>' + cols.map(c => `<div class="grid-cell grid-head">${escapeHtml(c)}</div>`).join('') + '</div>';
      let bodyRows = rows.map((rLabel, r) => {
        const cells = cols.map((c, cIdx) => {
          const key = `${r}-${cIdx}`;
          const occupant = cat.gridGame ? cat.gridGame.cells[key] : null;
          if (occupant) {
            const team = teams.find(t => t.id === occupant);
            return `<div class="grid-cell grid-filled" style="background:${team ? team.color : '#555'};" data-grid-clear="${r}-${cIdx}">${shapeFor(occupant)}</div>`;
          }
          return `<div class="grid-cell grid-empty" data-grid-cell="${r}-${cIdx}"></div>`;
        }).join('');
        return `<div class="grid-row"><div class="grid-cell grid-head">${escapeHtml(rLabel)}</div>${cells}</div>`;
      }).join('');
      const teamOptions = teams.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
      panel.innerHTML = `
        <div class="card">
          <h3>${q ? escapeHtml(q.text) : 'Griglia'}</h3>
          <p class="muted">Scegli la squadra, poi tocca una cella vuota per piazzare il suo segnalino (+1 punto). Tocca un segnalino per toglierlo (-1 punto, in caso di errore).</p>
          <div class="row" style="margin-bottom:10px;">${legend}</div>
          <label>Squadra attiva</label>
          <select id="grid-active-team">${teamOptions}</select>
          <div class="grid-table" style="margin-top:12px;">${headerRow}${bodyRows}</div>
        </div>
        <div class="card" style="margin-top:12px;">
          <h3>🏆 Bonus finale (+3 punti)</h3>
          <p class="muted">Va in automatico alla squadra col punteggio totale più alto in questo momento.</p>
          <button id="grid-bonus-btn" class="btn btn-gold btn-block">Assegna bonus +3 alla squadra in testa</button>
          <button id="grid-finish-btn" class="btn btn-block" style="margin-top:12px;">✅ Fine griglia, prossima domanda</button>
        </div>`;
      panel.querySelectorAll('[data-grid-cell]').forEach(el => {
        el.addEventListener('click', () => {
          const [r, c] = el.dataset.gridCell.split('-');
          const teamId = $('grid-active-team').value;
          socket.emit('admin:category:gridPlace', { r: Number(r), c: Number(c), teamId });
        });
      });
      panel.querySelectorAll('[data-grid-clear]').forEach(el => {
        el.addEventListener('click', () => {
          const [r, c] = el.dataset.gridClear.split('-');
          socket.emit('admin:category:gridClear', { r: Number(r), c: Number(c) });
        });
      });
      $('grid-bonus-btn').addEventListener('click', () => socket.emit('admin:category:gridBonus'));
      $('grid-finish-btn').addEventListener('click', () => socket.emit('admin:category:gridFinish'));
      return;
    }

    if (cat.phase === 'buzzQuestion') {
      const q = adm.categoryCurrentQuestion;
      const meta = CATEGORY_META[cat.categoryKey] || {};
      const excludedNames = (cat.buzzExcluded || []).map(id => { const t = teams.find(x => x.id === id); return t ? t.name : '?'; });
      const current = (cat.buzzOrder || [])[0];
      let mediaHtml = '';
      if (q && q.type === 'song') {
        mediaHtml = `
          <div class="row" style="justify-content:center; gap:10px; margin:10px 0;">
            <button id="buzz-song-play" class="btn btn-gold">▶️ Play</button>
            <button id="buzz-song-pause" class="btn">⏸️ Pausa</button>
            <button id="buzz-song-stop" class="btn">⏹️ Stop</button>
          </div>`;
      } else if (q && q.type === 'image' && q.imageAssetUrl) {
        mediaHtml = `<img src="${q.imageAssetUrl}" style="max-width:100%; max-height:220px; border-radius:10px; margin:10px 0;" />`;
      }
      let buzzHtml;
      if (current) {
        buzzHtml = `
          <div class="list-item" style="background:${current.color};">
            <strong style="color:#1a1a1a;">🔔 ${escapeHtml(current.teamName)}</strong>
            <button class="btn btn-gold" data-buzz-judge="${current.teamId}:1">✅ Corretto</button>
            <button class="btn btn-red" data-buzz-judge="${current.teamId}:0">❌ Sbagliato</button>
            <button class="icon-btn" data-buzz-void="${current.teamId}" title="Annulla questo buzz: non conta né giusto né sbagliato, riapre il buzzer">↩️</button>
          </div>`;
      } else if (cat.buzzDone) {
        buzzHtml = `<p class="muted">Nessuno ha risposto in tempo.</p>`;
      } else {
        buzzHtml = `<p class="muted">${cat.buzzerOpen ? '🔴 Buzzer aperto, in attesa che qualcuno risponda...' : 'Buzzer chiuso. Premi Play per aprirlo.'}</p>`;
      }
      const doneHtml = cat.buzzDone ? `
        <div class="card" style="margin-top:12px; background:#2d2d2d;">
          <p><strong>Risposta:</strong> ${q ? escapeHtml(q.answer || '') : ''}</p>
          <button id="buzz-next-btn" class="btn btn-gold btn-block">▶️ Prossima domanda</button>
        </div>` : '';
      panel.innerHTML = `
        <div class="card" style="text-align:center; background:${meta.color || '#333'};">
          <h3 style="color:#1a1a1a;">${meta.emoji || ''} ${q ? escapeHtml(q.text) : ''}</h3>
          ${mediaHtml}
        </div>
        <div class="card" style="margin-top:12px;">
          ${buzzHtml}
          ${excludedNames.length ? `<p class="muted" style="margin-top:8px;">Hanno già sbagliato: ${excludedNames.map(escapeHtml).join(', ')}</p>` : ''}
          ${!cat.buzzDone ? `<button id="buzz-force-reveal-btn" class="btn" style="margin-top:10px;">🙅 Nessuno indovina, rivela e vai avanti</button>` : ''}
        </div>
        ${doneHtml}`;
      const playBtn = $('buzz-song-play'); if (playBtn) playBtn.addEventListener('click', () => socket.emit('admin:category:song:play'));
      const pauseBtn = $('buzz-song-pause'); if (pauseBtn) pauseBtn.addEventListener('click', () => socket.emit('admin:category:song:pause'));
      const stopBtn = $('buzz-song-stop'); if (stopBtn) stopBtn.addEventListener('click', () => socket.emit('admin:category:song:stop'));
      panel.querySelectorAll('[data-buzz-judge]').forEach(b => b.addEventListener('click', () => {
        const [teamId, correct] = b.dataset.buzzJudge.split(':');
        socket.emit('admin:category:buzzJudge', { teamId, correct: correct === '1' });
      }));
      panel.querySelectorAll('[data-buzz-void]').forEach(b => b.addEventListener('click', () => {
        socket.emit('admin:category:buzzVoid', { teamId: b.dataset.buzzVoid });
      }));
      const nextBtn = $('buzz-next-btn'); if (nextBtn) nextBtn.addEventListener('click', () => socket.emit('admin:category:nextQuestion'));
      const forceRevealBtn = $('buzz-force-reveal-btn');
      if (forceRevealBtn) forceRevealBtn.addEventListener('click', () => {
        if (confirm('Nessuna squadra ha indovinato: rivelare la risposta e passare avanti senza assegnare punti?')) {
          socket.emit('admin:category:buzzForceReveal');
        }
      });
      return;
    }

    if (cat.phase === 'question' || cat.phase === 'reveal') {
      const q = adm.categoryCurrentQuestion;
      const revealed = cat.phase === 'reveal';
      const now = Date.now();
      const rows = teams.map(t => {
        const sub = cat.submissions[t.id];
        const vis = adm.categoryVisibility[t.id];
        const visBadge = (vis && vis.hidden && !sub) ? ' <span style="color:#ff8a8a;">⚠️ ha lasciato l\'app</span>' : '';
        const isOpen = q && q.type === 'open';
        let status, judgeBtns = '';
        if (!sub && revealed) {
          status = '— nessuna risposta';
        } else if (!sub) {
          const remaining = fmtSecs((cat.teamDeadlines[t.id] || now) - now);
          status = `⏳ in attesa · ${remaining}`;
        } else if (sub.timedOut) {
          status = '⌛ tempo scaduto';
        } else if (revealed) {
          if (isOpen) {
            status = `✍️ "${escapeHtml(sub.answerText || '')}"`;
            judgeBtns = `
              <button class="btn" data-judge-correct="${t.id}" style="${sub.correct === true ? 'background:#2e7d32;' : ''} margin-left:8px;">✅ Giusta</button>
              <button class="btn" data-judge-wrong="${t.id}" style="${sub.correct === false ? 'background:#c62828;' : ''}">❌ Sbagliata</button>`;
          } else {
            status = sub.correct ? '✅ corretta' : `❌ sbagliata (${q && q.options ? escapeHtml(q.options[sub.optionIndex] ?? '?') : '?'})`;
          }
        } else {
          status = '✅ ha risposto';
        }
        return `<div class="list-item"><span>${escapeHtml(t.name)}</span><div class="grow">${status}${visBadge}</div>${judgeBtns}</div>`;
      }).join('');
      const optionsHtml = q && q.options ? q.options.map((o, i) =>
        `<div class="list-item" style="${revealed && i === q.correctIndex ? 'background:#2e7d32;' : ''}">${i === q.correctIndex && revealed ? '✅ ' : ''}${escapeHtml(o)}</div>`
      ).join('') : '';
      const refAnswerHtml = (q && q.type === 'open' && revealed)
        ? `<div class="list-item" style="background:#2e7d32;">✅ Risposta di riferimento: ${escapeHtml(q.referenceAnswer || '?')}</div>` : '';
      const audioHtml = (q && q.type === 'open' && q.audioAssetUrl) ? `
        <div class="row" style="margin-top:10px;">
          <button id="category-song-play-btn" class="btn">▶️ Play</button>
          <button id="category-song-pause-btn" class="btn">⏸️ Pausa</button>
          <button id="category-song-stop-btn" class="btn">⏹️ Stop</button>
        </div>` : '';
      panel.innerHTML = `
        <div class="card">
          <h3>${q ? escapeHtml(q.text) : '(domanda non trovata)'}</h3>
          ${audioHtml}
          ${optionsHtml}
          ${refAnswerHtml}
        </div>
        <div class="card" style="margin-top:12px;">
          <h3>Risposte squadre</h3>
          ${rows}
          <div class="row" style="margin-top:12px;">
            ${!revealed ? '<button id="category-force-reveal-btn" class="btn btn-red">⏭️ Forza rivelazione</button>' : ''}
            ${revealed ? `<button id="category-next-btn" class="btn btn-gold">▶️ ${cat.questionsLeftInCategory ? 'Prossima domanda' : 'Fine categoria'}</button>` : ''}
          </div>
        </div>`;
      if (!revealed) $('category-force-reveal-btn').addEventListener('click', () => socket.emit('admin:category:forceReveal'));
      if (revealed) $('category-next-btn').addEventListener('click', () => socket.emit('admin:category:nextQuestion'));
      if (audioHtml) {
        $('category-song-play-btn').addEventListener('click', () => socket.emit('admin:category:song:play'));
        $('category-song-pause-btn').addEventListener('click', () => socket.emit('admin:category:song:pause'));
        $('category-song-stop-btn').addEventListener('click', () => socket.emit('admin:category:song:stop'));
      }
      panel.querySelectorAll('[data-judge-correct]').forEach(b => b.addEventListener('click', () =>
        socket.emit('admin:category:judgeOpen', { teamId: b.dataset.judgeCorrect, correct: true })));
      panel.querySelectorAll('[data-judge-wrong]').forEach(b => b.addEventListener('click', () =>
        socket.emit('admin:category:judgeOpen', { teamId: b.dataset.judgeWrong, correct: false })));
      return;
    }

    if (cat.phase === 'exhausted') {
      const meta = CATEGORY_META[cat.categoryKey] || {};
      panel.innerHTML = `
        <div class="card" style="text-align:center;">
          <h3>🏁 Categoria ${meta.label || ''} esaurita!</h3>
          <button id="category-back-wheel-btn" class="btn btn-gold btn-lg">🎡 Torna alla ruota</button>
        </div>`;
      $('category-back-wheel-btn').addEventListener('click', () => socket.emit('admin:category:backToWheel'));
      return;
    }

    panel.innerHTML = '';
  }

  setInterval(() => {
    const el = document.getElementById('history-timer-display');
    if (!el || !pub || !pub.category || !pub.category.historyGame) return;
    const hg = pub.category.historyGame;
    if (!hg.timerRunning || !hg.timerDeadline) return;
    const secs = Math.ceil(Math.max(0, hg.timerDeadline - Date.now()) / 1000);
    el.textContent = `${secs}s`;
  }, 300);
})();
