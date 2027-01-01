(function () {
  const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#d81b60'];

  const joinScreen = document.getElementById('join-screen');
  const playScreen = document.getElementById('play-screen');
  const rosterJoinCard = document.getElementById('roster-join-card');
  const freeJoinCard = document.getElementById('free-join-card');
  const rosterNameList = document.getElementById('roster-name-list');
  const rosterError = document.getElementById('roster-error');
  const nameInput = document.getElementById('name-input');
  const teamListEl = document.getElementById('team-list');
  const newTeamInput = document.getElementById('new-team-input');
  const colorPicker = document.getElementById('color-picker');
  const joinBtn = document.getElementById('join-btn');
  const joinError = document.getElementById('join-error');
  const buzzBtn = document.getElementById('buzz-btn');
  const buzzLabel = document.getElementById('buzz-label');
  const statusLine = document.getElementById('status-line');
  const circuitWrap = document.getElementById('circuit-wrap');
  let circuitRenderedForQ = null;
  const myTeamDot = document.getElementById('my-team-dot');
  const myTeamName = document.getElementById('my-team-name');
  const myPlayerName = document.getElementById('my-player-name');
  const myTeamScore = document.getElementById('my-team-score');
  const changeTeamBtn = document.getElementById('change-team-btn');
  const renameTeamBtn = document.getElementById('rename-team-btn');
  const toast = document.getElementById('toast');

  const categoryScreen = document.getElementById('category-screen');
  const catMyTeamDot = document.getElementById('cat-my-team-dot');
  const catMyTeamName = document.getElementById('cat-my-team-name');
  const catMyTeamScore = document.getElementById('cat-my-team-score');
  const catWheelWait = document.getElementById('cat-wheel-wait');
  const catClaimCard = document.getElementById('cat-claim-card');
  const catClaimBadge = document.getElementById('cat-claim-badge');
  const catClaimStatus = document.getElementById('cat-claim-status');
  const catClaimBtn = document.getElementById('cat-claim-btn');
  const catQuestionCard = document.getElementById('cat-question-card');
  const catQuestionBadge = document.getElementById('cat-question-badge');
  const catQuestionText = document.getElementById('cat-question-text');
  const catQuestionImage = document.getElementById('cat-question-image');
  const catCircuitWrap = document.getElementById('cat-circuit-wrap');
  let catCircuitRenderedForQ = null;
  const catTimerFill = document.getElementById('cat-timer-fill');
  const catResponderView = document.getElementById('cat-responder-view');
  const catOptionsList = document.getElementById('cat-options-list');
  const catOpenInputWrap = document.getElementById('cat-open-input-wrap');
  const catOpenInput = document.getElementById('cat-open-input');
  const catMatchWrap = document.getElementById('cat-match-wrap');
  const catMatchRows = document.getElementById('cat-match-rows');
  const catBuzzWrap = document.getElementById('cat-buzz-wrap');
  const catBuzzBtn = document.getElementById('cat-buzz-btn');
  const catBuzzStatusText = document.getElementById('cat-buzz-status-text');
  const catConfirmBtn = document.getElementById('cat-confirm-btn');
  const catWaitingView = document.getElementById('cat-waiting-view');
  const catRevealCard = document.getElementById('cat-reveal-card');
  const catRevealText = document.getElementById('cat-reveal-text');
  const catExhaustedCard = document.getElementById('cat-exhausted-card');
  const catHistoryCard = document.getElementById('cat-history-card');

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

  let myName = localStorage.getItem('nye_name') || '';
  let myTeamId = null;
  let myPlayerId = localStorage.getItem('nye_player_id') || null;
  let selectedExistingTeamId = null;
  let selectedColor = COLORS[0];
  let lastState = null;
  let joined = false;
  let catSelectedOption = null;
  let catSubmittedQuestionId = null;
  let catTimerRAF = null;

  nameInput.value = myName;

  function showToast(text, ms = 2200) {
    toast.textContent = text;
    toast.style.display = 'block';
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => (toast.style.display = 'none'), ms);
  }

  function beep(freq = 440, dur = 0.12, type = 'sine') {
    try {
      const ctx = beep._ctx || (beep._ctx = new (window.AudioContext || window.webkitAudioContext)());
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = type;
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch (e) {}
  }

  function renderColorPicker() {
    colorPicker.innerHTML = '';
    COLORS.forEach(c => {
      const sw = document.createElement('div');
      sw.className = 'color-swatch' + (c === selectedColor ? ' selected' : '');
      sw.style.background = c;
      sw.addEventListener('click', () => { selectedColor = c; renderColorPicker(); });
      colorPicker.appendChild(sw);
    });
  }
  renderColorPicker();

  function renderTeamList(teams) {
    teamListEl.innerHTML = '';
    if (!teams.length) {
      teamListEl.innerHTML = '<p class="muted">Nessuna squadra ancora: creane una qui sotto 👇</p>';
      return;
    }
    teams.forEach(t => {
      const el = document.createElement('div');
      el.className = 'team-pick' + (selectedExistingTeamId === t.id ? ' selected' : '');
      el.innerHTML = `<span class="team-dot" style="background:${t.color}"></span><span>${escapeHtml(t.name)}</span>`;
      el.addEventListener('click', () => {
        selectedExistingTeamId = t.id;
        newTeamInput.value = '';
        renderTeamList(teams);
      });
      teamListEl.appendChild(el);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  newTeamInput.addEventListener('input', () => {
    if (newTeamInput.value.trim()) {
      selectedExistingTeamId = null;
      renderTeamList(lastState ? lastState.teams : []);
    }
  });

  let rosterClaiming = false;
  function renderRosterList(names) {
    rosterNameList.innerHTML = '';
    if (!names.length) {
      rosterNameList.innerHTML = '<p class="muted">Tutti i posti sono stati scelti: chiedi al conduttore.</p>';
      return;
    }
    names.forEach(n => {
      const el = document.createElement('div');
      el.className = 'team-pick';
      el.textContent = n.name;
      el.addEventListener('click', () => {
        if (rosterClaiming) return;
        rosterClaiming = true;
        rosterError.style.display = 'none';
        socket.emit('player:claimRoster', { rosterId: n.id });
      });
      rosterNameList.appendChild(el);
    });
  }

  const socket = io();
  const storedPlayerId = localStorage.getItem('nye_player_id') || null;

  function sendHello() {
    socket.emit('hello', { role: 'player', playerId: myPlayerId || storedPlayerId });
  }

  socket.on('connect', sendHello);

  // Il telefono a volte "perde" la connessione in silenzio (schermo bloccato, app in
  // background, WiFi instabile) senza un vero evento di disconnessione: per evitare che
  // il pulsante "Rispondo io" resti bloccato finché non si ricarica la pagina a mano,
  // ri-mandiamo 'hello' ogni volta che il telefono torna visibile/attivo, e comunque
  // periodicamente come rete di sicurezza.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && socket.connected) sendHello();
  });
  window.addEventListener('focus', () => { if (socket.connected) sendHello(); });
  setInterval(() => { if (socket.connected) sendHello(); }, 15000);

  socket.on('player:session', ({ playerId, name, teamId }) => {
    localStorage.setItem('nye_player_id', playerId);
    localStorage.setItem('nye_name', name);
    myName = name;
    myTeamId = teamId;
    myPlayerId = playerId;
    joined = true;
    rosterClaiming = false;
    showJoinedUI();
  });

  socket.on('player:claimError', ({ message } = {}) => {
    rosterClaiming = false;
    rosterError.textContent = message || 'Qualcosa è andato storto, riprova.';
    rosterError.style.display = '';
  });

  const practiceBadge = document.getElementById('practice-badge');
  socket.on('state:public', (state) => {
    lastState = state;
    if (practiceBadge) practiceBadge.classList.toggle('show', !!state.practiceMode);
    if (!joined) {
      if (state.rosterActive) {
        rosterJoinCard.style.display = '';
        freeJoinCard.style.display = 'none';
        renderRosterList(state.rosterAvailable);
      } else {
        rosterJoinCard.style.display = 'none';
        freeJoinCard.style.display = '';
        renderTeamList(state.teams);
      }
      return;
    }
    const myTeam = state.teams.find(t => t.id === myTeamId);
    if (!myTeam) {
      joined = false;
      myTeamId = null;
      showJoinScreen();
      if (state.rosterActive) {
        rosterJoinCard.style.display = '';
        freeJoinCard.style.display = 'none';
        renderRosterList(state.rosterAvailable);
      } else {
        rosterJoinCard.style.display = 'none';
        freeJoinCard.style.display = '';
        renderTeamList(state.teams);
      }
      return;
    }
    changeTeamBtn.style.display = state.rosterActive ? 'none' : '';
    if (state.category && state.category.active) {
      playScreen.style.display = 'none';
      categoryScreen.style.display = '';
      updateCategoryScreen(state, myTeam);
    } else {
      categoryScreen.style.display = 'none';
      playScreen.style.display = '';
      stopCatTimer();
      updatePlayScreen(state, myTeam);
    }
  });

  socket.on('fx:correct', (d) => {
    if (d.teamId === myTeamId) {
      showToast(`✅ Risposta corretta! +${d.points} punti`);
      beep(660, 0.25, 'triangle');
      navigator.vibrate && navigator.vibrate([60, 40, 60]);
    }
  });
  socket.on('fx:wrong', (d) => {
    if (d.teamId === myTeamId) {
      showToast('❌ Risposta sbagliata, tocca alle altre squadre');
      beep(180, 0.3, 'sawtooth');
      navigator.vibrate && navigator.vibrate(200);
    }
  });
  socket.on('fx:buzz', (d) => {
    if (d.teamId !== myTeamId) beep(300, 0.08, 'square');
  });

  function showJoinScreen() {
    joinScreen.style.display = '';
    playScreen.style.display = 'none';
  }
  function showJoinedUI() {
    joinScreen.style.display = 'none';
    playScreen.style.display = '';
    myPlayerName.textContent = myName;
  }

  joinBtn.addEventListener('click', () => {
    const name = nameInput.value.trim();
    joinError.style.display = 'none';
    if (!name) {
      joinError.textContent = 'Inserisci il tuo nome.';
      joinError.style.display = '';
      return;
    }
    if (!selectedExistingTeamId && !newTeamInput.value.trim()) {
      joinError.textContent = 'Scegli una squadra esistente oppure creane una nuova.';
      joinError.style.display = '';
      return;
    }
    localStorage.setItem('nye_name', name);
    socket.emit('player:join', {
      name,
      teamId: selectedExistingTeamId || null,
      newTeamName: selectedExistingTeamId ? null : newTeamInput.value.trim(),
      color: selectedColor,
      playerId: storedPlayerId
    });
  });

  renameTeamBtn.addEventListener('click', () => {
    const current = myTeamName.textContent || '';
    const name = prompt('Nuovo nome della vostra squadra:', current);
    if (name && name.trim() && name.trim() !== current) {
      socket.emit('player:team:rename', { name: name.trim() });
    }
  });

  changeTeamBtn.addEventListener('click', () => {
    joined = false;
    myTeamId = null;
    showJoinScreen();
    if (lastState) renderTeamList(lastState.teams);
  });

  let lastBuzzOwnerKnown = false;
  function updatePlayScreen(state, myTeam) {
    myTeamDot.style.background = myTeam.color;
    myTeamName.textContent = myTeam.name;
    myTeamScore.textContent = `${myTeam.score} pt`;

    const isCircuit = state.phase === 'question' && state.question && state.question.type === 'circuit';
    circuitWrap.style.display = isCircuit ? '' : 'none';
    if (isCircuit) {
      if (circuitRenderedForQ !== state.question.id) {
        circuitRenderedForQ = state.question.id;
        circuitWrap.innerHTML = circuitWidgetMarkup();
        initCircuitWidget(circuitWrap);
      }
    } else {
      circuitRenderedForQ = null;
    }

    buzzBtn.classList.remove('locked-mine', 'excluded', 'pulse');
    buzzBtn.disabled = true;

    if (state.phase !== 'question') {
      buzzLabel.textContent = 'ATTENDI...';
      statusLine.textContent = state.phase === 'reveal' && state.revealed && state.answer
        ? `💡 Risposta: ${state.answer}`
        : 'Il conduttore sta preparando la prossima domanda.';
      return;
    }

    if (state.excludedTeams.includes(myTeam.id)) {
      buzzBtn.classList.add('excluded');
      buzzLabel.textContent = 'AVETE GIÀ SBAGLIATO';
      statusLine.textContent = 'Aspetta la prossima domanda.';
      return;
    }

    if (state.buzzOrder.length > 0) {
      const first = state.buzzOrder[0];
      if (first.teamId === myTeam.id) {
        buzzBtn.classList.add('locked-mine');
        buzzLabel.textContent = 'HAI PRENOTATO! 🙌';
        statusLine.textContent = 'Rispondi ad alta voce!';
      } else {
        buzzLabel.textContent = `${first.teamName} HA PRENOTATO`;
        statusLine.textContent = 'Non sei stato il più veloce questa volta.';
      }
      return;
    }

    if (state.buzzerOpen) {
      buzzBtn.disabled = false;
      buzzBtn.classList.add('pulse');
      buzzLabel.textContent = 'PRENOTATI! 🔴';
      statusLine.textContent = 'Premi ora se sai la risposta!';
    } else {
      buzzLabel.textContent = 'ATTENDI IL VIA...';
      statusLine.textContent = 'Il buzzer non è ancora aperto.';
    }
  }

  buzzBtn.addEventListener('click', () => {
    if (buzzBtn.disabled) return;
    socket.emit('player:buzz');
    beep(500, 0.1, 'square');
    navigator.vibrate && navigator.vibrate(80);
  });

  // ---------- Category quiz mode ----------
  function hideAllCatCards() {
    catWheelWait.style.display = 'none';
    catClaimCard.style.display = 'none';
    catQuestionCard.style.display = 'none';
    catRevealCard.style.display = 'none';
    catExhaustedCard.style.display = 'none';
    catHistoryCard.style.display = 'none';
  }

  function stopCatTimer() {
    if (catTimerRAF) { cancelAnimationFrame(catTimerRAF); catTimerRAF = null; }
  }

  function tickCatTimer() {
    if (!lastState || !lastState.category || lastState.category.phase !== 'question') { catTimerRAF = null; return; }
    const cat = lastState.category;
    const total = cat.timeLimitMs || 90000;
    const deadline = cat.teamDeadlines[myTeamId];
    const remain = deadline ? deadline - Date.now() : 0;
    const frac = Math.max(0, Math.min(1, remain / total));
    catTimerFill.style.transform = `scaleX(${frac})`;
    catTimerFill.classList.toggle('urgent', frac < 0.3);
    catTimerRAF = requestAnimationFrame(tickCatTimer);
  }

  function renderCatOptions(q, disabled) {
    catOptionsList.innerHTML = (q.options || []).map((o, i) => `
      <button type="button" class="btn btn-block cat-option-btn" data-opt="${i}" style="margin-top:8px; text-align:left;" ${disabled ? 'disabled' : ''}>${escapeHtml(o)}</button>
    `).join('');
    catOptionsList.querySelectorAll('[data-opt]').forEach(btn => {
      btn.addEventListener('click', () => {
        catSelectedOption = Number(btn.dataset.opt);
        catOptionsList.querySelectorAll('[data-opt]').forEach(b => b.classList.toggle('selected', Number(b.dataset.opt) === catSelectedOption));
        catConfirmBtn.disabled = false;
      });
    });
  }

  // Un valore (lettera) per riga, scelto indipendentemente: niente più permutazione condivisa,
  // ogni riga sceglie la propria lettera (duplicati permessi, più intuitivo da usare sul telefono).
  let catMatchOrder = [];
  function renderCatMatchRows(q, disabled) {
    const letters = (q.images || []).map(img => img.letter);
    catMatchRows.innerHTML = (q.cities || []).map((city, i) => `
      <div class="row" style="align-items:center; gap:10px; margin-top:8px; background:rgba(255,255,255,0.05); border-radius:10px; padding:10px 12px; flex-wrap:wrap;" data-match-row="${i}">
        <strong style="flex:1 0 100%;">${escapeHtml(city)}</strong>
        <div class="row" style="gap:6px; flex-wrap:wrap;">
          ${letters.map(l => `
            <button type="button" class="btn cat-match-letter-btn" style="padding:10px 16px; font-size:1.1rem; font-weight:800; ${catMatchOrder[i] === l ? 'background:var(--green); border-color:var(--green); color:#003014; box-shadow:0 0 0 3px var(--green);' : ''}" data-match-row-i="${i}" data-match-row-letter="${l}" ${disabled ? 'disabled' : ''}>${l}</button>
          `).join('')}
        </div>
      </div>
    `).join('');
    catMatchRows.querySelectorAll('[data-match-row-letter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.matchRowI);
        catMatchOrder[i] = btn.dataset.matchRowLetter;
        renderCatMatchRows(q, disabled);
      });
    });
  }

  catOpenInput.addEventListener('input', () => {
    if (catOpenInput.disabled) return;
    catConfirmBtn.disabled = !catOpenInput.value.trim();
  });

  catClaimBtn.addEventListener('click', () => {
    catClaimBtn.disabled = true;
    socket.emit('player:category:claim');
  });

  catBuzzBtn.addEventListener('click', () => {
    catBuzzBtn.disabled = true;
    socket.emit('player:category:buzz');
  });

  catConfirmBtn.addEventListener('click', () => {
    if (catConfirmBtn.disabled) return;
    const q = lastState && lastState.category ? lastState.category.question : null;
    if (q && q.type === 'open') {
      const text = catOpenInput.value.trim();
      if (!text) return;
      catConfirmBtn.disabled = true;
      catSubmittedQuestionId = q.id;
      socket.emit('player:category:answer', { answerText: text });
    } else if (q && q.type === 'match') {
      catConfirmBtn.disabled = true;
      catSubmittedQuestionId = q.id;
      socket.emit('player:category:answer', { matchOrder: catMatchOrder });
    } else {
      if (catSelectedOption === null) return;
      catConfirmBtn.disabled = true;
      catSubmittedQuestionId = q ? q.id : null;
      socket.emit('player:category:answer', { optionIndex: catSelectedOption });
    }
    beep(500, 0.1, 'square');
    navigator.vibrate && navigator.vibrate(80);
  });

  document.addEventListener('visibilitychange', () => {
    socket.emit('player:category:visibility', { hidden: document.hidden });
  });

  let lastCatSpinToken = null;
  let waitingForCatSpin = false;

  function updateCategoryScreen(state, myTeam) {
    catMyTeamDot.style.background = myTeam.color;
    catMyTeamName.textContent = myTeam.name;
    catMyTeamScore.textContent = `${myTeam.score} pt`;

    const cat = state.category;
    hideAllCatCards();
    // Reset di tutti gli elementi condizionali: ogni fase sotto reimposta solo ciò che le serve,
    // ma senza questo reset una fase precedente (es. buzzQuestion) lascia tracce nella successiva
    // (es. "BUZZ" al posto di "Conferma", o il testo della risposta precedente ancora visibile).
    catResponderView.style.display = 'none';
    catWaitingView.style.display = 'none';
    catBuzzWrap.style.display = 'none';
    catBuzzStatusText.textContent = '';
    catConfirmBtn.style.display = '';
    catOptionsList.style.display = '';
    catOpenInputWrap.style.display = 'none';
    catMatchWrap.style.display = 'none';
    catCircuitWrap.style.display = 'none';

    if (cat.wheelSpinToken && cat.wheelSpinToken !== lastCatSpinToken) {
      lastCatSpinToken = cat.wheelSpinToken;
      waitingForCatSpin = true;
      catWheelWait.style.display = '';
      setTimeout(() => {
        waitingForCatSpin = false;
        if (lastState) updateCategoryScreen(lastState, myTeam);
      }, 8200);
      return;
    }
    if (waitingForCatSpin) {
      catWheelWait.style.display = '';
      return;
    }

    if (cat.phase === 'wheelReady') {
      catWheelWait.style.display = '';
      return;
    }

    const meta = CATEGORY_META[cat.categoryKey] || {};
    const responder = cat.responders[myTeamId];
    const iAmResponder = responder && responder.playerId === myPlayerId;
    // Con "tutti i dispositivi" ognuno può rispondere di persona: nessun risponditore da
    // scegliere, quindi per ogni domanda/buzzer "posso rispondere io" equivale sempre a vero.
    const canAnswer = cat.openToAll || iAmResponder;

    if (cat.phase === 'intro' || cat.phase === 'claiming') {
      catClaimCard.style.display = '';
      catClaimBadge.style.background = meta.color || '#333';
      catClaimBadge.style.color = '#1a1a1a';
      catClaimBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
      if (cat.isRevealCategory) {
        catClaimStatus.textContent = 'Gioco di gruppo: urlate le risposte a voce, non serve scegliere chi risponde. Attendi che il conduttore inizi! 🗺️';
        catClaimBtn.style.display = 'none';
      } else if (cat.openToAll) {
        catClaimStatus.textContent = 'In questa categoria può rispondere chiunque della squadra dal proprio telefono! Attendi che il conduttore inizi 🔓';
        catClaimBtn.style.display = 'none';
      } else if (responder) {
        catClaimStatus.textContent = iAmResponder
          ? 'Sei tu che risponderai per la squadra in questa categoria! 🎯'
          : `${responder.playerName} risponderà per la squadra in questa categoria.`;
        catClaimBtn.style.display = 'none';
      } else {
        catClaimStatus.textContent = 'Chi vuole rispondere per la squadra in questa categoria?';
        catClaimBtn.style.display = '';
        catClaimBtn.disabled = false;
      }
      return;
    }

    if (cat.phase === 'questionTextOnly') {
      stopCatTimer();
      catQuestionCard.style.display = '';
      catQuestionBadge.style.background = meta.color || '#333';
      catQuestionBadge.style.color = '#1a1a1a';
      catQuestionBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
      const q = cat.question;
      catQuestionText.textContent = q ? q.text : '';
      catQuestionImage.style.display = 'none';
      catResponderView.style.display = 'none';
      catRevealCard.style.display = 'none';
      catWaitingView.style.display = '';
      catWaitingView.textContent = '👀 Leggete bene la domanda... le opzioni arrivano tra poco!';
      return;
    }

    if (cat.phase === 'question' || cat.phase === 'reveal') {
      catQuestionCard.style.display = '';
      catQuestionBadge.style.background = meta.color || '#333';
      catQuestionBadge.style.color = '#1a1a1a';
      catQuestionBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
      const q = cat.question;
      catQuestionText.textContent = q ? q.text : '';
      if (q && q.imageAssetUrl) {
        catQuestionImage.src = q.imageAssetUrl;
        catQuestionImage.style.display = '';
      } else {
        catQuestionImage.style.display = 'none';
      }
      const revealed = cat.phase === 'reveal';
      const mySub = cat.submissions[myTeamId];

      if (revealed) {
        stopCatTimer();
        catResponderView.style.display = 'none';
        catWaitingView.style.display = 'none';
        catTimerFill.style.transform = 'scaleX(0)';
        catRevealCard.style.display = '';
        if (!mySub || mySub.timedOut) catRevealText.textContent = '⌛ Tempo scaduto, nessuna risposta inviata.';
        else if (q && q.type === 'open' && mySub.correct === null) catRevealText.textContent = '⏳ Il conduttore sta giudicando la vostra risposta...';
        else catRevealText.textContent = mySub.correct ? '✅ Risposta corretta!' : '❌ Risposta sbagliata.';
        return;
      }

      if (!catTimerRAF) catTimerRAF = requestAnimationFrame(tickCatTimer);

      if (canAnswer) {
        catWaitingView.style.display = 'none';
        catResponderView.style.display = '';
        const alreadySubmitted = !!mySub || catSubmittedQuestionId === (q && q.id);
        const isOpen = q && q.type === 'open';
        const isMatch = q && q.type === 'match';
        catOptionsList.style.display = (isOpen || isMatch) ? 'none' : '';
        catOpenInputWrap.style.display = isOpen ? '' : 'none';
        catMatchWrap.style.display = isMatch ? '' : 'none';
        if (q && catOptionsList.dataset.qid !== q.id) {
          catSelectedOption = null;
          catSubmittedQuestionId = null;
          catOptionsList.dataset.qid = q.id;
          if (isOpen) { catOpenInput.value = ''; catOpenInput.disabled = alreadySubmitted; }
          else if (isMatch) { catMatchOrder = (q.images || []).map(img => img.letter); renderCatMatchRows(q, alreadySubmitted); }
          else renderCatOptions(q, alreadySubmitted);
        }
        if (alreadySubmitted) {
          catOptionsList.querySelectorAll('[data-opt]').forEach(b => (b.disabled = true));
          catOpenInput.disabled = true;
          catMatchRows.querySelectorAll('[data-match-up], [data-match-down]').forEach(b => (b.disabled = true));
        }
        if (!isOpen && !isMatch && q) {
          const elim = (cat.fiftyFifty && cat.fiftyFifty[myTeamId]) || [];
          catOptionsList.querySelectorAll('[data-opt]').forEach(b => {
            if (elim.includes(Number(b.dataset.opt))) {
              b.disabled = true;
              b.classList.add('eliminated');
            }
          });
        }
        catConfirmBtn.disabled = alreadySubmitted || (isOpen ? !catOpenInput.value.trim() : (isMatch ? false : catSelectedOption === null));
        catConfirmBtn.textContent = alreadySubmitted ? '✅ Risposta inviata' : '✅ Conferma risposta';
      } else {
        catResponderView.style.display = 'none';
        catWaitingView.style.display = '';
        const rName = responder ? responder.playerName : 'qualcuno';
        catWaitingView.textContent = mySub
          ? `${rName} ha già risposto per voi. In attesa delle altre squadre...`
          : `⏳ ${rName} sta rispondendo per la vostra squadra...`;
      }
      return;
    }

    if (cat.phase === 'buzzQuestion') {
      stopCatTimer();
      catQuestionCard.style.display = '';
      catQuestionBadge.style.background = meta.color || '#333';
      catQuestionBadge.style.color = '#1a1a1a';
      catQuestionBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
      const q = cat.question;
      catQuestionText.textContent = q ? q.text : '';
      if (q && q.imageAssetUrl) {
        catQuestionImage.src = q.imageAssetUrl;
        catQuestionImage.style.display = '';
      } else {
        catQuestionImage.style.display = 'none';
      }
      catTimerFill.style.transform = 'scaleX(0)';
      catRevealCard.style.display = 'none';
      if (q && q.type === 'circuit') {
        catCircuitWrap.style.display = '';
        if (catCircuitRenderedForQ !== q.id) {
          catCircuitRenderedForQ = q.id;
          catCircuitWrap.innerHTML = circuitWidgetMarkup();
          initCircuitWidget(catCircuitWrap);
        }
      } else {
        catCircuitRenderedForQ = null;
      }
      const iHaveBuzzed = (cat.buzzOrder || []).some(b => b.teamId === myTeamId);
      const iAmExcluded = (cat.buzzExcluded || []).includes(myTeamId);
      if (canAnswer) {
        catWaitingView.style.display = 'none';
        catResponderView.style.display = '';
        catOptionsList.style.display = 'none';
        catOpenInputWrap.style.display = 'none';
        catMatchWrap.style.display = 'none';
        catConfirmBtn.style.display = 'none';
        catBuzzWrap.style.display = '';
        if (cat.buzzDone) {
          catBuzzBtn.disabled = true;
          catBuzzStatusText.textContent = q ? `Risposta: ${q.answer || ''}` : '';
        } else if (iAmExcluded) {
          catBuzzBtn.disabled = true;
          catBuzzStatusText.textContent = '❌ Avete già risposto male a questa domanda.';
        } else if (iHaveBuzzed) {
          catBuzzBtn.disabled = true;
          catBuzzStatusText.textContent = '🔔 Avete buzzato! Rispondete a voce...';
        } else {
          catBuzzBtn.disabled = !cat.buzzerOpen;
          catBuzzStatusText.textContent = cat.buzzerOpen ? '' : 'In attesa...';
        }
      } else {
        catResponderView.style.display = 'none';
        catWaitingView.style.display = '';
        const rName = responder ? responder.playerName : 'qualcuno';
        catWaitingView.textContent = `🔔 ${rName} ha il buzzer per la vostra squadra...`;
      }
      return;
    }

    if (cat.phase === 'exhausted') {
      stopCatTimer();
      catExhaustedCard.style.display = '';
      return;
    }

    if (cat.phase === 'historyGame' || cat.phase === 'historyScoring') {
      stopCatTimer();
      catHistoryCard.style.display = '';
      return;
    }

    if (cat.phase === 'grid') {
      stopCatTimer();
      catHistoryCard.style.display = '';
    }
  }

  function circuitWidgetMarkup() {
    return `
      <svg width="100%" viewBox="0 0 680 240" role="img">
        <title>Circuito logico</title>
        <desc>A e B entrano in una porta AND, C in una porta NOT; le due uscite entrano in una porta OR che produce Y.</desc>
        <g fill="none" stroke-width="2.5">
          <path class="circuit-wire" data-wire="a" d="M100 60H220"></path>
          <path class="circuit-wire" data-wire="b" d="M100 100H220"></path>
          <path class="circuit-wire" data-wire="c" d="M100 190H225"></path>
          <path class="circuit-wire" data-wire="and" d="M290 80H360V120H414"></path>
          <path class="circuit-wire" data-wire="not" d="M282 190H360V150H414"></path>
          <path class="circuit-wire" data-wire="y" d="M480 135H560"></path>
        </g>
        <g stroke-width="1">
          <path class="circuit-box" d="M220 45H255C302 45 302 115 255 115H220Z"></path>
          <path class="circuit-box" d="M225 170L270 190L225 210Z"></path>
          <circle class="circuit-box" cx="276" cy="190" r="6"></circle>
          <path class="circuit-box" d="M405 105Q455 105 480 135Q455 165 405 165Q425 135 405 105Z"></path>
        </g>
        <text class="circuit-label" x="80" y="65">A</text>
        <text class="circuit-label" x="80" y="105">B</text>
        <text class="circuit-label" x="80" y="195">C</text>
        <circle class="circuit-lamp" data-lamp cx="580" cy="135" r="20" stroke-width="2"></circle>
        <text class="circuit-label" x="612" y="140">Y</text>
      </svg>
      <div class="circuit-controls">
        <button class="circuit-btn" data-k="a">A = 0</button>
        <button class="circuit-btn" data-k="b">B = 0</button>
        <button class="circuit-btn" data-k="c">C = 0</button>
      </div>`;
  }

  function initCircuitWidget(root) {
    if (!root) return;
    const s = { a: 0, b: 0, c: 0 };
    const lamp = root.querySelector('[data-lamp]');
    function setWire(k, v) {
      const el = root.querySelector(`[data-wire="${k}"]`);
      if (el) el.classList.toggle('on', !!v);
    }
    function draw() {
      const and = s.a & s.b, not = s.c ^ 1, y = and | not;
      setWire('a', s.a); setWire('b', s.b); setWire('c', s.c);
      setWire('and', and); setWire('not', not); setWire('y', y);
      if (lamp) lamp.classList.toggle('on', !!y);
    }
    root.querySelectorAll('.circuit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.k;
        s[k] ^= 1;
        btn.textContent = `${k.toUpperCase()} = ${s[k]}`;
        btn.classList.toggle('active', !!s[k]);
        draw();
      });
    });
    draw();
  }
})();
