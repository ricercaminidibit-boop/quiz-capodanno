(function () {
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const TYPE_EMOJI = { classic: '❓', song: '🎵', image: '🖼️' };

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
  document.querySelector('.tab-btn[data-tab="teams"]').addEventListener('click', renderRosterEditor);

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
  let wheelSegmentsLocal = null;
  let lastWheelFxResult = null;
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
    if (!wheelSegmentsLocal) {
      wheelSegmentsLocal = state.wheel.segments.map(s => ({ ...s }));
      renderWheelEditor();
    }
    renderAll();
  });
  socket.on('state:admin', (state) => {
    adm = state;
    hideAuthOverlay();
    renderAll();
  });
  socket.on('fx:wheelResult', (d) => {
    lastWheelFxResult = d;
    renderApplyWheelRow();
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
  $('q-type').addEventListener('change', () => {
    const t = $('q-type').value;
    $('q-image-field').style.display = t === 'image' ? '' : 'none';
    $('q-audio-field').style.display = t === 'song' ? '' : 'none';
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

    const payload = {
      type, text, answer, points,
      imageAssetUrl: type === 'image' ? uploadedImageUrl : null,
      audioAssetUrl: type === 'song' ? uploadedAudioUrl : null
    };

    if (editingQuestionId) {
      socket.emit('admin:question:update', { id: editingQuestionId, ...payload });
    } else {
      socket.emit('admin:question:add', payload);
    }

    resetQuestionForm();
  });

  // ---------- Export / import question bank ----------
  $('export-questions-btn').addEventListener('click', () => {
    if (!adm || !adm.questions.length) return alert('Nessuna domanda da esportare.');
    const blob = new Blob([JSON.stringify(adm.questions, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'domande-quiz-capodanno.json';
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
        socket.emit('admin:question:bulkAdd', { questions });
        alert(`Importate ${questions.length} domande.`);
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
      list.innerHTML = adm.questions.map(q => `
        <div class="list-item">
          <span>${TYPE_EMOJI[q.type] || '❓'}</span>
          <div class="grow">
            <div>${escapeHtml(q.text)}</div>
            <div class="muted" style="font-size:0.85rem;">Risposta: ${escapeHtml(q.answer)} · ${q.points} pt</div>
          </div>
          <button class="btn" data-select="${q.id}">Carica ▶️</button>
          <button class="icon-btn" data-edit="${q.id}" title="Modifica">✎</button>
          <button class="icon-btn" data-delete="${q.id}" title="Elimina">✕</button>
        </div>`).join('');
      list.querySelectorAll('[data-select]').forEach(b => b.addEventListener('click', () => {
        socket.emit('admin:question:select', { id: b.dataset.select });
        goTab('control');
      }));
      list.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const q = adm.questions.find(qq => qq.id === b.dataset.edit);
        if (q) startEditQuestion(q);
      }));
      list.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', () => {
        if (confirm('Eliminare questa domanda?')) socket.emit('admin:question:delete', { id: b.dataset.delete });
      }));
    }

    const sel = $('question-select');
    const prev = sel.value;
    sel.innerHTML = adm.questions.map(q =>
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
    list.innerHTML = sorted.map(t => `
      <div class="list-item">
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
      </div>`).join('');
    list.querySelectorAll('[data-adj]').forEach(b => b.addEventListener('click', () => {
      const [teamId, delta] = b.dataset.adj.split(':');
      socket.emit('admin:team:score', { teamId, delta: Number(delta) });
    }));
    list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (confirm('Eliminare questa squadra?')) socket.emit('admin:team:delete', { teamId: b.dataset.del });
    }));
  }

  $('reset-scores-btn').addEventListener('click', () => {
    if (confirm('Azzerare i punteggi di tutte le squadre?')) socket.emit('admin:game:resetScores');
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

  // ---------- Roster (estrazione a sorpresa) ----------
  function renderRosterEditor() {
    if (!pub) return;
    const el = $('roster-teams-editor');
    const rosterByTeam = {};
    (adm && adm.roster || []).forEach(r => { (rosterByTeam[r.teamId] = rosterByTeam[r.teamId] || []).push(r); });
    if (!pub.teams.length) {
      el.innerHTML = '<p class="muted">Crea prima le squadre qui sopra.</p>';
      return;
    }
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
    el.textContent = `${claimed}/${roster.length} persone hanno già scelto il proprio nome.`;
  }

  $('roster-save-btn').addEventListener('click', () => {
    const entries = [];
    document.querySelectorAll('[data-roster-team]').forEach(ta => {
      const teamId = ta.dataset.rosterTeam;
      ta.value.split('\n').map(n => n.trim()).filter(Boolean).forEach(name => entries.push({ name, teamId }));
    });
    socket.emit('admin:roster:set', { entries });
  });

  $('roster-clear-btn').addEventListener('click', () => {
    if (confirm('Disattivare l\'elenco e tornare all\'iscrizione libera? I partecipanti già iscritti restano come sono.')) {
      socket.emit('admin:roster:clear');
    }
  });

  // ---------- Wheel tab ----------
  function renderWheelEditor() {
    if (!wheelSegmentsLocal) return;
    const list = $('wheel-segments-list');
    list.innerHTML = wheelSegmentsLocal.map((s, i) => `
      <div class="segment-row">
        <input type="color" value="${s.color}" data-idx="${i}" data-field="color">
        <input type="text" value="${escapeHtml(s.label)}" data-idx="${i}" data-field="label" placeholder="Etichetta">
        <input type="number" value="${s.points}" data-idx="${i}" data-field="points" title="Punti">
        <button class="icon-btn" data-remove="${i}">✕</button>
      </div>`).join('');
    list.querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.field;
      wheelSegmentsLocal[idx][field] = field === 'points' ? Number(inp.value) : inp.value;
    }));
    list.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
      wheelSegmentsLocal.splice(Number(b.dataset.remove), 1);
      renderWheelEditor();
    }));
  }
  $('add-segment-btn').addEventListener('click', () => {
    wheelSegmentsLocal.push({ label: 'Nuovo spicchio', color: '#1565c0', points: 0 });
    renderWheelEditor();
  });
  $('save-wheel-btn').addEventListener('click', () => {
    socket.emit('admin:wheel:update', { segments: wheelSegmentsLocal });
  });
  $('spin-wheel-btn').addEventListener('click', () => {
    lastWheelFxResult = null;
    renderApplyWheelRow();
    socket.emit('admin:wheel:spin');
  });

  function renderApplyWheelRow() {
    const row = $('apply-wheel-row');
    if (!lastWheelFxResult || !pub) { row.innerHTML = ''; return; }
    const seg = lastWheelFxResult.segment;
    row.innerHTML = `<span class="chip" style="background:${seg.color}; color:#111;">${escapeHtml(seg.label)} (${seg.points >= 0 ? '+' : ''}${seg.points} pt)</span>
      <select id="wheel-apply-team">${pub.teams.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}</select>
      <button class="btn btn-gold" id="wheel-apply-btn">Applica punti</button>`;
    const btn = $('wheel-apply-btn');
    if (btn) btn.addEventListener('click', () => {
      socket.emit('admin:wheel:applyPoints', { teamId: $('wheel-apply-team').value, points: seg.points });
    });
  }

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
    renderRosterProgress();
    renderMidnight();
    if (pub) renderApplyWheelRow();
  }
})();
